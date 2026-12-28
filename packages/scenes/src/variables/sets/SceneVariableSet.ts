import { VariableRefresh } from '@grafana/data';
import { Unsubscribable } from 'rxjs';
import { sceneGraph } from '../../core/sceneGraph';

import { SceneObjectBase } from '../../core/SceneObjectBase';
import { SceneObject } from '../../core/types';
import { writeSceneLog } from '../../utils/writeSceneLog';
import {
  SceneVariable,
  SceneVariableDependencyConfigLike,
  SceneVariables,
  SceneVariableSetState,
  SceneVariableValueChangedEvent,
} from '../types';
import { VariableValueRecorder } from '../VariableValueRecorder';
import { AdHocFiltersVariable } from '../adhoc/AdHocFiltersVariable';

export class SceneVariableSet extends SceneObjectBase<SceneVariableSetState> implements SceneVariables {
  /** Variables that are scheduled to be validated and updated */
  private _variablesToUpdate = new Set<SceneVariable>();

  /** Variables currently updating  */
  private _updating = new Map<SceneVariable, VariableUpdateInProgress>();

  private _variableValueRecorder = new VariableValueRecorder();

  /** Errors given to variables stopped by a dependency cycle. Kept while inactive so they can be cleared once the cycle is fixed. */
  private _cycleErrors = new Map<SceneVariable, string>();

  /** Dependency names of each variable when cycles were last checked, so cycles are only checked again when they change */
  private _dependencyKeys = new Map<SceneVariable, string>();

  /** Subscriptions to the state of each variable, to notice dependency changes such as an edited query */
  private _variableSubscriptions = new Map<SceneVariable, Unsubscribable>();

  /** Set when dependencies changed and cycles need to be checked again before the next batch */
  private _cyclesNeedCheck = false;

  /**
   * This makes sure SceneVariableSet's higher up in the chain notify us when parent level variables complete update batches.
   **/
  protected _variableDependency = new SceneVariableSetVariableDependencyHandler(
    this._handleParentVariableUpdatesCompleted.bind(this)
  );

  public getByName(name: string): SceneVariable | undefined {
    // TODO: Replace with index
    return this.state.variables.find((x) => x.state.name === name);
  }

  public constructor(state: SceneVariableSetState) {
    super(state);

    this.addActivationHandler(this._onActivate);
  }

  /**
   * Subscribes to child variable value changes, and starts the variable value validation process
   */
  private _onActivate = () => {
    const timeRange = sceneGraph.getTimeRange(this);
    // Subscribe to changes to child variables
    this._subs.add(
      this.subscribeToEvent(SceneVariableValueChangedEvent, (event) =>
        this._handleVariableValueChanged(event.payload, event.isValidationChange)
      )
    );

    this._subs.add(
      timeRange.subscribeToState(() => {
        this._refreshTimeRangeBasedVariables();
      })
    );

    // Subscribe to state changes
    this._subs.add(this.subscribeToState(this._onStateChanged));

    this._checkForVariablesThatChangedWhileInactive();

    // Add all variables that need updating to queue
    for (const variable of this.state.variables) {
      if (this._variableNeedsUpdate(variable)) {
        this._variablesToUpdate.add(variable);
      }

      this._watchVariable(variable);
    }

    this._reconcileCycles();
    this._updateNextBatch();

    // Return deactivation handler;
    return this._onDeactivate;
  };

  /**
   * Add all variables that depend on the changed variable to the update queue
   */
  private _refreshTimeRangeBasedVariables() {
    for (const variable of this.state.variables) {
      if (
        'refresh' in variable.state &&
        variable.state.refresh === VariableRefresh.onTimeRangeChanged &&
        !this._cycleErrors.has(variable)
      ) {
        this._variablesToUpdate.add(variable);
      }
    }
    this._updateNextBatch();
  }

  /**
   * Cancel all currently running updates
   */
  private _onDeactivate = () => {
    for (const update of this._updating.values()) {
      update.subscription?.unsubscribe();
    }

    // Remember current variable values
    for (const variable of this.state.variables) {
      // if the current variable is not in queue to update and validate and not being actively updated then the value is ok
      if (!this._variablesToUpdate.has(variable) && !this._updating.has(variable)) {
        this._variableValueRecorder.recordCurrentValue(variable);
      }
    }

    this._variablesToUpdate.clear();
    this._updating.clear();

    for (const subscription of this._variableSubscriptions.values()) {
      subscription.unsubscribe();
    }
    this._variableSubscriptions.clear();
  };

