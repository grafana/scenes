import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { VariableRefresh } from '@grafana/data';
import { map, Observable, of, timer } from 'rxjs';

import { SceneFlexItem, SceneFlexLayout } from '../../components/layout/SceneFlexLayout';
import { SceneObjectBase } from '../../core/SceneObjectBase';
import { SceneObjectState, SceneComponentProps } from '../../core/types';
import { TestVariable, TestVariableState } from '../variants/TestVariable';

import { SceneVariableSet } from './SceneVariableSet';
import { VariableDependencyConfig } from '../VariableDependencyConfig';
import { ALL_VARIABLE_TEXT, ALL_VARIABLE_VALUE } from '../constants';
import { sceneGraph } from '../../core/sceneGraph';
import { SceneTimeRange } from '../../core/SceneTimeRange';
import { LocalValueVariable } from '../variants/LocalValueVariable';
import { TestObjectWithVariableDependency, TestScene } from '../TestScene';
import { activateFullSceneTree } from '../../utils/test/activateFullSceneTree';
import { SceneVariable, SceneVariableState, VariableValue, VariableValueOption } from '../types';
import { MultiValueVariable, MultiValueVariableState } from '../variants/MultiValueVariable';
import { ObjectVariable } from '../variants/ObjectVariable';
import { AdHocFiltersVariable } from '../adhoc/AdHocFiltersVariable';

interface SceneTextItemState extends SceneObjectState {
  text: string;
}

class SceneTextItem extends SceneObjectBase<SceneTextItemState> {
  protected _variableDependency = new VariableDependencyConfig(this, { statePaths: ['text'] });
  public renderCount = 0;

  public static Component = ({ model }: SceneComponentProps<SceneTextItem>) => {
    const { text, key } = model.useState();

    model.renderCount += 1;

    return <div data-testid={key}>{sceneGraph.interpolate(model, text)}</div>;
  };
}

