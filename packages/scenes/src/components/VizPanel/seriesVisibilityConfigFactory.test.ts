import { DataFrame, FieldConfigSource, FieldMatcherID, FieldType } from '@grafana/data';
import { SeriesVisibilityChangeMode } from '@grafana/ui';

import { seriesVisibilityConfigFactory } from './seriesVisibilityConfigFactory';

describe('seriesVisibilityConfigFactory', () => {
  const frame1: DataFrame = {
    fields: [
      { name: 'field1', values: [], config: {}, type: FieldType.string },
      { name: 'field2', values: [], config: {}, type: FieldType.string },
      { name: 'field3', values: [], config: {}, type: FieldType.string },
    ],
    length: 0,
  };

  it('should create config override to hide others', () => {
    const fieldConfig: FieldConfigSource = { defaults: {}, overrides: [] };

    const config = seriesVisibilityConfigFactory('field1', SeriesVisibilityChangeMode.ToggleSelection, fieldConfig, [
      frame1,
    ]);

    expect(config.overrides).toEqual([
      {
        __systemRef: 'hideSeriesFrom',
        matcher: {
          id: FieldMatcherID.byNames,
          options: { mode: 'exclude', names: ['field1'], prefix: 'All except:', readOnly: true },
        },
        properties: [
          {
            id: 'custom.hideFrom',
            value: { viz: true, legend: false, tooltip: true },
          },
        ],
      },
    ]);

    // toggling again should remove it
    const config2 = seriesVisibilityConfigFactory('field1', SeriesVisibilityChangeMode.ToggleSelection, config, [
      frame1,
    ]);

    expect(config2.overrides).toEqual([]);
  });

  it('should add correctly', () => {
    const fieldConfig = {
      defaults: {},
      overrides: [
        {
          __systemRef: 'hideSeriesFrom',
          matcher: {
            id: FieldMatcherID.byNames,
            options: { mode: 'exclude', names: ['field1'], prefix: 'All except:', readOnly: true },
          },
          properties: [
            {
              id: 'custom.hideFrom',
              value: { viz: true, legend: false, tooltip: true },
            },
          ],
        },
      ],
    };

    const config = seriesVisibilityConfigFactory('field2', SeriesVisibilityChangeMode.AppendToSelection, fieldConfig, [
      frame1,
    ]);

    expect(config.overrides[0].matcher.options).toEqual({
      mode: 'exclude',
      names: ['field1', 'field2'],
      prefix: 'All except:',
      readOnly: true,
    });
  });

  describe('SetExactly mode', () => {
    const setExactly = 'setExactly' as SeriesVisibilityChangeMode;

    const numericFrame: DataFrame = {
      fields: [
        { name: 'field1', values: [], config: {}, type: FieldType.number },
        { name: 'field2', values: [], config: {}, type: FieldType.number },
        { name: 'field3', values: [], config: {}, type: FieldType.number },
      ],
      length: 0,
    };

    it('should create override showing only the given series', () => {
      const fieldConfig: FieldConfigSource = { defaults: {}, overrides: [] };

      const config = seriesVisibilityConfigFactory(['field1', 'field2'], setExactly, fieldConfig, [numericFrame]);

      expect(config.overrides).toEqual([
        {
          __systemRef: 'hideSeriesFrom',
          matcher: {
            id: FieldMatcherID.byNames,
            options: { mode: 'exclude', names: ['field1', 'field2'], prefix: 'All except:', readOnly: true },
          },
          properties: [
            {
              id: 'custom.hideFrom',
              value: { viz: true, legend: false, tooltip: true },
            },
          ],
        },
      ]);
    });

    it('should clear overrides when null is passed', () => {
      const fieldConfig = {
        defaults: {},
        overrides: [
          {
            __systemRef: 'hideSeriesFrom',
            matcher: {
              id: FieldMatcherID.byNames,
              options: { mode: 'exclude', names: ['field1'], prefix: 'All except:', readOnly: true },
            },
            properties: [{ id: 'custom.hideFrom', value: { viz: true, legend: false, tooltip: true } }],
          },
        ],
      };

      const config = seriesVisibilityConfigFactory(null, setExactly, fieldConfig, [numericFrame]);

      expect(config.overrides).toEqual([]);
    });

    it('should clear overrides when all series are selected', () => {
      const fieldConfig: FieldConfigSource = { defaults: {}, overrides: [] };

      const config = seriesVisibilityConfigFactory(['field1', 'field2', 'field3'], setExactly, fieldConfig, [
        numericFrame,
      ]);

      expect(config.overrides).toEqual([]);
    });

    it('should preserve non-hideSeriesFrom overrides', () => {
      const customOverride = {
        matcher: { id: FieldMatcherID.byName, options: 'field1' },
        properties: [{ id: 'color', value: { mode: 'fixed', fixedColor: 'red' } }],
      };
      const fieldConfig: FieldConfigSource = { defaults: {}, overrides: [customOverride] };

      const config = seriesVisibilityConfigFactory(['field1'], setExactly, fieldConfig, [numericFrame]);

      expect(config.overrides).toHaveLength(2);
      expect(config.overrides[0]).toEqual(customOverride);
      expect(config.overrides[1]).toHaveProperty('__systemRef', 'hideSeriesFrom');
    });
  });

  describe('overrides that hide series from the legend', () => {
    const numberFrame: DataFrame = {
      fields: [
        { name: 'A', values: [], config: {}, type: FieldType.number },
        { name: 'B', values: [], config: {}, type: FieldType.number },
        { name: 'C', values: [], config: {}, type: FieldType.number },
      ],
      length: 0,
    };

    const hideFromLegend = (matcher: { id: string; options?: unknown }) => ({
      matcher,
      properties: [{ id: 'custom.hideFrom', value: { legend: true, tooltip: false, viz: false } }],
    });

    const toggle = (fieldConfig: FieldConfigSource) =>
      seriesVisibilityConfigFactory('A', SeriesVisibilityChangeMode.ToggleSelection, fieldConfig, [numberFrame]);

    const shownNames = (config: FieldConfigSource) =>
      config.overrides[config.overrides.length - 1].matcher.options.names;

    it('keeps series hidden by a valid override hidden when isolating a series', () => {
      const config = toggle({ defaults: {}, overrides: [hideFromLegend({ id: FieldMatcherID.byName, options: 'B' })] });

      expect(shownNames(config)).toEqual(['A', 'B']);
    });

    it.each([
      ['an unknown matcher id', { id: 'byNamePattern', options: 'B' }],
      ['byNames without options', { id: FieldMatcherID.byNames }],
    ])('ignores an override with %s', (_, matcher) => {
      const config = toggle({ defaults: {}, overrides: [hideFromLegend(matcher)] });

      expect(shownNames(config)).toEqual(['A']);
    });
  });
});