  /**
   * Look for new variables that need to be initialized
   */
  private _onStateChanged = (newState: SceneVariableSetState, oldState: SceneVariableSetState) => {
    const variablesToUpdateCountStart = this._variablesToUpdate.size;

    // Check for removed variables
    for (const variable of oldState.variables) {
      if (!newState.variables.includes(variable)) {
        const updating = this._updating.get(variable);
        if (updating?.subscription) {
          updating.subscription.unsubscribe();
        }
        this._updating.delete(variable);
        this._variablesToUpdate.delete(variable);
        if (this._cycleErrors.has(variable) && variable.state.error === this._cycleErrors.get(variable)) {
          variable.setState({ error: null });
        }
        this._cycleErrors.delete(variable);
        this._dependencyKeys.delete(variable);
        this._variableSubscriptions.get(variable)?.unsubscribe();
        this._variableSubscriptions.delete(variable);
      }
    }

    // Check for new variables
    for (const variable of newState.variables) {
      if (!oldState.variables.includes(variable)) {
        if (this._variableNeedsUpdate(variable)) {
          this._variablesToUpdate.add(variable);
        }

        this._watchVariable(variable);
      }
    }

    // Adding, removing or replacing variables can create or break a cycle
    const cyclesChanged = newState.variables !== oldState.variables && this._reconcileCycles();

    // Only start a new batch if there was no batch already running, or stopping a cycle cancelled part of it
    if ((variablesToUpdateCountStart === 0 || cyclesChanged) && this._variablesToUpdate.size > 0) {
      this._updateNextBatch();
    }
  };

  /**
   * If variables changed while in in-active state we don't get any change events, so we need to check for that here.
   */
  private _checkForVariablesThatChangedWhileInactive() {
    if (!this._variableValueRecorder.hasValues()) {
      return;
    }

    for (const variable of this.state.variables) {
      if (this._variableValueRecorder.hasValueChanged(variable)) {
        writeVariableTraceLog(variable, 'Changed while in-active');
        this._addDependentVariablesToUpdateQueue(variable);
      }
    }
  }

  private _variableNeedsUpdate(variable: SceneVariable): boolean {
    if (variable.isLazy) {
      return false;
    }

    if (!variable.validateAndUpdate) {
      return false;
    }

    // If we have recorded valid value (even if it has changed since we do not need to re-validate this variable)
    if (this._variableValueRecorder.hasRecordedValue(variable)) {
      writeVariableTraceLog(variable, 'Skipping updateAndValidate current value valid');
      return false;
    }

    return true;
  }

  /**
   * This loops through variablesToUpdate and update all that can.
   * If one has a dependency that is currently in variablesToUpdate it will be skipped for now.
   */
  private _updateNextBatch() {
    if (this._cyclesNeedCheck) {
      this._reconcileCycles();
    }

    for (const variable of this._variablesToUpdate) {
      if (!variable.validateAndUpdate) {
        console.error('Variable added to variablesToUpdate but does not have validateAndUpdate');
        continue;
      }

      // Ignore it if it's already started
      if (this._updating.has(variable)) {
        continue;
      }

      if (this._cycleErrors.has(variable)) {
        this._variablesToUpdate.delete(variable);
        continue;
      }

      // Wait for variables that has dependencies that also needs updates
      if (sceneGraph.hasVariableDependencyInLoadingState(variable)) {
        continue;
      }

      const variableToUpdate: VariableUpdateInProgress = {
        variable,
      };

      this._updating.set(variable, variableToUpdate);
      writeVariableTraceLog(variable, 'updateAndValidate started');

      variableToUpdate.subscription = variable.validateAndUpdate().subscribe({
        next: () => this._validateAndUpdateCompleted(variable),
        complete: () => this._validateAndUpdateCompleted(variable),
        error: (err) => this._handleVariableError(variable, err),
      });
    }
  }

  /**
   * A variable has completed its update process. This could mean that variables that depend on it can now be updated in turn.
   */
  private _validateAndUpdateCompleted(variable: SceneVariable) {
    if (!this._updating.has(variable)) {
      return;
    }

    const update = this._updating.get(variable);
    update?.subscription?.unsubscribe();

    this._updating.delete(variable);
    this._variablesToUpdate.delete(variable);

    writeVariableTraceLog(variable, 'updateAndValidate completed');

    this._notifyDependentSceneObjects(variable);
    this._updateNextBatch();
  }

