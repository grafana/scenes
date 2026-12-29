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

  const mixedFrame: DataFrame = {
    fields: [
      { name: 'Time', values: [], config: {}, type: FieldType.time },
      { name: 'Number1', values: [], config: {}, type: FieldType.number },
      { name: 'Number2', values: [], config: {}, type: FieldType.number },
      { name: 'Boolean1', values: [], config: {}, type: FieldType.boolean },
      { name: 'Enum1', values: [], config: {}, type: FieldType.enum },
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

  describe('with boolean and enum series', () => {
    it('should hide only the clicked series when appending with no series isolated', () => {
      const fieldConfig: FieldConfigSource = { defaults: {}, overrides: [] };

      const config = seriesVisibilityConfigFactory(
        'Number1',
        SeriesVisibilityChangeMode.AppendToSelection,
        fieldConfig,
        [mixedFrame]
      );

      expect(config.overrides[0].matcher.options.names).toEqual(['Number2', 'Boolean1', 'Enum1']);
    });

    it('should keep boolean and enum series hidden when appending a numeric series to an isolated one', () => {
      const fieldConfig: FieldConfigSource = { defaults: {}, overrides: [] };

      const isolated = seriesVisibilityConfigFactory(
        'Number1',
        SeriesVisibilityChangeMode.ToggleSelection,
        fieldConfig,
        [mixedFrame]
      );
      const config = seriesVisibilityConfigFactory('Number2', SeriesVisibilityChangeMode.AppendToSelection, isolated, [
        mixedFrame,
      ]);

      expect(config.overrides[0]?.matcher.options.names).toEqual(['Number1', 'Number2']);
    });

    it('should leave a boolean series hidden from the legend visible in the graph when isolating another series', () => {
      const legendHidden = {
        matcher: { id: FieldMatcherID.byName, options: 'Boolean1' },
        properties: [{ id: 'custom.hideFrom', value: { legend: true, viz: false, tooltip: false } }],
      };
      const fieldConfig: FieldConfigSource = { defaults: {}, overrides: [legendHidden] };

      const config = seriesVisibilityConfigFactory('Number1', SeriesVisibilityChangeMode.ToggleSelection, fieldConfig, [
        mixedFrame,
      ]);

      expect(config.overrides[1].matcher.options.names).toEqual(['Number1', 'Boolean1']);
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

    it('should clear overrides when all numeric, boolean and enum series are selected', () => {
      const fieldConfig: FieldConfigSource = { defaults: {}, overrides: [] };

      const config = seriesVisibilityConfigFactory(
        ['Number1', 'Number2', 'Boolean1', 'Enum1'],
        setExactly,
        fieldConfig,
        [mixedFrame]
      );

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
});
