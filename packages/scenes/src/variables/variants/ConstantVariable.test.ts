import { lastValueFrom } from 'rxjs';

import { sceneGraph } from '../../core/sceneGraph';
import { TestScene } from '../TestScene';
import { SceneVariableSet } from '../sets/SceneVariableSet';
import { ConstantVariable } from './ConstantVariable';
import { TestVariable } from './TestVariable';

describe('ConstantVariable', () => {
  describe('Can use other variable expressions inside', () => {
    it('Should default to empty options', async () => {
      const varA = new TestVariable({
        name: 'A',
        value: 'AA',
        query: 'A.*',
        delayMs: 0,
      });
      const varB = new ConstantVariable({
        name: 'B',
        value: '$A',
      });
      const varC = new TestVariable({
        name: 'C',
        query: `A.$B.*`,
        delayMs: 0,
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [varA, varB, varC] }),
      });

      scene.activate();

      expect(varB.getValue()).toEqual('AA');
      expect(varC.state.issuedQuery).toBe('A.AA.*');
      expect(varC.getValue()).toEqual('AAA');

      varA.changeValueTo('AB');
      expect(varB.getValue()).toEqual('AB');
      expect(varC.state.issuedQuery).toBe('A.AB.*');
      expect(varC.getValue()).toEqual('ABA');
    });
  });

  describe('When the value references the variable itself', () => {
    beforeEach(() => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('Should set an error and keep the value as written instead of overflowing the stack', () => {
      const varA = new ConstantVariable({
        name: 'A',
        value: 'ACME $A',
      });
      const varB = new TestVariable({
        name: 'B',
        query: 'B.$A.*',
        delayMs: 0,
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [varA, varB] }),
      });

      expect(() => scene.activate()).not.toThrow();

      expect(varA.state.error).toBe('Variable A is referencing itself');
      expect(varA.getValue()).toBe('ACME $A');
      expect(varB.state.issuedQuery).toBe('B.ACME $A.*');
    });

    it('Should clear the error once the value no longer references the variable', () => {
      const varA = new ConstantVariable({
        name: 'A',
        value: '$A',
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [varA] }),
      });

      scene.activate();
      expect(varA.state.error).toBe('Variable A is referencing itself');

      varA.setState({ value: 'ACME' });
      varA.validateAndUpdate().subscribe();

      expect(varA.state.error).toBeUndefined();
      expect(varA.getValue()).toBe('ACME');
    });

    it('Should set an error and update dependents when the value is changed to reference the variable', async () => {
      const varA = new ConstantVariable({
        name: 'A',
        value: 'ACME',
      });
      const varB = new TestVariable({
        name: 'B',
        query: 'B.$A.*',
        delayMs: 0,
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [varA, varB] }),
      });

      scene.activate();
      expect(varB.state.issuedQuery).toBe('B.ACME.*');

      varA.setState({ value: 'ACME $A' });
      await lastValueFrom(varA.validateAndUpdate());

      expect(varA.state.error).toBe('Variable A is referencing itself');
      expect(varB.state.issuedQuery).toBe('B.ACME $A.*');
    });

    it('Should not set an error for an array value, which is returned without interpolation', () => {
      const varA = new ConstantVariable({
        name: 'A',
        value: ['$A', 'x'],
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [varA] }),
      });

      scene.activate();

      expect(varA.state.error).toBeUndefined();
      expect(varA.getValue()).toEqual(['$A', 'x']);
    });
  });

  describe('When two variables reference each other', () => {
    it('Should return the value as written on a nested read instead of overflowing the stack', () => {
      const varA = new ConstantVariable({
        name: 'A',
        value: 'x $B',
      });
      const varB = new ConstantVariable({
        name: 'B',
        value: 'y $A',
      });

      const scene = new TestScene({
        $variables: new SceneVariableSet({ variables: [varA, varB] }),
      });

      scene.activate();

      expect(sceneGraph.interpolate(scene, '$A')).toBe('x y x $B');
      expect(sceneGraph.interpolate(scene, '$B')).toBe('y x y $A');
    });
  });
});