  public cancel(variable: SceneVariable) {
    const update = this._updating.get(variable);
    update?.subscription?.unsubscribe();

    this._updating.delete(variable);
    this._variablesToUpdate.delete(variable);
  }

  private _handleVariableError(variable: SceneVariable, err: Error) {
    const update = this._updating.get(variable);
    update?.subscription?.unsubscribe();

    this._updating.delete(variable);
    this._variablesToUpdate.delete(variable);

    variable.setState({ loading: false, error: err.message });

    console.error('SceneVariableSet updateAndValidate error', err);

    writeVariableTraceLog(variable, 'updateAndValidate error', err);

    this._notifyDependentSceneObjects(variable);
    this._updateNextBatch();
  }

  /**
   * Finds groups of variables in this set that depend on each other (strongly connected components).
   * Self references are allowed and ignored. Returns each variable in a cycle mapped to all variables in its group, in set order.
   */
  private _findDependencyCycles(): Map<SceneVariable, SceneVariable[]> {
    const byName = new Map(this.state.variables.map((v) => [v.state.name, v]));
    const order = new Map(this.state.variables.map((v, i) => [v, i]));
    const indices = new Map<SceneVariable, number>();
    const lowLinks = new Map<SceneVariable, number>();
    const stack: SceneVariable[] = [];
    const onStack = new Set<SceneVariable>();
    const cycles = new Map<SceneVariable, SceneVariable[]>();

    const dependenciesOf = (variable: SceneVariable) => {
      const result: SceneVariable[] = [];
      for (const name of variable.variableDependency?.getNames() ?? []) {
        const dependency = name === variable.state.name ? undefined : byName.get(name);
        if (dependency) {
          result.push(dependency);
        }
      }
      return result;
    };

    const visit = (variable: SceneVariable) => {
      indices.set(variable, indices.size);
      lowLinks.set(variable, indices.get(variable)!);
      stack.push(variable);
      onStack.add(variable);

      for (const dependency of dependenciesOf(variable)) {
        if (!indices.has(dependency)) {
          visit(dependency);
          lowLinks.set(variable, Math.min(lowLinks.get(variable)!, lowLinks.get(dependency)!));
        } else if (onStack.has(dependency)) {
          lowLinks.set(variable, Math.min(lowLinks.get(variable)!, indices.get(dependency)!));
        }
      }

      if (lowLinks.get(variable) !== indices.get(variable)) {
        return;
      }

      const group: SceneVariable[] = [];
      let member: SceneVariable;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        group.push(member);
      } while (member !== variable);

      if (group.length > 1) {
        group.sort((a, b) => order.get(a)! - order.get(b)!);
        for (const v of group) {
          cycles.set(v, group);
        }
      }
    };

    for (const variable of this.state.variables) {
      if (!indices.has(variable)) {
        visit(variable);
      }
    }

