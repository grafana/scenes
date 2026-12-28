import React from 'react';
import { act, getAllByRole, render, waitFor, screen, within } from '@testing-library/react';
import { SceneVariable, SceneVariableValueChangedEvent } from '../types';
import { sceneGraph } from '../../core/sceneGraph';
import {
  AdHocFiltersVariable,
  MatchAllFilterKeyValue,
  AdHocFiltersVariableState,
  AdHocFilterWithLabels,
  GROUP_BY_OPERATOR,
  VALUE_KEY_DELIMITER,
  isFilterComplete,
  isGroupByFilter,
} from './AdHocFiltersVariable';
import {
  MAX_RECENT_DRILLDOWNS,
  MAX_STORED_RECENT_DRILLDOWNS,
  getRecentFiltersKey,
} from './AdHocFiltersRecommendations';
import {
  DataSourceSrv,
  TemplateSrv,
  config,
  getTemplateSrv,
  locationService,
  setDataSourceSrv,
  setRunRequest,
  setTemplateSrv,
} from '@grafana/runtime';
import {
  AdHocVariableFilter,
  DataQueryRequest,
  DataSourceApi,
  getDefaultTimeRange,
  LoadingState,
  PanelData,
  Scope,
  ScopeSpecFilter,
} from '@grafana/data';
import { Observable, of } from 'rxjs';
import userEvent from '@testing-library/user-event';
import { EmbeddedScene } from '../../components/EmbeddedScene';
import { SceneFlexLayout, SceneFlexItem } from '../../components/layout/SceneFlexLayout';
import { SceneCanvasText } from '../../components/SceneCanvasText';
import { SceneTimeRange } from '../../core/SceneTimeRange';
import { SceneQueryRunner } from '../../querying/SceneQueryRunner';
import { SceneVariableSet } from '../sets/SceneVariableSet';
import { select } from 'react-select-event';
import { VariableValueSelectors } from '../components/VariableValueSelectors';
import { subscribeToStateUpdates } from '../../../utils/test/utils';
import { TestContextProvider } from '../../../utils/test/TestContextProvider';
import { FiltersRequestEnricher } from '../../core/types';
import { generateFilterUpdatePayload } from './AdHocFiltersCombobox/utils';
import { ScopesVariable } from '../variants/ScopesVariable';
import { TestVariable } from '../variants/TestVariable';
import { activateFullSceneTree } from '../../utils/test/activateFullSceneTree';
import { getVariableControlId } from '../utils';

function setTemplateSrvWithFilters(filters: AdHocVariableFilter[]): AdHocVariableFilter[] {
  setTemplateSrv({
    getAdhocFilters: jest.fn().mockReturnValue(filters),
  } as any);
  return filters;
}

/** CI @grafana/data still requires type/description/category; newer Grafana dropped them. */
function testScope(name: string, filters: ScopeSpecFilter[]): Scope {
  return {
    metadata: { name },
    spec: { title: name, filters },
  } as Scope;
}

const getKeyComboboxElement = () => getAllByRole(screen.getByTestId('AdHocFilter-'), 'combobox')[0];
const getAdHocInputElement = () => screen.getByPlaceholderText('+ label = value');

