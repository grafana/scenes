import { Observable, of } from 'rxjs';
import { SceneObjectBase } from '../../core/SceneObjectBase';
import { sceneGraph } from '../../core/sceneGraph';
import { VariableDependencyConfig } from '../VariableDependencyConfig';
import {
  SceneVariable,
  SceneVariableState,
  SceneVariableValueChangedEvent,
  ValidateAndUpdateResult,
  VariableValue,
} from '../types';

export interface ConstantVariableState extends SceneVariableState {
  value: VariableValue;
}

export class ConstantVariable
  extends SceneObjectBase<ConstantVariableState>
  implements SceneVariable<ConstantVariableState>
{
  protected _variableDependency = new VariableDependencyConfig(this, {
    statePaths: ['value'],
  });

  private _prevValue: VariableValue = '';
  private _isInterpolating = false;

  public constructor(initialState: Partial<ConstantVariableState>) {
    super({
      type: 'constant',
      value: '',
      name: '',
      ...initialState,
      skipUrlSync: true,
    });
  }

  /**
   * This function is called on when SceneVariableSet is activated or when a dependency changes.
   */
  public validateAndUpdate(): Observable<ValidateAndUpdateResult> {
    // Reported in state instead of thrown, so callers outside SceneVariableSet (e.g. an edit form) still notify dependents
    const error = this._isReferencingItself() ? `Variable ${this.state.name} is referencing itself` : undefined;

    if (this.state.error !== error) {
      this.setState({ error });
    }

    const newValue = this.getValue();

    if (this._prevValue !== newValue) {
      this._prevValue = newValue;
      this.publishEvent(new SceneVariableValueChangedEvent(this), true);
    }

    return of({});
  }

  public getValue(): VariableValue {
    // Interpolating a value that references this variable, directly or through other variables, would never end, so it is returned as written
    if (typeof this.state.value === 'string' && !this._isReferencingItself() && !this._isInterpolating) {
      this._isInterpolating = true;
      try {
        return sceneGraph.interpolate(this, this.state.value);
      } finally {
        this._isInterpolating = false;
      }
    }

    return this.state.value;
  }

  private _isReferencingItself(): boolean {
    return typeof this.state.value === 'string' && this._variableDependency.hasDependencyOn(this.state.name);
  }
}