describe('SceneVariableList', () => {
  describe('When activated', () => {
    it('Should update variables in dependency order', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A', value: '', text: '', options: [] });
      const C = new TestVariable({ name: 'C', query: 'A.$A.$B.*', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [C, B, A] }),
      });

      scene.activate();

      // Should start variables with no dependencies
      expect(A.state.loading).toBe(true);
      expect(B.state.loading).toBe(undefined);
      expect(C.state.loading).toBe(undefined);

      // When A complete should start B
      A.signalUpdateCompleted();
      expect(A.state.value).toBe('AA');
      expect(A.state.issuedQuery).toBe('A.*');
      expect(A.state.loading).toBe(false);
      expect(B.state.loading).toBe(true);

      // Should wait with C as B is not completed yet
      expect(C.state.loading).toBe(undefined);

      // When B completes should now start C
      B.signalUpdateCompleted();
      expect(B.state.loading).toBe(false);
      expect(C.state.loading).toBe(true);

      // When C completes issue correct interpolated query containing the new values for A and B
      C.signalUpdateCompleted();
      expect(C.state.issuedQuery).toBe('A.AA.AAA.*');
    });

    it('should not start lazy variable', () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] }, true);

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A] }),
      });

      scene.activate();

      expect(A.state.loading).toBe(undefined);
    });
  });

  describe('When variable changes value', () => {
    it('Should start update process', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A.*', value: '', text: '', options: [] });
      const C = new TestVariable({ name: 'C', query: 'A.$A.$B.*', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [C, B, A] }),
      });

      scene.activate();

      A.signalUpdateCompleted();
      B.signalUpdateCompleted();
      C.signalUpdateCompleted();

      // When changing A should start B but not C (yet)
      A.changeValueTo('AB');

      expect(B.state.loading).toBe(true);
      expect(C.state.loading).toBe(false);

      B.signalUpdateCompleted();
      expect(B.state.value).toBe('ABA');
      expect(C.state.loading).toBe(true);
    });

    it('Should start update process of chained dependency', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A.*', value: '', text: '', options: [] });
      // Important here that variable C only depends on B
      const C = new TestVariable({ name: 'C', query: 'value=$B', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [C, B, A] }),
      });

      scene.activate();

      A.signalUpdateCompleted();
      B.signalUpdateCompleted();
      C.signalUpdateCompleted();

      // When changing A should start B but not C (yet)
      A.changeValueTo('AB');

      expect(B.state.loading).toBe(true);
      expect(C.state.loading).toBe(false);

      B.signalUpdateCompleted();
      expect(B.state.value).toBe('ABA');
      expect(C.state.loading).toBe(true);

      C.signalUpdateCompleted();
      expect(C.state.value).toBe('value=ABA');
    });
  });

  describe('When deactivated', () => {
    it('Should cancel running variable queries', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [A] }) });

      const deactivateScene = scene.activate();
      expect(A.isGettingValues).toBe(true);

      deactivateScene();
      expect(A.isGettingValues).toBe(false);
    });

    it('Can re-activate after deactivated', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [A] }) });

      // Active and complete first variable
      const deactivateScene = scene.activate();
      expect(A.isGettingValues).toBe(true);

      // Deactivate
      deactivateScene();
      expect(A.isGettingValues).toBe(false);

      // Reactivate and complete A again
      scene.activate();
      expect(A.isGettingValues).toBe(true);
    });

    describe('When update process completed and variables have changed values', () => {
      it('Should trigger re-renders of dependent scene objects', async () => {
        const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
        const B = new TestVariable({ name: 'B', query: 'A.$A.*', value: '', text: '', options: [] });

        const helloText = new SceneTextItem({ text: 'Hello' });
        const sceneObjectWithVariable = new SceneTextItem({ text: '$A - $B', key: '' });

        const scene = new SceneFlexLayout({
          $variables: new SceneVariableSet({ variables: [B, A] }),
          children: [new SceneFlexItem({ body: helloText }), new SceneFlexItem({ body: sceneObjectWithVariable })],
        });

        render(<scene.Component model={scene} />);

        expect(screen.getByText('Hello')).toBeInTheDocument();

        act(() => {
          A.signalUpdateCompleted();
          B.signalUpdateCompleted();
        });

        expect(screen.getByText('AA - AAA')).toBeInTheDocument();
        expect((helloText as any).renderCount).toBe(1);
        expect((sceneObjectWithVariable as any).renderCount).toBe(2);

        act(() => {
          B.changeValueTo('B');
        });

        expect(screen.getByText('AA - B')).toBeInTheDocument();
        expect((helloText as any).renderCount).toBe(1);
        expect((sceneObjectWithVariable as any).renderCount).toBe(3);
      });
    });

    describe('When update process completed and variables have changed values RENDER_BEFORE_ACTIVATION = true', () => {
      beforeAll(() => (SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = true));
      afterAll(() => (SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = false));

      it('Should trigger re-renders of dependent scene objects', async () => {
        const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
        const B = new TestVariable({ name: 'B', query: 'A.$A.*', value: '', text: '', options: [] });

        const helloText = new SceneTextItem({ text: 'Hello' });
        const sceneObjectWithVariable = new SceneTextItem({ text: '$A - $B', key: '' });

        const scene = new SceneFlexLayout({
          $variables: new SceneVariableSet({ variables: [B, A] }),
          children: [new SceneFlexItem({ body: helloText }), new SceneFlexItem({ body: sceneObjectWithVariable })],
        });

        render(<scene.Component model={scene} />);

        expect(screen.getByText('Hello')).toBeInTheDocument();

        act(() => {
          A.signalUpdateCompleted();
          B.signalUpdateCompleted();
        });

        expect(screen.getByText('AA - AAA')).toBeInTheDocument();
        expect((helloText as any).renderCount).toBe(2);
        expect((sceneObjectWithVariable as any).renderCount).toBe(3);

        act(() => {
          B.changeValueTo('B');
        });

        expect(screen.getByText('AA - B')).toBeInTheDocument();
        expect((helloText as any).renderCount).toBe(2);
        expect((sceneObjectWithVariable as any).renderCount).toBe(4);
      });
    });
  });

  describe('When a variable completes before an ancestor of an active dependent is active (RENDER_BEFORE_ACTIVATION = true)', () => {
    beforeAll(() => (SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = true));
    afterAll(() => (SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = false));

    it('Should notify a dependent below a $behaviors object that activates after $variables', () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [], delayMs: 0 });
      const dependent = new TestObjectWithVariableDependency({ title: '$A' });
      const container = new TestScene({ nested: dependent });

      const scene = new TestScene({
        $timeRange: new SceneTimeRange(),
        $variables: new SceneVariableSet({ variables: [A] }),
        $behaviors: [container],
      });

      // The dependent mounts before its ancestors, the variable then completes synchronously
      // inside $variables.activate(), before the scene activates its $behaviors
      dependent.activate();
      scene.activate();

      expect(container.isActive).toBe(true);
      expect(dependent.state.didSomethingCount).toBe(1);
    });

    it('Should notify a dependent below a container that is not active yet', () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [], delayMs: 0 });
      const dependent = new TestObjectWithVariableDependency({ title: '$A' });
      const container = new TestScene({ nested: dependent });

      const scene = new TestScene({
        $timeRange: new SceneTimeRange(),
        $variables: new SceneVariableSet({ variables: [A] }),
        nested: container,
      });

      dependent.activate();
      scene.activate();

      expect(container.isActive).toBe(false);
      expect(dependent.state.didSomethingCount).toBe(1);
    });

    it('Should not notify inactive dependents', () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [], delayMs: 0 });
      const dependent = new TestObjectWithVariableDependency({ title: '$A' });

      const scene = new TestScene({
        $timeRange: new SceneTimeRange(),
        $variables: new SceneVariableSet({ variables: [A] }),
        nested: new TestScene({ nested: dependent }),
      });

      scene.activate();

      expect(dependent.isActive).toBe(false);
      expect(dependent.state.didSomethingCount).toBe(0);
    });
  });

  describe('When activated with variables update at the same time', () => {
    it('Should not start variables multiple times', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'B.*', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A, B] }),
      });

      scene.activate();

      // Should start variables
      expect(A.state.loading).toBe(true);
      expect(B.state.loading).toBe(true);
      expect(A.getValueOptionsCount).toBe(1);

      // Complete the second one
      B.signalUpdateCompleted();

      // When B complete should not start another instance of A
      expect(A.getValueOptionsCount).toBe(1);
    });
  });

  describe('When re-activated variables should not reload if current values are ok', () => {
    it('Should not update variables again when re-activated when nothing has changed', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A, B] }),
      });

      const deactivateScene = scene.activate();

      A.signalUpdateCompleted();
      B.signalUpdateCompleted();

      expect(A.getValueOptionsCount).toBe(1);

      deactivateScene();
      scene.activate();

      expect(A.state.loading).toBe(false);
      expect(A.getValueOptionsCount).toBe(1);
    });

    it('Should not update variables again when value changed to valid value', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A] }),
      });

      const deactivate = scene.activate();

      A.signalUpdateCompleted();

      deactivate();

      A.changeValueTo('AB');

      scene.activate();

      expect(A.state.loading).toBe(false);
      expect(A.getValueOptionsCount).toBe(1);
    });

    it('Should update dependent variables if value changed while deactivated', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A, B] }),
      });

      const deactivateScene = scene.activate();

      A.signalUpdateCompleted();
      B.signalUpdateCompleted();

      expect(A.getValueOptionsCount).toBe(1);

      deactivateScene();

      A.changeValueTo('AB');

      scene.activate();

      expect(B.state.loading).toBe(true);
      expect(B.getValueOptionsCount).toBe(2);
    });

    it('Should continue update if de-activated during loading', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A, B] }),
      });

      const deactivateScene = scene.activate();

      A.signalUpdateCompleted();

      deactivateScene();

      scene.activate();

      expect(A.state.loading).toBe(false);
      expect(B.state.loading).toBe(true);
    });
  });

  describe('When variables have change when re-activated broadcast changes', () => {
    it('Should notify only active objects of change', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [], delayMs: 1 });
      const nestedObj = new TestObjectWithVariableDependency({ title: '$A', variableValueChanged: 0 });
      const inActiveSceneObject = new TestObjectWithVariableDependency({ title: '$A', variableValueChanged: 0 });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A] }),
        nested: nestedObj,
        hidden: inActiveSceneObject,
      });

      const deactivateScene = scene.activate();
      const deactivateNestedScene = nestedObj.activate();

      A.signalUpdateCompleted();

      // Deactivate scene and nested object
      deactivateScene();
      deactivateNestedScene();

      A.changeValueTo('AB');

      // reactivate
      scene.activate();
      nestedObj.activate();

      // Should not start loading A again, it has options already
      expect(A.state.loading).toBe(false);
      expect(nestedObj.state.variableValueChanged).toBe(1);
      expect(inActiveSceneObject.state.variableValueChanged).toBe(0);
    });

    it('Should notify scene objects if deactivated during chained update', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [], delayMs: 1 });
      const B = new TestVariable({ name: 'B', query: 'A.$A.*', value: '', text: '', options: [], delayMs: 1 });
      const nestedSceneObject = new TestObjectWithVariableDependency({ title: '$A', variableValueChanged: 0 });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A, B] }),
        nested: nestedSceneObject,
      });

      const deactivateScene = scene.activate();
      const deactivateNestedScene = nestedSceneObject.activate();

      A.signalUpdateCompleted();

      deactivateScene();
      deactivateNestedScene();

      scene.activate();
      nestedSceneObject.activate();

      B.signalUpdateCompleted();

      expect(nestedSceneObject.state.variableValueChanged).toBe(1);
    });

    it('Should handle being deactivated right away', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [], delayMs: 1 });
      const B = new TestVariable({ name: 'B', query: 'A.$A.*', value: '', text: '', options: [], delayMs: 1 });
      const sceneObject = new TestObjectWithVariableDependency({ title: '$A', variableValueChanged: 0 });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A, B] }),
        nested: sceneObject,
      });

      const deactivateScene = scene.activate();
      deactivateScene();

      scene.activate();

      A.signalUpdateCompleted();

      expect(B.state.loading).toBe(true);
    });

    it('Should not updateAndValidate again if current value is valid when value is multi value and ALL value', async () => {
      const A = new TestVariable({
        name: 'A',
        query: 'A.*',
        value: ALL_VARIABLE_VALUE,
        text: ALL_VARIABLE_TEXT,
        options: [],
        delayMs: 1,
        isMulti: true,
      });

      const nestedSceneObject = new TestObjectWithVariableDependency({ title: '$A', variableValueChanged: 0 });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A] }),
        nested: nestedSceneObject,
      });

      const deactivateScene = scene.activate();
      nestedSceneObject.activate();

      A.signalUpdateCompleted();

      deactivateScene();
      scene.activate();

      expect(A.state.loading).toBe(false);
      expect(nestedSceneObject.state.variableValueChanged).toBe(1);
    });
  });

  describe('Notify internal variables of changes ', () => {
    class VariableWithDependency extends SceneObjectBase<SceneVariableState> implements SceneVariable {
      public onReferencedVariableValueChangedCalled = 0;
      protected _variableDependency = new VariableDependencyConfig(this, {
        variableNames: ['A'],
        onReferencedVariableValueChanged: (variable) => this.onReferencedVariableValueChangedCalled++,
      });

      public getValue(): VariableValue | null | undefined {
        return 'A';
      }
    }

    it('Should notify internal variables of changes', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [], delayMs: 0 });
      const B = new VariableWithDependency({ name: 'B', type: 'system' });
      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A, B] }),
      });

      scene.activate();

      expect(B.onReferencedVariableValueChangedCalled).toBe(1);

      A.changeValueTo('AB');

      expect(B.onReferencedVariableValueChangedCalled).toBe(2);
    });
  });

  describe('When variables array changes', () => {
    it('Should start update process', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.*', value: '', text: '', options: [] });
      const nestedObj = new TestObjectWithVariableDependency({ title: '$B', variableValueChanged: 0 });
      const set = new SceneVariableSet({ variables: [A] });

      const scene = new TestScene({
        $variables: set,
        nested: nestedObj,
      });

      scene.activate();
      nestedObj.activate();

      A.signalUpdateCompleted();

      // No  variable value changed for B yet as it is not part of scene yet
      expect(nestedObj.state.variableValueChanged).toBe(0);

      // Update state with a new variable
      set.setState({ variables: [A, B] });

      // Should not start loading A again, it has options already
      expect(A.state.loading).toBe(false);
      // Should start B
      expect(B.state.loading).toBe(true);

      B.signalUpdateCompleted();

      // Depenedent scene object notified of change
      expect(nestedObj.state.variableValueChanged).toBe(1);
    });
  });

  describe('Refreshing time range dependant variables', () => {
    it('updates variables in order', () => {
      const A = new TestVariable({
        name: 'A',
        query: 'A.*',
        value: '',
        text: '',
        options: [],
        refresh: VariableRefresh.onTimeRangeChanged,
      });
      const B = new TestVariable({ name: 'B', query: 'A.$A', value: '', text: '', options: [] });
      const C = new TestVariable({
        name: 'C',
        query: 'A.$A.$B.*',
        value: '',
        text: '',
        options: [],
        refresh: VariableRefresh.onTimeRangeChanged,
      });

      const timeRange = new SceneTimeRange({ from: 'now-1h', to: 'now' });
      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [C, B, A] }),
        $timeRange: timeRange,
      });

      scene.activate();
      A.signalUpdateCompleted();
      B.signalUpdateCompleted();
      C.signalUpdateCompleted();

      expect(A.state.loading).toBe(false);
      expect(B.state.loading).toBe(false);
      expect(C.state.loading).toBe(false);

      timeRange.setState({ from: 'now-2h', to: 'now' });

      expect(A.state.loading).toBe(true);
      expect(B.state.loading).toBe(false);
      expect(C.state.loading).toBe(false);

      A.signalUpdateCompleted();
      expect(A.state.loading).toBe(false);
      expect(B.state.loading).toBe(false);
      expect(C.state.loading).toBe(true);

      C.signalUpdateCompleted();
      expect(A.state.loading).toBe(false);
      expect(B.state.loading).toBe(false);
      expect(C.state.loading).toBe(false);
    });
  });

  describe('isVariableLoadingOrWaitingToUpdate', () => {
    it('Should return true when variable is in state loading but not in update queue', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [], delayMs: 0 });

      const set = new SceneVariableSet({ variables: [A] });
      const scene = new TestScene({ $variables: set });

      scene.activate();

      // Should start variables with no dependencies
      expect(A.state.loading).toBe(false);

      A.setState({ loading: true });

      expect(set.isVariableLoadingOrWaitingToUpdate(A)).toBe(true);
    });

    it('Should return true when loading or waiting to update', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A', value: '', text: '', options: [] });

      const set = new SceneVariableSet({ variables: [A, B] });
      const scene = new TestScene({ $variables: set });

      scene.activate();

      // Should start variables with no dependencies
      expect(A.state.loading).toBe(true);
      expect(B.state.loading).toBe(undefined);

      expect(set.isVariableLoadingOrWaitingToUpdate(A)).toBe(true);
      expect(set.isVariableLoadingOrWaitingToUpdate(B)).toBe(true);

      A.signalUpdateCompleted();
      expect(set.isVariableLoadingOrWaitingToUpdate(A)).toBe(false);
      expect(set.isVariableLoadingOrWaitingToUpdate(B)).toBe(true);
    });

    it('Should return true if a dependency is loading', async () => {
      const A = new TestVariable({
        name: 'A',
        query: 'A.*',
        value: '',
        text: '',
        options: [],
        // this refresh option is important for this test
        refresh: VariableRefresh.onTimeRangeChanged,
      });

      const B = new TestVariable({ name: 'B', query: 'A.$A', value: '', text: '', options: [] });
      const set = new SceneVariableSet({ variables: [A, B] });
      const timeRange = new SceneTimeRange();
      const scene = new TestScene({ $variables: set, $timeRange: timeRange });

      scene.activate();

      A.signalUpdateCompleted();
      B.signalUpdateCompleted();

      // Now change time range
      timeRange.onRefresh();

      // Now verify that only A is loading
      expect(A.state.loading).toBe(true);
      expect(B.state.loading).toBe(false);

      // B should still return true here as it's dependency is loading
      expect(set.isVariableLoadingOrWaitingToUpdate(B)).toBe(true);
    });

    it('Should check ancestor set for LocalValueVariable', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const scopedA = new LocalValueVariable({ name: 'A', value: 'AA' });

      const innerSet = new SceneVariableSet({
        variables: [scopedA],
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A] }),
        nested: new TestScene({
          $variables: innerSet,
        }),
      });

      scene.activate();
      scene.state.nested?.activate();

      expect(innerSet.isVariableLoadingOrWaitingToUpdate(scopedA)).toBe(true);

      A.signalUpdateCompleted();

      expect(innerSet.isVariableLoadingOrWaitingToUpdate(scopedA)).toBe(false);
    });

    describe('When RENDER_BEFORE_ACTIVATION = true', () => {
      beforeAll(() => (SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = true));
      afterAll(() => (SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = false));

      it('Should return true if variable needs update / validation', async () => {
        const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
        const set = new SceneVariableSet({ variables: [A] });

        expect(set.isVariableLoadingOrWaitingToUpdate(A)).toBe(true);
      });

      it('Should return false if variable does not need update / validation', async () => {
        const A = new ObjectVariable({ name: 'A', value: { test: 'value' }, type: 'custom' });
        const set = new SceneVariableSet({ variables: [A] });

        expect(set.isVariableLoadingOrWaitingToUpdate(A)).toBe(false);
      });
    });
  });

  describe('When variable throws error', () => {
    const origError = console.error;
    beforeEach(() => (console.error = jest.fn()));
    afterEach(() => (console.error = origError));

    it('Should start update process', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [], throwError: 'Danger!' });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A] }),
      });

      scene.activate();

      expect(A.state.error).toBe('Danger!');
    });

    it('Should complete updating chained variables in case of error in all variables', () => {
      const A = new TestVariable({
        name: 'A',
        query: 'A.*',
        value: '',
        text: '',
        options: [],
        throwError: 'Error in A',
      });
      const B = new TestVariable({
        name: 'B',
        query: 'A.$A.*',
        value: '',
        text: '',
        options: [],
        throwError: 'Error in B',
      });
      const C = new TestVariable({
        name: 'C',
        query: 'value=$B',
        value: '',
        text: '',
        options: [],
        throwError: 'Error in C',
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [C, B, A] }),
      });

      scene.activate();

      expect(A.state.loading).toBe(false);
      expect(A.state.error).toBe('Error in A');
      expect(B.state.loading).toBe(false);
      expect(B.state.error).toBe('Error in B');
      expect(C.state.loading).toBe(false);
      expect(C.state.error).toBe('Error in C');
    });

    it('Should complete updating chained variables in case of error in the first variable', () => {
      const A = new TestVariable({
        name: 'A',
        query: 'A.*',
        value: '',
        text: '',
        options: [],
        throwError: 'Error in A',
      });
      const B = new TestVariable({
        name: 'B',
        query: 'A.$A.*',
        value: '',
        text: '',
        options: [],
      });
      const C = new TestVariable({
        name: 'C',
        query: 'value=$B',
        value: '',
        text: '',
        options: [],
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [C, B, A] }),
      });

      scene.activate();

      expect(A.state.loading).toBe(false);
      expect(A.state.error).toBe('Error in A');

      B.signalUpdateCompleted();
      expect(B.state.loading).toBe(false);
      expect(B.state.value).toBe('');
      expect(B.state.error).toBeUndefined();

      C.signalUpdateCompleted();
      expect(C.state.loading).toBe(false);
      expect(C.state.value).toBe('value=');
      expect(C.state.error).toBeUndefined();
    });
    it('Should complete updating chained variables in case of error in the middle variables', () => {
      const A = new TestVariable({
        name: 'A',
        query: 'A.*',
        value: '',
        text: '',
        options: [],
      });
      const B = new TestVariable({
        name: 'B',
        query: 'A.$A.*',
        value: '',
        text: '',
        options: [],
        throwError: 'Error in B',
      });
      const C = new TestVariable({
        name: 'C',
        query: 'value=$B',
        value: '',
        text: '',
        options: [],
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [C, B, A] }),
      });

      scene.activate();
      A.signalUpdateCompleted();

      expect(A.state.loading).toBe(false);
      expect(A.state.error).toBeUndefined();

      expect(B.state.loading).toBe(false);
      expect(B.state.value).toBe('');
      expect(B.state.error).toBe('Error in B');

      C.signalUpdateCompleted();
      expect(C.state.loading).toBe(false);
      expect(C.state.value).toBe('value=');
      expect(C.state.error).toBeUndefined();
    });
  });

  describe('When nesting SceneVariableSet', () => {
    it('Should update variables in dependency order', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A] }),

        nested: new TestScene({
          $variables: new SceneVariableSet({ variables: [B] }),
        }),
      });

      scene.activate();
      scene.state.nested!.activate();

      // Nested variable on a lower level should wait for it's dependency
      expect(A.state.loading).toBe(true);
      expect(B.state.loading).toBe(undefined);

      // When A on a higher level completes start B on the lower level
      A.signalUpdateCompleted();
      expect(B.state.loading).toBe(true);
    });

    it('Should update lower-level variable when parent changes', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A] }),

        nested: new TestScene({
          $variables: new SceneVariableSet({ variables: [B] }),
        }),
      });

      scene.activate();
      scene.state.nested!.activate();

      A.signalUpdateCompleted();
      B.signalUpdateCompleted();

      expect(B.state.value).toBe('AAA');

      // Now change variable A
      A.changeValueTo('AB');
      expect(B.state.loading).toBe(true);
    });

    it('When local value overrides parent variable changes on top level should propagate', () => {
      const topLevelVar = new TestVariable({
        name: 'test',
        options: [],
        value: 'B',
        optionsToReturn: [{ label: 'B', value: 'B' }],
        delayMs: 0,
      });

      const nestedScene = new TestObjectWithVariableDependency({
        title: '$test',
        $variables: new SceneVariableSet({
          variables: [new LocalValueVariable({ name: 'test', value: 'nestedValue' })],
        }),
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [topLevelVar] }),
        nested: nestedScene,
      });

      activateFullSceneTree(scene);

      nestedScene.doSomethingThatRequiresVariables();
      topLevelVar.changeValueTo('E');

      expect(nestedScene.state.didSomethingCount).toBe(2);
      expect(nestedScene.state.variableValueChanged).toBe(1);
    });

    describe('When RENDER_BEFORE_ACTIVATION = true', () => {
      beforeAll(() => (SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = true));
      afterAll(() => (SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = false));

      it('When local value overrides parent variable changes on top level should propagate', () => {
        const topLevelVar = new TestVariable({
          name: 'test',
          options: [],
          value: 'B',
          optionsToReturn: [{ label: 'B', value: 'B' }],
          delayMs: 0,
        });

        const nestedScene = new TestObjectWithVariableDependency({
          title: '$test',
          $variables: new SceneVariableSet({
            variables: [new LocalValueVariable({ name: 'test', value: 'nestedValue' })],
          }),
        });

        const scene = new TestScene({
          $variables: new SceneVariableSet({ variables: [topLevelVar] }),
          nested: nestedScene,
        });

        nestedScene.activate();
        nestedScene.doSomethingThatRequiresVariables();

        scene.activate();

        expect(nestedScene.state.didSomethingCount).toBe(1);
        expect(nestedScene.state.variableValueChanged).toBe(1);
      });
    });
  });

  describe('When changing a dependency while variable is loading', () => {
    it('Should cancel variable and re-start it', async () => {
      const A = new TestVariable({ name: 'A', query: 'A.*', value: '', text: '', options: [] });
      const B = new TestVariable({ name: 'B', query: 'A.$A.*', value: '', text: '', options: [] });
      const C = new TestVariable({ name: 'C', query: 'A.$A.$B.*', value: '', text: '', options: [] });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [A, B] }),
        nested: new TestScene({
          $variables: new SceneVariableSet({ variables: [C] }),
        }),
      });

      scene.activate();
      scene.state.nested!.activate();

      A.signalUpdateCompleted();
      expect(B.state.loading).toBe(true);

      // Change A while B is loading
      A.changeValueTo('AB');

      B.signalUpdateCompleted();

      // This verifies that B was cancelled and a new query issued with the new value of A
      expect(B.state.value).toBe('ABA');

      // C should be loading
      expect(C.state.loading).toBe(true);

      B.changeValueTo('ABB');
      C.signalUpdateCompleted();

      // Change B while C is loading (They are on different levels but should behave the same as with A & B)
      expect(C.state.value).toBe('ABBA');
    });
  });

  describe('When nested AdHoc shares name with parent AdHoc', () => {
    it('notifies section dependents when parent AdHoc has the same datasource', () => {
      const parentAdHoc = new AdHocFiltersVariable({
        name: 'filter0',
        datasource: { uid: 'prom' },
        filters: [{ key: 'env', operator: '=', value: 'prod', condition: '' }],
      });
      const sectionAdHoc = new AdHocFiltersVariable({
        name: 'filter0',
        datasource: { uid: 'prom' },
        filters: [{ key: 'cluster', operator: '=', value: 'us-east', condition: '' }],
      });
      const nestedObj = new TestObjectWithVariableDependency({
        title: '$filter0',
        variableValueChanged: 0,
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [parentAdHoc] }),
        nested: new TestScene({
          $variables: new SceneVariableSet({ variables: [sectionAdHoc] }),
          nested: nestedObj,
        }),
      });

      scene.activate();
      scene.state.nested!.activate();
      nestedObj.activate();

      act(() => {
        parentAdHoc.setState({
          filters: [{ key: 'env', operator: '=', value: 'staging', condition: '' }],
        });
      });

      expect(nestedObj.state.variableValueChanged).toBe(1);
    });

    it('does not notify section dependents when parent AdHoc has a different datasource', () => {
      const parentAdHoc = new AdHocFiltersVariable({
        name: 'filter0',
        datasource: { uid: 'prom' },
        filters: [{ key: 'env', operator: '=', value: 'prod', condition: '' }],
      });
      const sectionAdHoc = new AdHocFiltersVariable({
        name: 'filter0',
        datasource: { uid: 'loki' },
        filters: [{ key: 'cluster', operator: '=', value: 'us-east', condition: '' }],
      });
      const nestedObj = new TestObjectWithVariableDependency({
        title: '$filter0',
        variableValueChanged: 0,
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [parentAdHoc] }),
        nested: new TestScene({
          $variables: new SceneVariableSet({ variables: [sectionAdHoc] }),
          nested: nestedObj,
        }),
      });

      scene.activate();
      scene.state.nested!.activate();
      nestedObj.activate();

      act(() => {
        parentAdHoc.setState({
          filters: [{ key: 'env', operator: '=', value: 'staging', condition: '' }],
        });
      });

      expect(nestedObj.state.variableValueChanged).toBe(0);
    });
  });

  describe('Update propagation', () => {
    const newVar = (name: string, query: string, extra: Partial<TestVariableState> = {}) =>
      new TestVariable({ name, query, value: '', text: '', options: [], ...extra });

    it('Should query each variable in a chain once per upstream change', () => {
      const varA = newVar('A', 'A.*');
      const varB = newVar('B', 'A.$A.*');
      const varC = newVar('C', 'A.$A.$B.*');

      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [varA, varB, varC] }) });
      scene.activate();

      varA.signalUpdateCompleted();
      varB.signalUpdateCompleted();
      varC.signalUpdateCompleted();

      expect([varA.getValueOptionsCount, varB.getValueOptionsCount, varC.getValueOptionsCount]).toEqual([1, 1, 1]);

      varA.changeValueTo('AB');
      varB.signalUpdateCompleted();
      varC.signalUpdateCompleted();

      expect([varA.getValueOptionsCount, varB.getValueOptionsCount, varC.getValueOptionsCount]).toEqual([1, 2, 2]);
      expect(varC.state.issuedQuery).toBe('A.AB.ABA.*');
    });

    it('Should wait for both branches of a diamond and query the join once', () => {
      const varA = newVar('A', 'A.*');
      const varB = newVar('B', 'A.$A.*');
      const varC = newVar('C', 'A.$A.*');
      const varD = newVar('D', 'A.$A.$B.* $C', { optionsToReturn: [{ label: 'd', value: 'd' }] });

      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [varD, varC, varB, varA] }) });
      scene.activate();

      expect(varA.state.loading).toBe(true);
      varA.signalUpdateCompleted();

      expect(varB.state.loading).toBe(true);
      expect(varC.state.loading).toBe(true);
      expect(varD.state.loading).toBe(undefined);

      varB.signalUpdateCompleted();
      expect(varD.state.loading).toBe(undefined);

      varC.signalUpdateCompleted();
      expect(varD.state.loading).toBe(true);
      varD.signalUpdateCompleted();

      expect(varD.getValueOptionsCount).toBe(1);

      varA.changeValueTo('AB');
      expect(varB.state.loading).toBe(true);
      expect(varC.state.loading).toBe(true);

      varB.signalUpdateCompleted();
      expect(varD.state.loading).toBe(false);

      varC.signalUpdateCompleted();
      expect(varD.state.loading).toBe(true);
      varD.signalUpdateCompleted();

      expect([
        varA.getValueOptionsCount,
        varB.getValueOptionsCount,
        varC.getValueOptionsCount,
        varD.getValueOptionsCount,
      ]).toEqual([1, 2, 2, 2]);
      expect(varD.state.issuedQuery).toBe('A.AB.ABA.* ABA');
    });

    it('Should not re-query downstream variables when a re-queried value is unchanged', () => {
      const varA = newVar('A', 'A.*');
      const varB = newVar('B', 'A.$A', { optionsToReturn: [{ label: 'x', value: 'x' }] });
      const varC = newVar('C', 'A.$B.*');

      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [varA, varB, varC] }) });
      scene.activate();

      varA.signalUpdateCompleted();
      varB.signalUpdateCompleted();
      varC.signalUpdateCompleted();

      varA.changeValueTo('AB');
      expect(varB.state.loading).toBe(true);
      varB.signalUpdateCompleted();

      expect(varB.state.value).toBe('x');
      expect(varB.getValueOptionsCount).toBe(2);
      expect(varC.state.loading).toBe(false);
      expect(varC.getValueOptionsCount).toBe(1);
    });

    it('Should re-query dependents of an All variable only when its options change', () => {
      const varA = newVar('A', 'A.*');
      // updateOptions: false so options are only set by validation, like real variables
      const varB = newVar('B', 'A.$A.*', {
        includeAll: true,
        value: ALL_VARIABLE_VALUE,
        text: ALL_VARIABLE_TEXT,
        updateOptions: false,
      });
      const varC = newVar('C', '$B', { optionsToReturn: [{ label: 'c', value: 'c' }] });

      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [varA, varB, varC] }) });
      scene.activate();

      varA.signalUpdateCompleted();
      varB.signalUpdateCompleted();
      varC.signalUpdateCompleted();
      expect(varC.getValueOptionsCount).toBe(1);

      // New options for varB (children of AB instead of AA)
      varA.changeValueTo('AB');
      varB.signalUpdateCompleted();
      expect(varB.state.value).toBe(ALL_VARIABLE_VALUE);
      expect(varC.state.loading).toBe(true);
      varC.signalUpdateCompleted();
      expect(varC.getValueOptionsCount).toBe(2);

      varB.setState({ optionsToReturn: [{ label: 'b', value: 'b' }] });
      varA.changeValueTo('AC');
      varB.signalUpdateCompleted();
      varC.signalUpdateCompleted();
      expect(varC.getValueOptionsCount).toBe(3);

      varA.changeValueTo('AD');
      varB.signalUpdateCompleted();
      expect(varC.state.loading).toBe(false);
      expect(varC.getValueOptionsCount).toBe(3);
    });

    it('Should restart a variable two levels down when the root changes mid update', () => {
      const varA = newVar('A', 'A.*');
      const varB = newVar('B', 'A.$A.*');
      const varC = newVar('C', '$B');

      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [varA, varB, varC] }) });
      scene.activate();

      varA.signalUpdateCompleted();
      varB.signalUpdateCompleted();
      varC.signalUpdateCompleted();

      varA.changeValueTo('AB');
      varB.signalUpdateCompleted();
      expect(varC.state.loading).toBe(true);

      varA.changeValueTo('AC');
      expect(varB.state.loading).toBe(true);

      varC.signalUpdateCompleted();
      varB.signalUpdateCompleted();
      expect(varB.state.value).toBe('ACA');
      expect(varC.state.loading).toBe(true);
      varC.signalUpdateCompleted();

      expect(varC.state.issuedQuery).toBe('ACA');
      expect(varC.state.loading).toBe(false);
    });

    it('Should restart a nested chain when the parent changes mid update', () => {
      const varA = newVar('A', 'A.*');
      const varB = newVar('B', 'A.$A.*');
      const varC = newVar('C', 'A.$A.$B.*');

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [varA] }),
        nested: new TestScene({ $variables: new SceneVariableSet({ variables: [varB, varC] }) }),
      });
      scene.activate();
      scene.state.nested!.activate();

      varA.signalUpdateCompleted();
      varB.signalUpdateCompleted();
      varC.signalUpdateCompleted();

      varA.changeValueTo('AB');
      varB.signalUpdateCompleted();
      expect(varC.state.loading).toBe(true);

      // Change varA while varC is loading: varC is cancelled and waits for varB again
      varA.changeValueTo('AC');
      expect(varB.state.loading).toBe(true);
      expect(varC.state.loading).toBe(false);

      varB.signalUpdateCompleted();
      expect(varC.state.loading).toBe(true);
      varC.signalUpdateCompleted();

      expect(varC.state.issuedQuery).toBe('A.AC.ACA.*');
    });

    it('Should settle a self-referencing variable with stable options without blocking dependents', () => {
      const job = newVar('job', 'up{job=~"$job"}', {
        delayMs: 0,
        optionsToReturn: [
          { label: 'a', value: 'a' },
          { label: 'b', value: 'b' },
        ],
      });
      const panel = new TestObjectWithVariableDependency({ title: '$job' });
      const set = new SceneVariableSet({ variables: [job] });
      const scene = new TestScene({ $variables: set, nested: panel });

      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      scene.activate();
      panel.activate();

      expect(job.state.value).toBe('a');
      expect(set.isVariableLoadingOrWaitingToUpdate(job)).toBe(false);
      expect(sceneGraph.hasVariableDependencyInLoadingState(panel)).toBe(false);
      expect(job.getValueOptionsCount).toBeLessThanOrEqual(2);
      warn.mockRestore();
    });
  });

  describe('Circular dependencies', () => {
    interface FnVariableState extends MultiValueVariableState {
      query: string;
    }

    /** Computes its options from its interpolated query, so tests can make options depend on other values */
    class FnVariable extends MultiValueVariable<FnVariableState> {
      public calls = 0;
      public isLazy = false;
      protected _variableDependency = new VariableDependencyConfig(this, { statePaths: ['query'] });

      public constructor(
        state: Partial<FnVariableState>,
        private _fn: (query: string) => string[],
        private _delayMs?: number
      ) {
        super({ type: 'custom', name: '', value: '', text: '', options: [], query: '', ...state });
      }

      public getValueOptions(): Observable<VariableValueOption[]> {
        this.calls++;
        if (this.calls > 50) {
          throw new Error(`Variable ${this.state.name} is looping`);
        }

        const options = this._fn(sceneGraph.interpolate(this, this.state.query)).map((v) => ({ label: v, value: v }));
        return this._delayMs ? timer(this._delayMs).pipe(map(() => options)) : of(options);
      }
    }

    const setup = (variables: FnVariable[], title: string) => {
      const panel = new TestObjectWithVariableDependency({ title });
      const set = new SceneVariableSet({ variables });
      const scene = new TestScene({ $variables: set, nested: panel });
      // Panel first, so it is active when the set notifies dependents
      panel.activate();
      scene.activate();
      return { set, panel };
    };

    let errorSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
      errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    });

    it('Should not loop when a self-referencing variable changes its own value', () => {
      const job = new FnVariable({ name: 'job', query: '$job' }, (q) => (q === '1' ? ['2'] : ['1']));
      const { panel } = setup([job], '$job');

      expect(job.calls).toBe(1);
      expect(job.state.error).toBeUndefined();
      expect(sceneGraph.hasVariableDependencyInLoadingState(panel)).toBe(false);

      job.changeValueTo('2');
      expect(job.calls).toBe(2);
    });

    it('Should not loop when a self-referencing All variable gets new options every query', () => {
      let n = 0;
      const pod = new FnVariable(
        { name: 'pod', query: '$pod', includeAll: true, value: ALL_VARIABLE_VALUE, text: ALL_VARIABLE_TEXT },
        () => [`pod-${n++}`]
      );
      setup([pod], '$pod');

      expect(pod.calls).toBe(1);
      expect(pod.state.value).toBe(ALL_VARIABLE_VALUE);
    });

    it('Should not loop when a self-referencing variable queries asynchronously', async () => {
      const job = new FnVariable({ name: 'job', query: '$job' }, (q) => (q === '1' ? ['2'] : ['1']), 5);
      setup([job], '$job');

      await new Promise((r) => setTimeout(r, 100));

      expect(job.calls).toBe(1);
      expect(job.state.loading).toBe(false);
    });

    it('Should show an error and not block dependents when two variables depend on each other', () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const { set, panel } = setup([varA, varB], '$A $B');

      expect(varA.state.error).toBe('Circular dependency between A and B');
      expect(varB.state.error).toBe('Circular dependency between A and B');
      expect([varA.calls, varB.calls]).toEqual([0, 0]);
      expect(set.isVariableLoadingOrWaitingToUpdate(varA)).toBe(false);
      expect(sceneGraph.hasVariableDependencyInLoadingState(panel)).toBe(false);
      expect(panel.state.didSomethingCount).toBeGreaterThan(0);
    });

    it('Should name all variables of a longer cycle', () => {
      const varA = new FnVariable({ name: 'A', query: '$C' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const varC = new FnVariable({ name: 'C', query: '$B' }, () => ['c']);
      setup([varA, varB, varC], '$A');

      expect(varA.state.error).toBe('Circular dependency between A, B and C');
      expect(varB.state.error).toBe('Circular dependency between A, B and C');
      expect(varC.state.error).toBe('Circular dependency between A, B and C');
    });

    it('Should still update a variable that depends on a cycle without being part of it', () => {
      const varC = new FnVariable({ name: 'C', query: '$A' }, () => ['c']);
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const { set } = setup([varC, varA, varB], '$C');

      expect(varC.state.error).toBeUndefined();
      expect(varC.calls).toBe(1);
      expect(varC.state.value).toBe('c');
      expect(set.isVariableLoadingOrWaitingToUpdate(varC)).toBe(false);
    });

    it('Should not flag a diamond as a cycle', () => {
      const varA = new FnVariable({ name: 'A', query: 'a' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const varC = new FnVariable({ name: 'C', query: '$A' }, () => ['c']);
      const varD = new FnVariable({ name: 'D', query: '$B $C' }, () => ['d']);
      setup([varD, varC, varB, varA], '$D');

      expect([varA, varB, varC, varD].map((v) => v.state.error)).toEqual([undefined, undefined, undefined, undefined]);
      expect([varA, varB, varC, varD].map((v) => v.calls)).toEqual([1, 1, 1, 1]);
      expect(varD.state.value).toBe('d');
    });

    it('Should stop a cycle created after load instead of crashing or looping', () => {
      const varA = new FnVariable({ name: 'A', query: 'static' }, (q) => (q.includes('x') ? ['1'] : ['2']));
      const varB = new FnVariable({ name: 'B', query: '$A' }, (q) => (q === '1' ? ['y'] : ['x']));
      const { panel } = setup([varA, varB], '$A $B');

      expect([varA.state.value, varB.state.value]).toEqual(['2', 'x']);

      varA.setState({ query: '$B' });
      expect(() => varA.changeValueTo('1')).not.toThrow();

      expect(varB.state.error).toBe('Circular dependency between A and B');
      expect(varA.calls + varB.calls).toBeLessThan(10);
      expect(sceneGraph.hasVariableDependencyInLoadingState(panel)).toBe(false);
    });

    it('Should give overlapping cycles one consistent error', () => {
      const varA = new FnVariable({ name: 'A', query: '$B $C' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const varC = new FnVariable({ name: 'C', query: '$A' }, () => ['c']);
      setup([varA, varB, varC], '$A');

      expect([varA, varB, varC].map((v) => v.state.error)).toEqual([
        'Circular dependency between A, B and C',
        'Circular dependency between A, B and C',
        'Circular dependency between A, B and C',
      ]);
    });

    it('Should clear the error and update the variables once the cycle is fixed', async () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const { panel } = setup([varA, varB], '$A $B');

      expect(varA.state.error).toBe('Circular dependency between A and B');

      varB.setState({ query: 'static' });
      await Promise.resolve();

      expect(varA.state.error).toBeFalsy();
      expect(varB.state.error).toBeFalsy();
      expect([varA.calls, varB.calls]).toEqual([1, 1]);
      expect([varA.state.value, varB.state.value]).toEqual(['a', 'b']);
      expect(sceneGraph.hasVariableDependencyInLoadingState(panel)).toBe(false);
    });

    it('Should clear the error when the cycle is fixed by removing a variable', () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const { set } = setup([varA, varB], '$A');

      expect(varA.state.error).toBe('Circular dependency between A and B');

      set.setState({ variables: [varA] });

      expect(varA.state.error).toBeFalsy();
      expect(varA.calls).toBe(1);
      expect(varA.state.value).toBe('a');
    });

    it('Should keep watching a cycle after the set is deactivated and activated again', async () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [varA, varB] }) });

      const deactivate = scene.activate();
      expect(varA.state.error).toBe('Circular dependency between A and B');

      deactivate();
      scene.activate();
      expect(varA.state.error).toBe('Circular dependency between A and B');

      varB.setState({ query: 'static' });
      await Promise.resolve();

      expect(varA.state.error).toBeFalsy();
      expect([varA.state.value, varB.state.value]).toEqual(['a', 'b']);
    });

    it('Should update the error when a cycle grows', async () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const varC = new FnVariable({ name: 'C', query: '$A' }, () => ['c']);
      setup([varA, varB, varC], '$A');

      expect(varC.state.error).toBeFalsy();

      varB.setState({ query: '$C' });
      await Promise.resolve();

      expect([varA, varB, varC].map((v) => v.state.error)).toEqual([
        'Circular dependency between A, B and C',
        'Circular dependency between A, B and C',
        'Circular dependency between A, B and C',
      ]);
    });

    it('Should update the error when a cycle shrinks', async () => {
      const varA = new FnVariable({ name: 'A', query: '$B $C' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const varC = new FnVariable({ name: 'C', query: '$A' }, () => ['c']);
      setup([varA, varB, varC], '$A');

      varC.setState({ query: 'static' });
      await Promise.resolve();

      expect(varA.state.error).toBe('Circular dependency between A and B');
      expect(varB.state.error).toBe('Circular dependency between A and B');
      expect(varC.state.error).toBeFalsy();
      expect(varC.state.value).toBe('c');
    });

    it('Should keep watching a cycle created after an earlier deactivation', async () => {
      const varA = new FnVariable({ name: 'A', query: 'a' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [varA, varB] }) });

      let deactivate = scene.activate();
      deactivate();
      deactivate = scene.activate();

      varA.setState({ query: '$B' });
      await Promise.resolve();
      expect(varA.state.error).toBe('Circular dependency between A and B');

      deactivate();
      scene.activate();

      varB.setState({ query: 'static' });
      await Promise.resolve();

      expect(varA.state.error).toBeFalsy();
      expect(varB.state.error).toBeFalsy();
    });

    it('Should clear the error on activation when the cycle was fixed while inactive', () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [varA, varB] }) });

      const deactivate = scene.activate();
      expect(varA.state.error).toBe('Circular dependency between A and B');

      deactivate();
      varB.setState({ query: 'static' });
      scene.activate();

      expect(varA.state.error).toBeFalsy();
      expect(varB.state.error).toBeFalsy();
      expect([varA.state.value, varB.state.value]).toEqual(['a', 'b']);
    });

    it('Should update the error when a variable outside the cycle is edited into it', async () => {
      const varA = new FnVariable({ name: 'A', query: '$B $C' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const varC = new FnVariable({ name: 'C', query: 'static' }, () => ['c']);
      setup([varA, varB, varC], '$A');

      expect(varC.state.error).toBeFalsy();

      varC.setState({ query: '$A' });
      await Promise.resolve();

      expect([varA, varB, varC].map((v) => v.state.error)).toEqual([
        'Circular dependency between A, B and C',
        'Circular dependency between A, B and C',
        'Circular dependency between A, B and C',
      ]);
    });

    it('Should continue the batch when adding a variable stops a variable that is loading', async () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a'], 10);
      const varC = new FnVariable({ name: 'C', query: '$A' }, () => ['c']);
      const { set } = setup([varA, varC], '$C');

      expect(set.isVariableLoadingOrWaitingToUpdate(varA)).toBe(true);
      expect(varC.calls).toBe(0);

      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      set.setState({ variables: [varA, varC, varB] });

      expect(varA.state.error).toBe('Circular dependency between A and B');
      expect(varC.calls).toBe(1);
      expect(set.isVariableLoadingOrWaitingToUpdate(varC)).toBe(false);
    });

    it('Should deliver the cycle error as the latest state to all subscribers', async () => {
      const varA = new FnVariable({ name: 'A', query: 'a' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      setup([varA, varB], '$A');

      let latest = varA.state;
      varA.subscribeToState((state) => (latest = state));

      varA.setState({ query: '$B' });
      await Promise.resolve();

      expect(latest.error).toBe('Circular dependency between A and B');
    });

    it('Should not load a lazy variable when its cycle is fixed', async () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      varA.isLazy = true;
      // Already on its final value, so updating B doesn't trigger A as a changed dependency
      const varB = new FnVariable({ name: 'B', query: '$A', value: 'b', text: 'b' }, () => ['b']);
      setup([varA, varB], '$B');

      expect(varA.state.error).toBe('Circular dependency between A and B');

      varB.setState({ query: 'static' });
      await Promise.resolve();

      expect(varA.state.error).toBeFalsy();
      expect(varA.calls).toBe(0);
      expect(varB.calls).toBe(1);
    });

    it('Should clear the cycle error of a removed variable', () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const { set } = setup([varA, varB], '$A');

      set.setState({ variables: [varA] });

      expect(varB.state.error).toBeFalsy();
    });

    it('Should restore the cycle error when a stopped variable loses it', async () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      setup([varA, varB], '$A');

      // As done by a direct refresh, for example from the variable editor
      varA.setState({ error: null });
      await Promise.resolve();

      expect(varA.state.error).toBe('Circular dependency between A and B');
    });

    it('Should not query a cycle variable removed while the set was inactive', () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const varC = new FnVariable({ name: 'C', query: '$B' }, () => ['c']);
      const set = new SceneVariableSet({ variables: [varA, varB, varC] });
      const scene = new TestScene({ $variables: set });

      const deactivate = scene.activate();
      expect(varB.state.error).toBe('Circular dependency between A and B');
      const callsBefore = [varA.calls, varB.calls, varC.calls];

      deactivate();
      set.setState({ variables: [varA, varC] });
      scene.activate();

      expect(varB.state.error).toBeFalsy();
      expect(varB.calls).toBe(callsBefore[1]);
      expect(varC.calls).toBe(callsBefore[2]);
      expect(varA.state.error).toBeFalsy();
    });

    it('Should detect a cycle created by renaming a variable', async () => {
      const varA = new FnVariable({ name: 'A', query: '$C' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const varX = new FnVariable({ name: 'D', query: '$B' }, () => ['x']);
      setup([varA, varB, varX], '$B');

      expect(varA.state.error).toBeFalsy();

      varX.setState({ name: 'C' });
      await Promise.resolve();

      expect([varA, varB, varX].map((v) => v.state.error)).toEqual([
        'Circular dependency between A, B and C',
        'Circular dependency between A, B and C',
        'Circular dependency between A, B and C',
      ]);
    });

    it('Should clear the error when a variable is renamed out of a cycle', async () => {
      const varA = new FnVariable({ name: 'A', query: '$B' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      setup([varA, varB], '$A');

      expect(varA.state.error).toBe('Circular dependency between A and B');

      varB.setState({ name: 'B2' });
      await Promise.resolve();

      expect(varA.state.error).toBeFalsy();
      expect(varB.state.error).toBeFalsy();
    });

    it('Should not notify dependents or log again when a cycle is detected again', () => {
      const varU = new FnVariable({ name: 'U', query: 'u' }, () => ['u1', 'u2']);
      const varA = new FnVariable({ name: 'A', query: '$B $U' }, () => ['a']);
      const varB = new FnVariable({ name: 'B', query: '$A' }, () => ['b']);
      const { panel } = setup([varU, varA, varB], '$A');

      const notified = panel.state.didSomethingCount;
      const logged = errorSpy.mock.calls.length;
      expect(notified).toBeGreaterThan(0);
      expect(sceneGraph.hasVariableDependencyInLoadingState(panel)).toBe(false);

      varU.changeValueTo('u2');

      expect(varA.state.error).toBe('Circular dependency between A and B');
      expect(panel.state.didSomethingCount).toBe(notified);
      expect(errorSpy.mock.calls.length).toBe(logged);
    });
  });

  describe('Self-referencing variable changed by the user while loading', () => {
    it('Should restart the query with the new value', () => {
      const job = new TestVariable({
        name: 'job',
        query: '$job',
        value: 'a',
        text: 'a',
        options: [],
        optionsToReturn: [
          { label: 'a', value: 'a' },
          { label: 'b', value: 'b' },
        ],
      });
      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [job] }) });
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      scene.activate();
      expect(job.state.loading).toBe(true);

      job.changeValueTo('b');
      job.signalUpdateCompleted();

      expect(job.getValueOptionsCount).toBe(2);
      expect(job.state.issuedQuery).toBe('b');
      expect(job.state.value).toBe('b');
      warn.mockRestore();
    });
  });
});
