import { lastValueFrom } from 'rxjs';

import { TestScene } from '../TestScene';
import { SceneVariableSet } from '../sets/SceneVariableSet';
import { CustomVariable } from './CustomVariable';

describe('CustomVariable', () => {
  describe('When empty query is provided', () => {
    it('Should default to empty options', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        value: '',
        text: '',
        query: '',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual('');
      expect(variable.state.text).toEqual('');
      expect(variable.state.options).toEqual([]);
    });
  });

  describe('When query is provided', () => {
    it('Should generate correctly the options for only value queries', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        value: '',
        text: '',
        query: 'A,B,C',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual('A');
      expect(variable.state.text).toEqual('A');
      expect(variable.state.options).toEqual([
        { label: 'A', value: 'A' },
        { label: 'B', value: 'B' },
        { label: 'C', value: 'C' },
      ]);
    });

    it('Should generate correctly the options for key:value pairs', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        value: '',
        text: '',
        query: 'label-1 : value-1,label-2 : value-2, label-3 : value-3',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual('value-1');
      expect(variable.state.text).toEqual('label-1');
      expect(variable.state.options).toEqual([
        { label: 'label-1', value: 'value-1' },
        { label: 'label-2', value: 'value-2' },
        { label: 'label-3', value: 'value-3' },
      ]);
    });

    it('Should generate correctly the options for key:value pairs with newline', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        value: '',
        text: '',
        query: `label-1 : value-1,
label-2 : value-2,
label-3 : value-3,`,
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual('value-1');
      expect(variable.state.text).toEqual('label-1');
      expect(variable.state.options).toEqual([
        { label: 'label-1', value: 'value-1' },
        { label: 'label-2', value: 'value-2' },
        { label: 'label-3', value: 'value-3' },
      ]);
    });

    it('Should generate correctly the options for key:value pairs with special characters', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        value: '',
        text: '',
        query: 'label\\,1 :  value\\,1',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual('value,1');
      expect(variable.state.text).toEqual('label,1');
      expect(variable.state.options).toEqual([{ label: 'label,1', value: 'value,1' }]);
    });

    it('Should generate correctly the options for key:value and only values combined', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        value: '',
        text: '',
        query: 'label-1 : value-1, value-2, label\\,3 : value-3,value\\,4',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual('value-1');
      expect(variable.state.text).toEqual('label-1');
      expect(variable.state.options).toEqual([
        { label: 'label-1', value: 'value-1' },
        { label: 'value-2', value: 'value-2' },
        { label: 'label,3', value: 'value-3' },
        { label: 'value,4', value: 'value,4' },
      ]);
    });

    it('Should generate correctly the options for key:value pairs with extra spaces', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        value: '',
        text: '',
        query: 'a,  b,   c, d :    e',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual('a');
      expect(variable.state.text).toEqual('a');
      expect(variable.state.options).toEqual([
        {
          label: 'a',
          value: 'a',
        },
        {
          label: 'b',
          value: 'b',
        },
        {
          label: 'c',
          value: 'c',
        },
        {
          label: 'd',
          value: 'e',
        },
      ]);
    });

    it('Should generate correctly the options for only values as URLs', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        value: '',
        text: '',
        query: 'http://www.google.com/, http://www.amazon.com/',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual('http://www.google.com/');
      expect(variable.state.text).toEqual('http://www.google.com/');
      expect(variable.state.options).toEqual([
        {
          label: 'http://www.google.com/',
          value: 'http://www.google.com/',
        },
        {
          label: 'http://www.amazon.com/',
          value: 'http://www.amazon.com/',
        },
      ]);
    });

    it('Should generate correctly the options for key/values as URLs', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        value: '',
        text: '',
        query: 'google : http://www.google.com/, amazon : http://www.amazon.com/',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual('http://www.google.com/');
      expect(variable.state.text).toEqual('google');
      expect(variable.state.options).toEqual([
        {
          label: 'google',
          value: 'http://www.google.com/',
        },
        {
          label: 'amazon',
          value: 'http://www.amazon.com/',
        },
      ]);
    });
  });

  describe('When value is provided', () => {
    it('Should keep current value if current value is valid', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        query: 'A,B',
        value: 'B',
        text: 'B',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toBe('B');
      expect(variable.state.text).toBe('B');
    });

    it('Should maintain the valid values when multiple selected', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        isMulti: true,
        query: 'A,C',
        value: ['A', 'B', 'C'],
        text: ['A', 'B', 'C'],
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual(['A', 'C']);
      expect(variable.state.text).toEqual(['A', 'C']);
    });

    it('Should pick first option if none of the current values are valid', async () => {
      const variable = new CustomVariable({
        name: 'test',
        options: [],
        isMulti: true,
        query: 'A,C',
        value: ['D', 'E'],
        text: ['E', 'E'],
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toEqual(['A']);
      expect(variable.state.text).toEqual(['A']);
    });
  });

  describe('When query contains other variables', () => {
    it('Should keep skipping validation when a static query resolves to no options', async () => {
      // The counterpart to the test below: with no variable to follow, a value that arrived
      // from the URL is still worth preserving when the query produces nothing.
      const variable = new CustomVariable({
        name: 'static',
        options: [],
        query: '',
        value: 'urlValue',
        text: 'urlValue',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.value).toBe('urlValue');
    });

    it('Should not skip validation when the interpolated query resolves to no options', async () => {
      const A = new CustomVariable({ name: 'A', options: [], query: 'value1', value: '', text: '' });
      const B = new CustomVariable({ name: 'B', options: [], query: '$A', value: '', text: '' });

      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [A, B] }) });
      scene.activate();

      expect(B.state.value).toBe('value1');

      // A clearing leaves B with no options. B derives its value from A, so it should follow
      // rather than keep a value that is no longer produced by its query. The set propagates
      // this synchronously, so no explicit revalidation is needed.
      A.changeValueTo('');

      expect(B.state.value).toBe('');
    });

    it('Should interpolate query', async () => {
      const A = new CustomVariable({
        name: 'A',
        options: [],
        query: 'value1,value2',
        value: '',
        text: '',
      });
      const B = new CustomVariable({
        name: 'B',
        options: [],
        query: '1,2,$A',
        value: '',
        text: '',
      });

      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [A, B] }) });
      scene.activate();

      expect(A.state.value).toBe('value1');
      expect(B.state.options[2].value).toBe('value1');
    });

    it('Should expose the interpolated options when flag is true', () => {
      const A = new CustomVariable({
        name: 'A',
        options: [],
        query: 'value1,value2',
        value: '',
        text: '',
      });
      const B = new CustomVariable({
        name: 'B',
        options: [],
        query: '1,2,$A',
        value: '',
        text: '',
      });

      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [A, B] }) });
      scene.activate();

      expect(B.transformCsvStringToOptions(B.state.query)).toEqual([
        { label: '1', value: '1' },
        { label: '2', value: '2' },
        { label: 'value1', value: 'value1' },
      ]);
    });

    it('Should not expose the interpolated options when flag is false', () => {
      const A = new CustomVariable({
        name: 'A',
        options: [],
        query: 'value1,value2',
        value: '',
        text: '',
      });
      const B = new CustomVariable({
        name: 'B',
        options: [],
        query: '1,2,$A',
        value: '',
        text: '',
      });

      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [A, B] }) });
      scene.activate();

      expect(B.transformCsvStringToOptions(B.state.query, false)).toEqual([
        { label: '1', value: '1' },
        { label: '2', value: '2' },
        { label: '$A', value: '$A' },
      ]);
    });
  });

  describe('JSON values format', () => {
    describe('When empty query is provided', () => {
      it('Should default to empty options', async () => {
        const variable = new CustomVariable({
          name: 'test',
          options: [],
          value: '',
          text: '',
          valuesFormat: 'json',
          query: '',
        });

        await lastValueFrom(variable.validateAndUpdate());

        expect(variable.state.value).toEqual('');
        expect(variable.state.text).toEqual('');
        expect(variable.state.options).toEqual([]);
      });
    });

    it('Should generate correctly the options for an array of objects', async () => {
      const variable = new CustomVariable({
        name: 'test',
        isMulti: false,
        valuesFormat: 'json',
        query: `
[
  { "value": "test", "text": "Test", "location": "US" },
  { "value": "prod", "text": "Prod", "location": "EU" }
]
        `,
        value: 'prod',
        text: 'Prod',
      });

      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.options).toEqual([
        { value: 'test', label: 'Test', properties: { value: 'test', text: 'Test', location: 'US' } },
        { value: 'prod', label: 'Prod', properties: { value: 'prod', text: 'Prod', location: 'EU' } },
      ]);
      expect(variable.getValue()).toEqual('prod');
      expect(variable.getValue('location')).toEqual('EU');
    });

    it('Should error when query is not valid JSON', async () => {
      const variable = new CustomVariable({
        name: 'test',
        valuesFormat: 'json',
        query: `]]]]{ "value": "test", "location": "US" }]`,
      });

      await expect(lastValueFrom(variable.validateAndUpdate())).rejects.toThrow("Unexpected token ']'");
    });

    it('Should put the variable in an error state instead of throwing when activated with a CSV query', () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
      const variable = new CustomVariable({
        name: 'env',
        valuesFormat: 'json',
        query: 'prod : Production, dev : Development',
      });
      const other = new CustomVariable({ name: 'other', query: 'a,b' });
      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [variable, other] }) });

      expect(() => scene.activate()).not.toThrow();

      expect(variable.state.error).toContain('is not valid JSON');
      expect(variable.state.loading).toBe(false);
      expect(other.state.value).toBe('a');
      consoleError.mockRestore();
    });

    it('Should clear the error once the query parses again', async () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
      const variable = new CustomVariable({
        name: 'env',
        valuesFormat: 'json',
        query: 'prod : Production, dev : Development',
      });
      const scene = new TestScene({ $variables: new SceneVariableSet({ variables: [variable] }) });
      scene.activate();
      expect(variable.state.error).toContain('is not valid JSON');

      variable.setState({ query: '[{ "value": "prod", "text": "Production" }]' });
      await lastValueFrom(variable.validateAndUpdate());

      expect(variable.state.error).toBeNull();
      expect(variable.state.value).toBe('prod');
      expect(variable.state.text).toBe('Production');
      consoleError.mockRestore();
    });

    it('Should error when query is not an array', async () => {
      const variable = new CustomVariable({
        name: 'test',
        valuesFormat: 'json',
        query: `{ "value": "test", "location": "US" }`,
      });

      await expect(lastValueFrom(variable.validateAndUpdate())).rejects.toThrow(
        'Query must be a JSON array of objects'
      );
    });

    it('Should error if query is not an array of objects', async () => {
      const variable = new CustomVariable({
        name: 'test',
        valuesFormat: 'json',
        query: `[{ "value": "test", "location": "US" }, 2, { "value": "prod", "location": "EU" }]`,
      });

      await expect(lastValueFrom(variable.validateAndUpdate())).rejects.toThrow(
        'Query must be a JSON array of objects'
      );
    });
  });
});