// 11.1.2 - will use SafeSerializableSceneObject
// 11.1.1 - will NOT use SafeSerializableSceneObject
describe.each(['11.1.2', '11.1.1'])('AdHocFiltersVariable', (v) => {
  beforeEach(() => {
    config.buildInfo.version = v;
  });

  it('renders filters', async () => {
    setup({ layout: 'horizontal' });
    expect(screen.getByText('key1')).toBeInTheDocument();
    expect(screen.getByText('val1')).toBeInTheDocument();
    expect(screen.getByText('key2')).toBeInTheDocument();
    expect(screen.getByText('val2')).toBeInTheDocument();
  });

  it('adds filter', async () => {
    const { filtersVar } = setup({ layout: 'horizontal' });

    // Select key
    await userEvent.click(screen.getByTestId('AdHocFilter-add'));
    const wrapper = screen.getByTestId('AdHocFilter-');

    const selects = getAllByRole(wrapper, 'combobox');

    await waitFor(() => select(selects[0], 'Key 3', { container: document.body }));
    await waitFor(() => select(selects[2], 'val3', { container: document.body }));

    expect(filtersVar.state.filters.length).toBe(3);
  });

  it('removes filter', async () => {
    const { filtersVar } = setup({ layout: 'horizontal' });

    await userEvent.click(screen.getByTestId('AdHocFilter-remove-key1'));

    expect(filtersVar.state.filters.length).toBe(1);
  });

  it('changes filter', async () => {
    const { filtersVar, runRequest } = setup({ layout: 'horizontal' });

    await new Promise((r) => setTimeout(r, 1));

    // should run initial query
    expect(runRequest.mock.calls.length).toBe(1);

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');

    await waitFor(() => select(selects[2], 'val4', { container: document.body }));

    // should run new query when filter changed
    expect(runRequest.mock.calls.length).toBe(2);
    expect(filtersVar.state.filters[0].value).toBe('val4');
  });

  it('clears the value of a filter if the key is changed', async () => {
    const { filtersVar } = setup({ layout: 'horizontal' });

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');

    await waitFor(() => select(selects[0], 'Key 3', { container: document.body }));

    expect(filtersVar.state.filters[0].value).toBe('');
  });

  it('can set a custom value', async () => {
    const { filtersVar, runRequest } = setup({ layout: 'horizontal' });

    await new Promise((r) => setTimeout(r, 1));

    // should run initial query
    expect(runRequest.mock.calls.length).toBe(1);

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');

    await userEvent.type(selects[2], 'myVeryCustomValue{enter}');

    // should run new query when filter changed
    expect(runRequest.mock.calls.length).toBe(2);
    expect(filtersVar.state.filters[0].value).toBe('myVeryCustomValue');
  });

  it('shows key groups and orders according to first occurrence of a group item', async () => {
    const { runRequest } = setup({
      layout: 'horizontal',
      getTagKeysProvider: async () => ({
        replace: true,
        values: [
          {
            text: 'Alice',
            value: 'alice',
            group: 'People',
          },
          {
            text: 'Bar',
            value: 'bar',
          },
          {
            text: 'Cat',
            value: 'cat',
            group: 'Animals',
          },
          {
            text: 'Bob',
            value: 'bob',
            group: 'People',
          },
          {
            text: 'Dog',
            value: 'dog',
            group: 'Animals',
          },
          {
            text: 'Foo',
            value: 'foo',
          },
        ],
      }),
    });

    await new Promise((r) => setTimeout(r, 1));

    // should run initial query
    expect(runRequest.mock.calls.length).toBe(1);

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');

    await userEvent.click(selects[0]);

    // Check the group headers are visible
    expect(screen.getByText('People')).toBeInTheDocument();
    expect(screen.getByText('Animals')).toBeInTheDocument();

    // Check the correct options exist
    const options = screen.getAllByRole('option');
    expect(options.length).toBe(6);
    expect(options[0]).toHaveTextContent('Alice');
    expect(options[1]).toHaveTextContent('Bob');
    expect(options[2]).toHaveTextContent('Bar');
    expect(options[3]).toHaveTextContent('Cat');
    expect(options[4]).toHaveTextContent('Dog');
    expect(options[5]).toHaveTextContent('Foo');
  });

  it('shows value groups and orders according to first occurrence of a group item', async () => {
    const { runRequest } = setup({
      layout: 'horizontal',
      getTagValuesProvider: async () => ({
        replace: true,
        values: [
          {
            text: 'Alice',
            value: 'alice',
            group: 'People',
          },
          {
            text: 'Bar',
            value: 'bar',
          },
          {
            text: 'Cat',
            value: 'cat',
            group: 'Animals',
          },
          {
            text: 'Bob',
            value: 'bob',
            group: 'People',
          },
          {
            text: 'Dog',
            value: 'dog',
            group: 'Animals',
          },
          {
            text: 'Foo',
            value: 'foo',
          },
        ],
      }),
    });

    await new Promise((r) => setTimeout(r, 1));

    // should run initial query
    expect(runRequest.mock.calls.length).toBe(1);

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');

    await userEvent.click(selects[2]);

    // Check the group headers are visible
    expect(screen.getByText('People')).toBeInTheDocument();
    expect(screen.getByText('Animals')).toBeInTheDocument();

    // Check the correct options exist
    const options = screen.getAllByRole('option');
    expect(options.length).toBe(6);
    expect(options[0]).toHaveTextContent('Alice');
    expect(options[1]).toHaveTextContent('Bob');
    expect(options[2]).toHaveTextContent('Bar');
    expect(options[3]).toHaveTextContent('Cat');
    expect(options[4]).toHaveTextContent('Dog');
    expect(options[5]).toHaveTextContent('Foo');
  });

  it('Exact match operators show custom value last', async () => {
    const { filtersVar, runRequest } = setup({
      layout: 'horizontal',
      filters: [
        { key: 'key1', operator: '=', value: 'val1' },
        { key: 'key2', operator: '=', value: 'val2' },
      ],
      getTagKeysProvider: async () => ({
        replace: true,
        values: [
          {
            text: 'Alice',
            value: 'alice',
          },
          {
            text: 'Anise',
            value: 'anise',
          },
        ],
      }),
      getTagValuesProvider: async () => ({
        replace: true,
        values: [
          {
            text: 'Alice',
            value: 'alice',
          },
          {
            text: 'Anise',
            value: 'anise',
          },
        ],
      }),
    });

    await new Promise((r) => setTimeout(r, 1));

    // should run initial query
    expect(runRequest.mock.calls.length).toBe(1);

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');

    // Select the first value starting with "a"
    await userEvent.type(selects[2], 'a{enter}');

    // should run new query when filter changed
    expect(runRequest.mock.calls.length).toBe(2);
    expect(filtersVar.state.filters[0].value).toBe('alice');

    await userEvent.click(selects[2]);
    await userEvent.clear(selects[2]);
    await userEvent.type(selects[2], 'a');
    const customValueOption = screen.getByText('Use custom value: a');
    const options = screen.getAllByRole('option');
    expect(options[0].textContent).toEqual('Alice');
    expect(options[1].textContent).toEqual('Anise');
    expect(options[2].textContent).toEqual('Use custom value: a');

    expect(customValueOption).toBeInTheDocument();

    await userEvent.type(selects[2], '[ArrowDown][ArrowDown]{enter}');

    // should run a new query because the value has changed
    expect(runRequest.mock.calls.length).toBe(3);
    expect(filtersVar.state.filters[0].value).toBe('a');
  });

  it('Regex operators show custom value first', async () => {
    const { filtersVar, runRequest } = setup({
      layout: 'horizontal',
      filters: [
        { key: 'key1', operator: '=~', value: 'val1' },
        { key: 'key2', operator: '=~', value: 'val2' },
      ],
      getTagKeysProvider: async () => ({
        replace: true,
        values: [
          {
            text: 'Alice',
            value: 'alice',
          },
          {
            text: 'Anise',
            value: 'anise',
          },
        ],
      }),
      getTagValuesProvider: async () => ({
        replace: true,
        values: [
          {
            text: 'Alice',
            value: 'alice',
          },
          {
            text: 'Anise',
            value: 'anise',
          },
        ],
      }),
    });

    await new Promise((r) => setTimeout(r, 1));

    // should run initial query
    expect(runRequest.mock.calls.length).toBe(1);

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');

    // Select the first value starting with "a"
    await userEvent.type(selects[2], 'a{enter}');

    // should run new query when filter changed
    expect(runRequest.mock.calls.length).toBe(2);
    expect(filtersVar.state.filters[0].value).toBe('a');

    await userEvent.click(selects[2]);
    await userEvent.clear(selects[2]);
    await userEvent.type(selects[2], 'a');
    const customValueOption = screen.getByText('Use custom value: a');
    const options = screen.getAllByRole('option');
    expect(options[1].textContent).toEqual('Alice');
    expect(options[2].textContent).toEqual('Anise');
    expect(options[0].textContent).toEqual('Use custom value: a');

    expect(customValueOption).toBeInTheDocument();

    await userEvent.type(selects[2], '{enter}');

    // should not run a new query since the value is the same
    expect(runRequest.mock.calls.length).toBe(2);
    expect(filtersVar.state.filters[0].value).toBe('a');
  });

  it('can set the same custom value again', async () => {
    const { filtersVar, runRequest } = setup({ layout: 'horizontal' });

    await new Promise((r) => setTimeout(r, 1));

    // should run initial query
    expect(runRequest.mock.calls.length).toBe(1);

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');

    await userEvent.type(selects[2], 'myVeryCustomValue{enter}');

    // should run new query when filter changed
    expect(runRequest.mock.calls.length).toBe(2);
    expect(filtersVar.state.filters[0].value).toBe('myVeryCustomValue');

    await userEvent.click(selects[2]);
    await userEvent.clear(selects[2]);
    await userEvent.type(selects[2], 'myVeryCustomValue');

    expect(screen.getByText('Use custom value: myVeryCustomValue')).toBeInTheDocument();

    await userEvent.type(selects[2], '{enter}');

    // should not run a new query since the value is the same
    expect(runRequest.mock.calls.length).toBe(2);
    expect(filtersVar.state.filters[0].value).toBe('myVeryCustomValue');
  });

  it('Can set a custom value before the list of values returns', async () => {
    let resolveCallback = (v: string) => {};
    const delayingPromise = new Promise<string>((resolve) => (resolveCallback = resolve));

    const { filtersVar, runRequest } = setup({
      layout: 'horizontal',
      getTagValuesProvider: async () => {
        await delayingPromise;
        return {
          replace: true,
          values: [{ text: 'Value 3', value: 'value3' }],
        };
      },
    });

    await new Promise((r) => setTimeout(r, 1));

    // should run initial query
    expect(runRequest.mock.calls.length).toBe(1);

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');
    await userEvent.type(selects[2], 'myVeryCustomValue');

    // resolve the delaying promise
    act(() => resolveCallback(''));

    await userEvent.type(selects[2], '{enter}');

    // check the value has been set
    expect(runRequest.mock.calls.length).toBe(2);
    expect(filtersVar.state.filters[0].value).toBe('myVeryCustomValue');

    // check the menu hasn't been opened now that the values have resolved
    expect(screen.queryByText('Value 3')).not.toBeInTheDocument();
  });

  describe('By default, Without altering `useQueriesAsFilterForOptions`', () => {
    it('Should not collect and pass respective data source queries to getTagKeys call', async () => {
      const { getTagKeysSpy, timeRange } = setup({ layout: 'horizontal', filters: [] });

      // Select key
      await userEvent.click(screen.getByTestId('AdHocFilter-add'));
      const keyCombobox = getKeyComboboxElement();
      await userEvent.click(keyCombobox);
      expect(getTagKeysSpy).toHaveBeenCalledTimes(1);
      expect(getTagKeysSpy).toHaveBeenCalledWith({
        filters: [],
        queries: undefined,
        timeRange: timeRange.state.value,
      });
    });

    it('Should not collect and pass respective data source queries to getTagValues call', async () => {
      const { getTagValuesSpy, timeRange } = setup({ layout: 'horizontal', filters: [] });

      // Select key
      const key = 'Key 3';
      await userEvent.click(screen.getByTestId('AdHocFilter-add'));
      const selects = getAllByRole(screen.getByTestId('AdHocFilter-'), 'combobox');
      await waitFor(() => select(selects[0], key, { container: document.body }));
      await userEvent.click(selects[2]);

      expect(getTagValuesSpy).toHaveBeenCalledTimes(1);
      expect(getTagValuesSpy).toHaveBeenCalledWith({
        filters: [],
        key: 'key3',
        queries: undefined,
        timeRange: timeRange.state.value,
      });
    });
  });

  describe('When `useQueriesAsFilterForOptions` is set to `true`', () => {
    it('Should collect and pass respective data source queries to getTagKeys call', async () => {
      const { getTagKeysSpy, timeRange } = setup({
        layout: 'horizontal',
        filters: [],
        useQueriesAsFilterForOptions: true,
      });

      // Select key
      await userEvent.click(screen.getByTestId('AdHocFilter-add'));
      const keyCombobox = getKeyComboboxElement();
      await userEvent.click(keyCombobox);
      expect(getTagKeysSpy).toHaveBeenCalledTimes(1);
      expect(getTagKeysSpy).toHaveBeenCalledWith({
        filters: [],
        queries: [
          {
            expr: 'my_metric{}',
            refId: 'A',
          },
        ],
        timeRange: timeRange.state.value,
      });
    });

    it('Should apply the filters request enricher to getTagKeys call', async () => {
      const { getTagKeysSpy, timeRange } = setup(
        { layout: 'horizontal', filters: [], useQueriesAsFilterForOptions: true },
        () => ({
          key: 'overwrittenKey',
        })
      );

      await userEvent.click(screen.getByTestId('AdHocFilter-add'));
      const keyCombobox = getKeyComboboxElement();
      await userEvent.click(keyCombobox);
      expect(getTagKeysSpy).toHaveBeenCalledWith({
        filters: [],
        queries: [
          {
            expr: 'my_metric{}',
            refId: 'A',
          },
        ],
        timeRange: timeRange.state.value,
        key: 'overwrittenKey',
      });
    });

    it('Should collect and pass respective data source queries to getTagValues call', async () => {
      const { getTagValuesSpy, timeRange } = setup({
        layout: 'horizontal',
        filters: [],
        useQueriesAsFilterForOptions: true,
      });

      // Select key
      const key = 'Key 3';
      await userEvent.click(screen.getByTestId('AdHocFilter-add'));
      const selects = getAllByRole(screen.getByTestId('AdHocFilter-'), 'combobox');
      await waitFor(() => select(selects[0], key, { container: document.body }));
      await userEvent.click(selects[2]);

      expect(getTagValuesSpy).toHaveBeenCalledTimes(1);
      expect(getTagValuesSpy).toHaveBeenCalledWith({
        filters: [],
        key: 'key3',
        queries: [
          {
            expr: 'my_metric{}',
            refId: 'A',
          },
        ],
        timeRange: timeRange.state.value,
      });
    });

    it('Should apply the filters request enricher to getTagValues call', async () => {
      const { getTagKeysSpy, timeRange } = setup(
        { layout: 'horizontal', filters: [], useQueriesAsFilterForOptions: true },
        () => ({
          key: 'overwrittenKey',
        })
      );

      const key = 'Key 3';
      await userEvent.click(screen.getByTestId('AdHocFilter-add'));
      const selects = getAllByRole(screen.getByTestId('AdHocFilter-'), 'combobox');
      await waitFor(() => select(selects[0], key, { container: document.body }));
      await userEvent.click(selects[2]);

      expect(getTagKeysSpy).toHaveBeenCalledWith({
        filters: [],
        key: 'overwrittenKey',
        queries: [
          {
            expr: 'my_metric{}',
            refId: 'A',
          },
        ],
        timeRange: timeRange.state.value,
      });
    });
  });

  it('url sync works', async () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'newValue', valueLabels: ['newValue'] });
    });

    expect(locationService.getLocation().search).toBe(
      '?var-filters=key1%7C%3D%7CnewValue&var-filters=key2%7C%3D%7Cval2'
    );

    act(() => {
      locationService.partial({ 'var-filters': ['key1|=|valUrl', 'keyUrl|=~|urlVal'] });
    });

    expect(filtersVar.state.filters[0]).toEqual({
      key: 'key1',
      keyLabel: 'key1',
      operator: '=',
      value: 'valUrl',
      valueLabels: ['valUrl'],
      condition: '',
    });
    expect(filtersVar.state.filters[1]).toEqual({
      key: 'keyUrl',
      keyLabel: 'keyUrl',
      operator: '=~',
      value: 'urlVal',
      valueLabels: ['urlVal'],
      condition: '',
    });
  });

  it('does not render hidden filter in url', () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { hidden: true });
    });

    expect(locationService.getLocation().search).toBe('?var-filters=key2%7C%3D%7Cval2');
  });

  it('overrides state when url has empty key', () => {
    const { filtersVar } = setup();

    act(() => {
      locationService.partial({ 'var-filters': '' });
    });

    expect(filtersVar.state.filters.length).toBe(0);
  });

  it('reflects emtpy state in url', async () => {
    const { filtersVar } = setup({ layout: 'horizontal' });

    await userEvent.click(screen.getByTestId('AdHocFilter-remove-key1'));
    await userEvent.click(screen.getByTestId('AdHocFilter-remove-key2'));

    expect(filtersVar.state.filters.length).toBe(0);
    expect(locationService.getLocation().search).toBe('?var-filters=');
  });

  it('url sync from empty filters array works', async () => {
    const { filtersVar } = setup({ filters: [] });

    act(() => {
      locationService.partial({ 'var-filters': ['key1|=|valUrl', 'keyUrl|=~|urlVal'] });
    });

    expect(filtersVar.state.filters.length).toEqual(2);
  });

  it('url sync with both key and value labels', async () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { key: 'newKey', keyLabel: 'New Key' });
      filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'newValue', valueLabels: ['New Value'] });
    });

    expect(locationService.getLocation().search).toBe(
      '?var-filters=newKey,New%20Key%7C%3D%7CnewValue,New%20Value&var-filters=key2%7C%3D%7Cval2'
    );

    act(() => {
      locationService.partial({
        'var-filters': ['newKey,New Key|=|newValue,New Value', 'newKey2,New Key 2|=~|newValue2,New Value 2'],
      });
    });

    expect(filtersVar.state.filters[0]).toEqual({
      key: 'newKey',
      keyLabel: 'New Key',
      operator: '=',
      value: 'newValue',
      valueLabels: ['New Value'],
      condition: '',
    });
    expect(filtersVar.state.filters[1]).toEqual({
      key: 'newKey2',
      keyLabel: 'New Key 2',
      operator: '=~',
      value: 'newValue2',
      valueLabels: ['New Value 2'],
      condition: '',
    });
  });

  it('url sync with key label and no value label', async () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { key: 'newKey', keyLabel: 'New Key' });
      filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'newValue' });
    });

    expect(locationService.getLocation().search).toBe(
      '?var-filters=newKey,New%20Key%7C%3D%7CnewValue&var-filters=key2%7C%3D%7Cval2'
    );

    act(() => {
      locationService.partial({
        'var-filters': ['newKey,New Key|=|newValue', 'newKey2,New Key 2|=~|newValue2'],
      });
    });

    expect(filtersVar.state.filters[0]).toEqual({
      key: 'newKey',
      keyLabel: 'New Key',
      operator: '=',
      value: 'newValue',
      valueLabels: ['newValue'],
      condition: '',
    });
    expect(filtersVar.state.filters[1]).toEqual({
      key: 'newKey2',
      keyLabel: 'New Key 2',
      operator: '=~',
      value: 'newValue2',
      valueLabels: ['newValue2'],
      condition: '',
    });
  });

  it('url sync with no key label and value label', async () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { key: 'newKey' });
      filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'newValue', valueLabels: ['New Value'] });
    });

    expect(locationService.getLocation().search).toBe(
      '?var-filters=newKey%7C%3D%7CnewValue,New%20Value&var-filters=key2%7C%3D%7Cval2'
    );

    act(() => {
      locationService.partial({
        'var-filters': ['newKey|=|newValue,New Value', 'newKey2|=~|newValue2,New Value 2'],
      });
    });

    expect(filtersVar.state.filters[0]).toEqual({
      key: 'newKey',
      keyLabel: 'newKey',
      operator: '=',
      value: 'newValue',
      valueLabels: ['New Value'],
      condition: '',
    });
    expect(filtersVar.state.filters[1]).toEqual({
      key: 'newKey2',
      keyLabel: 'newKey2',
      operator: '=~',
      value: 'newValue2',
      valueLabels: ['New Value 2'],
      condition: '',
    });
  });

  it('url sync with no key and value labels', async () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { key: 'newKey' });
      filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'newValue' });
    });

    expect(locationService.getLocation().search).toBe(
      '?var-filters=newKey%7C%3D%7CnewValue&var-filters=key2%7C%3D%7Cval2'
    );

    act(() => {
      locationService.partial({
        'var-filters': ['newKey|=|newValue', 'newKey2|=~|newValue2'],
      });
    });

    expect(filtersVar.state.filters[0]).toEqual({
      key: 'newKey',
      keyLabel: 'newKey',
      operator: '=',
      value: 'newValue',
      valueLabels: ['newValue'],
      condition: '',
    });
    expect(filtersVar.state.filters[1]).toEqual({
      key: 'newKey2',
      keyLabel: 'newKey2',
      operator: '=~',
      value: 'newValue2',
      valueLabels: ['newValue2'],
      condition: '',
    });
  });

  it('url sync with both key and value labels with commas', async () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { key: 'new,Key', keyLabel: 'New,Key' });
      filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'new,Value', valueLabels: ['New,Value'] });
    });

    expect(locationService.getLocation().search).toBe(
      '?var-filters=new__gfc__Key,New__gfc__Key%7C%3D%7Cnew__gfc__Value,New__gfc__Value&var-filters=key2%7C%3D%7Cval2'
    );

    act(() => {
      locationService.partial({
        'var-filters': [
          'new__gfc__Key,New__gfc__Key|=|new__gfc__Value,New__gfc__Value',
          'new__gfc__Key__gfc__2,New__gfc__Key__gfc__2|=~|new__gfc__Value__gfc__2,New__gfc__Value__gfc__2',
        ],
      });
    });

    expect(filtersVar.state.filters[0]).toEqual({
      key: 'new,Key',
      keyLabel: 'New,Key',
      operator: '=',
      value: 'new,Value',
      valueLabels: ['New,Value'],
      condition: '',
    });
    expect(filtersVar.state.filters[1]).toEqual({
      key: 'new,Key,2',
      keyLabel: 'New,Key,2',
      operator: '=~',
      value: 'new,Value,2',
      valueLabels: ['New,Value,2'],
      condition: '',
    });
  });

  it('url sync with both key and value labels with hash', async () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { key: 'new#Key', keyLabel: 'New#Key' });
      filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'new#Value', valueLabels: ['New#Value'] });
    });

    expect(locationService.getLocation().search).toBe(
      '?var-filters=new__gfh__Key,New__gfh__Key%7C%3D%7Cnew__gfh__Value,New__gfh__Value&var-filters=key2%7C%3D%7Cval2'
    );

    act(() => {
      locationService.partial({
        'var-filters': [
          'new__gfh__Key,New__gfh__Key|=|new__gfh__Value,New__gfh__Value',
          'new__gfh__Key__gfh__2,New__gfh__Key__gfh__2|=~|new__gfh__Value__gfh__2,New__gfh__Value__gfh__2',
        ],
      });
    });

    expect(filtersVar.state.filters[0]).toEqual({
      key: 'new#Key',
      keyLabel: 'New#Key',
      operator: '=',
      value: 'new#Value',
      valueLabels: ['New#Value'],
      condition: '',
    });
    expect(filtersVar.state.filters[1]).toEqual({
      key: 'new#Key#2',
      keyLabel: 'New#Key#2',
      operator: '=~',
      value: 'new#Value#2',
      valueLabels: ['New#Value#2'],
      condition: '',
    });
  });

  it('url sync with identical key and value labels', async () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { key: 'newKey', keyLabel: 'newKey' });
      filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'newValue', valueLabels: ['newValue'] });
    });

    expect(locationService.getLocation().search).toBe(
      '?var-filters=newKey%7C%3D%7CnewValue&var-filters=key2%7C%3D%7Cval2'
    );

    act(() => {
      locationService.partial({
        'var-filters': ['newKey|=|newValue', 'newKey2,newKey2|=~|newValue2,newValue2'],
      });
    });

    expect(filtersVar.state.filters[0]).toEqual({
      key: 'newKey',
      keyLabel: 'newKey',
      operator: '=',
      value: 'newValue',
      valueLabels: ['newValue'],
      condition: '',
    });
    expect(filtersVar.state.filters[1]).toEqual({
      key: 'newKey2',
      keyLabel: 'newKey2',
      operator: '=~',
      value: 'newValue2',
      valueLabels: ['newValue2'],
      condition: '',
    });
  });

  it('only url sync fully completed filters', async () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { key: 'newKey', keyLabel: 'newKey' });
      filtersVar._updateFilter(filtersVar.state.filters[0], { value: '', valueLabels: [''] });
    });

    expect(locationService.getLocation().search).toBe('?var-filters=key2%7C%3D%7Cval2');
  });

  it('url does not sync injected filters if they are not modified', async () => {
    const { filtersVar } = setup({
      filters: [{ key: 'key1', operator: '=', value: 'val1' }],
      baseFilters: [
        {
          key: 'baseKey1',
          keyLabel: 'baseKey1',
          operator: '=',
          value: 'baseValue1',
          valueLabels: ['baseValue1'],
          origin: 'scope',
        },
        {
          key: 'baseKey2',
          keyLabel: 'baseKey2',
          operator: '!=',
          value: 'baseValue2',
          valueLabels: ['baseValue2'],
          origin: 'scope',
        },
        // no origin, so this does not get synced
        { key: 'baseKey3', keyLabel: 'baseKey3', operator: '!=', value: 'baseValue3', valueLabels: ['baseValue3'] },
      ],
    });

    act(() => {
      filtersVar._updateFilter(filtersVar.state.filters[0], { key: 'newKey', keyLabel: 'newKey' });
    });

    expect(locationService.getLocation().search).toBe('?var-filters=newKey%7C%3D%7Cval1');
  });

  it('syncs single-value origin filter', async () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'baseKey1',
        operator: 'not-equals',
        value: 'baseValue1',
      },
    ]);
    const { filtersVar } = setup(
      {
        filters: [],
      },
      undefined,
      scopesVariable.scopesVar
    );

    scopesVariable.update();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'newValue',
        valueLabels: ['newValue'],
      });
    });

    // injected filters stored in the following format: normal|adhoc|values#filterOrigin#restorable?
    expect(locationService.getLocation().search).toBe('?var-filters=baseKey1%7C%21%3D%7CnewValue%23scope%23restorable');
  });

  it('syncs multi-value origin filter', async () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'baseKey1',
        operator: 'not-one-of',
        value: 'baseValue1',
        values: ['baseValue1', 'baseValue2'],
      },
    ]);

    const { filtersVar } = setup(
      {
        filters: [],
      },
      undefined,
      scopesVariable.scopesVar
    );

    scopesVariable.update();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'newValue1',
        values: ['newValue1', 'newValue2'],
      });
    });

    // origin filters stored in the following format: normal|adhoc|values#filterOrigin#restorable?
    expect(locationService.getLocation().search).toBe(
      '?var-filters=baseKey1%7C%21%3D__gfp__%7CnewValue1%7CnewValue2%23scope%23restorable'
    );
  });

  it('will properly escape injected filter hash delimiter', () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'baseKey1',
        operator: 'equals',
        value: 'baseValue1#',
      },
    ]);

    const { filtersVar } = setup(
      {
        filters: [],
      },
      undefined,
      scopesVariable.scopesVar
    );

    scopesVariable.update();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'newValue1#',
      });
    });

    // origin filters stored in the following format: normal|adhoc|values#filterOrigin#restorable
    expect(locationService.getLocation().search).toBe(
      '?var-filters=baseKey1%7C%3D%7CnewValue1__gfh__%23scope%23restorable'
    );
  });

  it('should maintain modified scopes and reconciliate after scopes update', () => {
    const { filtersVar } = setup();

    // url contains a modified scope injected filter carried from somewhere else
    const urlValues = {
      'var-filters': ['scopesFilterKey1|=|newScopesFilterValue1#scope#restorable'],
    };

    act(() => {
      locationService.partial(urlValues);
    });

    expect(filtersVar.state.originFilters![0]).toEqual({
      key: 'scopesFilterKey1',
      keyLabel: 'scopesFilterKey1',
      operator: '=',
      value: 'newScopesFilterValue1',
      valueLabels: ['newScopesFilterValue1'],
      restorable: true,
      origin: 'scope',
      condition: '',
    });
  });

  it('sets origin filter as match-all', () => {
    const { filtersVar } = setup({
      originFilters: [
        {
          key: 'dbFilterKey',
          operator: '=',
          value: 'dbFilterValue',
          origin: 'dashboard',
        },
      ],
    });

    const urlValues = {
      'var-filters': ['dbFilterKey|=~|.*#dashboard#restorable'],
    };

    act(() => {
      locationService.partial(urlValues);
    });

    expect(filtersVar.state.originFilters![0]).toEqual({
      condition: '',
      key: 'dbFilterKey',
      keyLabel: 'dbFilterKey',
      operator: '=~',
      value: '.*',
      valueLabels: ['.*'],
      restorable: true,
      matchAllFilter: true,
      origin: 'dashboard',
    });
  });

  it('should maintain dashboard originated filter as a normal filter if there is no match', () => {
    // this dashboard has no baseFilters
    const { filtersVar } = setup();

    // but the URL sends a modified dashboard level filter
    const urlValues = {
      'var-filters': ['dbFilterKey|!=|newDbFilterValue#dashboard#restorable'],
    };

    act(() => {
      locationService.partial(urlValues);
    });

    expect(filtersVar.state.filters[0]).toEqual({
      key: 'dbFilterKey',
      keyLabel: 'dbFilterKey',
      operator: '!=',
      value: 'newDbFilterValue',
      valueLabels: ['newDbFilterValue'],
      condition: '',
    });
  });

  it('drops the dismissed-groupBy URL marker instead of surfacing it as a normal filter', () => {
    // this dashboard has no matching groupBy default either
    const { filtersVar } = setup();

    // the previous dashboard serialized "default groupBy was dismissed, but restorable"
    // as this key-less marker (see AdHocFiltersVariableUrlSyncHandler#getUrlState), which
    // survives navigation to this unrelated dashboard via the shared var-filters URL param
    const urlValues = {
      'var-filters': ['|groupBy#dashboard#restorable'],
    };

    act(() => {
      locationService.partial(urlValues);
    });

    expect(filtersVar.state.filters).toEqual([]);
    expect(filtersVar.state.originFilters).toEqual([]);
  });

  it('url updates origin filters properly', async () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'scopeFilterKey1',
        operator: 'equals',
        value: 'scopeFilterValue1',
      },
      {
        key: 'scopeFilterKey2',
        operator: 'equals',
        value: 'scopeFilterValue2',
      },
    ]);

    const { filtersVar } = setup(
      {
        filters: [
          {
            key: 'filterKey',
            operator: '=',
            value: 'filterValue',
          },
        ],
        originFilters: [
          {
            key: 'dbFilterKey',
            operator: '=',
            value: 'dbFilterValue',
            origin: 'dashboard',
          },
        ],
      },
      undefined,
      scopesVariable.scopesVar
    );

    scopesVariable.update();

    const urlValues = {
      'var-filters': [
        'dbFilterKey|!=|newDbFilterValue#dashboard#restorable',
        'filterKey|!=|newFilterValue',
        'scopeFilterKey1|=|newScopeFilterValue#scope#restorable',
      ],
    };

    act(() => {
      locationService.partial(urlValues);
    });

    // normal filters are updated as per URL
    expect(filtersVar.state.filters[0]).toEqual({
      key: 'filterKey',
      keyLabel: 'filterKey',
      operator: '!=',
      value: 'newFilterValue',
      valueLabels: ['newFilterValue'],
      condition: '',
    });

    // so are scope filters from the URL
    expect(filtersVar.state.originFilters![0]).toEqual({
      key: 'scopeFilterKey1',
      keyLabel: 'scopeFilterKey1',
      operator: '=',
      value: 'newScopeFilterValue',
      valueLabels: ['newScopeFilterValue'],
      restorable: true,
      origin: 'scope',
      condition: '',
    });

    expect(filtersVar.state.originFilters![1]).toEqual({
      key: 'scopeFilterKey2',
      operator: '=',
      value: 'scopeFilterValue2',
      values: ['scopeFilterValue2'],
      origin: 'scope',
    });

    // db injected filters are also updated
    expect(filtersVar.state.originFilters![2]).toEqual({
      key: 'dbFilterKey',
      keyLabel: 'dbFilterKey',
      operator: '!=',
      value: 'newDbFilterValue',
      valueLabels: ['newDbFilterValue'],
      restorable: true,
      origin: 'dashboard',
      condition: '',
    });
  });

  it('show dashboard originated filters in the URL only if they have been changed', () => {
    const { filtersVar } = setup({
      filters: [
        {
          key: 'someFilter',
          operator: '=',
          value: 'someValue',
        },
      ],
      originFilters: [
        {
          key: 'dbFilter',
          operator: '=',
          value: 'dbValue',
          origin: 'dashboard',
        },
      ],
    });

    //update the dashboard filter value
    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'newDbValue',
      });
    });

    expect(locationService.getLocation().search).toBe(
      '?var-filters=dbFilter%7C%3D%7CnewDbValue%23dashboard%23restorable&var-filters=someFilter%7C%3D%7CsomeValue'
    );

    // restore it, URL should be cleaned
    act(() => {
      filtersVar.restoreOriginalFilter(filtersVar.state.originFilters![0]);
    });

    expect(locationService.getLocation().search).toBe('?var-filters=someFilter%7C%3D%7CsomeValue');
  });

  it('will default to just showing empty var-filters if no filters or base filters present', () => {
    const { filtersVar } = setup();

    act(() => {
      filtersVar.setState({
        filters: [],
      });
    });

    expect(filtersVar.state.filters).toEqual([]);
    expect(filtersVar.state.baseFilters).toBe(undefined);
    expect(locationService.getLocation().search).toBe('?var-filters=');
  });

  it('will set original values for dashboard/scope injected filters on init', () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'scopeKey',
        operator: 'equals',
        value: 'scopeValue',
      },
    ]);

    const { filtersVar } = setup(
      {
        originFilters: [
          {
            key: 'dbKey1',
            keyLabel: 'dbKey1:label',
            operator: '=',
            value: 'dbValue1',
            valueLabels: ['dbValue1:label'],
            origin: 'dashboard',
          },
          {
            key: 'dbKey2',
            keyLabel: 'dbKey2:label',
            operator: '=',
            value: 'dbValue2',
            valueLabels: ['dbValue2:label'],
            origin: 'dashboard',
          },
        ],
      },
      undefined,
      scopesVariable.scopesVar
    );

    scopesVariable.update();

    expect(filtersVar['_originalValues'].get(`dbKey1${VALUE_KEY_DELIMITER}dashboard`)).toEqual({
      value: ['dbValue1'],
      operator: '=',
      valueLabels: ['dbValue1:label'],
      keyLabel: 'dbKey1:label',
    });
    expect(filtersVar['_originalValues'].get(`dbKey2${VALUE_KEY_DELIMITER}dashboard`)).toEqual({
      value: ['dbValue2'],
      operator: '=',
      valueLabels: ['dbValue2:label'],
      keyLabel: 'dbKey2:label',
    });
    expect(filtersVar['_originalValues'].get(`scopeKey${VALUE_KEY_DELIMITER}scope`)).toEqual({
      value: ['scopeValue'],
      operator: '=',
    });
  });

  it('should reset dashboard level filters if they are edited on unmount', () => {
    const { filtersVar, unmount } = setup({
      originFilters: [
        // this one is not restorable, thus has no edits and should not be restored
        {
          key: 'dbFilter1',
          operator: '=',
          value: 'dbValue1',
          origin: 'dashboard',
        },
        // this is restorable, so should be restored on unmount
        {
          key: 'dbFilter2',
          operator: '!=',
          value: 'dbValue2',
          origin: 'dashboard',
          restorable: true,
        },
        // just a normal baseFilter,
        {
          key: 'baseFilter1',
          operator: '=',
          value: 'baseValue1',
        },
      ],
    });

    expect(filtersVar.state.originFilters!.length).toBe(3);

    const restoreFilterSpyOn = jest.spyOn(filtersVar, 'restoreOriginalFilter');

    unmount();

    expect(filtersVar.state.originFilters!.length).toBe(3);
    expect(filtersVar.state.originFilters![1].restorable).toBe(false);
    expect(restoreFilterSpyOn).toHaveBeenCalledTimes(1);
  });

  it('should restore dashboard filter to its original value', () => {
    const { filtersVar } = setup({
      originFilters: [
        {
          key: 'dbFilter1',
          operator: '=',
          value: 'dbValue1',
          origin: 'dashboard',
        },
      ],
    });

    act(() => {
      // will turn it into a matchall filter, on update it will set restorable true
      filtersVar.updateToMatchAll(filtersVar.state.originFilters![0]);
    });

    expect(filtersVar.state.originFilters![0].key).toBe('dbFilter1');
    expect(filtersVar.state.originFilters![0].value).toBe('.*');
    expect(filtersVar.state.originFilters![0].operator).toBe('=~');
    expect(filtersVar.state.originFilters![0].restorable).toBe(true);

    act(() => {
      filtersVar.restoreOriginalFilter(filtersVar.state.originFilters![0]);
    });

    expect(filtersVar.state.originFilters![0].key).toBe('dbFilter1');
    expect(filtersVar.state.originFilters![0].value).toBe('dbValue1');
    expect(filtersVar.state.originFilters![0].valueLabels).toEqual(['dbValue1']);
    expect(filtersVar.state.originFilters![0].operator).toBe('=');
    expect(filtersVar.state.originFilters![0].restorable).toBe(false);
  });

  it('will save the original value and set filter as restorable if it has an origin', () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'originKey1',
        operator: 'equals',
        value: 'originValue1',
        values: ['originValue1'],
      },
    ]);

    const { filtersVar } = setup(
      {
        filters: [],
      },
      undefined,
      scopesVariable.scopesVar
    );

    scopesVariable.update();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'newValue1',
      });
    });

    expect(filtersVar.state.originFilters![0].value).toBe('newValue1');
    expect(filtersVar.state.originFilters![0].restorable).toEqual(true);
  });

  it('will save the original multi values if it has origin so it can be later restored', () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'originKey1',
        operator: 'one-of',
        value: 'originValue1',
        values: ['originValue1', 'originValue2'],
      },
    ]);

    const { filtersVar } = setup(
      {
        filters: [],
      },
      undefined,
      scopesVariable.scopesVar
    );

    scopesVariable.update();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'newValue1',
        values: ['newValue1'],
      });
    });

    expect(filtersVar.state.originFilters![0].value).toBe('newValue1');
    expect(filtersVar.state.originFilters![0].values).toEqual(['newValue1']);
    const key = `${filtersVar.state.originFilters![0].key}${VALUE_KEY_DELIMITER}${
      filtersVar.state.originFilters![0].origin
    }`;
    expect(filtersVar['_originalValues'].get(key)!.value).toEqual(['originValue1', 'originValue2']);
    expect(filtersVar['_originalValues'].get(key)!.operator).toEqual('=|');
    expect(filtersVar['_originalValues'].get(key)!.valueLabels).toBeUndefined();
    expect(filtersVar['_originalValues'].get(key)!.keyLabel).toBeUndefined();
  });

  it('updated filter with no changes does not become restorable', async () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'originKey1',
        operator: 'equals',
        value: 'originValue1',
        values: ['originValue1'],
      },
    ]);

    const { filtersVar } = setup({}, undefined, scopesVariable.scopesVar);

    scopesVariable.update();

    act(() => {
      // same value, so no change
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'originValue1',
        values: ['originValue1'],
      });
    });

    expect(filtersVar.state.originFilters![0].value).toBe('originValue1');
    expect(filtersVar.state.originFilters![0].values).toEqual(['originValue1']);
    expect(filtersVar.state.originFilters![0].restorable).toEqual(false);
  });

  it('sets filter as non restorable if we set the original value manually', () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'originKey1',
        operator: 'equals',
        value: 'originValue1',
        values: ['originValue1'],
      },
    ]);

    const { filtersVar } = setup({}, undefined, scopesVariable.scopesVar);

    scopesVariable.update();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'newValue1',
        values: ['newValue1'],
      });
    });

    expect(filtersVar.state.originFilters![0].restorable).toEqual(true);
    const key = `${filtersVar.state.originFilters![0].key}${VALUE_KEY_DELIMITER}${
      filtersVar.state.originFilters![0].origin
    }`;
    expect(filtersVar['_originalValues'].get(key)!.value).toEqual(['originValue1']);
    expect(filtersVar['_originalValues'].get(key)!.operator).toEqual('=');

    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'originValue1',
        values: ['originValue1'],
      });
    });

    // like a manual restore, but done from the UI by manually picking the same value
    // as the original
    expect(filtersVar.state.originFilters![0].restorable).toEqual(false);
  });

  it('restores original value if it exists', () => {
    const scopesVariable = newScopesVariableFromScopeFilters([
      {
        key: 'originalKey1',
        operator: 'one-of',
        value: 'originalValue1',
        values: ['originalValue1'],
      },
    ]);

    const { filtersVar } = setup({}, undefined, scopesVariable.scopesVar);

    scopesVariable.update();

    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'newValue1',
        values: ['newValue1'],
      });
    });

    expect(filtersVar.state.originFilters![0].value).toEqual('newValue1');
    expect(filtersVar.state.originFilters![0].values).toEqual(['newValue1']);
    expect(filtersVar.state.originFilters![0].restorable).toBe(true);

    act(() => {
      filtersVar.restoreOriginalFilter(filtersVar.state.originFilters![0]);
    });

    expect(filtersVar.state.originFilters![0].value).toEqual('originalValue1');
    expect(filtersVar.state.originFilters![0].values).toEqual(['originalValue1']);
    expect(filtersVar.state.originFilters![0].restorable).toBe(false);
  });

  it('does not restore original value if it does not exists', () => {
    const { filtersVar } = setup({
      filters: [],
      originFilters: [
        {
          key: 'originalKey1',
          keyLabel: 'originalKey1',
          operator: '=|',
          value: 'originalValue1',
          values: ['originalValue1'],
          origin: 'scope',
        },
      ],
    });

    act(() => {
      filtersVar.restoreOriginalFilter(filtersVar.state.originFilters![0]);
    });

    expect(filtersVar.state.originFilters![0].value).toEqual('originalValue1');
    expect(filtersVar.state.originFilters![0].values).toEqual(['originalValue1']);
    expect(filtersVar.state.originFilters![0].restorable).toBe(undefined);
  });

  it.each([
    [
      [
        {
          key: 'scopeOriginFilter1',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
        {
          key: 'scopeOriginFilter2',
          operator: '=',
          value: 'editedVal',
          values: ['editedVal'],
          origin: 'scope',
          restorable: true,
        },
      ],
      [
        [
          { key: 'scopeOriginFilter1', operator: 'equals', value: 'val' },
          { key: 'scopeOriginFilter2', operator: 'equals', value: 'val' },
        ],
        [{ key: 'scopeOriginFilter3', operator: 'equals', value: 'val' }],
      ],
      [
        {
          key: 'scopeOriginFilter2',
          operator: '=',
          value: 'editedVal',
          values: ['editedVal'],
          origin: 'scope',
          restorable: true,
        },
        {
          key: 'scopeOriginFilter1',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
        {
          key: 'scopeOriginFilter3',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
      ],
    ],
    [
      [],
      [
        [
          { key: 'scopeOriginFilter1', operator: 'equals', value: 'val' },
          { key: 'scopeOriginFilter2', operator: 'equals', value: 'val' },
        ],
        [{ key: 'scopeOriginFilter3', operator: 'equals', value: 'val' }],
      ],
      [
        {
          key: 'scopeOriginFilter1',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
        {
          key: 'scopeOriginFilter2',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
        {
          key: 'scopeOriginFilter3',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
      ],
    ],
    [
      [
        {
          key: 'scopeOriginFilter1',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
      ],
      [[{ key: 'scopeOriginFilter3', operator: 'equals', value: 'val' }]],
      [
        {
          key: 'scopeOriginFilter3',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
      ],
    ],
    [
      [
        {
          key: 'scopeOriginFilter1',
          operator: '=',
          value: 'editedVal',
          values: ['editedVal'],
          origin: 'scope',
          restorable: true,
        },
      ],
      [[{ key: 'scopeOriginFilter1', operator: 'equals', value: 'val' }]],
      [
        {
          key: 'scopeOriginFilter1',
          operator: '=',
          value: 'editedVal',
          values: ['editedVal'],
          origin: 'scope',
          restorable: true,
        },
      ],
    ],
    [
      [
        {
          key: 'scopeOriginFilter1',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
      ],
      [[{ key: 'scopeOriginFilter2', operator: 'equals', value: 'val' }]],
      [
        {
          key: 'scopeOriginFilter2',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
      ],
    ],
    [[], [], []],
  ])(
    'maintains correct filters and scope originated filters on activation',
    (originFilters, scopeFilters, expected) => {
      // we need to preserve either edited scope injected filters or directly filters pulled from scopes
      const scopes: Scope[] = [];

      for (let i = 0; i < scopeFilters.length; i++) {
        scopes.push(testScope(`Scope ${i}`, scopeFilters[i] as ScopeSpecFilter[]));
      }
      const scopesVar = new ScopesVariable({});

      const { filtersVar } = setup(
        {
          filters: [],
          originFilters: originFilters as AdHocFilterWithLabels[],
        },
        undefined,
        scopesVar
      );

      act(() => {
        scopesVar.updateStateFromContext({ value: scopes, loading: false });
      });

      filtersVar.state.originFilters?.forEach((filter, index) => {
        expect(filter).toEqual(expected[index]);
      });
    }
  );

  it('injects already-selected scopes into originFilters on activation', () => {
    const scopes: Scope[] = [testScope('Scope', [{ key: 'cluster', operator: 'equals', value: 'prod' }])];

    const scopesVar = new ScopesVariable({
      scopes,
      loading: false,
    });

    const { filtersVar } = setup({ filters: [], originFilters: [] }, undefined, scopesVar);

    expect(filtersVar.state.originFilters).toEqual([
      expect.objectContaining({
        key: 'cluster',
        operator: '=',
        value: 'prod',
        origin: 'scope',
      }),
    ]);
  });

  it('preserves edited scope originFilters across deactivate/reactivate when parent stays active', () => {
    const scopes: Scope[] = [testScope('Scope', [{ key: 'cluster', operator: 'equals', value: 'prod' }])];

    const scopesVar = new ScopesVariable({
      scopes,
      loading: false,
    });

    const filtersVar = new AdHocFiltersVariable({
      name: 'filters',
      datasource: { uid: 'Prometheus' },
      filters: [],
      originFilters: [],
    });

    const scene = new EmbeddedScene({
      $variables: new SceneVariableSet({ variables: [scopesVar, filtersVar] }),
      body: new SceneFlexLayout({ children: [] }),
    });

    // Activate scene (and variable set) separately from the AdHoc so we can
    // simulate panel-edit: AdHoc unmounts while the set stays active.
    scene.activate();
    scopesVar.activate();
    const deactivateFilters = filtersVar.activate();

    expect(filtersVar.state.originFilters).toEqual([
      expect.objectContaining({ key: 'cluster', value: 'prod', origin: 'scope' }),
    ]);

    act(() => {
      filtersVar._updateFilter(filtersVar.state.originFilters![0], {
        value: 'staging',
        valueLabels: ['staging'],
      });
    });

    expect(filtersVar.state.originFilters![0]).toEqual(
      expect.objectContaining({ key: 'cluster', value: 'staging', origin: 'scope', restorable: true })
    );

    expect(filtersVar.parent?.isActive).toBe(true);
    deactivateFilters();

    expect(filtersVar.isActive).toBe(false);
    expect(filtersVar.parent?.isActive).toBe(true);
    expect(filtersVar.state.originFilters![0].value).toBe('staging');

    act(() => {
      filtersVar.activate();
    });

    expect(filtersVar.state.originFilters![0]).toEqual(
      expect.objectContaining({ key: 'cluster', value: 'staging', origin: 'scope', restorable: true })
    );
  });

  it('does not inject scopes into originFilters for nested (section) AdHoc variables', () => {
    const scopes: Scope[] = [testScope('Scope', [{ key: 'service', operator: 'equals', value: 'workers' }])];

    const scopesVar = new ScopesVariable({
      scopes,
      loading: false,
    });

    const sectionFilters = new AdHocFiltersVariable({
      name: 'filter0',
      datasource: { uid: 'Prometheus' },
      filters: [{ key: 'cluster', operator: '=', value: 'us-east', condition: '' }],
      originFilters: [],
    });

    // Row/section: nested $variables under a child scene object
    const section = new SceneFlexItem({
      body: new SceneCanvasText({ text: 'section' }),
      $variables: new SceneVariableSet({ variables: [sectionFilters] }),
    });

    const scene = new EmbeddedScene({
      $variables: new SceneVariableSet({ variables: [scopesVar] }),
      body: new SceneFlexLayout({ children: [section] }),
    });

    activateFullSceneTree(scene);

    expect(sectionFilters.state.originFilters?.some((f) => f.origin === 'scope')).toBeFalsy();
    expect(sectionFilters.state.filters).toEqual([expect.objectContaining({ key: 'cluster', value: 'us-east' })]);
  });

  it('Removes scope originated filters when scopes themselves are removed', () => {
    const scopes: Scope[] = [testScope('Scope', [{ key: 'scopeOriginFilter', operator: 'equals', value: 'val' }])];

    const scopesVar = new ScopesVariable({ scopes });
    const { filtersVar } = setup(
      {
        originFilters: [
          {
            key: 'scopeOriginFilter',
            operator: '=',
            value: 'val',
            values: ['val'],
            origin: 'scope',
          },
        ],
      },
      undefined,
      scopesVar
    );

    act(() => {
      scopesVar.updateStateFromContext({ value: [], loading: false });
    });

    expect(filtersVar.state.originFilters).toEqual([]);
  });

  it('Returns originFilter values through getValue() if fieldPath is passed', () => {
    const { filtersVar } = setup({
      originFilters: [
        {
          key: 'scopeOriginFilter',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
      ],
    });

    const value = filtersVar.getValue('originFilters');
    expect(value).toEqual(['scopeOriginFilter|=|val#scope']);
  });

  it('Excludes non-applicable origin filters from getValue() when fieldPath is passed', () => {
    const { filtersVar } = setup({
      originFilters: [
        {
          key: 'applicableFilter',
          operator: '=',
          value: 'val',
          values: ['val'],
          origin: 'scope',
        },
        {
          key: 'nonApplicableFilter',
          operator: '=',
          value: 'val2',
          values: ['val2'],
          origin: 'scope',
          nonApplicable: true,
        },
      ],
    });

    const value = filtersVar.getValue('originFilters');
    expect(value).toEqual(['applicableFilter|=|val#scope']);
  });

  it('Returns filters expression through getValue()', () => {
    const { filtersVar } = setup({
      filters: [{ key: 'key1', operator: '=', value: 'val1' }],
    });

    const value = filtersVar.getValue();
    expect(value).toEqual(filtersVar.state.filterExpression);
  });

  describe('getValue per-key resolution', () => {
    function makeVariable(overrides: Partial<AdHocFiltersVariableState>) {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        name: 'filters',
        filters: [],
        ...overrides,
      });
      variable.activate();
      return variable;
    }

    it('resolves a single-value filter to a scalar', () => {
      const variable = makeVariable({ filters: [{ key: 'env', operator: '=', value: 'prod' }] });
      expect(variable.getValue('["env"]')).toBe('prod');
    });

    it('resolves a multi-value (=|) filter to an array of values', () => {
      const variable = makeVariable({
        filters: [{ key: 'env', operator: '=|', value: 'prod', values: ['prod', 'staging'] }],
      });
      expect(variable.getValue('["env"]')).toEqual(['prod', 'staging']);
    });

    it('resolves an All-value filter to All', () => {
      const variable = makeVariable({
        originFilters: [{ key: 'env', operator: '=|', value: '$__all', values: ['$__all'], origin: 'dashboard' }],
      });
      expect(variable.getValue('["env"]')).toBeInstanceOf(MatchAllFilterKeyValue);
      expect((variable.getValue('["env"]') as MatchAllFilterKeyValue).formatter('text')).toBe('All');
      expect(variable.getValue('["env"].operator')).toBe('=|');
    });

    it.each([
      ['text', '${filters["env"]:text}', 'All'],
      ['regex', '${filters["env"]:regex}', ''],
      ['raw', '${filters["env"]:raw}', ''],
      ['the default format', '${filters["env"]}', ''],
    ])('formats a match-all filter for %s', (_, template, expected) => {
      const variable = makeVariable({
        originFilters: [{ key: 'env', operator: '=|', value: '$__all', values: ['$__all'], origin: 'dashboard' }],
      });
      const scene = new EmbeddedScene({
        $variables: new SceneVariableSet({ variables: [variable] }),
        body: new SceneCanvasText({ text: '' }),
      });
      expect(sceneGraph.interpolate(scene, template)).toBe(expected);
    });

    it('renders nothing for a match-all filter through a datasource formatter function', () => {
      const variable = makeVariable({ filters: [{ key: 'env', operator: '=~', value: '.*' }] });
      const scene = new EmbeddedScene({
        $variables: new SceneVariableSet({ variables: [variable] }),
        body: new SceneCanvasText({ text: '' }),
      });
      const formatter = jest.fn((value: unknown) => `formatted(${String(value)})`);

      expect(sceneGraph.interpolate(scene, 'env=~"${filters["env"]}"', undefined, formatter)).toBe('env=~""');
      expect(formatter).not.toHaveBeenCalled();
    });

    it('publishes a value change when a default All filter is removed', () => {
      const variable = makeVariable({
        originFilters: [{ key: 'env', operator: '=|', value: '$__all', values: ['$__all'], origin: 'dashboard' }],
      });
      const onChange = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, onChange);

      variable.setState({ originFilters: [] });

      expect(variable.getValue('["env"]')).toBe('');
      expect(onChange).toHaveBeenCalled();
    });

    it('keeps a real label value named All distinct from match-all in query formats', () => {
      const variable = makeVariable({ filters: [{ key: 'env', operator: '=', value: 'All' }] });
      const scene = new EmbeddedScene({
        $variables: new SceneVariableSet({ variables: [variable] }),
        body: new SceneCanvasText({ text: '' }),
      });

      expect(sceneGraph.interpolate(scene, '${filters["env"]:regex}')).toBe('All');
    });

    it.each([
      [
        'a default All filter',
        { originFilters: [{ key: 'env', operator: '=|', value: '$__all', values: ['$__all'], origin: 'dashboard' }] },
      ],
      ['a regex match-all filter', { filters: [{ key: 'env', operator: '=~', value: '.*' }] }],
    ])('formats %s for queryparam as no parameter, since it restricts nothing', (_, state) => {
      const variable = makeVariable(state as Partial<AdHocFiltersVariableState>);
      const scene = new EmbeddedScene({
        $variables: new SceneVariableSet({ variables: [variable] }),
        body: new SceneCanvasText({ text: '' }),
      });

      expect(sceneGraph.interpolate(scene, 'x=1&${filters["env"]:queryparam}')).toBe('x=1&');
    });

    it('resolves a regex match-all filter to All', () => {
      const variable = makeVariable({ filters: [{ key: 'env', operator: '=~', value: '.*' }] });
      expect((variable.getValue('["env"]') as MatchAllFilterKeyValue).formatter('text')).toBe('All');
    });

    it('returns only concrete values when an All-value filter shares the key', () => {
      const variable = makeVariable({
        originFilters: [{ key: 'env', operator: '=|', value: '$__all', values: ['$__all'], origin: 'dashboard' }],
        filters: [{ key: 'env', operator: '=', value: 'prod' }],
      });
      expect(variable.getValue('["env"]')).toBe('prod');
      expect(variable.getValue('["env"].operator')).toBe('=');
    });

    it('flattens multiple filters sharing a key into one array', () => {
      const variable = makeVariable({
        filters: [
          { key: 'env', operator: '=', value: 'prod' },
          { key: 'env', operator: '=', value: 'staging' },
        ],
      });
      expect(variable.getValue('["env"]')).toEqual(['prod', 'staging']);
    });

    it('resolves a key containing dots, spaces and special chars', () => {
      const variable = makeVariable({ filters: [{ key: 'pod.name region', operator: '=', value: 'api-0' }] });
      expect(variable.getValue('["pod.name region"]')).toBe('api-0');
    });

    it('returns empty string for a missing key', () => {
      const variable = makeVariable({ filters: [{ key: 'env', operator: '=', value: 'prod' }] });
      expect(variable.getValue('["region"]')).toBe('');
    });

    it('resolves the .operator accessor to the operator token', () => {
      const variable = makeVariable({
        filters: [{ key: 'env', operator: '=|', value: 'prod', values: ['prod', 'staging'] }],
      });
      expect(variable.getValue('["env"].operator')).toBe('=|');
    });

    it('returns empty string for an unrecognized accessor', () => {
      const variable = makeVariable({ filters: [{ key: 'env', operator: '=', value: 'prod' }] });
      expect(variable.getValue('["env"].foo')).toBe('');
    });

    it('returns empty string for the .operator accessor on a missing key', () => {
      const variable = makeVariable({ filters: [{ key: 'env', operator: '=', value: 'prod' }] });
      expect(variable.getValue('["region"].operator')).toBe('');
    });

    it('excludes groupBy filters from value resolution', () => {
      const variable = makeVariable({
        filters: [],
        originFilters: [{ key: 'env', operator: GROUP_BY_OPERATOR, value: '', origin: 'scope' }],
      });
      expect(variable.getValue('["env"]')).toBe('');
    });

    it('resolves an origin/scope-injected filter by key', () => {
      const variable = makeVariable({
        filters: [],
        originFilters: [{ key: 'env', operator: '=', value: 'prod', origin: 'scope' }],
      });
      expect(variable.getValue('["env"]')).toBe('prod');
    });

    it('falls through to the whole expression for a dot-form field path', () => {
      const variable = makeVariable({ filters: [{ key: 'env', operator: '=', value: 'prod' }] });
      // Dot form is not a per-key accessor; getValue returns the whole filter expression.
      expect(variable.getValue('env')).toBe(variable.state.filterExpression);
    });
  });

  it('Can override and replace getTagKeys and getTagValues', async () => {
    const { filtersVar } = setup({
      getTagKeysProvider: () => {
        return Promise.resolve({ replace: true, values: [{ text: 'hello', value: '1' }] });
      },
      getTagValuesProvider: () => {
        return Promise.resolve({ replace: true, values: [{ text: 'v', value: '2' }] });
      },
    });

    const keys = await filtersVar._getKeys(null);
    expect(keys).toEqual([{ label: 'hello', value: '1' }]);

    const values = await filtersVar._getValuesFor(filtersVar.state.filters[0]);
    expect(values).toEqual([{ label: 'v', value: '2' }]);
  });

  it('Can define custom meta in getTagKeysProvider which will be passed to getTagValuesProvider', async () => {
    type FilterMeta = Record<string, string>;

    const { filtersVar } = setup({
      getTagKeysProvider: () => {
        // getTagKeysProvider API call returns metadata needed in the value
        return Promise.resolve({
          replace: true,
          values: [{ text: 'keyLabel', value: 'keyValue', meta: { parser: 'parserValue' } }],
        });
      },
      getTagValuesProvider: (variable, filter: AdHocFilterWithLabels<FilterMeta>) => {
        // getTagValuesProvider can receive this metadata, and add it to the value
        expect(filter.meta).toEqual({ parser: 'parserValue' });
        return Promise.resolve({
          replace: true,
          values: [{ text: 'valueLabel', value: JSON.stringify({ value: 'v', parser: filter.meta?.parser }) }],
        });
      },
    });

    const keys = await filtersVar._getKeys(null);
    expect(keys).toEqual([{ label: 'keyLabel', value: 'keyValue', meta: { parser: 'parserValue' } }]);

    // Simulate the update of the filter key after the user selects a particular key
    act(() =>
      filtersVar._updateFilter(
        filtersVar.state.filters[0],
        generateFilterUpdatePayload({
          filterInputType: 'key',
          item: keys[0],
          filter: filtersVar.state.filters[0],
          setFilterMultiValues: jest.fn(),
        })
      )
    );

    // Get the values for the ad-hoc variable
    const values = await filtersVar._getValuesFor(filtersVar.state.filters[0]);

    // Our value should contain the metadata from the getTagKeysProvider call made earlier
    expect(values).toEqual([{ label: 'valueLabel', value: JSON.stringify({ value: 'v', parser: 'parserValue' }) }]);

    // Simulate the update of the filter value after the user selects a particular value
    act(() =>
      filtersVar._updateFilter(
        filtersVar.state.filters[0],
        generateFilterUpdatePayload({
          filterInputType: 'value',
          item: values[0],
          filter: filtersVar.state.filters[0],
          setFilterMultiValues: jest.fn(),
        })
      )
    );

    // Assert that the saved filter contains the expected meta and value
    expect(filtersVar.state.filters[0]).toEqual({
      operator: '=',
      keyLabel: 'keyLabel',
      key: 'keyValue',
      meta: { parser: 'parserValue' },
      value: JSON.stringify({ value: 'v', parser: 'parserValue' }),
      valueLabels: ['valueLabel'],
    });
  });

  it('Can define custom meta in getTagValuesProvider which will have precedence over any meta passed from getTagKeysProvider', async () => {
    type FilterMeta = Record<string, string>;

    const { filtersVar } = setup({
      getTagKeysProvider: () => {
        // getTagKeysProvider API call returns metadata needed in the value
        return Promise.resolve({
          replace: true,
          values: [{ text: 'keyLabel', value: 'keyValue', meta: { parser: 'parserValue' } }],
        });
      },
      getTagValuesProvider: (variable, filter: AdHocFilterWithLabels<FilterMeta>) => {
        // getTagValuesProvider can receive this metadata, add it to the value and define its own metadata
        expect(filter.meta).toEqual({ parser: 'parserValue' });
        return Promise.resolve({
          replace: true,
          values: [
            {
              text: 'valueLabel',
              value: JSON.stringify({ value: 'v', parser: filter.meta?.parser }),
              meta: { valueType: 'string' },
            },
          ],
        });
      },
    });

    const keys = await filtersVar._getKeys(null);
    expect(keys).toEqual([{ label: 'keyLabel', value: 'keyValue', meta: { parser: 'parserValue' } }]);

    // Simulate the update of the filter key after the user selects a particular key
    act(() =>
      filtersVar._updateFilter(
        filtersVar.state.filters[0],
        generateFilterUpdatePayload({
          filterInputType: 'key',
          item: keys[0],
          filter: filtersVar.state.filters[0],
          setFilterMultiValues: jest.fn(),
        })
      )
    );

    // Get the values for the ad-hoc variable
    const values = await filtersVar._getValuesFor(filtersVar.state.filters[0]);

    // The value keeps its own meta from getTagValuesProvider, ignoring the key meta
    expect(values).toEqual([
      {
        label: 'valueLabel',
        value: JSON.stringify({ value: 'v', parser: 'parserValue' }),
        meta: { valueType: 'string' },
      },
    ]);

    // Simulate the update of the filter value after the user selects a particular value
    act(() =>
      filtersVar._updateFilter(
        filtersVar.state.filters[0],
        generateFilterUpdatePayload({
          filterInputType: 'value',
          item: values[0],
          filter: filtersVar.state.filters[0],
          setFilterMultiValues: jest.fn(),
        })
      )
    );

    // Assert that the saved filter contains the expected meta and value
    expect(filtersVar.state.filters[0]).toEqual({
      operator: '=',
      keyLabel: 'keyLabel',
      key: 'keyValue',
      meta: { valueType: 'string' },
      value: JSON.stringify({ value: 'v', parser: 'parserValue' }),
      valueLabels: ['valueLabel'],
    });
  });

  it('Can encode a custom value', async () => {
    const { filtersVar, runRequest } = setup({
      layout: 'horizontal',
      allowCustomValue: true,
      filters: [
        {
          key: 'key1',
          value: 'value',
          valueLabels: ['valueLabels'],
          operator: '=~',
          meta: 'metaVal',
        },
      ],
      onAddCustomValue: (item, filter) => {
        const customValue = JSON.stringify({
          meta: filter.meta,
          value: item.value,
        });
        return {
          value: customValue,
          valueLabels: [item.label ?? item.value ?? ''],
        };
      },
    });

    await new Promise((r) => setTimeout(r, 1));

    // should run initial query
    expect(runRequest.mock.calls.length).toBe(1);

    const wrapper = screen.getByTestId('AdHocFilter-key1');
    const selects = getAllByRole(wrapper, 'combobox');

    await userEvent.type(selects[2], 'myVeryCustomValue{enter}');

    // should run new query when filter changed
    expect(runRequest.mock.calls.length).toBe(2);
    expect(filtersVar.state.filters[0].value).toBe(JSON.stringify({ meta: 'metaVal', value: 'myVeryCustomValue' }));
    expect(screen.getByText('myVeryCustomValue')).toBeVisible();
    expect(screen.queryByText('metaVal')).not.toBeInTheDocument();
  });

  it('Can override and add keys and values', async () => {
    const { filtersVar } = setup({
      getTagKeysProvider: () => {
        return Promise.resolve({ values: [{ text: 'hello', value: '1' }] });
      },
      getTagValuesProvider: () => {
        return Promise.resolve({ values: [{ text: 'v', value: '2' }] });
      },
    });

    const keys = await filtersVar._getKeys(null);
    expect(keys).toEqual([
      { label: 'Key 3', value: 'key3' },
      { label: 'hello', value: '1' },
    ]);

    const values = await filtersVar._getValuesFor(filtersVar.state.filters[0]);
    expect(values).toEqual([
      { label: 'val3', value: 'val3' },
      { label: 'val4', value: 'val4' },
      { label: 'v', value: '2' },
    ]);
  });

  it('Can override with default keys', async () => {
    const { filtersVar } = setup({
      defaultKeys: [
        {
          text: 'some',
          value: '1',
        },
        {
          text: 'static',
          value: '2',
        },
        {
          text: 'keys',
          value: '3',
        },
      ],
    });

    const keys = await filtersVar._getKeys(null);
    expect(keys).toEqual([
      { label: 'some', value: '1' },
      { label: 'static', value: '2' },
      { label: 'keys', value: '3' },
    ]);
  });

  it('Selecting a key correctly shows the label', async () => {
    const { filtersVar } = setup({
      layout: 'horizontal',
      defaultKeys: [
        {
          text: 'some',
          value: '1',
        },
        {
          text: 'static',
          value: '2',
        },
        {
          text: 'keys',
          value: '3',
        },
      ],
    });
    const selects = screen.getAllByRole('combobox');
    await waitFor(() => select(selects[0], 'some', { container: document.body }));

    expect(screen.getByText('some')).toBeInTheDocument();
    expect(filtersVar.state.filters[0].key).toBe('1');
  });

  it('Selecting a default key correctly shows the label', async () => {
    const { filtersVar } = setup({
      layout: 'horizontal',
      defaultKeys: [
        {
          text: 'some',
          value: '1',
        },
        {
          text: 'static',
          value: '2',
        },
        {
          text: 'keys',
          value: '3',
        },
      ],
    });
    const selects = screen.getAllByRole('combobox');
    await waitFor(() => select(selects[0], 'some', { container: document.body }));

    expect(screen.getByText('some')).toBeInTheDocument();
    expect(filtersVar.state.filters[0].key).toBe('1');
  });

  it('Can filter by regex', async () => {
    const { filtersVar } = setup({
      tagKeyRegexFilter: new RegExp('x.*'),
    });

    const keys = await filtersVar._getKeys(null);
    expect(keys).toEqual([]);
  });

  it('Should exclude match-all filters from getTagKeys call', async () => {
    const { filtersVar, getTagKeysSpy, timeRange } = setup({
      filters: setTemplateSrvWithFilters([
        { key: 'key1', operator: '=~', value: '.*' },
        { key: 'key2', operator: '=', value: 'val2' },
      ]),
    });

    await filtersVar._getKeys(null);

    expect(getTagKeysSpy).toHaveBeenCalledTimes(1);
    expect(getTagKeysSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [expect.objectContaining({ key: 'key2', operator: '=', value: 'val2' })],
        timeRange: timeRange.state.value,
      })
    );
  });

  it('Should exclude match-all origin filters from getTagKeys call', async () => {
    const { filtersVar, getTagKeysSpy, timeRange } = setup({
      filters: setTemplateSrvWithFilters([]),
      originFilters: [{ key: 'origin1', operator: '=~', value: '.*', origin: 'dashboard' }],
    });

    await filtersVar._getKeys(null);

    expect(getTagKeysSpy).toHaveBeenCalledTimes(1);
    expect(getTagKeysSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [],
        timeRange: timeRange.state.value,
      })
    );
  });

  describe('Defers data source calls until in-scope template variables finish loading', () => {
    function setupWithSlowVariable() {
      setTemplateSrvWithFilters([]);
      const getTagKeysSpy = jest.fn().mockReturnValue([{ text: 'k1', value: 'k1' }]);
      setDataSourceSrv({
        get: () =>
          ({
            getTagKeys: getTagKeysSpy,
            getRef: () => ({ uid: 'my-ds-uid' }),
          } as unknown),
        getInstanceSettings: () => ({ uid: 'my-ds-uid' }),
      } as unknown as DataSourceSrv);

      // No delayMs → stays loading until `signalUpdateCompleted` is called.
      const slowVariable = new TestVariable({ name: 'base64', query: 'query' });
      const filtersVar = new AdHocFiltersVariable({
        datasource: { uid: 'my-ds-uid' },
        name: 'filters',
        filters: [],
      });

      const scene = new EmbeddedScene({
        $timeRange: new SceneTimeRange(),
        $variables: new SceneVariableSet({ variables: [slowVariable, filtersVar] }),
        body: new SceneFlexLayout({ children: [] }),
      });

      activateFullSceneTree(scene);

      return { slowVariable, filtersVar, getTagKeysSpy };
    }

    it('_getKeys does not call getTagKeys while a sibling variable is still loading', async () => {
      const { slowVariable, filtersVar, getTagKeysSpy } = setupWithSlowVariable();

      const keysPromise = filtersVar._getKeys(null);

      await new Promise((r) => setTimeout(r, 10));
      expect(getTagKeysSpy).not.toHaveBeenCalled();

      // Resolve the variable; the awaiting `_getKeys` should now proceed.
      slowVariable.signalUpdateCompleted();
      await keysPromise;
      expect(getTagKeysSpy).toHaveBeenCalledTimes(1);
    });

    it('drains multiple concurrent waiters when the variable settles', async () => {
      const { slowVariable, filtersVar, getTagKeysSpy } = setupWithSlowVariable();

      const first = filtersVar._getKeys(null);
      const second = filtersVar._getKeys(null);

      await new Promise((r) => setTimeout(r, 10));
      expect(getTagKeysSpy).not.toHaveBeenCalled();

      slowVariable.signalUpdateCompleted();
      await Promise.all([first, second]);
      expect(getTagKeysSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('variable expression / value', () => {
    it('By default renders a prometheus / loki compatible label filter', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([
          { key: 'key1', operator: '=', value: 'val1' },
          { key: 'key2', operator: '=~', value: '[val2]' },
        ]),
      });

      variable.activate();

      expect(variable.getValue()).toBe(`key1="val1",key2=~"\\\\[val2\\\\]"`);
    });

    it('Updates filterExpression on setState', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      variable.activate();

      const stateUpdates = subscribeToStateUpdates(variable);

      expect(stateUpdates.length).toBe(0);

      variable.setState({ filters: [{ key: 'key1', operator: '=', value: 'val2' }] });

      expect(stateUpdates).toHaveLength(1);
      expect(stateUpdates[0].filterExpression).toBe('key1="val2"');
    });

    it('renders correct filterExpression on constructor', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      expect(variable.getValue()).toBe(`key1="val1"`);

      const variable2 = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key2', operator: '=', value: 'val2' }]),
        originFilters: [{ key: 'originKey1', operator: '=', value: 'originVal1', origin: 'scope' }],
      });

      expect(variable2.getValue()).toBe(`originKey1="originVal1",key2="val2"`);

      const variable3 = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([]),
        originFilters: [{ key: 'originKey3', operator: '=', value: 'originVal3', origin: 'scope' }],
      });

      expect(variable3.getValue()).toBe(`originKey3="originVal3"`);
    });

    it('renders correct filterExpression when baseFilters are added and they have an origin on setState', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      variable.activate();

      const stateUpdates = subscribeToStateUpdates(variable);

      expect(stateUpdates.length).toBe(0);

      variable.setState({
        originFilters: [{ key: 'originKey1', operator: '=', value: 'originVal1', origin: 'scope' }],
      });

      expect(stateUpdates).toHaveLength(1);
      expect(stateUpdates[0].filterExpression).toBe('originKey1="originVal1",key1="val1"');
    });

    it('Renders correct expression when passed an expression builder', () => {
      const expressionBuilder = (filters: AdHocVariableFilter[]) => {
        return filters.map((filter) => `${filter.key}${filter.operator}"${filter.value}"`).join(' && ');
      };

      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        expressionBuilder,
        filters: setTemplateSrvWithFilters([
          { key: 'key1', operator: '=', value: 'val1' },
          { key: 'key2', operator: '=~', value: '[val2]' },
        ]),
      });

      variable.activate();

      expect(variable.getValue()).toBe(`key1="val1" && key2=~"[val2]"`);
    });

    it('Should not update filterExpression state on activation if not needed', () => {
      const variable = new AdHocFiltersVariable({
        applyMode: 'manual',
        datasource: { uid: 'hello' },
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      const evtHandler = jest.fn();
      variable.subscribeToState(evtHandler);
      variable.activate();

      expect(evtHandler).not.toHaveBeenCalled();
    });

    it('Should not publish event on activation', () => {
      const variable = new AdHocFiltersVariable({
        applyMode: 'manual',
        datasource: { uid: 'hello' },
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      const evtHandler = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, evtHandler);
      variable.activate();

      expect(evtHandler).not.toHaveBeenCalled();
    });

    it('Should not publish event on when expr did not change', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      variable.activate();

      const evtHandler = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, evtHandler);

      variable.setState({ filters: variable.state.filters.slice(0) });

      expect(evtHandler).not.toHaveBeenCalled();
    });

    it('Should not overwrite filterExpression on setState', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
        filterExpression: '',
      });

      variable.activate();

      const evtHandler = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, evtHandler);

      variable.setState({ filters: variable.state.filters.slice(0), filterExpression: 'hello filter expression!' });

      expect(evtHandler).not.toHaveBeenCalled();
      expect(variable.state.filterExpression).toEqual('hello filter expression!');
    });

    it('Should overwrite filterExpression on updateFilters', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
        filterExpression: 'hello filter expression!',
      });

      variable.activate();

      const evtHandler = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, evtHandler);

      variable.updateFilters(variable.state.filters.slice(0));

      expect(evtHandler).toHaveBeenCalled();
      expect(variable.state.filterExpression).toEqual('key1="val1"');
    });

    it('updateFilters should not publish event when expr did not change', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      variable.activate();

      const evtHandler = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, evtHandler);

      variable.updateFilters(variable.state.filters.slice(0));

      expect(evtHandler).not.toHaveBeenCalled();
    });

    it('updateFilters should publish event when expr did not change, but forcePublish is set', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      variable.activate();

      const evtHandler = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, evtHandler);

      variable.updateFilters(variable.state.filters.slice(0), { forcePublish: true });

      expect(evtHandler).toHaveBeenCalled();
      expect(variable.state.filterExpression).toEqual('key1="val1"');
    });

    it('updateFilters should publish event on when expr did change', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      variable.activate();

      const evtHandler = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, evtHandler);

      variable.updateFilters([{ key: 'key2', operator: '=', value: 'val1' }]);

      expect(evtHandler).toHaveBeenCalled();
      expect(variable.state.filterExpression).toEqual(`key2="val1"`);
    });

    it('updateFilters should not publish event when skip event is true', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
        filterExpression: 'hello filter expression',
      });

      variable.activate();

      const evtHandler = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, evtHandler);

      variable.updateFilters([{ key: 'key2', operator: '=', value: 'val1' }], { skipPublish: true });

      expect(evtHandler).not.toHaveBeenCalled();
      expect(variable.state.filterExpression).toEqual(`key2="val1"`);
    });

    it('updateFilters should not publish event on when expr did change, if skipPublish is true', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });

      variable.activate();

      const evtHandler = jest.fn();
      variable.subscribeToEvent(SceneVariableValueChangedEvent, evtHandler);

      variable.updateFilters([{ key: 'key2', operator: '=', value: 'val1' }], { skipPublish: true });

      expect(evtHandler).not.toHaveBeenCalled();
      expect(variable.state.filterExpression).toEqual(`key2="val1"`);
    });

    it('Should create variable with applyMode as manual by default and it allows to override it', () => {
      const defaultVariable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        filters: setTemplateSrvWithFilters([]),
      });

      const manualDataSource = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        filters: setTemplateSrvWithFilters([]),
        applyMode: 'manual',
      });

      defaultVariable.activate();
      manualDataSource.activate();

      expect(defaultVariable.state.applyMode).toBe('auto');
      expect(manualDataSource.state.applyMode).toBe('manual');
    });
  });

  describe('non-applicable filters', () => {
    it('should set non-applicable filters on activation', async () => {
      //pod and static are non-applicable
      const { filtersVar, getDrilldownsApplicabilitySpy } = setup(
        {
          applicabilityEnabled: true,
          filters: [
            {
              key: 'cluster',
              value: '1',
              operator: '=',
            },
            {
              key: 'container',
              value: '2',
              operator: '=',
            },
            {
              key: 'pod',
              value: '3',
              operator: '=',
            },
          ],
          originFilters: [
            {
              key: 'static',
              value: '4',
              operator: '=',
              origin: 'dashboard',
            },
          ],
        },
        undefined,
        undefined,
        true
      );

      await waitFor(() => {
        expect(getDrilldownsApplicabilitySpy).toHaveBeenCalled();
      });

      expect(filtersVar.state.filters[0].nonApplicable).toBe(false);
      expect(filtersVar.state.filters[1].nonApplicable).toBe(false);
      expect(filtersVar.state.filters[2].nonApplicable).toBe(true);
      expect(filtersVar.state.filters[2].nonApplicableReason).toBe('reason');
      expect(filtersVar.state.originFilters?.[0].nonApplicable).toBe(true);
    });

    it('should filter out non-applicable filters during getKeys call', async () => {
      //pod and static are non-applicable
      const { filtersVar, getDrilldownsApplicabilitySpy, getTagKeysSpy } = setup(
        {
          applicabilityEnabled: true,
          filters: [
            {
              key: 'cluster',
              value: '1',
              operator: '=',
            },
            {
              key: 'container',
              value: '2',
              operator: '=',
            },
            {
              key: 'pod',
              value: '3',
              operator: '=',
            },
          ],
          originFilters: [
            {
              key: 'static',
              value: '4',
              operator: '=',
              origin: 'dashboard',
            },
          ],
        },
        undefined,
        undefined,
        true
      );

      await waitFor(() => {
        expect(getDrilldownsApplicabilitySpy).toHaveBeenCalled();
      });

      filtersVar._getKeys(null);

      await new Promise((r) => setTimeout(r, 1));

      expect(getTagKeysSpy).toHaveBeenCalled();
      expect(getTagKeysSpy.mock.calls[0][0].filters).toEqual([
        {
          key: 'cluster',
          value: '1',
          operator: '=',
          nonApplicable: false,
          nonApplicableReason: undefined,
        },
        {
          key: 'container',
          value: '2',
          operator: '=',
          nonApplicable: false,
          nonApplicableReason: undefined,
        },
      ]);
    });

    it('should maintain default filter as non-applicable if we turn filter to match-all and then restore', async () => {
      //pod and static are non-applicable
      const { filtersVar, getDrilldownsApplicabilitySpy } = setup(
        {
          applicabilityEnabled: true,
          filters: [
            {
              key: 'cluster',
              value: '1',
              operator: '=',
            },
            {
              key: 'container',
              value: '2',
              operator: '=',
            },
            {
              key: 'pod',
              value: '3',
              operator: '=',
            },
          ],
          originFilters: [
            {
              key: 'static',
              value: '4',
              operator: '=',
              origin: 'dashboard',
            },
          ],
        },
        undefined,
        undefined,
        true
      );

      await waitFor(() => {
        expect(getDrilldownsApplicabilitySpy).toHaveBeenCalled();
      });

      expect(filtersVar.state.filters[2].nonApplicable).toBe(true);
      expect(filtersVar.state.originFilters?.[0].nonApplicable).toBe(true);

      act(() => {
        filtersVar.updateToMatchAll(filtersVar.state.originFilters![0]);
      });

      expect(filtersVar.state.originFilters?.[0].nonApplicable).toBe(false);

      act(() => {
        filtersVar.restoreOriginalFilter(filtersVar.state.originFilters![0]);
      });

      expect(filtersVar.state.originFilters?.[0].nonApplicable).toBe(true);
    });
  });

  describe('recent filters', () => {
    const RECENT_FILTERS_KEY = getRecentFiltersKey('my-ds-uid');

    beforeEach(() => {
      localStorage.removeItem(RECENT_FILTERS_KEY);
    });

    it('should not create drilldown recommendations component if recommendations are disabled', () => {
      const { filtersVar } = setup({
        drilldownRecommendationsEnabled: false,
      });

      expect(filtersVar.getRecommendations()).toBeUndefined();
    });

    it('should set recentFilters from browser storage on activation', async () => {
      const recentFilters = [{ key: 'pod', operator: '=|', value: 'test1, test2', values: ['test1', 'test2'] }];

      localStorage.setItem(RECENT_FILTERS_KEY, JSON.stringify(recentFilters));

      const { filtersVar } = setup({
        drilldownRecommendationsEnabled: true,
      });

      await waitFor(() => {
        expect(filtersVar.getRecommendations()?.state.recentFilters).toEqual(recentFilters);
      });
    });

    it('should add filter to recentFilters and store in localStorage when adding new filter', async () => {
      const { filtersVar } = setup({
        drilldownRecommendationsEnabled: true,
        filters: [],
      });

      const filter = {
        key: 'cluster',
        value: '1',
        operator: '=',
      };

      act(() => {
        filtersVar.setState({ _wip: filter });
        filtersVar._updateFilter(filter, { value: 'newValue' });
      });

      // Wait for async verifyApplicabilityAndStoreRecentFilter to complete
      await waitFor(() => {
        const storedFilters = localStorage.getItem(RECENT_FILTERS_KEY);
        expect(storedFilters).toBeDefined();
        expect(JSON.parse(storedFilters!)).toHaveLength(1);
        expect(JSON.parse(storedFilters!)[0]).toEqual({ key: 'cluster', operator: '=', value: 'newValue' });
      });

      await waitFor(() => {
        expect(filtersVar.getRecommendations()?.state.recentFilters).toHaveLength(1);
      });
    });

    it('should add filter to recentFilters immediately when editing existing filter', async () => {
      const { filtersVar } = setup({
        drilldownRecommendationsEnabled: true,
        filters: [{ key: 'cluster', value: '1', operator: '=' }],
      });

      act(() => {
        // Update an existing filter (not WIP) - this stores immediately
        filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'newValue' });
      });

      const storedFilters = localStorage.getItem(RECENT_FILTERS_KEY);
      expect(storedFilters).toBeDefined();
      expect(JSON.parse(storedFilters!)).toHaveLength(1);
      expect(JSON.parse(storedFilters!)[0]).toEqual({ key: 'cluster', operator: '=', value: 'newValue' });

      await waitFor(() => {
        expect(filtersVar.getRecommendations()?.state.recentFilters).toHaveLength(1);
      });
    });

    it('should store up to MAX_STORED_RECENT_DRILLDOWNS in localStorage but display MAX_RECENT_DRILLDOWNS', async () => {
      const { filtersVar } = setup({
        drilldownRecommendationsEnabled: true,
        filters: [],
      });

      act(() => {
        // For editing existing filters, storage is synchronous
        // So we add filters first, then edit them
        const initialFilters = [];
        for (let i = 0; i < MAX_STORED_RECENT_DRILLDOWNS + 2; i++) {
          initialFilters.push({ key: `key${i}`, value: `value${i}`, operator: '=' as const });
        }
        filtersVar.setState({ filters: initialFilters });

        // Now edit each filter to trigger storeRecentFilter
        for (let i = 0; i < MAX_STORED_RECENT_DRILLDOWNS + 2; i++) {
          filtersVar._updateFilter(filtersVar.state.filters[i], { value: `newValue${i}` });
        }
      });

      const storedFilters = localStorage.getItem(RECENT_FILTERS_KEY);
      expect(storedFilters).toBeDefined();
      expect(JSON.parse(storedFilters!)).toHaveLength(MAX_STORED_RECENT_DRILLDOWNS);

      await waitFor(() => {
        expect(filtersVar.getRecommendations()?.state.recentFilters!.length).toBeLessThanOrEqual(MAX_RECENT_DRILLDOWNS);
      });
    });

    it('should set in browser storage when editing existing filters', async () => {
      const { filtersVar } = setup({
        drilldownRecommendationsEnabled: true,
        filters: [
          { key: 'cluster', value: '1', operator: '=' },
          { key: 'cluster2', value: '2', operator: '=' },
        ],
      });

      act(() => {
        // Edit existing filters to trigger storeRecentFilter (synchronous for edits)
        filtersVar._updateFilter(filtersVar.state.filters[0], { value: 'newValue' });
        filtersVar._updateFilter(filtersVar.state.filters[1], { value: 'newValue2' });
      });

      const storedFilters = localStorage.getItem(RECENT_FILTERS_KEY);
      expect(storedFilters).toBeDefined();
      expect(JSON.parse(storedFilters!)).toHaveLength(2);

      await waitFor(() => {
        expect(filtersVar.getRecommendations()?.state.recentFilters).toHaveLength(2);
      });
    });
  });

  describe('Component', () => {
    const filters = [{ key: 'key1', operator: '=', value: 'val1' }];

    beforeEach(() => {
      setTemplateSrvWithFilters(filters);
    });

    it('should use the model.state.set.Component to ensure the state filterset is activated', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        filters: setTemplateSrvWithFilters(filters),
      });

      render(<variable.Component model={variable} />);

      expect(variable.isActive).toBe(true);
    });

    it('should render key, value and operator in vertical adhoc layout', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        filters: setTemplateSrvWithFilters(filters),
        layout: 'vertical',
      });

      render(<variable.Component model={variable} />);
      expect(screen.getByText(filters[0].key)).toBeInTheDocument();
      expect(screen.getByText(filters[0].value)).toBeInTheDocument();
      expect(screen.getByText(filters[0].operator)).toBeInTheDocument();
    });
  });

  describe('non-applicable filters', () => {
    it('should set non-applicable filters on activation', async () => {
      setup(
        {
          applicabilityEnabled: true,
          filters: [
            { key: 'pod', operator: '=', value: 'val1' },
            { key: 'container', operator: '=', value: 'val3' },
          ],
          originFilters: [{ key: 'static', operator: '=', value: 'val2', origin: 'dashboard' }],
          layout: 'combobox',
        },
        undefined,
        undefined,
        true
      );

      await waitFor(async () => {
        const podElement = await screen.findByText('pod = val1');
        const staticElement = await screen.findByText('static = val2');
        const containerElement = await screen.findByText('container = val3');

        expect(podElement).toBeInTheDocument();
        expect(staticElement).toBeInTheDocument();
        expect(containerElement).toBeInTheDocument();

        expect(podElement).toHaveStyle('text-decoration: line-through');
        expect(staticElement).toHaveStyle('text-decoration: line-through');
        expect(containerElement).not.toHaveStyle('text-decoration: line-through');
      });
    });
  });

  describe('turning origin filter into match-all when no values are present', () => {
    it('should turn single value origin filter to match-all when value is removed', async () => {
      setup(
        {
          originFilters: [{ key: 'pod', operator: '=', value: 'test', origin: 'dashboard' }],
          layout: 'combobox',
        },
        undefined,
        undefined,
        true
      );

      const podElement = await screen.findByText('pod = test');

      await userEvent.click(podElement);

      await userEvent.keyboard('{Backspace}');

      await userEvent.keyboard('{Escape}');

      expect(screen.getByLabelText('Edit filter with key pod')).toHaveTextContent('pod =~ All');
    });

    it('should turn multi value origin filter to match-all when value is removed', async () => {
      setup(
        {
          originFilters: [
            { key: 'pod', operator: '=|', value: 'test1', values: ['test1', 'test2'], origin: 'dashboard' },
          ],
          layout: 'combobox',
        },
        undefined,
        undefined,
        true
      );

      const podElement = await screen.findByText('pod =| test1, test2');

      await userEvent.click(podElement);

      await userEvent.keyboard('{Backspace}');
      await userEvent.keyboard('{Backspace}');
      await userEvent.keyboard('{Backspace}');

      await userEvent.keyboard('{Escape}');

      // one-of filters keep their operator and carry the All value instead of the regex form
      expect(screen.getByLabelText('Edit filter with key pod')).toHaveTextContent('pod =| All');
    });
  });

  describe('origin filter "All" value option', () => {
    // jsdom layout mocks for floating-ui positioning and @tanstack/react-virtual measurement
    beforeAll(() => {
      Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          width: 200,
          height: 32,
          top: 0,
          left: 0,
          bottom: 32,
          right: 200,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      });
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 480 });
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 200 });
      globalThis.ResizeObserver ??= class {
        public observe() {}
        public unobserve() {}
        public disconnect() {}
      } as unknown as typeof ResizeObserver;
    });

    const allOptionTestId = 'data-testid ad hoc filter option value All';

    it('offers All as the first option when editing a one-of origin filter', async () => {
      setup({
        originFilters: [
          { key: 'pod', operator: '=|', value: 'test1', values: ['test1', 'test2'], origin: 'dashboard' },
        ],
        layout: 'combobox',
      });

      await userEvent.click(await screen.findByText('pod =| test1, test2'));

      expect(await screen.findByTestId(allOptionTestId)).toBeInTheDocument();
      expect(screen.getAllByRole('option')[0]).toHaveTextContent('All');
    });

    it('does not offer All for user-added filters', async () => {
      setup({
        filters: setTemplateSrvWithFilters([
          { key: 'key1', operator: '=|', value: 'val3', values: ['val3'] } as AdHocVariableFilter,
        ]),
        layout: 'combobox',
      });

      await userEvent.click(await screen.findByText('key1 =| val3'));

      expect(await screen.findByTestId('data-testid ad hoc filter option value val3')).toBeInTheDocument();
      expect(screen.queryByTestId(allOptionTestId)).not.toBeInTheDocument();
    });

    it('does not offer All for not-one-of origin filters', async () => {
      setup({
        originFilters: [{ key: 'pod', operator: '!=|', value: 'test1', values: ['test1'], origin: 'dashboard' }],
        layout: 'combobox',
      });

      await userEvent.click(await screen.findByText('pod !=| test1'));

      expect(await screen.findByTestId('data-testid ad hoc filter option value val3')).toBeInTheDocument();
      expect(screen.queryByTestId(allOptionTestId)).not.toBeInTheDocument();
    });

    it('selecting All clears other selections and applies the special $__all value', async () => {
      const { filtersVar } = setup({
        originFilters: [
          { key: 'pod', operator: '=|', value: 'test1', values: ['test1', 'test2'], origin: 'dashboard' },
        ],
        layout: 'combobox',
      });

      // hosts may implement updateToMatchAll as a removal (the default filters editor does),
      // so authoring All has to go through the regular value update path
      const updateToMatchAllSpy = jest.spyOn(filtersVar, 'updateToMatchAll');

      await userEvent.click(await screen.findByText('pod =| test1, test2'));
      await userEvent.click(await screen.findByTestId(allOptionTestId));

      // selecting All clears the test1/test2 multi-value pills
      expect(screen.queryByText('test1')).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

      expect(updateToMatchAllSpy).not.toHaveBeenCalled();

      expect(await screen.findByLabelText('Edit filter with key pod')).toHaveTextContent('pod =| All');
      expect(filtersVar.state.originFilters?.[0]).toMatchObject({
        operator: '=|',
        value: '$__all',
        values: ['$__all'],
        valueLabels: ['All'],
        matchAllFilter: true,
        restorable: true,
      });
      // an All filter is a match-all one, so it can no longer be removed, only restored
      expect(screen.queryByRole('button', { name: 'Remove filter with key pod' })).not.toBeInTheDocument();
    });

    it('selecting a value after All replaces the All selection', async () => {
      const { filtersVar } = setup({
        originFilters: [
          { key: 'pod', operator: '=|', value: 'test1', values: ['test1', 'test2'], origin: 'dashboard' },
        ],
        layout: 'combobox',
      });

      await userEvent.click(await screen.findByText('pod =| test1, test2'));
      await userEvent.click(await screen.findByTestId(allOptionTestId));
      await userEvent.click(screen.getByTestId('data-testid ad hoc filter option value val3'));
      await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

      expect(await screen.findByText('pod =| val3')).toBeInTheDocument();
      expect(filtersVar.state.originFilters?.[0]).toMatchObject({ values: ['val3'] });
    });

    it('shows All as checked and restorable=false when All is the dashboard default', async () => {
      const { filtersVar } = setup({
        originFilters: [{ key: 'pod', operator: '=|', value: '$__all', values: ['$__all'], origin: 'dashboard' }],
        layout: 'combobox',
      });

      // pill label falls back to "All" from the sentinel even without valueLabels
      await userEvent.click(await screen.findByLabelText('Edit filter with key pod'));

      const allOption = await screen.findByTestId(allOptionTestId);
      expect(within(allOption).getByRole('checkbox')).toBeChecked();
      expect(filtersVar.state.originFilters?.[0].restorable).toBeFalsy();
    });

    it('keeps removal for a user-added filter that matches everything', async () => {
      // removing a user filter deletes it, so there is still somewhere for the X to go
      setup({
        filters: [{ key: 'job', operator: '=~', value: '.*' }],
        layout: 'combobox',
      });

      expect(await screen.findByLabelText('Edit filter with key job')).toHaveTextContent('job =~ .*');
      expect(screen.getByRole('button', { name: 'Remove filter with key job' })).toBeInTheDocument();
    });

    it('mutes only the value, leaving the pill interactive rather than disabled', async () => {
      setup({
        originFilters: [{ key: 'pod', operator: '=|', value: '$__all', values: ['$__all'], origin: 'dashboard' }],
        layout: 'combobox',
      });

      const pill = await screen.findByLabelText('Edit filter with key pod');
      expect(pill).toHaveTextContent('pod =| All');

      // The value sits in its own node so it alone can be muted. The pill keeps its primary
      // text colour, border and hover, because a match all filter is still fully interactive -
      // it must not get the disabled treatment.
      const value = within(pill).getByText('All');
      expect(value).not.toBe(pill);
      expect(value.textContent?.trim()).toBe('All');
      expect(pill).toHaveAttribute('role', 'button');

      await userEvent.click(pill);

      expect(screen.queryByLabelText('Edit filter with key pod')).not.toBeInTheDocument();
      expect(await screen.findByTestId(allOptionTestId)).toBeInTheDocument();
    });

    it('mutes the value of the regex match-all form too', async () => {
      setup({
        filters: [{ key: 'job', operator: '=~', value: '.*' }],
        layout: 'combobox',
      });

      const pill = await screen.findByLabelText('Edit filter with key job');
      expect(pill).toHaveTextContent('job =~ .*');

      const value = within(pill).getByText('.*');
      expect(value).not.toBe(pill);
      expect(value.textContent?.trim()).toBe('.*');
      expect(pill).toHaveAttribute('role', 'button');

      await userEvent.click(pill);

      expect(screen.queryByLabelText('Edit filter with key job')).not.toBeInTheDocument();
      expect(await screen.findByTestId('data-testid ad hoc filter option value val3')).toBeInTheDocument();
    });

    it('does not offer removal for a default authored as All', async () => {
      // no matchAllFilter flag, mirroring what the default filters editor commits
      setup({
        originFilters: [{ key: 'pod', operator: '=|', value: '$__all', values: ['$__all'], origin: 'dashboard' }],
        layout: 'combobox',
      });

      expect(await screen.findByLabelText('Edit filter with key pod')).toHaveTextContent('pod =| All');
      expect(screen.queryByRole('button', { name: 'Remove filter with key pod' })).not.toBeInTheDocument();
    });

    it('restores the dashboard default from All', async () => {
      setup({
        originFilters: [
          { key: 'pod', operator: '=|', value: 'test1', values: ['test1', 'test2'], origin: 'dashboard' },
        ],
        layout: 'combobox',
      });

      await userEvent.click(await screen.findByText('pod =| test1, test2'));
      await userEvent.click(await screen.findByTestId(allOptionTestId));
      await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

      expect(await screen.findByLabelText('Edit filter with key pod')).toHaveTextContent('pod =| All');

      await userEvent.click(screen.getByRole('button', { name: 'Restore the value set by this dashboard.' }));

      expect(await screen.findByText('pod =| test1, test2')).toBeInTheDocument();
    });

    it('excludes All-value filters from the filter expression', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: [
          { key: 'key1', operator: '=', value: 'val1' },
          { key: 'key2', operator: '=|', value: '$__all', values: ['$__all'] },
        ],
      });

      variable.activate();

      expect(variable.getValue()).toBe(`key1="val1"`);
    });

    it('excludes regex match-all filters from the filter expression', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: [
          { key: 'key1', operator: '=', value: 'val1' },
          { key: 'key2', operator: '=~', value: '.*' },
        ],
      });

      variable.activate();

      expect(variable.getValue()).toBe(`key1="val1"`);
    });

    it('excludes All-value origin filters from getTagKeys and getTagValues calls', async () => {
      const { filtersVar, getTagKeysSpy, getTagValuesSpy } = setup({
        originFilters: [
          { key: 'pod', operator: '=|', value: '$__all', values: ['$__all'], origin: 'dashboard' },
          { key: 'cluster', operator: '=', value: 'us-east', origin: 'dashboard' },
        ],
        layout: 'combobox',
      });

      await filtersVar._getKeys(null);

      const keysCallFilters = getTagKeysSpy.mock.calls[0][0].filters;
      expect(keysCallFilters.some((f: AdHocFilterWithLabels) => f.key === 'cluster')).toBe(true);
      expect(keysCallFilters.some((f: AdHocFilterWithLabels) => f.key === 'pod')).toBe(false);

      await filtersVar._getValuesFor(filtersVar.state.filters[0]);

      const valuesCallFilters = getTagValuesSpy.mock.calls[0][0].filters;
      expect(valuesCallFilters.some((f: AdHocFilterWithLabels) => f.key === 'cluster')).toBe(true);
      expect(valuesCallFilters.some((f: AdHocFilterWithLabels) => f.key === 'pod')).toBe(false);
    });

    it('treats the sentinel as a literal value for operators other than one-of', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'hello' },
        applyMode: 'manual',
        filters: [
          { key: 'key1', operator: '=', value: '$__all' },
          { key: 'key2', operator: '!=|', value: '$__all', values: ['$__all'] },
        ],
      });

      variable.activate();

      const expression = String(variable.getValue());
      expect(expression).toContain('key1="$__all"');
      expect(expression).toContain('key2');
    });

    it('keeps Enter on the All row when options are grouped', async () => {
      setup({
        getTagValuesProvider: async () => ({
          replace: true,
          values: [
            { text: 'v1', value: 'v1', group: 'Group 1' },
            { text: 'v2', value: 'v2', group: 'Group 1' },
          ],
        }),
        originFilters: [{ key: 'pod', operator: '=|', value: 'test1', values: ['test1'], origin: 'dashboard' }],
        layout: 'combobox',
      });

      await userEvent.click(await screen.findByText('pod =| test1'));
      await screen.findByTestId(allOptionTestId);

      // The initial highlight sits on the prepended All row, not the group header
      await userEvent.keyboard('{Enter}');

      expect(within(screen.getByTestId(allOptionTestId)).getByRole('checkbox')).toBeChecked();
    });

    it('renders the current All label even when a stale label was persisted', async () => {
      setup({
        originFilters: [
          {
            key: 'pod',
            operator: '=|',
            value: '$__all',
            values: ['$__all'],
            valueLabels: ['Alle'],
            origin: 'dashboard',
          },
        ],
        layout: 'combobox',
      });

      expect(await screen.findByLabelText('Edit filter with key pod')).toHaveTextContent('pod =| All');
    });
  });

  describe('using new combobox layout - values', () => {
    beforeEach(() => {
      setup({
        getTagKeysProvider: async () => ({
          replace: true,
          values: [
            { text: 'key1', value: 'key1' },
            { text: 'key2', value: 'key2' },
            { text: 'key3', value: 'key3' },
          ],
        }),
        getTagValuesProvider: async () => ({
          replace: true,
          values: [
            { text: 'valLabel1', value: 'val1' },
            { text: 'valLabel2', value: 'val2' },
            { text: 'valLabel3', value: 'val3' },
          ],
        }),
        layout: 'combobox',
        filters: [
          { key: 'key1', operator: '=', value: 'val1' },
          { key: 'key2', operator: '=', value: 'val2' },
        ],
      });
    });

    it('renders values if valueLabels are not defined', async () => {
      expect(await screen.findByText('key1 = val1')).toBeInTheDocument();
      expect(await screen.findByText('key2 = val2')).toBeInTheDocument();
    });
  });

  describe('using new combobox layout - valueLabels', () => {
    // jsdom layout mocks for floating-ui positioning and @tanstack/react-virtual measurement
    beforeAll(() => {
      Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          width: 200,
          height: 32,
          top: 0,
          left: 0,
          bottom: 32,
          right: 200,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      });
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 480 });
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 200 });
      globalThis.ResizeObserver ??= class {
        public observe() {}
        public unobserve() {}
        public disconnect() {}
      } as unknown as typeof ResizeObserver;
    });

    beforeEach(() => {
      setup({
        getTagKeysProvider: async () => ({
          replace: true,
          values: [
            { text: 'key1', value: 'key1' },
            { text: 'key2', value: 'key2' },
            { text: 'key3', value: 'key3' },
          ],
        }),
        getTagValuesProvider: async () => ({
          replace: true,
          values: [
            { text: 'valLabel1', value: 'val1' },
            { text: 'valLabel2', value: 'val2' },
            { text: 'valLabel3', value: 'val3' },
          ],
        }),
        layout: 'combobox',
        filters: [
          { key: 'key1', operator: '=', value: 'val1', valueLabels: ['valLabel1'] },
          { key: 'key2', operator: '=', value: 'val2', valueLabels: ['valLabel2'] },
        ],
      });
    });

    it('displays the existing filters', async () => {
      expect(await screen.findByText('key1 = valLabel1')).toBeInTheDocument();
      expect(await screen.findByText('key2 = valLabel2')).toBeInTheDocument();
    });

    it('adds a label announcer tab stop before existing filter pills', async () => {
      await userEvent.click(screen.getByRole('combobox'));

      await userEvent.keyboard('{shift>}{tab}{tab}{tab}{tab}{tab}{/shift}');

      const labelAnnouncer = screen.getByTestId('AdHocFilter-label-announcer');
      expect(labelAnnouncer).toHaveFocus();
      expect(labelAnnouncer).toHaveAccessibleName();
    });

    it('does not display hidden filters', async () => {
      const { filtersVar } = setup({ layout: 'horizontal' });

      act(() => {
        filtersVar.setState({
          filters: [
            ...filtersVar.state.filters,
            { key: 'hidden_key', operator: '=', value: 'hidden_val', hidden: true },
            { key: 'visible_key', operator: '=', value: 'visible_val', hidden: false },
          ],
        });
      });

      expect(await screen.findByText('key1 = val1')).toBeInTheDocument();
      expect(await screen.findByText('key2 = val2')).toBeInTheDocument();
      expect(screen.queryAllByText('hidden_key = hidden_val')).toEqual([]);
      expect(screen.queryAllByText('visible_key = visible_val')).not.toEqual([]);
    });

    it('opens the key dropdown on user action and not automatically', async () => {
      const combobox = screen.getByRole('combobox');
      combobox.focus();
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

      await userEvent.keyboard('{arrowdown}');
      expect(await screen.findByRole('listbox')).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'key1' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'key2' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'key3' })).toBeInTheDocument();
    });

    it('can remove a filter by clicking the remove button on a chip', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Remove filter with key key1' }));

      // check the filter has been removed without affecting the other
      expect(screen.queryByText('key1 = valLabel1')).not.toBeInTheDocument();
      expect(screen.getByText('key2 = valLabel2')).toBeInTheDocument();

      // check focus has reverted back to the input
      expect(screen.getByRole('combobox')).toHaveFocus();
    });

    it('can remove a filter with the keyboard', async () => {
      await userEvent.click(screen.getByRole('combobox'));

      // remove second filter
      await userEvent.keyboard('{shift>}{tab}{/shift}');
      expect(screen.getByRole('button', { name: 'Remove filter with key key2' })).toHaveFocus();
      await userEvent.keyboard('{enter}');

      // check the filter has been removed without affecting the other
      expect(screen.queryByText('key2 = valLabel2')).not.toBeInTheDocument();
      expect(screen.getByText('key1 = valLabel1')).toBeInTheDocument();

      // check focus has reverted back to the input
      expect(screen.getByRole('combobox')).toHaveFocus();
    });

    it('can edit filters by clicking the chip', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Edit filter with key key2' }));

      // full chip is removed
      expect(screen.queryByText('key2 = valLabel2')).not.toBeInTheDocument();
      // partial chip values for key and operator are still present
      expect(screen.getByText('key2')).toBeInTheDocument();
      expect(screen.getByText('=')).toBeInTheDocument();

      const editedInput = screen.getByDisplayValue('valLabel2');
      expect(editedInput).toHaveFocus();
      expect(editedInput).toHaveValue('valLabel2');

      // interact with the value input to open the value dropdown
      await userEvent.keyboard('{Backspace}');
      // and the value dropdown is open
      expect(screen.getByRole('listbox')).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'valLabel2' })).toBeInTheDocument();
      // select another option
      await userEvent.click(screen.getByRole('option', { name: 'valLabel3' }));

      // input should be refocused
      expect(screen.getByRole('combobox')).toHaveFocus();
      // full chip committed
      expect(screen.getByText('key2 = valLabel3')).toBeInTheDocument();

      await userEvent.keyboard('{arrowdown}');
      // and key dropdown should be showing
      expect(screen.getByRole('listbox')).toBeInTheDocument();
      // check the first option just to be sure
      expect(screen.getByRole('option', { name: 'key1' })).toBeInTheDocument();
      // other untouched filter should still be there as well
      expect(screen.getByText('key1 = valLabel1')).toBeInTheDocument();
    });

    it('can edit filters with the keyboard', async () => {
      await userEvent.click(screen.getByRole('combobox'));
      await userEvent.keyboard('{shift>}{tab}{tab}{/shift}');
      expect(screen.getByRole('button', { name: 'Edit filter with key key2' })).toHaveFocus();
      await userEvent.keyboard('{enter}');

      // full chip is removed
      expect(screen.queryByText('key2 = valLabel2')).not.toBeInTheDocument();
      // partial chip values for key and operator are still present
      expect(screen.getByText('key2')).toBeInTheDocument();
      expect(screen.getByText('=')).toBeInTheDocument();
      const editedInput = screen.getByDisplayValue('valLabel2');
      expect(editedInput).toHaveFocus();
      expect(editedInput).toHaveValue('valLabel2');
      // interact with the value input to open the value dropdown
      await userEvent.keyboard('{arrowdown}');

      expect(await screen.findByRole('listbox')).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'valLabel2' })).toBeInTheDocument();

      await userEvent.type(editedInput, '{backspace}');
      await userEvent.keyboard('{arrowdown}{arrowdown}');
      await userEvent.keyboard('{enter}');

      const wipCombobox = getAdHocInputElement();
      expect(wipCombobox).toHaveFocus();
      // full chip committed
      expect(screen.getByText('key2 = valLabel3')).toBeInTheDocument();
      // interact with the value input to open the value dropdown

      await userEvent.keyboard('{arrowdown}');

      expect(await screen.findByRole('listbox')).toBeInTheDocument();
      // check the first option just to be sure
      expect(screen.getByRole('option', { name: 'key1' })).toBeInTheDocument();
      // other untouched filter should still be there as well
      expect(screen.getByText('key1 = valLabel1')).toBeInTheDocument();
    });

    it('can add a new filter by selecting key, operator and value', async () => {
      const wipCombobox = getAdHocInputElement();
      await userEvent.click(wipCombobox);

      // interact with the input in order to open the dropdown
      await userEvent.keyboard('{arrowdown}');

      await userEvent.click(screen.getByRole('option', { name: 'key3' }));

      // input should be refocused
      expect(wipCombobox).toHaveFocus();
      // partial chip committed
      expect(screen.getByText('key3')).toBeInTheDocument();

      // interact with the input in order to open the dropdown
      await userEvent.keyboard('{arrowdown}');

      expect(await screen.findByRole('listbox')).toBeInTheDocument();
      // check the first option just to be sure
      expect(screen.getByRole('option', { name: '= Equals' })).toBeInTheDocument();

      await userEvent.click(screen.getByRole('option', { name: '= Equals' }));

      expect(wipCombobox).toHaveFocus();
      // partial chip committed
      expect(screen.getByText('key3')).toBeInTheDocument();
      expect(screen.getByText('=')).toBeInTheDocument();

      // interact with the input in order to open the dropdown
      await userEvent.keyboard('{arrowdown}');
      expect(await screen.findByRole('listbox')).toBeInTheDocument();
      // check the first option just to be sure
      expect(screen.getByRole('option', { name: 'valLabel1' })).toBeInTheDocument();

      await userEvent.click(screen.getByRole('option', { name: 'valLabel3' }));

      expect(wipCombobox).toHaveFocus();
      // full chip committed
      expect(screen.getByText('key3 = valLabel3')).toBeInTheDocument();
      // interact with the value input to open the value dropdown

      await userEvent.keyboard('{arrowdown}');
      expect(await screen.findByRole('listbox')).toBeInTheDocument();
      // check the first option just to be sure
      expect(screen.getByRole('option', { name: 'key1' })).toBeInTheDocument();
    });

    it('can add a new filter by selecting key, operator and value with the keyboard', async () => {
      const wipCombobox = getAdHocInputElement();
      await userEvent.click(wipCombobox);
      // open keys list, move to key3, select
      await userEvent.keyboard('{arrowdown}{arrowdown}');
      await userEvent.keyboard('{enter}');

      expect(wipCombobox).toHaveFocus();
      // partial chip committed
      expect(screen.getByText('key3')).toBeInTheDocument();

      expect(await screen.findByRole('listbox')).toBeInTheDocument();

      // check the first option just to be sure
      expect(screen.getByRole('option', { name: '= Equals' })).toBeInTheDocument();

      await userEvent.keyboard('{enter}');
      // input should be refocused, partial chip committed
      expect(wipCombobox).toHaveFocus();
      // partial chip committed
      expect(screen.getByText('key3')).toBeInTheDocument();
      expect(screen.getByText('=')).toBeInTheDocument();

      // interact with the input in order to open the dropdown
      await userEvent.keyboard('{arrowdown}');
      expect(await screen.findByRole('listbox')).toBeInTheDocument();
      // check the first option just to be sure
      expect(screen.getByRole('option', { name: 'valLabel1' })).toBeInTheDocument();

      await userEvent.keyboard('{arrowdown}');
      await userEvent.keyboard('{enter}');

      expect(wipCombobox).toHaveFocus();
      // full chip committed
      expect(screen.getByText('key3 = valLabel3')).toBeInTheDocument();

      // interact with the input in order to open the dropdown
      await userEvent.keyboard('{arrowdown}');
      expect(await screen.findByRole('listbox')).toBeInTheDocument();
      // check the first option just to be sure
      expect(screen.getByRole('option', { name: 'key1' })).toBeInTheDocument();
    });
  });

  describe('free-form expression input', () => {
    function setupFreeFormScene(overrides?: Partial<AdHocFiltersVariableState>) {
      return setup({
        getTagKeysProvider: async () => ({
          replace: true,
          values: [
            { text: 'key1', value: 'key1' },
            { text: 'key2', value: 'key2' },
          ],
        }),
        getTagValuesProvider: async () => ({
          replace: true,
          values: [
            { text: 'val1', value: 'val1' },
            { text: 'val2', value: 'val2' },
          ],
        }),
        layout: 'combobox',
        filters: [],
        ...overrides,
      });
    }

    it('shows the "Press Enter to apply" hint when the typed expression has no matching options', async () => {
      setupFreeFormScene();
      const wipCombobox = getAdHocInputElement();

      await userEvent.click(wipCombobox);
      await userEvent.type(wipCombobox, 'newkey =');

      expect(await screen.findByText('Press Enter to apply')).toBeInTheDocument();
    });

    it('does not show the hint or commit a free-form expression when allowCustomValue is false', async () => {
      const { filtersVar } = setupFreeFormScene({ allowCustomValue: false });
      const wipCombobox = getAdHocInputElement();

      await userEvent.click(wipCombobox);
      await userEvent.type(wipCombobox, 'newkey = newval{Enter}');

      expect(screen.queryByText('Press Enter to apply')).not.toBeInTheDocument();
      expect(filtersVar.state.filters).toHaveLength(0);
    });

    it('Enter on a partial expression (key + operator) stages the wip filter and switches to value input', async () => {
      const { filtersVar } = setupFreeFormScene();
      const wipCombobox = getAdHocInputElement();

      await userEvent.click(wipCombobox);
      await userEvent.type(wipCombobox, 'newkey ={Enter}');

      // Partial commit: wip is staged with key + operator, no filter is added yet.
      expect(filtersVar.state.filters).toHaveLength(0);
      expect(filtersVar.state._wip).toMatchObject({
        key: 'newkey',
        keyLabel: 'newkey',
        operator: '=',
        value: '',
      });

      expect(screen.getByText('newkey')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Edit filter operator', hidden: true })).toHaveTextContent('=');
    });

    it('Enter on a full expression commits a complete filter', async () => {
      const { filtersVar } = setupFreeFormScene();
      const wipCombobox = getAdHocInputElement();

      await userEvent.click(wipCombobox);
      await userEvent.type(wipCombobox, 'newkey = newval{Enter}');

      await waitFor(() => expect(filtersVar.state.filters).toHaveLength(1));
      expect(filtersVar.state.filters[0]).toMatchObject({
        key: 'newkey',
        keyLabel: 'newkey',
        operator: '=',
        value: 'newval',
        valueLabels: ['newval'],
      });
    });

    it('Tab on a full expression commits a complete filter', async () => {
      const { filtersVar } = setupFreeFormScene();
      const wipCombobox = getAdHocInputElement();

      await userEvent.click(wipCombobox);
      await userEvent.type(wipCombobox, 'newkey = newval');
      await userEvent.tab();

      await waitFor(() => expect(filtersVar.state.filters).toHaveLength(1));
      expect(filtersVar.state.filters[0]).toMatchObject({
        key: 'newkey',
        operator: '=',
        value: 'newval',
      });
    });

    it('Enter on a multi-value expression commits a multi-value filter', async () => {
      const { filtersVar } = setupFreeFormScene({ supportsMultiValueOperators: true });
      const wipCombobox = getAdHocInputElement();

      await userEvent.click(wipCombobox);
      await userEvent.type(wipCombobox, 'region =| us-east, us-west, eu-north{Enter}');

      await waitFor(() => expect(filtersVar.state.filters).toHaveLength(1));
      expect(filtersVar.state.filters[0]).toMatchObject({
        key: 'region',
        operator: '=|',
        value: 'us-east',
        values: ['us-east', 'us-west', 'eu-north'],
        valueLabels: ['us-east', 'us-west', 'eu-north'],
      });
    });
  });

  describe('operators', () => {
    it('shows the regex operators when allowCustomValue is undefined', async () => {
      setup({ layout: 'horizontal' });

      const middleKeySelect = screen.getAllByRole('combobox')[1];
      await userEvent.click(middleKeySelect);

      expect(screen.getByRole('listbox')).toBeInTheDocument();

      const options = screen.getAllByRole('option').map((option) => option.textContent?.trim());

      expect(options).toEqual([
        '=Equals',
        '!=Not equal',
        '=~Matches regex',
        '!~Does not match regex',
        '<Less than',
        '<=Less than or equal to',
        '>Greater than',
        '>=Greater than or equal to',
      ]);
    });

    it('shows the regex operators when allowCustomValue is set true', async () => {
      setup({
        layout: 'horizontal',
        allowCustomValue: true,
      });

      const middleKeySelect = screen.getAllByRole('combobox')[1];
      await userEvent.click(middleKeySelect);

      expect(screen.getByRole('listbox')).toBeInTheDocument();

      const options = screen.getAllByRole('option').map((option) => option.textContent?.trim());

      expect(options).toEqual([
        '=Equals',
        '!=Not equal',
        '=~Matches regex',
        '!~Does not match regex',
        '<Less than',
        '<=Less than or equal to',
        '>Greater than',
        '>=Greater than or equal to',
      ]);
    });

    it('does not show the regex operators when allowCustomValue is set false', async () => {
      setup({
        layout: 'horizontal',
        allowCustomValue: false,
      });

      const middleKeySelect = screen.getAllByRole('combobox')[1];
      await userEvent.click(middleKeySelect);

      expect(screen.getByRole('listbox')).toBeInTheDocument();

      const options = screen.getAllByRole('option').map((option) => option.textContent?.trim());

      expect(options).toEqual([
        '=Equals',
        '!=Not equal',
        '<Less than',
        '<=Less than or equal to',
        '>Greater than',
        '>=Greater than or equal to',
      ]);
    });
  });

  describe('templateSrv.getAdhocFilters patch ', () => {
    it('calls original when scene object is not active', async () => {
      const { unmount } = setup();
      unmount();

      type TemplateSrvWithAdhocFilters = TemplateSrv & {
        getAdhocFilters: (dsName: string) => AdHocVariableFilter[];
      };
      const result = (getTemplateSrv() as TemplateSrvWithAdhocFilters).getAdhocFilters('name');

      expect(result[0].key).toBe('key1');
    });
  });
});