    return cycles;
  }

  private _watchVariable(variable: SceneVariable) {
    this._variableSubscriptions.get(variable)?.unsubscribe();
    this._variableSubscriptions.set(
      variable,
      variable.subscribeToState(() => {
        const cycleError = this._cycleErrors.get(variable);
        const dependenciesChanged = getDependencyKey(variable) !== this._dependencyKeys.get(variable);
        // A direct refresh (for example from the variable editor) can clear the error of a variable that is still stopped
        const cycleErrorLost = cycleError !== undefined && variable.state.error !== cycleError;

        if (!dependenciesChanged && !cycleErrorLost) {
          return;
        }

        // Checked after this state notification completes: updating the variable from inside its own notification
        // would deliver the older state last to subscribers that come after this one
        this._cyclesNeedCheck = true;
        queueMicrotask(() => {
          if (this._cyclesNeedCheck && this.isActive) {
            this._updateNextBatch();
          }
        });
      })
    );
  }

  /**
   * Checks the variables for dependency cycles. Called on activation and whenever dependencies change (for example an edited query).
   * Variables in a cycle can never finish loading (each waits for the other) and, once loaded, would re-trigger each other forever,
   * so they are stopped with an error. Variables no longer in a cycle get their error cleared and are queued to update.
   * Returns true if any variable was stopped, cancelled or queued.
   */
  private _reconcileCycles(): boolean {
    this._cyclesNeedCheck = false;
    const cycles = this._findDependencyCycles();
    let changed = false;

    // Variables removed while the set was inactive are still tracked, but must not be queued
    for (const [variable, message] of [...this._cycleErrors]) {
      if (!this.state.variables.includes(variable)) {
        this._cycleErrors.delete(variable);
        this._dependencyKeys.delete(variable);
        if (variable.state.error === message) {
          variable.setState({ error: null });
        }
      }
    }

    for (const variable of this.state.variables) {
      this._dependencyKeys.set(variable, getDependencyKey(variable));
    }

    for (const [variable, message] of [...this._cycleErrors]) {
      if (cycles.has(variable)) {
        continue;
      }

      this._cycleErrors.delete(variable);

      if (variable.state.error === message) {
        variable.setState({ error: null });
      }

      if (variable.validateAndUpdate && !variable.isLazy) {
        this._variablesToUpdate.add(variable);
        changed = true;
      }
    }

    for (const group of new Set(cycles.values())) {
      changed = this._stopCycle(group) || changed;
    }

    return changed;
  }

  private _stopCycle(group: SceneVariable[]): boolean {
    const message = getCycleErrorMessage(group);
    const newlyStopped: SceneVariable[] = [];
    let removedFromQueue = false;

    for (const variable of group) {
      if (this._updating.has(variable) || this._variablesToUpdate.has(variable)) {
        removedFromQueue = true;
      }

      this._updating.get(variable)?.subscription?.unsubscribe();
      this._updating.delete(variable);
      this._variablesToUpdate.delete(variable);

      if (this._cycleErrors.get(variable) === message && variable.state.error === message) {
        continue;
      }

      this._cycleErrors.set(variable, message);
      variable.setState({ loading: false, error: message });
      writeVariableTraceLog(variable, message);
      newlyStopped.push(variable);
    }

    if (newlyStopped.length === 0) {
      return removedFromQueue;
    }

    console.error(`SceneVariableSet: ${message}`);

    for (const variable of newlyStopped) {
      this._notifyDependentSceneObjects(variable);
    }

    return true;
  }

  private _handleVariableValueChanged(variableThatChanged: SceneVariable, isValidationChange = false) {
    this._addDependentVariablesToUpdateQueue(variableThatChanged, isValidationChange);

    // Ignore this change if it is currently updating
    if (!this._updating.has(variableThatChanged)) {
      this._updateNextBatch();
      this._notifyDependentSceneObjects(variableThatChanged);
    }
  }

  /**
   * This is called by any parent level variable set to notify scene that an update batch is completed.
   * This is the main mechanism lower level variable set's react to changes on higher levels.
   */
  private _handleParentVariableUpdatesCompleted(variable: SceneVariable, hasChanged: boolean) {
    // First loop through changed variables and add any of our variables that depend on the higher level variable to the update queue
    if (hasChanged) {
      this._addDependentVariablesToUpdateQueue(variable);
    }

    // If we have variables to update but none are currently updating kick of a new update batch
    if (this._variablesToUpdate.size > 0 && this._updating.size === 0) {
      this._updateNextBatch();
    }
  }

  private _addDependentVariablesToUpdateQueue(variableThatChanged: SceneVariable, isValidationChange = false) {
    for (const otherVariable of this.state.variables) {
      // A self-referencing variable whose own query result changed its value must not restart itself,
      // otherwise every result that changes the value triggers another query, forever.
      // A value change made by the user while it loads must still restart it with the new value.
      if (otherVariable === variableThatChanged && isValidationChange) {
        continue;
      }

      if (otherVariable.variableDependency) {
        if (otherVariable.variableDependency.hasDependencyOn(variableThatChanged.state.name)) {
          writeVariableTraceLog(otherVariable, 'Added to update queue, dependant variable value changed');

          if (this._updating.has(otherVariable) && otherVariable.onCancel) {
            otherVariable.onCancel();
          }

          if (otherVariable.validateAndUpdate && !this._cycleErrors.has(otherVariable)) {
            this._variablesToUpdate.add(otherVariable);
          }
        }
      }
    }
  }

  /**
   * Walk scene object graph and update all objects that depend on variables that have changed
   */
  private _notifyDependentSceneObjects(variable: SceneVariable) {
    if (!this.parent) {
      return;
    }

    this._traverseSceneAndNotify(this.parent, variable, true);
  }

  /**
   * Recursivly walk the full scene object graph and notify all objects with dependencies that include any of changed variables
   */
  private _traverseSceneAndNotify(sceneObject: SceneObject, variable: SceneVariable, hasChanged: boolean) {
    // Special handling for this SceneVariableSet
    if (this === sceneObject) {
      for (const childVariable of this.state.variables) {
        if (childVariable === variable) {
          continue;
        }

        if (childVariable.variableDependency) {
          childVariable.variableDependency.variableUpdateCompleted(variable, hasChanged);
        }
      }
      return;
    }

    // If we find a nested SceneVariableSet that has a variable with the same name we stop the traversal
    if (sceneObject.state.$variables && sceneObject.state.$variables !== this) {
      const localVar = sceneObject.state.$variables.getByName(variable.state.name);
      // If local variable is viewed as loading when ancestor is loading we propagate a change
      if (localVar?.isAncestorLoading) {
        variable = localVar;
      } else if (localVar) {
        // AdHoc filters merge across hierarchy at query time (section + dashboard + scopes).
        // Continue notifying dependents so parent AdHoc changes still re-run section queries
        // even when the section defines an AdHoc with the same name (e.g. filter0).
        // Only pierce the shadow when datasources match — different-DS AdHocs do not merge,
        // and continuing notify would needlessly re-run section queries on name collision.
        if (
          !(variable instanceof AdHocFiltersVariable) ||
          !(localVar instanceof AdHocFiltersVariable) ||
          sceneGraph.interpolate(variable, variable.state.datasource?.uid) !==
            sceneGraph.interpolate(localVar, localVar.state.datasource?.uid)
        ) {
          return;
        }
      }
    }

    // Only notify active scene objects
    if (sceneObject.isActive && sceneObject.variableDependency) {
      sceneObject.variableDependency.variableUpdateCompleted(variable, hasChanged);
    }

    // With render before activation an inactive parent can have active children, so keep traversing
    if (sceneObject.isActive || SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT) {
      sceneObject.forEachChild((child) => this._traverseSceneAndNotify(child, variable, hasChanged));
    }
  }

  /**
   * Return true if variable is waiting to update or currently updating.
   * It also returns true if a dependency of the variable is loading.
   *
   * For example if C depends on variable B which depends on variable A and A is loading this returns true for variable C and B.
   */
  public isVariableLoadingOrWaitingToUpdate(variable: SceneVariable) {
    // When SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = true then panel and query runners can activate before parents (and variable sets)
    // So in order to block query execution before set has activated we check if the variable needs update/validation and if so return true here
    if (SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT && !this.isActive && this._variableNeedsUpdate(variable)) {
      return true;
    }

    if (variable.state.loading) {
      return true;
    }

    if (variable.isAncestorLoading && variable.isAncestorLoading()) {
      return true;
    }

    if (this._variablesToUpdate.has(variable) || this._updating.has(variable)) {
      return true;
    }

    // Last scenario is to check the variable's own dependencies as well
    return sceneGraph.hasVariableDependencyInLoadingState(variable);
  }
}