describe('validateOriginFilters', () => {
  function createVariable() {
    const filtersVar = new AdHocFiltersVariable({
      datasource: { uid: 'my-ds-uid' },
      name: 'filters',
      filters: [],
    });

    // Seed original values directly
    filtersVar['_originalValues'].set(`key1${VALUE_KEY_DELIMITER}dashboard`, { value: ['val1'], operator: '=' });
    filtersVar['_originalValues'].set(`key2${VALUE_KEY_DELIMITER}dashboard`, {
      value: ['valA', 'valB'],
      operator: '=|',
    });

    return filtersVar;
  }

  it('should return filter unchanged when it has no origin', () => {
    const filtersVar = createVariable();
    const filter: AdHocFilterWithLabels = { key: 'key1', operator: '=', value: 'val1' };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0]).toBe(filter);
  });

  it('should return filter unchanged when no original values are stored for it', () => {
    const filtersVar = createVariable();
    const filter: AdHocFilterWithLabels = { key: 'unknown', operator: '=', value: 'x', origin: 'dashboard' };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0]).toBe(filter);
  });

  it('should transform filter to matchAll when it has no value', () => {
    const filtersVar = createVariable();
    const filter: AdHocFilterWithLabels = { key: 'key1', operator: '=', value: '', origin: 'dashboard' };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0]).toEqual({
      key: 'key1',
      operator: '=~',
      value: '.*',
      values: ['.*'],
      origin: 'dashboard',
      valueLabels: ['All'],
      matchAllFilter: true,
      restorable: true,
      nonApplicable: false,
    });
  });

  it('should mark as not restorable when value matches original', () => {
    const filtersVar = createVariable();
    const filter: AdHocFilterWithLabels = { key: 'key1', operator: '=', value: 'val1', origin: 'dashboard' };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0].restorable).toBe(false);
    expect(result[0].matchAllFilter).toBe(false);
  });

  it('should mark as restorable when value differs from original', () => {
    const filtersVar = createVariable();
    const filter: AdHocFilterWithLabels = { key: 'key1', operator: '=', value: 'changed', origin: 'dashboard' };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0].restorable).toBe(true);
    expect(result[0].matchAllFilter).toBe(false);
  });

  it('should mark as restorable when operator differs from original', () => {
    const filtersVar = createVariable();
    const filter: AdHocFilterWithLabels = { key: 'key1', operator: '!=', value: 'val1', origin: 'dashboard' };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0].restorable).toBe(true);
    expect(result[0].matchAllFilter).toBe(false);
  });

  it('should not mark as restorable when matchAll filter matches matchAll original', () => {
    const filtersVar = createVariable();
    filtersVar['_originalValues'].set(`matchKey${VALUE_KEY_DELIMITER}dashboard`, { value: ['.*'], operator: '=~' });
    const filter: AdHocFilterWithLabels = { key: 'matchKey', operator: '=~', value: '.*', origin: 'dashboard' };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0].restorable).toBe(false);
    expect(result[0].matchAllFilter).toBe(true);
  });

  it('should mark matchAll filter as restorable when it differs from original', () => {
    const filtersVar = createVariable();
    const filter: AdHocFilterWithLabels = {
      key: 'key1',
      operator: '=~',
      value: '.*',
      values: ['.*'],
      origin: 'dashboard',
    };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0].restorable).toBe(true);
    expect(result[0].matchAllFilter).toBe(true);
  });

  it('should mark as not restorable when multi-values match original', () => {
    const filtersVar = createVariable();
    const filter: AdHocFilterWithLabels = {
      key: 'key2',
      operator: '=|',
      value: 'valA',
      values: ['valA', 'valB'],
      origin: 'dashboard',
    };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0].restorable).toBe(false);
    expect(result[0].matchAllFilter).toBe(false);
  });

  it('should mark as restorable when multi-values differ from original', () => {
    const filtersVar = createVariable();
    const filter: AdHocFilterWithLabels = {
      key: 'key2',
      operator: '=|',
      value: 'valA',
      values: ['valA', 'valC'],
      origin: 'dashboard',
    };

    const result = filtersVar.validateOriginFilters([filter]);

    expect(result[0].restorable).toBe(true);
    expect(result[0].matchAllFilter).toBe(false);
  });

  it('should handle multiple filters independently', () => {
    const filtersVar = createVariable();
    const filters: AdHocFilterWithLabels[] = [
      { key: 'key1', operator: '=', value: 'val1', origin: 'dashboard' },
      { key: 'key1', operator: '=', value: 'changed', origin: 'dashboard' },
      { key: 'noOrigin', operator: '=', value: 'x' },
    ];

    const result = filtersVar.validateOriginFilters(filters);

    expect(result[0].restorable).toBe(false);
    expect(result[1].restorable).toBe(true);
    expect(result[2]).toBe(filters[2]);
  });
});

const runRequestMock = {
  fn: jest.fn(),
};

let runRequestSet = false;

function setup(
  overrides?: Partial<AdHocFiltersVariableState>,
  filtersRequestEnricher?: FiltersRequestEnricher['enrichFiltersRequest'],
  scopesVariable?: ScopesVariable,
  useGetDrilldownsApplicability?: boolean
) {
  const getTagKeysSpy = jest.fn();
  const getTagValuesSpy = jest.fn();
  const getDrilldownsApplicabilitySpy = jest.fn();
  setDataSourceSrv({
    get() {
      return {
        getTagKeys(options: any) {
          getTagKeysSpy(options);
          return [{ text: 'Key 3', value: 'key3' }];
        },
        getTagValues(options: any) {
          getTagValuesSpy(options);
          return [{ text: 'val3' }, { text: 'val4' }];
        },
        getRef() {
          return { uid: 'my-ds-uid' };
        },
        ...(useGetDrilldownsApplicability && {
          getDrilldownsApplicability(options: any) {
            getDrilldownsApplicabilitySpy(options);
            return [
              { key: 'cluster', applicable: true },
              { key: 'container', applicable: true },
              { key: 'pod', applicable: false, reason: 'reason' },
              { key: 'static', applicable: false, origin: 'dashboard' },
            ];
          },
        }),
      };
    },
    getInstanceSettings() {
      return { uid: 'my-ds-uid' };
    },
  } as unknown as DataSourceSrv);

  // Workaround because you can only call setRunRequest once
  runRequestMock.fn = jest.fn();

  if (!runRequestSet) {
    runRequestSet = true;
    setRunRequest((ds: DataSourceApi, request: DataQueryRequest): Observable<PanelData> => {
      runRequestMock.fn(ds, request);
      return of({ series: [], state: LoadingState.Done, timeRange: getDefaultTimeRange() });
    });
  }

  const filtersVar = new AdHocFiltersVariable({
    datasource: { uid: 'my-ds-uid' },
    name: 'filters',
    filters: setTemplateSrvWithFilters([
      { key: 'key1', operator: '=', value: 'val1' },
      { key: 'key2', operator: '=', value: 'val2' },
    ]),
    ...overrides,
  });

  const timeRange = new SceneTimeRange();
  const variables: SceneVariable[] = [filtersVar];

  if (scopesVariable) {
    variables.push(scopesVariable);
  }

  const scene = new EmbeddedScene({
    $timeRange: timeRange,
    $variables: new SceneVariableSet({ variables }),
    controls: [new VariableValueSelectors({})],
    body: new SceneFlexLayout({
      children: [
        new SceneFlexItem({
          $data: new SceneQueryRunner({
            datasource: { uid: 'my-ds-uid' },
            queries: [
              {
                refId: 'A',
                expr: 'my_metric{}',
              },
            ],
          }),
          body: new SceneCanvasText({ text: 'hello' }),
        }),
      ],
    }),
  });

  if (filtersRequestEnricher) {
    (scene as EmbeddedScene & FiltersRequestEnricher).enrichFiltersRequest = filtersRequestEnricher;
  }

  act(() => {
    locationService.push('/');
  });

  const { unmount } = render(
    <TestContextProvider scene={scene}>
      <scene.Component model={scene} />
    </TestContextProvider>
  );

  return {
    scene,
    filtersVar,
    unmount,
    runRequest: runRequestMock.fn,
    getTagKeysSpy,
    getTagValuesSpy,
    getDrilldownsApplicabilitySpy,
    timeRange,
  };
}