export interface VariableUpdateInProgress {
  variable: SceneVariable;
  subscription?: Unsubscribable;
}

/** Includes the variable's own name, since renaming a variable can also create or break a cycle */
function getDependencyKey(variable: SceneVariable) {
  return `${variable.state.name}:${[...(variable.variableDependency?.getNames() ?? [])].sort().join(',')}`;
}

function getCycleErrorMessage(group: SceneVariable[]) {
  const names = group.map((v) => v.state.name);
  return `Circular dependency between ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function writeVariableTraceLog(variable: SceneVariable, message: string, err?: Error) {
  if (err) {
    writeSceneLog('SceneVariableSet', `Variable[${variable.state.name}]: ${message}`, err);
  } else {
    writeSceneLog('SceneVariableSet', `Variable[${variable.state.name}]: ${message}`);
  }
}

class SceneVariableSetVariableDependencyHandler implements SceneVariableDependencyConfigLike {
  public constructor(private _variableUpdatesCompleted: (variable: SceneVariable, hasChanged: boolean) => void) {}

  private _emptySet = new Set<string>();

  public getNames(): Set<string> {
    return this._emptySet;
  }

  public hasDependencyOn(name: string): boolean {
    return false;
  }

  public variableUpdateCompleted(variable: SceneVariable, hasChanged: boolean): void {
    this._variableUpdatesCompleted(variable, hasChanged);
  }
}