function newScopesVariableFromScopeFilters(filters: ScopeSpecFilter[]) {
  const scopes: Scope[] = [testScope('Scope 1', filters)];

  const scopesVar = new ScopesVariable({});

  return {
    scopesVar,
    update: () => {
      act(() => {
        scopesVar.updateStateFromContext({ value: scopes, loading: false });
      });
    },
  };
}

describe('getOriginalFilters', () => {
  it('should reconstruct filters from stored original values', () => {
    const filtersVar = new AdHocFiltersVariable({
      datasource: { uid: 'my-ds-uid' },
      name: 'filters',
      filters: [],
    });

    filtersVar['_originalValues'].set(`key1${VALUE_KEY_DELIMITER}dashboard`, { value: ['val1'], operator: '=' });
    filtersVar['_originalValues'].set(`key2${VALUE_KEY_DELIMITER}scope`, { value: ['valA', 'valB'], operator: '=|' });
    filtersVar['_originalValues'].set(`key3${VALUE_KEY_DELIMITER}scope`, { value: ['valC'], operator: '=|' });

    const result = filtersVar.getOriginalFilters();

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({
      key: 'key1',
      origin: 'dashboard',
      value: 'val1',
      valueLabels: ['val1'],
      keyLabel: 'key1',
      operator: '=',
    });
    expect(result[1]).toEqual({
      key: 'key2',
      origin: 'scope',
      value: 'valA',
      values: ['valA', 'valB'],
      valueLabels: ['valA', 'valB'],
      keyLabel: 'key2',
      operator: '=|',
    });
    expect(result[2]).toEqual({
      key: 'key3',
      origin: 'scope',
      value: 'valC',
      values: ['valC'],
      valueLabels: ['valC'],
      keyLabel: 'key3',
      operator: '=|',
    });
  });
});

describe('setOriginalFilters', () => {
  it('should replace all original values from given filters', () => {
    const filtersVar = new AdHocFiltersVariable({
      datasource: { uid: 'my-ds-uid' },
      name: 'filters',
      filters: [],
    });

    filtersVar['_originalValues'].set(`old${VALUE_KEY_DELIMITER}dashboard`, { value: ['oldVal'], operator: '=' });

    filtersVar.setOriginalFilters([
      { key: 'newKey', operator: '!=', value: 'newVal', values: ['newVal'], origin: 'scope' },
    ]);

    expect(filtersVar['_originalValues'].has(`old${VALUE_KEY_DELIMITER}dashboard`)).toBe(false);
    expect(filtersVar['_originalValues'].get(`newKey${VALUE_KEY_DELIMITER}scope`)).toEqual({
      value: ['newVal'],
      operator: '!=',
    });
  });
});

describe('group-by', () => {
  describe('isFilterComplete', () => {
    it('returns true for groupBy filter with key and operator and empty value', () => {
      expect(
        isFilterComplete({ key: 'namespace', keyLabel: 'namespace', operator: 'groupBy', value: '', condition: '' })
      ).toBe(true);
    });

    it('returns false for regular filter with empty value', () => {
      expect(isFilterComplete({ key: 'key1', operator: '=', value: '', condition: '' })).toBe(false);
    });

    it('returns true for regular filter with non-empty value', () => {
      expect(isFilterComplete({ key: 'key1', operator: '=', value: 'val1', condition: '' })).toBe(true);
    });

    it('returns false when key or operator is missing even for groupBy', () => {
      expect(isFilterComplete({ key: '', operator: 'groupBy', value: '', condition: '' })).toBe(false);
      expect(isFilterComplete({ key: 'k', operator: '', value: '', condition: '' })).toBe(false);
    });

    it('returns false for regular filter with undefined or null value', () => {
      expect(
        isFilterComplete({ key: 'key1', operator: '=', value: undefined as unknown as string, condition: '' })
      ).toBe(false);
      expect(isFilterComplete({ key: 'key1', operator: '=', value: null as unknown as string, condition: '' })).toBe(
        false
      );
    });
  });

  describe('constructor', () => {
    it('drops origin filters that are missing a value', () => {
      const variable = new AdHocFiltersVariable({
        name: 'filters',
        datasource: { uid: 'test' },
        originFilters: [
          { key: 'complete', operator: '=', value: 'foo', origin: 'dashboard' },
          { key: 'incomplete', operator: '=', origin: 'dashboard' } as AdHocFilterWithLabels,
          { key: 'empty', operator: '=', value: '', origin: 'dashboard' },
          { key: 'groupBy', operator: 'groupBy', value: '', origin: 'dashboard' },
        ],
      });

      expect(variable.state.originFilters?.map((f) => f.key)).toEqual(['complete', 'groupBy']);
    });

    it('does not crash building the expression when saved origin filters are missing a value', () => {
      expect(
        () =>
          new AdHocFiltersVariable({
            name: 'filters',
            datasource: { uid: 'test' },
            originFilters: [{ key: 'broken', operator: '=', origin: 'dashboard' } as AdHocFilterWithLabels],
          })
      ).not.toThrow();
    });
  });

  describe('_addGroupByFilter', () => {
    it('appends a filter with operator groupBy and empty value', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        enableGroupBy: true,
        filters: setTemplateSrvWithFilters([{ key: 'key1', operator: '=', value: 'val1' }]),
      });
      variable.activate();

      variable._addGroupByFilter({ value: 'namespace', label: 'Namespace' });

      expect(variable.state.filters).toHaveLength(2);
      expect(variable.state.filters[1]).toEqual({
        key: 'namespace',
        keyLabel: 'Namespace',
        operator: 'groupBy',
        value: '',
        condition: '',
      });
    });
  });

  describe('_handleComboboxBackspace', () => {
    it('removes the specific groupBy filter when editing an existing pill', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        enableGroupBy: true,
        filters: setTemplateSrvWithFilters([]),
      });
      variable.activate();

      variable._addGroupByFilter({ value: 'namespace', label: 'Namespace' });
      variable._addGroupByFilter({ value: 'pod', label: 'Pod' });
      variable._addGroupByFilter({ value: 'container', label: 'Container' });

      const filterToRemove = variable.state.filters[1]; // Pod (middle one)
      variable._handleComboboxBackspace(filterToRemove);

      expect(variable.state.filters).toHaveLength(2);
      expect(variable.state.filters[0].key).toBe('namespace');
      expect(variable.state.filters[1].key).toBe('container');
    });

    it('removes the last groupBy filter when triggered from wip input', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        enableGroupBy: true,
        filters: setTemplateSrvWithFilters([]),
      });
      variable.activate();

      variable._addGroupByFilter({ value: 'namespace', label: 'Namespace' });
      variable._addGroupByFilter({ value: 'pod', label: 'Pod' });

      const wipFilter: AdHocFilterWithLabels = { key: '', value: '', operator: 'groupBy', condition: '' };
      variable._handleComboboxBackspace(wipFilter);

      expect(variable.state.filters).toHaveLength(1);
      expect(variable.state.filters[0].key).toBe('namespace');
    });
  });

  describe('_getGroupByKeys', () => {
    it('returns provider values when getGroupByKeysProvider returns replace true', async () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        enableGroupBy: true,
        filters: setTemplateSrvWithFilters([]),
        getGroupByKeysProvider: () =>
          Promise.resolve({
            replace: true,
            values: [
              { text: 'dim1', value: 'dim1' },
              { text: 'dim2', value: 'dim2' },
            ],
          }),
      });
      variable.activate();

      const keys = await variable._getGroupByKeys(null);

      expect(keys).toEqual([
        { label: 'dim1', value: 'dim1' },
        { label: 'dim2', value: 'dim2' },
      ]);
    });

    it('keys used in filters can be reused in groupBy', async () => {
      // A key that is already used as a (multi-value) filter should still be
      // offered as a groupBy option. We achieve this by not passing the current
      // filters to getGroupByKeys, so the datasource never excludes those keys.
      const getGroupByKeysSpy = jest.fn().mockResolvedValue([
        { text: 'cell', value: 'cell' },
        { text: 'namespace', value: 'namespace' },
      ]);
      setDataSourceSrv({
        get() {
          return {
            getGroupByKeys: getGroupByKeysSpy,
            getRef() {
              return { uid: 'test' };
            },
          };
        },
        getInstanceSettings() {
          return { uid: 'test' };
        },
      } as unknown as DataSourceSrv);

      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        enableGroupBy: true,
        filters: setTemplateSrvWithFilters([{ key: 'cell', operator: '=|', value: 'jg', values: ['jg', 'wr'] }]),
      });
      variable.activate();

      const keys = await variable._getGroupByKeys(null);

      // `cell` is still listed as a groupBy option even though it is filtered
      expect(keys).toContainEqual({ label: 'cell', value: 'cell' });
      // no filters are forwarded to the datasource, so it cannot exclude filtered keys
      expect(getGroupByKeysSpy).toHaveBeenCalledWith(expect.objectContaining({ filters: [] }));
    });
  });

  describe('isGroupByFilter', () => {
    it('returns true for groupBy operator', () => {
      expect(isGroupByFilter({ key: 'ns', operator: GROUP_BY_OPERATOR, value: '', condition: '' })).toBe(true);
    });

    it('returns false for regular operators', () => {
      expect(isGroupByFilter({ key: 'k', operator: '=', value: 'v', condition: '' })).toBe(false);
      expect(isGroupByFilter({ key: 'k', operator: '!=', value: 'v', condition: '' })).toBe(false);
      expect(isGroupByFilter({ key: 'k', operator: '=~', value: '.*', condition: '' })).toBe(false);
    });
  });

  describe('filterExpression excludes groupBy', () => {
    it('should not include groupBy entries in the filter expression', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([
          { key: 'host', operator: '=', value: 'web-1' },
          { key: 'region', operator: GROUP_BY_OPERATOR, value: '' },
        ]),
      });
      variable.activate();

      expect(variable.state.filterExpression).toBe('host="web-1"');
    });

    it('should produce an empty expression when only groupBy filters exist', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([
          { key: 'region', operator: GROUP_BY_OPERATOR, value: '' },
          { key: 'zone', operator: GROUP_BY_OPERATOR, value: '' },
        ]),
      });
      variable.activate();

      expect(variable.state.filterExpression).toBe('');
    });

    it('should update expression correctly when adding a groupBy alongside regular filters', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        enableGroupBy: true,
        filters: setTemplateSrvWithFilters([{ key: 'host', operator: '=', value: 'web-1' }]),
      });
      variable.activate();

      expect(variable.state.filterExpression).toBe('host="web-1"');

      variable._addGroupByFilter({ value: 'region', label: 'Region' });

      expect(variable.state.filterExpression).toBe('host="web-1"');
      expect(variable.state.filters).toHaveLength(2);
    });
  });

  describe('groupBy changes publish variable change events', () => {
    it('should publish SceneVariableValueChangedEvent when a groupBy filter is added', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        enableGroupBy: true,
        filters: setTemplateSrvWithFilters([]),
      });
      variable.activate();

      const events: SceneVariableValueChangedEvent[] = [];
      variable.subscribeToEvent(SceneVariableValueChangedEvent, (e) => events.push(e));

      variable._addGroupByFilter({ value: 'region', label: 'Region' });

      expect(events).toHaveLength(1);
    });

    it('should publish SceneVariableValueChangedEvent when groupBy filters are replaced', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'region', operator: GROUP_BY_OPERATOR, value: '' }]),
      });
      variable.activate();

      const events: SceneVariableValueChangedEvent[] = [];
      variable.subscribeToEvent(SceneVariableValueChangedEvent, (e) => events.push(e));

      variable.updateFilters([{ key: 'zone', operator: GROUP_BY_OPERATOR, value: '', condition: '' }]);

      expect(events).toHaveLength(1);
    });

    it('should publish SceneVariableValueChangedEvent when a groupBy filter is removed', () => {
      const groupByFilter: AdHocFilterWithLabels = {
        key: 'region',
        operator: GROUP_BY_OPERATOR,
        value: '',
        condition: '',
      };

      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'host', operator: '=', value: 'web-1' }]),
      });
      variable.activate();

      variable.setState({
        filters: [...variable.state.filters, groupByFilter],
      });

      const events: SceneVariableValueChangedEvent[] = [];
      variable.subscribeToEvent(SceneVariableValueChangedEvent, (e) => events.push(e));

      variable._removeFilter(groupByFilter);

      expect(events).toHaveLength(1);
    });

    it('should not publish event when groupBy filters are identical', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([{ key: 'region', operator: GROUP_BY_OPERATOR, value: '' }]),
      });
      variable.activate();

      const events: SceneVariableValueChangedEvent[] = [];
      variable.subscribeToEvent(SceneVariableValueChangedEvent, (e) => events.push(e));

      variable.updateFilters([{ key: 'region', operator: GROUP_BY_OPERATOR, value: '', condition: '' }]);

      expect(events).toHaveLength(0);
    });
  });

  describe('mixed filters and groupBy', () => {
    it('should correctly separate real filters from groupBy in the state', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([
          { key: 'host', operator: '=', value: 'web-1' },
          { key: 'region', operator: GROUP_BY_OPERATOR, value: '' },
          { key: 'env', operator: '!=', value: 'staging' },
          { key: 'zone', operator: GROUP_BY_OPERATOR, value: '' },
        ]),
      });
      variable.activate();

      const realFilters = variable.state.filters.filter((f) => !isGroupByFilter(f));
      const groupByFilters = variable.state.filters.filter((f) => isGroupByFilter(f));

      expect(realFilters).toHaveLength(2);
      expect(realFilters.map((f) => f.key)).toEqual(['host', 'env']);

      expect(groupByFilters).toHaveLength(2);
      expect(groupByFilters.map((f) => f.key)).toEqual(['region', 'zone']);

      expect(variable.state.filterExpression).toBe('host="web-1",env!="staging"');
    });

    it('should fire event when only groupBy changes in a mixed set', () => {
      const variable = new AdHocFiltersVariable({
        datasource: { uid: 'test' },
        applyMode: 'manual',
        filters: setTemplateSrvWithFilters([
          { key: 'host', operator: '=', value: 'web-1' },
          { key: 'region', operator: GROUP_BY_OPERATOR, value: '' },
        ]),
      });
      variable.activate();

      const events: SceneVariableValueChangedEvent[] = [];
      variable.subscribeToEvent(SceneVariableValueChangedEvent, (e) => events.push(e));

      variable.updateFilters([
        { key: 'host', operator: '=', value: 'web-1', condition: '' },
        { key: 'zone', operator: GROUP_BY_OPERATOR, value: '', condition: '' },
      ]);

      expect(events).toHaveLength(1);
      expect(variable.state.filterExpression).toBe('host="web-1"');
    });
  });

  describe('default group by (origin filters with operator groupBy)', () => {
    it('updateToMatchAll sets dismissedGroupBy on groupBy origin and marks siblings restorable', () => {
      const { filtersVar } = setup({
        filters: setTemplateSrvWithFilters([]),
        originFilters: [
          { key: 'cluster', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
          { key: 'region', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
        ],
        enableGroupBy: true,
      });

      act(() => {
        filtersVar.updateToMatchAll(filtersVar.state.originFilters![0]);
      });

      expect(filtersVar.state.originFilters).toHaveLength(2);
      const dismissed = filtersVar.state.originFilters!.find((f) => f.key === 'cluster')!;
      expect(dismissed.dismissedGroupBy).toBe(true);
      expect(dismissed.restorable).toBe(true);
      const sibling = filtersVar.state.originFilters!.find((f) => f.key === 'region')!;
      expect(sibling.restorable).toBe(true);
      expect(sibling.dismissedGroupBy).toBeUndefined();
    });

    it('restoreOriginalGroupBy restores all dismissed defaults and removes user group by', () => {
      const { filtersVar } = setup({
        filters: setTemplateSrvWithFilters([]),
        originFilters: [
          { key: 'cluster', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
          { key: 'region', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
        ],
        enableGroupBy: true,
      });

      act(() => {
        filtersVar.updateToMatchAll(filtersVar.state.originFilters![0]);
      });

      act(() => {
        filtersVar._addGroupByFilter({ value: 'service', label: 'service' });
      });

      expect(filtersVar.state.originFilters!.find((f) => f.key === 'cluster')!.dismissedGroupBy).toBe(true);
      expect(filtersVar.state.filters).toHaveLength(1);
      expect(filtersVar.state.filters[0].key).toBe('service');

      act(() => {
        filtersVar.restoreOriginalGroupBy();
      });

      const groupByOrigins = filtersVar.state.originFilters!.filter((f) => f.operator === 'groupBy');
      expect(groupByOrigins).toHaveLength(2);
      expect(groupByOrigins.map((f) => f.key).sort()).toEqual(['cluster', 'region']);
      expect(groupByOrigins.every((f) => !f.restorable)).toBe(true);
      expect(groupByOrigins.every((f) => !f.dismissedGroupBy)).toBe(true);
      expect(filtersVar.state.filters.filter((f) => f.operator === 'groupBy')).toHaveLength(0);
    });

    it('editing a groupBy origin key dismisses origin and adds user filter', () => {
      const { filtersVar } = setup({
        filters: setTemplateSrvWithFilters([]),
        originFilters: [
          { key: 'cluster', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
          { key: 'region', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
        ],
        enableGroupBy: true,
      });

      const clusterOrigin = filtersVar.state.originFilters![0];

      act(() => {
        filtersVar._updateFilter(clusterOrigin, { key: 'service', keyLabel: 'service' });
      });

      const dismissedCluster = filtersVar.state.originFilters!.find((f) => f.key === 'cluster')!;
      expect(dismissedCluster.dismissedGroupBy).toBe(true);
      expect(dismissedCluster.restorable).toBe(true);

      const regionSibling = filtersVar.state.originFilters!.find((f) => f.key === 'region')!;
      expect(regionSibling.restorable).toBe(true);

      expect(filtersVar.state.filters).toHaveLength(1);
      expect(filtersVar.state.filters[0].key).toBe('service');
      expect(filtersVar.state.filters[0].operator).toBe('groupBy');
      expect(filtersVar.state.filters[0].origin).toBeUndefined();
    });

    it('clearAll removes user groupBy filters along with adhoc filters', () => {
      const { filtersVar } = setup({
        filters: setTemplateSrvWithFilters([]),
        originFilters: [{ key: 'cluster', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' }],
        enableGroupBy: true,
      });

      act(() => {
        filtersVar._addGroupByFilter({ value: 'service', label: 'service' });
        filtersVar._addGroupByFilter({ value: 'pod', label: 'pod' });
      });

      expect(filtersVar.state.filters.filter((f) => f.operator === 'groupBy')).toHaveLength(2);

      act(() => {
        filtersVar.clearAll();
      });

      expect(filtersVar.state.filters.filter((f) => f.operator === 'groupBy')).toHaveLength(0);
      expect(filtersVar.state.originFilters![0].dismissedGroupBy).toBe(false);
      expect(filtersVar.state.originFilters![0].restorable).toBe(false);
    });

    describe('isGroupByRestorable', () => {
      it('returns false when there are no origin groupBy filters', () => {
        const { filtersVar } = setup({
          filters: setTemplateSrvWithFilters([]),
          originFilters: [{ key: 'cpu', operator: '=', value: 'val', origin: 'dashboard', condition: '' }],
          enableGroupBy: true,
        });

        expect(filtersVar.isGroupByRestorable()).toBe(false);
      });

      it('returns false when origin groupBy defaults are untouched and no user groupBys exist', () => {
        const { filtersVar } = setup({
          filters: setTemplateSrvWithFilters([]),
          originFilters: [
            { key: 'cluster', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
            { key: 'region', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
          ],
          enableGroupBy: true,
        });

        expect(filtersVar.isGroupByRestorable()).toBe(false);
      });

      it('returns true when a groupBy origin is dismissed', () => {
        const { filtersVar } = setup({
          filters: setTemplateSrvWithFilters([]),
          originFilters: [
            { key: 'cluster', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
            { key: 'region', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' },
          ],
          enableGroupBy: true,
        });

        act(() => {
          filtersVar.updateToMatchAll(filtersVar.state.originFilters![0]);
        });

        expect(filtersVar.isGroupByRestorable()).toBe(true);
      });

      it('returns true when a user-added groupBy exists even if defaults are untouched', () => {
        const { filtersVar } = setup({
          filters: setTemplateSrvWithFilters([]),
          originFilters: [{ key: 'cluster', operator: 'groupBy', value: '', origin: 'dashboard', condition: '' }],
          enableGroupBy: true,
        });

        act(() => {
          filtersVar._addGroupByFilter({ value: 'service', label: 'service' });
        });

        expect(filtersVar.isGroupByRestorable()).toBe(true);
      });
    });
  });

  describe('combobox test ids and control ids', () => {
    function setupGroupByScene() {
      return setup({
        layout: 'combobox',
        enableGroupBy: true,
        filters: setTemplateSrvWithFilters([
          { key: 'key1', operator: '=', value: 'val1' },
          { key: 'region', operator: GROUP_BY_OPERATOR, value: '' },
        ]),
      });
    }

    it('renders test ids for the wip inputs, pills and clear all button', () => {
      setupGroupByScene();

      expect(screen.getByTestId('data-testid ad hoc filters combobox filter input')).toBe(getAdHocInputElement());
      expect(screen.getByTestId('data-testid ad hoc filters combobox group by input')).toBe(
        screen.getByPlaceholderText('+ key')
      );
      expect(screen.getByTestId('data-testid ad hoc filters combobox filter pill key1')).toBe(
        screen.getByRole('button', { name: 'Edit filter with key key1' })
      );
      expect(screen.getByTestId('data-testid ad hoc filters combobox filter pill remove key1')).toBe(
        screen.getByRole('button', { name: 'Remove filter with key key1' })
      );
      expect(screen.getByTestId('data-testid ad hoc filters combobox group by pill region')).toBe(
        screen.getByRole('button', { name: 'Group by region' })
      );
      expect(screen.getByTestId('data-testid ad hoc filters combobox group by pill remove region')).toBe(
        screen.getByRole('button', { name: 'Remove group by region' })
      );
      expect(screen.getByTestId('data-testid ad hoc filters combobox clear all button')).toBe(
        screen.getByRole('button', { name: 'Clear all' })
      );
    });

    it('renders a test id for the operator pill in filter edit mode', async () => {
      setupGroupByScene();

      await userEvent.click(screen.getByRole('button', { name: 'Edit filter with key key1' }));

      expect(screen.getByTestId('data-testid ad hoc filters combobox operator pill')).toBe(
        screen.getByRole('button', { name: 'Edit filter operator', hidden: true })
      );
    });

    it('gives the group by input a distinct id and keeps the control id on the filter input', () => {
      const { filtersVar } = setupGroupByScene();
      const controlId = getVariableControlId(filtersVar.state.type, filtersVar.state.key);

      expect(getAdHocInputElement()).toHaveAttribute('id', controlId);
      expect(screen.getByPlaceholderText('+ key')).toHaveAttribute('id', `${controlId}-group-by`);
      expect(document.querySelectorAll(`[id="${controlId}"]`)).toHaveLength(1);
      expect(screen.getByLabelText(filtersVar.state.name)).toBe(getAdHocInputElement());
    });
  });

  describe('grouped options initial scroll visibility', () => {
    const origGetBoundingClientRect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');
    const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    const origScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
    const origClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    const origScrollTo = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTo');
    const origResizeObserver = globalThis.ResizeObserver;

    beforeAll(() => {
      // Simulate the 38px loading placeholder measurement on initial open alongside a long (>300px) option list
      Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          width: 200,
          height: 38,
          top: 0,
          left: 0,
          bottom: 38,
          right: 200,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
      });
      Object.defineProperty(Element.prototype, 'scrollTo', {
        configurable: true,
        value(options?: ScrollToOptions) {
          if (typeof options === 'object' && options?.top !== undefined) {
            (this as HTMLElement).scrollTop = options.top;
          }
        },
      });
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 38 });
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 200 });
      Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 760 });
      Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 38 });
      globalThis.ResizeObserver = class {
        public observe() {}
        public unobserve() {}
        public disconnect() {}
      } as unknown as typeof ResizeObserver;
    });

    afterAll(() => {
      if (origGetBoundingClientRect) {
        Object.defineProperty(Element.prototype, 'getBoundingClientRect', origGetBoundingClientRect);
      }
      if (origOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', origOffsetHeight);
      }
      if (origOffsetWidth) {
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origOffsetWidth);
      }
      if (origScrollHeight) {
        Object.defineProperty(HTMLElement.prototype, 'scrollHeight', origScrollHeight);
      }
      if (origClientHeight) {
        Object.defineProperty(HTMLElement.prototype, 'clientHeight', origClientHeight);
      }
      if (origScrollTo) {
        Object.defineProperty(Element.prototype, 'scrollTo', origScrollTo);
      } else {
        delete (Element.prototype as unknown as Record<string, unknown>).scrollTo;
      }
      globalThis.ResizeObserver = origResizeObserver;
    });

    it('keeps the first group label visible at scrollTop 0 when opening a long list of grouped options', async () => {
      const groupedKeys = [
        ...Array.from({ length: 10 }, (_, idx) => ({
          text: `person_${idx}`,
          value: `person_${idx}`,
          group: 'People',
        })),
        ...Array.from({ length: 10 }, (_, idx) => ({
          text: `animal_${idx}`,
          value: `animal_${idx}`,
          group: 'Animals',
        })),
      ];

      let resolveKeys!: (value: { replace: boolean; values: typeof groupedKeys }) => void;

      setup({
        layout: 'combobox',
        getTagKeysProvider: () =>
          new Promise((resolve) => {
            resolveKeys = resolve;
          }),
      });

      const input = await screen.findByTestId('data-testid ad hoc filters combobox filter input');
      await userEvent.click(input);
      await screen.findByText('Loading options...');

      await act(async () => {
        resolveKeys({
          replace: true,
          values: groupedKeys,
        });
      });

      const groupLabel = await screen.findByText('People');
      expect(groupLabel).toBeInTheDocument();

      const listbox = await screen.findByRole('listbox');
      const dropdownWrapper = listbox.parentElement as HTMLElement;
      expect(dropdownWrapper.scrollTop).toBe(0);
    });
  });
});
