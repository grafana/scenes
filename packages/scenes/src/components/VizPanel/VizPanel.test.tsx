import React from 'react';

import {
  FieldConfigProperty,
  FieldConfigSource,
  FieldMatcherID,
  FieldType,
  LoadingState,
  PanelPlugin,
  getDefaultTimeRange,
  standardEditorsRegistry,
  standardFieldConfigEditorRegistry,
  toDataFrame,
  PanelPluginDataSupport,
  AlertState,
  type AlertStateInfo,
  PanelData,
  PanelProps,
  toUtc,
  DataTransformerConfig,
  DataTopic,
  CustomTransformOperator,
  DataFrame,
} from '@grafana/data';
import * as grafanaData from '@grafana/data';
import { Observable, map as rxMap } from 'rxjs';
import { getPanelPlugin } from '../../../utils/test/__mocks__/pluginMocks';

import { VizPanel, VizPanelState } from './VizPanel';
import { SceneDataNode } from '../../core/SceneDataNode';
import { SceneObjectBase } from '../../core/SceneObjectBase';
import { SeriesVisibilityChangeMode } from '@grafana/ui';
import { SceneTimeRange } from '../../core/SceneTimeRange';
import { act, render, screen, waitFor } from '@testing-library/react';
import { RefreshEvent } from '@grafana/runtime';
import { VizPanelMenu } from './VizPanelMenu';
import { SceneDataTransformer } from '../../querying/SceneDataTransformer';
import { EmptyDataNode } from '../../variables/interpolation/defaults';
import { mockTransformationsRegistry } from '../../utils/mockTransformationsRegistry';
import { SceneQueryRunner } from '../../querying/SceneQueryRunner';
import { SceneVariableSet } from '../../variables/sets/SceneVariableSet';
import { TestVariable } from '../../variables/variants/TestVariable';
import { AdHocFiltersVariable } from '../../variables/adhoc/AdHocFiltersVariable';

let pluginToLoad: PanelPlugin | undefined;
/** Plugins the import cache holds per id, for the tests that need it to answer differently per plugin. */
let mockPluginCache: Record<string, PanelPlugin | undefined> = {};
let mockImportPanelPlugin: jest.Mock = jest.fn(() => Promise.resolve(undefined));

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  getPluginImportUtils: () => ({
    getPanelPluginFromCache: jest.fn((pluginId: string) => mockPluginCache[pluginId] ?? pluginToLoad),
    importPanelPlugin: (pluginId: string) => mockImportPanelPlugin(pluginId),
  }),
}));

jest.mock('react-use', () => ({
  ...jest.requireActual('react-use'),
  useMeasure: () => [() => {}, { width: 500, height: 500 }],
}));

const doublerTransformation = {
  id: 'doubler',
  name: 'doubler',
  operator: () => (source: Observable<DataFrame[]>) =>
    source.pipe(
      rxMap((frames) =>
        frames.map((frame) => ({
          ...frame,
          fields: frame.fields.map((field) => ({ ...field, values: field.values.map((v) => v * 2) })),
        }))
      )
    ),
};

interface OptionsPlugin1 {
  showThresholds: boolean;
  option2?: string;
  sortBy?: string[];
}

interface FieldConfigPlugin1 {
  customProp?: boolean;
  customProp2?: boolean;
  customProp3?: string;
  junkProp?: boolean;
}

let panelProps: PanelProps | undefined;
let panelRenderCount = 0;

function getTestPlugin1(dataSupport?: PanelPluginDataSupport) {
  let pluginToLoad = getPanelPlugin(
    {
      id: 'custom-plugin-id',
    },
    (props) => {
      panelProps = props;
      panelRenderCount++;
      return <div>My custom panel</div>;
    }
  );

  pluginToLoad.meta.info.version = '1.0.0';
  pluginToLoad.meta.skipDataQuery = false;

  if (dataSupport) {
    pluginToLoad.setDataSupport(dataSupport);
  }

  pluginToLoad.setPanelOptions((builder) => {
    builder.addBooleanSwitch({
      name: 'Show thresholds',
      path: 'showThresholds',
      defaultValue: true,
    });
    builder.addTextInput({
      name: 'option2',
      path: 'option2',
      defaultValue: undefined,
    });
  });

  pluginToLoad.useFieldConfig({
    standardOptions: {
      [FieldConfigProperty.Unit]: {
        defaultValue: 'flop',
      },
      [FieldConfigProperty.Decimals]: {
        defaultValue: 2,
      },
    },
    useCustomConfig: (builder) => {
      builder.addBooleanSwitch({
        name: 'CustomProp',
        path: 'customProp',
        defaultValue: false,
      });
      builder.addBooleanSwitch({
        name: 'customProp2',
        path: 'customProp2',
        defaultValue: false,
      });
      builder.addTextInput({
        name: 'customProp3',
        path: 'customProp3',
      });
      builder.addTextInput({
        name: 'Hide from',
        path: 'hideFrom',
      });
    },
  });

  pluginToLoad.setMigrationHandler((panel) => {
    if (panel.fieldConfig.defaults.custom) {
      panel.fieldConfig.defaults.custom.customProp2 = true;
    }

    return { option2: 'hello' };
  });

  return pluginToLoad;
}

function getTestPlugin2(dataSupport?: PanelPluginDataSupport) {
  let pluginToLoad = getPanelPlugin(
    {
      id: 'custom2-plugin-id',
    },
    (props) => {
      panelProps = props;
      panelRenderCount++;
      return <div>My custom2 panel</div>;
    }
  );

  pluginToLoad.meta.info.version = '2.0.0';
  pluginToLoad.meta.skipDataQuery = false;

  if (dataSupport) {
    pluginToLoad.setDataSupport(dataSupport);
  }

  pluginToLoad.setPanelOptions((builder) => {
    builder.addBooleanSwitch({
      name: 'Show thresholds',
      path: 'showThresholds',
      defaultValue: false,
    });
    builder.addTextInput({
      name: 'option2',
      path: 'option2',
      defaultValue: undefined,
    });
  });

  pluginToLoad.useFieldConfig({
    standardOptions: {
      [FieldConfigProperty.Unit]: {
        defaultValue: 'flop',
      },
      [FieldConfigProperty.Decimals]: {
        defaultValue: 2,
      },
    },
    useCustomConfig: (builder) => {
      builder.addBooleanSwitch({
        name: 'CustomPropInOtherPlugin',
        path: 'customPropInOtherPlugin',
        defaultValue: false,
      });
      builder.addBooleanSwitch({
        name: 'customProp2InOtherPlugin',
        path: 'customProp2InOtherPlugin',
        defaultValue: false,
      });
      builder.addTextInput({
        name: 'customProp3',
        path: 'customProp3',
      });
      builder.addTextInput({
        name: 'Hide from',
        path: 'hideFrom',
      });
    },
  });

  return pluginToLoad;
}

function getTestPlugin3(transformations: DataTransformerConfig[] | undefined) {
  let pluginToLoad = getPanelPlugin(
    {
      id: 'custom3-plugin-id',
    },
    (props) => {
      panelProps = props;
      panelRenderCount++;
      return <div>My custom3 panel</div>;
    }
  );

  pluginToLoad.meta.info.version = '3.0.0';
  pluginToLoad.meta.skipDataQuery = false;

  pluginToLoad.setPanelChangeHandler((panel) => {
    if (transformations) {
      panel.transformations = transformations;
    }

    return {};
  });

  return pluginToLoad;
}

describe('VizPanel', () => {
  beforeAll(() => {
    standardEditorsRegistry.setInit(() => {
      return [
        {
          id: 'boolean',
          name: 'Boolean',
          editor: () => <div>Boolean</div>,
        },
        {
          id: 'text',
          name: 'Text',
          editor: () => <div>Text</div>,
        },
      ];
    });

    standardFieldConfigEditorRegistry.setInit(() => {
      return [
        {
          id: 'unit',
          path: 'unit',
          name: 'Unit',
          description: 'Value units',
          editor: () => null,
          override: () => null,
          process: (value) => value,
          shouldApply: () => true,
        },
        {
          id: 'decimals',
          path: 'decimals',
          name: 'Decimals',
          description: 'Number of decimal to be shown for a value',
          editor: () => null,
          override: () => null,
          process: (value) => value,
          shouldApply: () => true,
        },
        {
          id: 'color',
          path: 'color',
          name: 'Color',
          description: 'Color of the series',
          editor: () => null,
          override: () => null,
          process: (value) => value,
          shouldApply: () => true,
        },
      ];
    });

    global.ResizeObserver = class {
      // eslint-disable-next-line @typescript-eslint/explicit-member-accessibility
      observe() {}
      // eslint-disable-next-line @typescript-eslint/explicit-member-accessibility
      unobserve() {}
      // eslint-disable-next-line @typescript-eslint/explicit-member-accessibility
      disconnect() {}
    };
  });

  describe('when activated', () => {
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeAll(async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        fieldConfig: {
          defaults: { custom: { junkProp: true } },
          overrides: [],
        },
      });

      pluginToLoad = getTestPlugin1();
      panel.activate();
    });

    it('load plugin', () => {
      expect(panel.getPlugin()).toBe(pluginToLoad);
    });

    it('should call panel migration handler', () => {
      expect(panel.state.options.option2).toEqual('hello');
      expect(panel.state.fieldConfig.defaults.custom?.customProp2).toEqual(true);
    });

    it('should apply option defaults', () => {
      expect(panel.state.options.showThresholds).toEqual(true);
    });

    it('should apply fieldConfig defaults', () => {
      expect(panel.state.fieldConfig.defaults.unit).toBe('flop');
      expect(panel.state.fieldConfig.defaults.custom!.customProp).toBe(false);
    });

    it('should should remove props that are not defined for plugin', () => {
      expect(panel.state.fieldConfig.defaults.custom?.junkProp).toEqual(undefined);
    });
  });

  describe('When changing plugin', () => {
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeEach(async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        fieldConfig: {
          defaults: { custom: { customProp: true } },
          overrides: [],
        },
      });

      pluginToLoad = getTestPlugin1();
      panel.activate();
    });

    it('Should successfully change from one viz type to another', async () => {
      expect(panel.state.pluginId).toBe('custom-plugin-id');
      expect(panel.state.pluginVersion).toBe('1.0.0');
      pluginToLoad = getTestPlugin2();
      await panel.changePluginType('custom2-plugin-id', undefined, panel.state.fieldConfig);

      expect(panel.state.pluginId).toBe('custom2-plugin-id');
      expect(panel.state.pluginVersion).toBe('2.0.0');
    });

    it('Should change to new plugin with default options/fieldconfig', async () => {
      expect(panel.state.fieldConfig.defaults.custom).toHaveProperty('customProp');
      expect(panel.state.fieldConfig.defaults.custom).toHaveProperty('customProp2');
      expect(panel.state.options.showThresholds).toBe(true);

      pluginToLoad = getTestPlugin2();
      await panel.changePluginType('custom2-plugin-id');

      expect(Object.keys(panel.state.fieldConfig.defaults.custom!).length).toBe(2);
      expect(panel.state.fieldConfig.defaults.custom).toHaveProperty('customPropInOtherPlugin');
      expect(panel.state.fieldConfig.defaults.custom).toHaveProperty('customProp2InOtherPlugin');
      expect(panel.state.options.showThresholds).toBe(false);
    });

    it('Should overwrite options/fieldConfig when they exist', async () => {
      const overwriteOptions = {
        showThresholds: true,
      };

      const overwriteFieldConfig = panel.state.fieldConfig;
      overwriteFieldConfig.defaults.unit = 'test';

      pluginToLoad = getTestPlugin2();
      await panel.changePluginType('custom2-plugin-id', overwriteOptions, overwriteFieldConfig);

      expect(panel.state.options.showThresholds).toBe(true);
      expect(panel.state.fieldConfig.defaults.unit).toBe('test');
      expect(panel.state.fieldConfig.defaults.decimals).toBe(2);
      expect(panel.state.fieldConfig.defaults.custom).toHaveProperty('customPropInOtherPlugin');
    });

    it('Should set options from plugins onPanelTypeChanged', async () => {
      const overwriteOptions = {
        showThresholds: true,
      };

      const overwriteFieldConfig = panel.state.fieldConfig;
      overwriteFieldConfig.defaults.unit = 'test';

      pluginToLoad = getTestPlugin2();
      pluginToLoad.onPanelTypeChanged = () => {
        return { showThresholds: true, option2: 'hello' };
      };
      await panel.changePluginType('custom2-plugin-id', overwriteOptions, overwriteFieldConfig);

      expect(panel.state.options.showThresholds).toBe(true);
      expect(panel.state.options.option2).toBe('hello');
    });

    it('Should apply fieldConfig updates from onPanelTypeChanged even when applyFieldConfig runs mid-load', async () => {
      const nextPlugin = getTestPlugin2();
      const prevImportPanelPlugin = mockImportPanelPlugin;
      let resolveImport: (plugin: PanelPlugin) => void = () => {};
      pluginToLoad = undefined;
      mockImportPanelPlugin = jest.fn(
        () =>
          new Promise<PanelPlugin>((resolve) => {
            resolveImport = (plugin) => {
              pluginToLoad = plugin;
              resolve(plugin);
            };
          })
      );

      const prevUnit = panel.state.fieldConfig.defaults.unit;
      expect(prevUnit).not.toBe('percent');

      nextPlugin.onPanelTypeChanged = (panelModel) => {
        expect(panel.state.fieldConfig.defaults.unit).toBe(prevUnit);
        panelModel.fieldConfig.defaults.unit = 'percent';
        expect(panel.state.fieldConfig.defaults.unit).toBe(prevUnit);
        return { showThresholds: true };
      };

      const rawData: PanelData = {
        state: LoadingState.Done,
        series: [
          toDataFrame({
            fields: [{ name: 'value', type: FieldType.number, values: [10, 20] }],
          }),
        ],
        timeRange: getDefaultTimeRange(),
      };

      try {
        const changePromise = panel.changePluginType('custom2-plugin-id');
        // Simulate a render populating _dataWithFieldConfig before plugin loading finishes
        const midLoadData = panel.applyFieldConfig(rawData);
        expect(midLoadData.series[0].fields[0].config.unit).not.toBe('percent');

        resolveImport(nextPlugin);
        await changePromise;

        expect(panel.state.fieldConfig.defaults.unit).toBe('percent');
        const finalData = panel.applyFieldConfig(rawData);
        expect(finalData.series[0].fields[0].config.unit).toBe('percent');
      } finally {
        mockImportPanelPlugin = prevImportPanelPlugin;
      }
    });

    it('Should preserve fieldConfig when the new plugin has no onPanelTypeChanged handler', async () => {
      const nextPlugin = getTestPlugin2();
      delete nextPlugin.onPanelTypeChanged;
      const prevImportPanelPlugin = mockImportPanelPlugin;
      pluginToLoad = nextPlugin;
      mockImportPanelPlugin = jest.fn(async () => nextPlugin);

      try {
        await panel.changePluginType('custom2-plugin-id');
        expect(panel.state.pluginId).toBe('custom2-plugin-id');
        expect(panel.state.fieldConfig.defaults.unit).toBe('flop');
        expect(panel.state.fieldConfig.defaults.decimals).toBe(2);
        expect(panel.state.fieldConfig.defaults.custom).toEqual({
          customPropInOtherPlugin: false,
          customProp2InOtherPlugin: false,
        });
      } finally {
        mockImportPanelPlugin = prevImportPanelPlugin;
      }
    });
  });

  describe('getLegacyPanelId', () => {
    it('should return panel id', () => {
      const panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        key: 'panel-12',
      });

      expect(panel.getLegacyPanelId()).toBe(12);
    });

    it('should return panel id for a panel in a clone chain', () => {
      const panels = [
        new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          key: 'panel-clone-0/panel-12-clone-1',
        }),
        new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          key: 'panel-12-clone-1',
        }),
        new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          key: 'panel-clone-0/grid-item-5/panel-12-clone-1',
        }),
        new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          key: 'panel-12-clone-0',
        }),
        new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          key: 'panel-12-clone-12',
        }),
      ];

      panels.forEach((panel) => {
        expect(panel.getLegacyPanelId()).toBe(12);
      });
    });
  });

  describe('clone', () => {
    it('Clone should ignore instanceState', () => {
      const panel = new VizPanel({ key: 'panel-12' });
      const instanceState = { prop: 'hello' };

      panel.getPanelContext().onInstanceStateChange!(instanceState);

      const clone = panel.clone();
      expect(clone.state._pluginInstanceState).toBeUndefined();
    });
  });

  describe('updating options', () => {
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeEach(async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        fieldConfig: {
          defaults: { custom: { junkProp: true } },
          overrides: [],
        },
      });

      pluginToLoad = getTestPlugin1();
      panel.activate();
    });

    test('should update partial options by merging with existing', () => {
      panel.onOptionsChange({
        option2: 'updated option',
      });

      expect(panel.state.options.showThresholds).toBe(true);
      expect(panel.state.options.option2).toBe('updated option');
    });

    test('should update partial options values to undefined value', () => {
      panel.onOptionsChange({
        option2: 'updated option',
      });
      panel.onOptionsChange({
        option2: undefined,
      });

      expect(panel.state.options.showThresholds).toBe(true);
      expect(panel.state.options.option2).toBe(undefined);
    });

    test('should always allow overriding array values', () => {
      panel.onOptionsChange({ sortBy: ['asc'] });
      expect(panel.state.options.sortBy).toEqual(['asc']);

      panel.onOptionsChange({ sortBy: ['desc'] });
      expect(panel.state.options.sortBy).toEqual(['desc']);

      panel.onOptionsChange({ sortBy: [] });
      expect(panel.state.options.sortBy).toEqual([]);
    });

    test('should update partial options without merging', () => {
      panel.onOptionsChange({
        option2: 'updated option',
      });

      expect(panel.state.options.showThresholds).toBe(true);
      expect(panel.state.options.option2).toBe('updated option');

      panel.onOptionsChange({
        showThresholds: false,
      });

      expect(panel.state.options.showThresholds).toBe(false);
      expect(panel.state.options.option2).toBe('updated option');

      panel.onOptionsChange(
        {
          showThresholds: false,
        },
        true
      );

      expect(panel.state.options.showThresholds).toBe(false);
      expect(panel.state.options.option2).not.toBeDefined();
    });

    test('should allow to call getPanelOptionsWithDefaults to compute new color options for plugin', () => {
      const spy = jest.spyOn(grafanaData, 'getPanelOptionsWithDefaults');
      pluginToLoad = getTestPlugin1();
      panel.activate();

      panel.onOptionsChange({}, false, true);

      expect(spy).toHaveBeenCalledTimes(1);
      // Marked as after plugin change to readjust to prefered field color setting
      expect(spy.mock.calls[0][0].isAfterPluginChange).toBe(true);
    });
  });

  describe('updating field config', () => {
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeEach(async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        fieldConfig: {
          defaults: { custom: { junkProp: true } },
          overrides: [],
        },
        $data: getDataNodeWithTestData(),
      });

      pluginToLoad = getTestPlugin1();
      panel.activate();
    });

    test('should update partial field config by merging with existing', () => {
      panel.onFieldConfigChange({
        defaults: {
          unit: 'new unit',
          custom: {
            customProp2: true,
          },
        },
        overrides: [],
      });

      expect(panel.state.fieldConfig.defaults.unit).toBe('new unit');
      expect(panel.state.fieldConfig.defaults.custom?.customProp).toBe(false);
      expect(panel.state.fieldConfig.defaults.custom?.customProp2).toBe(true);
    });

    test('should update partial field config without merging', () => {
      // Updating field config
      panel.onFieldConfigChange({
        defaults: {
          unit: 'new unit',
          custom: {
            customProp2: true,
            customProp3: 'this will be removed after update',
          },
        },
        overrides: [],
      });

      expect(panel.state.fieldConfig.defaults.unit).toBe('new unit');
      expect(panel.state.fieldConfig.defaults.custom?.customProp).toBe(false);
      expect(panel.state.fieldConfig.defaults.custom?.customProp2).toBe(true);
      expect(panel.state.fieldConfig.defaults.custom?.customProp3).toBe('this will be removed after update');

      // Updating field config again but this time requesting replace
      panel.onFieldConfigChange(
        {
          defaults: {
            decimals: 10,
            custom: {
              customProp: false,
            },
          },
          overrides: [],
        },
        true
      );

      expect(panel.state.fieldConfig.defaults.unit).toBe('flop'); // restored to default
      expect(panel.state.fieldConfig.defaults.decimals).toBe(10);
      expect(panel.state.fieldConfig.defaults.custom?.customProp).toBe(false);
      expect(panel.state.fieldConfig.defaults.custom?.customProp2).toBe(false); // restored to default
      expect(panel.state.fieldConfig.defaults.custom?.customProp3).toBe(undefined); // restored to default
    });

    test('Can toggle visibility on an off', () => {
      panel.applyFieldConfig(panel.state.$data?.state.data);
      panel.getPanelContext().onToggleSeriesVisibility!('B', SeriesVisibilityChangeMode.ToggleSelection);
      panel.applyFieldConfig(panel.state.$data?.state.data);
      expect(panel.state.fieldConfig.overrides.length).toBe(1);
      panel.getPanelContext().onToggleSeriesVisibility!('B', SeriesVisibilityChangeMode.ToggleSelection);
      expect(panel.state.fieldConfig.overrides.length).toBe(0);
    });
  });

  describe('When calling on onPanelMigration', () => {
    const onPanelMigration = jest.fn();
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeAll(async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({ pluginId: 'custom-plugin-id' });
      pluginToLoad = getTestPlugin1();
      pluginToLoad.onPanelMigration = onPanelMigration;
      panel.activate();
    });

    it('should call onPanelMigration with pluginVersion set to initial state (undefined)', () => {
      expect(onPanelMigration.mock.calls[0][0].pluginVersion).toBe(undefined);
    });
  });

  describe('When onPanelMigration returns a Promise', () => {
    const onPanelMigration = jest.fn().mockResolvedValue({ option2: 'hello from migration' });
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeAll(async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({ pluginId: 'custom-plugin-id' });
      pluginToLoad = getTestPlugin1();
      pluginToLoad.onPanelMigration = onPanelMigration;
      panel.activate();
    });

    it('should stil apply migrated options', () => {
      expect(panel.state.options.option2).toBe('hello from migration');
    });
  });

  describe('Migration with shouldMigrate functionality', () => {
    let onPanelMigration: jest.Mock;
    let shouldMigrate: jest.Mock;
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeEach(() => {
      onPanelMigration = jest.fn().mockReturnValue({ option2: 'migration option' });
      shouldMigrate = jest.fn();
    });

    it('should call migration when shouldMigrate returns true even with same plugin version', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        pluginVersion: '1.0.0',
      });

      pluginToLoad = getTestPlugin1();
      pluginToLoad.onPanelMigration = onPanelMigration;
      pluginToLoad.shouldMigrate = shouldMigrate.mockReturnValue(true);

      await panel.activate();

      expect(onPanelMigration).toHaveBeenCalled();
      expect(shouldMigrate).toHaveBeenCalled();
      expect(panel.state.options.option2).toBe('migration option');
    });

    it('should run migration due to version change without calling shouldMigrate', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        pluginVersion: '0.9.0',
      });

      pluginToLoad = getTestPlugin1();
      pluginToLoad.onPanelMigration = onPanelMigration;
      pluginToLoad.shouldMigrate = shouldMigrate.mockReturnValue(false);

      await panel.activate();

      expect(onPanelMigration).toHaveBeenCalled();
      expect(shouldMigrate).not.toHaveBeenCalled();
      expect(panel.state.options.option2).toBe('migration option');
    });

    it('should not call migration when shouldMigrate returns false with same plugin version', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        pluginVersion: '1.0.0',
      });

      pluginToLoad = getTestPlugin1();
      pluginToLoad.onPanelMigration = onPanelMigration;
      pluginToLoad.shouldMigrate = shouldMigrate.mockReturnValue(false);

      await panel.activate();

      expect(shouldMigrate).toHaveBeenCalled();
      expect(onPanelMigration).not.toHaveBeenCalled();
      expect(panel.state.options.option2).toBeUndefined();
    });

    it('should work with existing migration when shouldMigrate is undefined', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        pluginVersion: '0.9.0',
      });

      pluginToLoad = getTestPlugin1();
      pluginToLoad.onPanelMigration = onPanelMigration;

      await panel.activate();

      expect(onPanelMigration).toHaveBeenCalled();
      expect(panel.state.options.option2).toBe('migration option');
    });
  });

  describe('Should provide a panel context', () => {
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeAll(async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({ pluginId: 'custom-plugin-id' });
      pluginToLoad = getTestPlugin1();
      panel.activate();
    });

    it('Should have a panel context', () => {
      expect(panel.getPanelContext()).toBeDefined();
    });

    it('Can change series color', () => {
      panel.getPanelContext().onSeriesColorChange?.('A', 'red');
      expect(panel.state.fieldConfig.overrides[0]).toEqual({
        matcher: { id: 'byName', options: 'A' },
        properties: [{ id: 'color', value: { mode: 'fixed', fixedColor: 'red' } }],
      });
    });
  });

  describe('Data support', () => {
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    it('apply field config should return same data if called multiple times with same data', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({ pluginId: 'custom-plugin-id' });
      pluginToLoad = getTestPlugin1();
      panel.activate();
      await Promise.resolve();

      const data = getTestData();
      const dataWithFieldConfig1 = panel.applyFieldConfig(data);
      const dataWithFieldConfig2 = panel.applyFieldConfig(data);
      expect(dataWithFieldConfig1).toBe(dataWithFieldConfig2);
    });

    it('apply field config should return data with latest field config', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({ pluginId: 'custom-plugin-id' });
      pluginToLoad = getTestPlugin1();
      panel.activate();
      await Promise.resolve();

      const data = getTestData();
      const dataWithFieldConfig1 = panel.applyFieldConfig(data);
      expect(dataWithFieldConfig1.structureRev).toBe(1);

      panel.onFieldConfigChange({ defaults: { unit: 'ms' }, overrides: [] });

      const dataWithFieldConfig2 = panel.applyFieldConfig(data);
      expect(dataWithFieldConfig2).not.toBe(dataWithFieldConfig1);
      expect(dataWithFieldConfig2.structureRev).toBe(2);
    });

    it('should not provide alert states and annotations by default', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({ pluginId: 'custom-plugin-id' });
      pluginToLoad = getTestPlugin1();
      panel.activate();
      await Promise.resolve();

      const dataToRender = panel.applyFieldConfig(getTestData());
      expect(dataToRender.alertState).toBe(undefined);
      expect(dataToRender.annotations).toBe(undefined);
    });

    it('should provide alert states if plugin supports alert states topic', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({ pluginId: 'custom-plugin-id' });
      pluginToLoad = getTestPlugin1({ alertStates: true, annotations: false });
      panel.activate();
      await Promise.resolve();

      const testData = getTestData();
      const dataToRender = panel.applyFieldConfig(testData);
      expect(dataToRender.alertState).toBe(testData.alertState);
      expect(dataToRender.annotations).toBe(undefined);
    });

    it('should provide annotations if plugin supports annotations topic', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({ pluginId: 'custom-plugin-id' });
      pluginToLoad = getTestPlugin1({ alertStates: false, annotations: true });
      panel.activate();
      await Promise.resolve();

      const testData = getTestData();
      const dataToRender = panel.applyFieldConfig(testData);
      expect(dataToRender.alertState).toBe(undefined);
      expect(dataToRender.annotations).toBeDefined();
    });

    it('should provide alert states and annotations if plugin supports these topics', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({ pluginId: 'custom-plugin-id' });
      pluginToLoad = getTestPlugin1({ alertStates: true, annotations: true });
      panel.activate();
      await Promise.resolve();

      const testData = getTestData();
      const dataToRender = panel.applyFieldConfig(testData);
      expect(dataToRender.alertState).toBe(testData.alertState);
      expect(dataToRender.annotations).toBeDefined();
    });

    it('should not add fieldConfig to annotations, and keep annotations config', async () => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        fieldConfig: {
          defaults: {
            links: [
              {
                title: 'some link',
                url: 'some-valid-url',
              },
            ],
          },
          overrides: [],
        },
      });
      pluginToLoad = getTestPlugin1({ alertStates: true, annotations: true });
      panel.activate();
      await Promise.resolve();

      const testData = getTestData();
      const dataToRender = panel.applyFieldConfig(testData);
      expect(
        dataToRender.annotations?.every((annotation) =>
          annotation.fields.every(
            (field) => field.config.links === undefined || field.config.links.at(0)?.title === 'some annotation link'
          )
        )
      ).toBe(true);
    });
  });

  describe('VizPanel panel rendering ', () => {
    beforeEach(() => {
      panelRenderCount = 0;
      panelProps = undefined;
    });

    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    describe('data plugin', () => {
      it('Should re-render when there is new data', async () => {
        const data = getDataNodeWithTestData();
        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          $timeRange: new SceneTimeRange(),
          $data: data,
        });

        pluginToLoad = getTestPlugin1();

        render(<panel.Component model={panel} />);

        expect(await screen.findByText('My custom panel')).toBeInTheDocument();

        expect(panelRenderCount).toBe(1);

        act(() => {
          data.setState({
            data: {
              ...data.state.data,
              state: LoadingState.Loading,
              timeRange: {
                from: toUtc('2022-01-01'),
                to: toUtc('2022-01-02'),
                raw: { from: toUtc('2022-01-01'), to: toUtc('2022-01-02') },
              },
            },
          });
        });

        expect(panelRenderCount).toBe(2);
        expect(panelProps?.data.state).toBe(LoadingState.Loading);
        // Verify panel props time range comes from data time range
        expect(panelProps?.timeRange.from.toISOString()).toEqual('2022-01-01T00:00:00.000Z');
        expect(panelProps?.data.timeRange.from.toISOString()).toEqual('2022-01-01T00:00:00.000Z');
      });
      it('shows a field config error on the panel only and recovers when the config is fixed', async () => {
        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          $timeRange: new SceneTimeRange(),
          $data: getDataNodeWithTestData(),
          // byNames reads names from its options, so missing options make applyFieldOverrides throw
          fieldConfig: { defaults: {}, overrides: [{ matcher: { id: FieldMatcherID.byNames }, properties: [] }] },
        });

        pluginToLoad = getTestPlugin1();
        // React logs the error the boundary catches
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});

        render(
          <>
            <panel.Component model={panel} />
            <div>Sibling panel</div>
          </>
        );

        expect(await screen.findByText('An unexpected error happened')).toBeInTheDocument();
        expect(screen.getByText('Sibling panel')).toBeInTheDocument();
        expect(screen.queryByText('My custom panel')).not.toBeInTheDocument();

        act(() => {
          panel.onFieldConfigChange({ defaults: {}, overrides: [] }, true);
        });

        expect(await screen.findByText('My custom panel')).toBeInTheDocument();
        expect(screen.queryByText('An unexpected error happened')).not.toBeInTheDocument();
        consoleError.mockRestore();
      });
    });

    describe('when adopting the plugin throws', () => {
      // Apps can pass any field config; an override without properties makes getPanelOptionsWithDefaults throw
      const brokenFieldConfig = {
        defaults: {},
        overrides: [{ matcher: { id: FieldMatcherID.byName, options: 'value' } }],
      } as unknown as FieldConfigSource;

      const renderBrokenPanel = () => {
        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          $timeRange: new SceneTimeRange(),
          $data: getDataNodeWithTestData(),
          fieldConfig: brokenFieldConfig,
        });

        render(<panel.Component model={panel} />);
      };

      let consoleError: jest.SpyInstance;
      beforeEach(() => {
        // React logs the error the boundary catches
        consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
      });
      afterEach(() => {
        consoleError.mockRestore();
        mockImportPanelPlugin = jest.fn(() => Promise.resolve(undefined));
        mockPluginCache = {};
      });

      it('shows the error on the panel when the plugin comes from the cache', async () => {
        pluginToLoad = getTestPlugin1();

        renderBrokenPanel();

        expect(await screen.findByText('An unexpected error happened')).toBeInTheDocument();
        expect(screen.queryByText('My custom panel')).not.toBeInTheDocument();
        expect(panel.state.fieldConfig).toBe(brokenFieldConfig);
      });

      it('shows the error on the panel when the plugin is imported', async () => {
        const plugin = getTestPlugin1();
        pluginToLoad = undefined;
        mockImportPanelPlugin = jest.fn(() => Promise.resolve(plugin));

        renderBrokenPanel();

        expect(await screen.findByText('An unexpected error happened')).toBeInTheDocument();
        expect(screen.queryByText('My custom panel')).not.toBeInTheDocument();
        expect(mockImportPanelPlugin).toHaveBeenCalledWith('custom-plugin-id');
      });

      it('loads the plugin again when the field config is fixed in place', async () => {
        pluginToLoad = getTestPlugin1();

        renderBrokenPanel();
        expect(await screen.findByText('An unexpected error happened')).toBeInTheDocument();

        // Applying panel JSON on a v2 dashboard sets the fixed state on the same panel
        act(() => panel.setState({ fieldConfig: { defaults: {}, overrides: [] } }));

        expect(await screen.findByText('My custom panel')).toBeInTheDocument();
        expect(screen.queryByText('An unexpected error happened')).not.toBeInTheDocument();
      });

      it('keeps custom field config when the field config is fixed through onFieldConfigChange', async () => {
        pluginToLoad = getTestPlugin1();

        renderBrokenPanel();
        expect(await screen.findByText('An unexpected error happened')).toBeInTheDocument();

        const customOverride = {
          matcher: { id: FieldMatcherID.byName, options: 'value' },
          properties: [{ id: 'custom.customProp3', value: 'from override' }],
        };
        act(() =>
          panel.onFieldConfigChange(
            { defaults: { custom: { customProp3: 'from defaults' } }, overrides: [customOverride] },
            true
          )
        );

        expect(await screen.findByText('My custom panel')).toBeInTheDocument();
        expect(panel.state.fieldConfig.defaults.custom).toEqual(
          expect.objectContaining({ customProp3: 'from defaults' })
        );
        expect(panel.state.fieldConfig.overrides).toEqual([customOverride]);
      });

      it('accepts an options edit while the field config is still broken', async () => {
        pluginToLoad = getTestPlugin1();

        renderBrokenPanel();
        expect(await screen.findByText('An unexpected error happened')).toBeInTheDocument();

        expect(() => act(() => panel.onOptionsChange({ option2: 'edited' }))).not.toThrow();
        expect(panel.state.options.option2).toBe('edited');
        expect(screen.getByText('An unexpected error happened')).toBeInTheDocument();
      });

      it('applies the real plugin field config when an options edit fixes the adoption', async () => {
        const plugin = getTestPlugin1({ alertStates: true, annotations: true });
        plugin.setMigrationHandler((panel) => {
          if (panel.options.option2 === 'bad') {
            throw new Error('bad options');
          }
          return panel.options;
        });
        pluginToLoad = plugin;

        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          // An older version makes the panel run the migration
          pluginVersion: '0.9.0',
          options: { option2: 'bad' },
          $timeRange: new SceneTimeRange(),
          $data: getDataNodeWithTestData(),
        });
        render(<panel.Component model={panel} />);
        expect(await screen.findByText('An unexpected error happened')).toBeInTheDocument();

        act(() => panel.onOptionsChange({ option2: 'good' }));

        expect(await screen.findByText('My custom panel')).toBeInTheDocument();
        expect(panelProps?.data.annotations).toBeDefined();
        expect(panelProps?.data.alertState).toBeDefined();
        expect(panelProps?.data.series[0].fields[0].config.unit).toBe('flop');
      });

      it('does not hand out the error placeholder as the panel plugin', async () => {
        const plugin = getTestPlugin1();
        pluginToLoad = plugin;

        renderBrokenPanel();
        expect(await screen.findByText('An unexpected error happened')).toBeInTheDocument();

        expect(await panel.getPluginAsync()).toBe(plugin);
      });

      it('ignores a failure from a load that a later plugin change replaced', async () => {
        let rejectMigration: (err: Error) => void = () => {};
        const slowPlugin = getTestPlugin1();
        slowPlugin.setMigrationHandler(
          () =>
            new Promise((_, reject) => {
              rejectMigration = reject;
            })
        );
        pluginToLoad = undefined;
        mockPluginCache = { 'custom-plugin-id': slowPlugin, 'custom2-plugin-id': getTestPlugin2() };

        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          // An older version makes the panel run the slow migration
          pluginVersion: '0.9.0',
          $timeRange: new SceneTimeRange(),
          $data: getDataNodeWithTestData(),
        });
        render(<panel.Component model={panel} />);

        await act(() => panel.changePluginType('custom2-plugin-id'));
        expect(await screen.findByText('My custom2 panel')).toBeInTheDocument();

        await act(async () => rejectMigration(new Error('late migration failure')));

        expect(screen.getByText('My custom2 panel')).toBeInTheDocument();
        expect(screen.queryByText('An unexpected error happened')).not.toBeInTheDocument();
      });

      it('ignores an import failure from a load that a later plugin change replaced', async () => {
        let rejectImport: (err: Error) => void = () => {};
        pluginToLoad = undefined;
        mockPluginCache = { 'custom2-plugin-id': getTestPlugin2() };
        mockImportPanelPlugin = jest.fn(
          () =>
            new Promise((_, reject) => {
              rejectImport = reject;
            })
        );

        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          $timeRange: new SceneTimeRange(),
          $data: getDataNodeWithTestData(),
        });
        render(<panel.Component model={panel} />);

        await act(() => panel.changePluginType('custom2-plugin-id'));
        expect(await screen.findByText('My custom2 panel')).toBeInTheDocument();

        await act(async () => rejectImport(new Error('late import failure')));

        expect(panel.state._pluginLoadError).toBeUndefined();
        expect(panel.getPlugin()?.meta.id).toBe('custom2-plugin-id');
      });

      it('ignores a success from a load that a later plugin change replaced', async () => {
        let resolveMigration: (options: {}) => void = () => {};
        const slowPlugin = getTestPlugin1();
        slowPlugin.setMigrationHandler(
          () =>
            new Promise((resolve) => {
              resolveMigration = resolve;
            })
        );
        pluginToLoad = undefined;
        mockPluginCache = { 'custom-plugin-id': slowPlugin, 'custom2-plugin-id': getTestPlugin2() };

        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          // An older version makes the panel run the slow migration
          pluginVersion: '0.9.0',
          $timeRange: new SceneTimeRange(),
          $data: getDataNodeWithTestData(),
        });
        render(<panel.Component model={panel} />);

        await act(() => panel.changePluginType('custom2-plugin-id'));
        expect(await screen.findByText('My custom2 panel')).toBeInTheDocument();

        await act(async () => resolveMigration({ option2: 'from the replaced load' }));

        expect(panel.state.pluginId).toBe('custom2-plugin-id');
        expect(panel.getPlugin()?.meta.id).toBe('custom2-plugin-id');
        expect(panel.state.options).not.toHaveProperty('option2', 'from the replaced load');
        expect(screen.getByText('My custom2 panel')).toBeInTheDocument();
      });
    });

    it('clears a field config error when the fixed config returns the same data object', async () => {
      const data = getDataNodeWithTestData();
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        $timeRange: new SceneTimeRange(),
        $data: data,
      });
      pluginToLoad = getTestPlugin1();
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
      const applyFieldConfig = jest.spyOn(panel, 'applyFieldConfig').mockImplementation(() => {
        throw new Error('bad override');
      });

      render(<panel.Component model={panel} />);
      // The boundary resets once more when the plugin finishes loading, which replaces the alert element
      await waitFor(() => expect(screen.getByText('An unexpected error happened')).toBeInTheDocument());

      // The error fallback is the raw data, so returning it keeps the boundary's data dependency the same
      applyFieldConfig.mockImplementation(() => data.state.data!);
      act(() => panel.forceRender());

      expect(await screen.findByText('My custom panel')).toBeInTheDocument();
      consoleError.mockRestore();
    });

    describe('Non data plugin', () => {
      it('When time range change should re-render with new time range', async () => {
        const timeRange = new SceneTimeRange();
        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          $timeRange: timeRange,
        });

        pluginToLoad = getTestPlugin1();
        pluginToLoad.meta.skipDataQuery = true;

        render(<panel.Component model={panel} />);

        expect(await screen.findByText('My custom panel')).toBeInTheDocument();

        expect(panelRenderCount).toBe(1);
        expect(panelProps?.timeRange.raw.from).toBe('now-6h');

        act(() => {
          timeRange.onTimeRangeChange({
            from: toUtc('2020-01-01'),
            to: toUtc('2020-01-02'),
            raw: { from: toUtc('2020-01-01'), to: toUtc('2020-01-02') },
          });
        });

        expect(panelRenderCount).toBe(2);
        expect(panelProps?.timeRange.from.toISOString()).toEqual('2020-01-01T00:00:00.000Z');
      });

      it('When refreshing should re-render and receive RefreshEvent', async () => {
        const refreshEventHandler = jest.fn();
        const timeRange = new SceneTimeRange();

        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          $timeRange: timeRange,
        });

        pluginToLoad = getTestPlugin1();
        pluginToLoad.meta.skipDataQuery = true;

        panelProps?.eventBus.subscribe(RefreshEvent, refreshEventHandler);

        render(<panel.Component model={panel} />);

        expect(await screen.findByText('My custom panel')).toBeInTheDocument();

        expect(panelRenderCount).toBe(1);
        expect(panelProps?.timeRange.raw.from).toBe('now-6h');

        act(() => {
          timeRange.onRefresh();
        });

        expect(panelRenderCount).toBe(2);
      });
    });

    describe('alert state icon', () => {
      function setup(alertState: AlertStateInfo & { ruleUID?: string }) {
        const panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          pluginId: 'custom-plugin-id',
          $timeRange: new SceneTimeRange(),
          $data: new SceneDataNode({ data: { ...getTestData(), alertState } }),
        });

        pluginToLoad = getTestPlugin1({ alertStates: true, annotations: false });

        return render(<panel.Component model={panel} />);
      }

      it('links to the alert rule when a ruleUID is present', async () => {
        const { container } = setup({
          dashboardUID: '1',
          panelId: 1,
          id: 1,
          state: AlertState.Alerting,
          ruleUID: 'rule-abc',
        });

        await screen.findByText('My custom panel');

        const icon = container.querySelector('.panel-alert-icon');
        const link = icon?.closest('a');
        expect(link).toHaveAttribute('href', '/alerting/grafana/rule-abc/view');
      });

      it('renders a non-interactive icon when there is no ruleUID', async () => {
        const { container } = setup({
          dashboardUID: '1',
          panelId: 1,
          id: 1,
          state: AlertState.OK,
        });

        await screen.findByText('My custom panel');

        const icon = container.querySelector('.panel-alert-icon');
        expect(icon).toBeInTheDocument();
        expect(icon?.closest('a')).toBeNull();
      });
    });
  });

  describe('Menu visibility functionality', () => {
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    describe('collapsible false and showMenuAlways true', () => {
      beforeEach(async () => {
        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          title: 'Menu Panel',
          pluginId: 'custom-plugin-id',
          collapsible: false,
          showMenuAlways: true,
          menu: new VizPanelMenu({}),
          $data: getDataNodeWithTestData(),
        });

        pluginToLoad = getTestPlugin1();
        panel.activate();
      });

      it('should showMenuAlways when panel is not collapsible', async () => {
        expect(panel.state.showMenuAlways).toBe(true);
        render(<panel.Component model={panel} />);

        // The menu should be visible despite collapsible being false
        const menuButton = screen.queryByRole('button', { name: /menu/i });
        expect(menuButton).toBeInTheDocument();
      });
    });

    describe('collapsible true and showMenuAlways true', () => {
      beforeEach(async () => {
        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          title: 'Menu Panel',
          pluginId: 'custom-plugin-id',
          collapsible: true,
          showMenuAlways: true,
          menu: new VizPanelMenu({}),
          $data: getDataNodeWithTestData(),
        });

        pluginToLoad = getTestPlugin1();
        panel.activate();
      });

      it('should show showMenuAlways when panel is collapsible', async () => {
        expect(panel.state.showMenuAlways).toBe(true);
        render(<panel.Component model={panel} />);
        // The menu should be visible because both collapsible and showMenuAlways are true
        // Query for all menu buttons and select the first one
        const menuButtons = screen.queryAllByRole('button', { name: /menu/i });
        const firstMenuButton = menuButtons[0]; // Get the first element
        // Check if the first menu button is in the document
        expect(firstMenuButton).toBeInTheDocument();
      });
    });

    describe('showMenuAlways true', () => {
      beforeEach(async () => {
        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          title: 'Menu Panel',
          pluginId: 'custom-plugin-id',
          showMenuAlways: true,
          menu: new VizPanelMenu({}),
          $data: getDataNodeWithTestData(),
        });

        pluginToLoad = getTestPlugin1();
        panel.activate();
      });

      it('should showMenuAlways when panel is not collapsible', async () => {
        expect(panel.state.showMenuAlways).toBe(true);
        render(<panel.Component model={panel} />);

        // The menu should be visible despite collapsible being false
        const menuButton = screen.queryByRole('button', { name: /menu/i });
        expect(menuButton).toBeInTheDocument();
      });
    });

    describe('showMenuAlways false', () => {
      beforeEach(async () => {
        panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
          title: 'Menu Panel',
          pluginId: 'custom-plugin-id',
          showMenuAlways: false,
          menu: new VizPanelMenu({}),
          $data: getDataNodeWithTestData(),
        });

        pluginToLoad = getTestPlugin1();
        panel.activate();
      });

      it('should not showMenuAlways', async () => {
        expect(panel.state.showMenuAlways).toBe(false);
        render(<panel.Component model={panel} />);

        // For some reason queryByRole('button', { name: /menu/i }) is not finding the element, even it's there in the DOM, with title Menu same as the test on above
        const menuButton = screen.getByTitle('Menu');
        expect(menuButton).toHaveClass('show-on-hover');
      });
    });
  });

  describe('_UNSAFE_customMigrationHandler', () => {
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeAll(() => {
      mockTransformationsRegistry([
        {
          id: 'transformation1',
          name: 'transformation1',
          operator: () => (source) => source,
        },
        {
          id: 'transformation2',
          name: 'transformation2',
          operator: () => (source) => source,
        },
        {
          id: 'transformation3',
          name: 'transformation3',
          operator: () => (source) => source,
        },
        doublerTransformation,
      ]);
    });

    const preparePanel = async (
      $data: VizPanelState['$data'],
      transformations: DataTransformerConfig[] | undefined
    ) => {
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom3-plugin-id',
        $data,
        _UNSAFE_customMigrationHandler: (panel, plugin) => {
          if (plugin.onPanelTypeChanged) {
            Object.assign(
              panel.options,
              plugin.onPanelTypeChanged(panel, 'custom3-plugin-id-old', panel.options, panel.fieldConfig)
            );
          }
        },
      });

      pluginToLoad = getTestPlugin3(transformations);
      panel.activate();
      await Promise.resolve();
    };

    it('should provide default transformations if none other were added', async () => {
      const defaultTransformations = [{ id: 'transformation1', options: {} }];

      await preparePanel(
        new SceneDataTransformer({
          transformations: defaultTransformations,
          $data: EmptyDataNode.clone(),
        }),
        undefined
      );

      expect(panel.state.$data).toBeInstanceOf(SceneDataTransformer);
      expect((panel.state.$data as SceneDataTransformer).state.transformations).toEqual(defaultTransformations);
    });

    it('should add new transformations', async () => {
      const defaultTransformations = [{ id: 'transformation1', options: {} }];
      const newTransformations = [
        { id: 'transformation1', options: {} },
        { id: 'transformation2', options: {} },
      ];

      await preparePanel(
        new SceneDataTransformer({
          transformations: defaultTransformations,
          $data: EmptyDataNode.clone(),
        }),
        newTransformations
      );

      expect(panel.state.$data).toBeInstanceOf(SceneDataTransformer);
      expect((panel.state.$data as SceneDataTransformer).state.transformations).toEqual(newTransformations);
    });

    it('should not affect undefined $data', async () => {
      const newTransformations = [
        { id: 'transformation1', options: {} },
        { id: 'transformation2', options: {} },
      ];

      await preparePanel(undefined, newTransformations);

      expect(panel.state.$data).toBeUndefined();
    });

    it('should wrap a SceneQueryRunner in SceneDataTransformer', async () => {
      const sceneQueryRunner = new SceneQueryRunner({ queries: [] });
      const newTransformations = [
        { id: 'transformation1', options: {} },
        { id: 'transformation2', options: {} },
      ];

      await preparePanel(sceneQueryRunner, newTransformations);

      expect(panel.state.$data).toBeInstanceOf(SceneDataTransformer);
      expect((panel.state.$data as SceneDataTransformer).state.transformations).toEqual(newTransformations);
      expect((panel.state.$data as SceneDataTransformer).state.$data).toBe(sceneQueryRunner);
    });
  });

  describe('applyFieldConfig series identity preservation', () => {
    let testData: PanelData;
    let panel: VizPanel<OptionsPlugin1, FieldConfigPlugin1>;

    beforeEach(() => {
      testData = getTestData();
      panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        $timeRange: new SceneTimeRange(),
        $data: new SceneDataNode({ data: testData }),
      });
      pluginToLoad = getTestPlugin1();
      panel.activate();
    });

    it('should reuse cached series, structureRev and state on state-only transitions', () => {
      const first = panel.applyFieldConfig(testData);
      const second = panel.applyFieldConfig({ ...testData, state: LoadingState.Done });

      expect(second.series).toBe(first.series);
      expect(second.structureRev).toBe(first.structureRev);
      expect(second.state).toBe(LoadingState.Done);
    });

    it('should return identical result for the exact same PanelData object', () => {
      const first = panel.applyFieldConfig(testData);
      expect(panel.applyFieldConfig(testData)).toBe(first);
    });

    it('should reprocess series when series reference changes', () => {
      panel.applyFieldConfig(testData);

      const newFrame = toDataFrame({ fields: [{ name: 'X', type: FieldType.number, values: [1, 2] }] });
      const result = panel.applyFieldConfig({ ...testData, series: [newFrame] });

      expect(result.series[0]).not.toBe(newFrame);
    });
  });

  describe('field config cache invalidation on variable change', () => {
    async function setup(state: Partial<VizPanelState<OptionsPlugin1, FieldConfigPlugin1>>) {
      const variable = new TestVariable({
        name: 'server',
        value: 'A',
        text: 'A',
        query: 'A.*',
        options: [],
        delayMs: 0,
      });
      const panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        $timeRange: new SceneTimeRange(),
        $variables: new SceneVariableSet({ variables: [variable] }),
        ...state,
      });
      pluginToLoad = getTestPlugin1();
      panel.activate();
      variable.signalUpdateCompleted();
      await Promise.resolve();
      return { panel, variable };
    }

    it('should clear the cache when a variable referenced in fieldConfig changes', async () => {
      const { panel, variable } = await setup({
        fieldConfig: { defaults: { unit: '$server' }, overrides: [] },
      });

      const testData = getTestData();
      const first = panel.applyFieldConfig(testData);
      expect(panel.applyFieldConfig(testData)).toBe(first);

      variable.changeValueTo('B');
      await new Promise((r) => setTimeout(r, 1));

      expect(panel.applyFieldConfig(testData)).not.toBe(first);
    });

    it('should clear the cache when a variable referenced in the title changes', async () => {
      const { panel, variable } = await setup({ title: 'Panel $server' });
      const forceRenderSpy = jest.spyOn(panel, 'forceRender');

      const testData = getTestData();
      const first = panel.applyFieldConfig(testData);

      variable.changeValueTo('B');
      await new Promise((r) => setTimeout(r, 1));

      expect(forceRenderSpy).toHaveBeenCalled();
      expect(panel.applyFieldConfig(testData)).not.toBe(first);
    });

    it('re-renders a title interpolating a filter key when a match-all filter on it is removed', async () => {
      const filtersVar = new AdHocFiltersVariable({
        name: 'filters',
        datasource: { uid: 'ds' },
        applyMode: 'manual',
        filters: [{ key: 'env', operator: '=~', value: '.*' }],
      });
      const panel = new VizPanel<OptionsPlugin1, FieldConfigPlugin1>({
        pluginId: 'custom-plugin-id',
        title: 'Env ${filters["env"]}',
        $timeRange: new SceneTimeRange(),
        $variables: new SceneVariableSet({ variables: [filtersVar] }),
      });
      pluginToLoad = getTestPlugin1();
      panel.activate();
      await Promise.resolve();
      expect(panel.interpolate(panel.state.title, undefined, 'text')).toBe('Env All');

      const forceRenderSpy = jest.spyOn(panel, 'forceRender');
      filtersVar.updateFilters([]);
      await new Promise((r) => setTimeout(r, 1));

      expect(forceRenderSpy).toHaveBeenCalled();
      expect(panel.interpolate(panel.state.title, undefined, 'text')).toBe('Env ');
    });

    it('should keep the cache when the changed variable is not referenced by the panel', async () => {
      const { panel, variable } = await setup({ title: 'Panel with no variables' });

      const testData = getTestData();
      const first = panel.applyFieldConfig(testData);

      variable.changeValueTo('B');
      await new Promise((r) => setTimeout(r, 1));

      expect(panel.applyFieldConfig(testData)).toBe(first);
    });
  });

  describe('getPluginAsync', () => {
    beforeEach(() => {
      pluginToLoad = undefined;
      mockPluginCache = {};
      mockImportPanelPlugin = jest.fn(() => Promise.resolve(undefined));
    });

    it('resolves without importing when the plugin is already in the cache', async () => {
      const plugin = getPanelPlugin({ id: 'custom-plugin-id' }, () => <div />);
      mockPluginCache = { 'custom-plugin-id': plugin };

      const panel = new VizPanel({ pluginId: 'custom-plugin-id' });

      await expect(panel.getPluginAsync()).resolves.toBe(plugin);
      expect(mockImportPanelPlugin).not.toHaveBeenCalled();
    });

    it('shares one import between concurrent callers and the panel activating', async () => {
      const plugin = getPanelPlugin({ id: 'custom-plugin-id' }, () => <div />);

      mockImportPanelPlugin = jest.fn(() => {
        mockPluginCache['custom-plugin-id'] = plugin;
        return Promise.resolve(plugin);
      });

      const panel = new VizPanel({ pluginId: 'custom-plugin-id' });

      const [first, second] = [panel.getPluginAsync(), panel.getPluginAsync()];
      panel.activate();

      await expect(first).resolves.toBe(plugin);
      await expect(second).resolves.toBe(plugin);
      expect(mockImportPanelPlugin).toHaveBeenCalledTimes(1);
    });

    it('rejects when the import does, and does not retry it', async () => {
      mockImportPanelPlugin = jest.fn(() => Promise.reject(new Error('boom')));

      const panel = new VizPanel({ pluginId: 'custom-plugin-id' });

      await expect(panel.getPluginAsync()).rejects.toThrow('boom');
      await expect(panel.getPluginAsync()).rejects.toThrow('boom');
      expect(mockImportPanelPlugin).toHaveBeenCalledTimes(1);
    });

    it('imports again when the viz type changes', async () => {
      const pluginA = getPanelPlugin({ id: 'plugin-a' }, () => <div />);
      const pluginB = getPanelPlugin({ id: 'plugin-b' }, () => <div />);

      mockImportPanelPlugin = jest.fn((pluginId: string) =>
        Promise.resolve(pluginId === 'plugin-a' ? pluginA : pluginB)
      );

      const panel = new VizPanel({ pluginId: 'plugin-a' });

      await expect(panel.getPluginAsync()).resolves.toBe(pluginA);

      panel.setState({ pluginId: 'plugin-b' });

      await expect(panel.getPluginAsync()).resolves.toBe(pluginB);
      expect(mockImportPanelPlugin).toHaveBeenCalledTimes(2);
    });
  });

  describe('system transformations provider', () => {
    const seriesData = () => ({
      state: LoadingState.Done,
      timeRange: getDefaultTimeRange(),
      series: [toDataFrame({ fields: [{ name: 'value', type: FieldType.number, values: [1, 2, 3] }] })],
    });

    const doubler: DataTransformerConfig = { id: 'doubler', options: {} };

    function pluginContributing(
      pluginId: string,
      transformations: {
        prepend?: Array<DataTransformerConfig | CustomTransformOperator>;
        append?: Array<DataTransformerConfig | CustomTransformOperator>;
      }
    ) {
      const plugin = getPanelPlugin({ id: pluginId }, () => <div />);

      // The contract is a Grafana 13 addition to PanelPlugin; scenes builds against >= 11.6, so tests
      // attach it the way a newer @grafana/data would expose it.
      Object.assign(plugin, {
        getSystemTransformations: () => ({ prepend: [], append: [], ...transformations }),
      });

      return plugin;
    }

    function setup(
      { pluginId = 'custom-plugin-id', applyPluginTransformations = true }: Partial<VizPanelState> = {},
      transformations: DataTransformerConfig[] = []
    ) {
      const source = new SceneDataNode({ data: seriesData() });
      const transformer = new SceneDataTransformer({ $data: source, transformations });
      const panel = new VizPanel({ pluginId, applyPluginTransformations, $data: transformer });

      return { panel, transformer, source };
    }

    beforeAll(() => {
      mockTransformationsRegistry([doublerTransformation]);
    });

    beforeEach(() => {
      pluginToLoad = undefined;
      mockPluginCache = {};
      mockImportPanelPlugin = jest.fn(() => Promise.resolve(undefined));
    });

    it('keeps runtime source values for reset while the renderer clears obsolete arrays', async () => {
      const original = toDataFrame({ fields: [{ name: 'value', values: [1, 2, 3] }] });
      const source = new SceneDataNode({
        data: { state: LoadingState.Done, timeRange: getDefaultTimeRange(), series: [original] },
      });
      const transformer = new SceneDataTransformer({ $data: source, transformations: [] });
      const panel = new VizPanel({
        pluginId: 'custom-plugin-id',
        $timeRange: new SceneTimeRange(),
        $data: transformer,
        _UNSAFE_clearPreviousFieldValues: true,
      });
      pluginToLoad = getTestPlugin1();

      render(<panel.Component model={panel} />);
      await screen.findByText('My custom panel');

      act(() => panel.getRuntimeTransformations().set('test', [{ id: 'doubler', options: {} }]));
      const transformedValues = panelProps!.data.series[0].fields[0].values;

      expect(transformedValues).toEqual([2, 4, 6]);
      expect(original.fields[0].values).toEqual([1, 2, 3]);
      expect(panel.state._UNSAFE_clearPreviousFieldValues).toBe(true);

      act(() => panel.getRuntimeTransformations().set('test', []));

      expect(panelProps!.data.series[0].fields[0].values).toEqual([1, 2, 3]);
      expect(transformedValues).toEqual([]);

      act(() => source.setState({ data: { ...source.state.data, series: [] } }));
      expect(original.fields[0].values).toEqual([]);
    });

    describe('when the renderer is reused for another panel instance', () => {
      const renderBeforeActivationDefault = SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT;

      beforeEach(() => {
        SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = true;
      });

      afterEach(() => {
        SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = renderBeforeActivationDefault;
      });

      function panelWithValues(values: number[]) {
        const original = toDataFrame({ fields: [{ name: 'value', values }] });
        const source = new SceneDataNode({
          data: { state: LoadingState.Done, timeRange: getDefaultTimeRange(), series: [original] },
        });
        const panel = new VizPanel({
          key: 'panel-1',
          pluginId: 'values-plugin-id',
          $timeRange: new SceneTimeRange(),
          $data: new SceneDataTransformer({ $data: source, transformations: [] }),
          _UNSAFE_clearPreviousFieldValues: true,
        });

        return { panel, original };
      }

      function Slot({ current }: { current: VizPanel }) {
        return <current.Component key="panel-1" model={current} />;
      }

      it('keeps the data of a panel that is swapped out and back in', async () => {
        pluginToLoad = getPanelPlugin({ id: 'values-plugin-id' }, ({ data }) => (
          <div>{`values: ${data.series.map((frame) => frame.fields[0].values.join(',')).join('|')}`}</div>
        ));
        const a = panelWithValues([1, 2, 3]);
        const b = panelWithValues([4, 5, 6]);

        const { rerender } = render(<Slot current={a.panel} />);
        await screen.findByText('values: 1,2,3');

        rerender(<Slot current={b.panel} />);
        await screen.findByText('values: 4,5,6');
        expect(a.original.fields[0].values).toEqual([1, 2, 3]);

        rerender(<Slot current={a.panel} />);
        await screen.findByText('values: 1,2,3');
        expect(a.original.fields[0].values).toEqual([1, 2, 3]);
        expect(b.original.fields[0].values).toEqual([4, 5, 6]);
      });
    });

    it('contributes the transformations of the plugin for the current pluginId', () => {
      pluginToLoad = pluginContributing('custom-plugin-id', { append: [doubler] });
      const { panel, transformer } = setup();

      panel.activate();

      expect(transformer.getResolvedSystemTransformations().append).toEqual([
        { ...doubler, origin: 'plugin', position: 'append' },
      ]);
      expect(transformer.state.data?.series[0].fields[0].values).toEqual([2, 4, 6]);
      // Nothing it contributes reaches the array that gets persisted and edited
      expect(transformer.state.transformations).toEqual([]);
    });

    it('drops what the previous plugin contributed on a viz type change', async () => {
      const pluginA = pluginContributing('plugin-a', { append: [doubler] });
      const pluginB = pluginContributing('plugin-b', {});

      mockPluginCache = { 'plugin-a': pluginA, 'plugin-b': pluginB };

      const { panel, transformer } = setup({ pluginId: 'plugin-a' });

      panel.activate();

      expect(transformer.getResolvedSystemTransformations().append).toHaveLength(1);
      expect(transformer.state.data?.series[0].fields[0].values).toEqual([2, 4, 6]);

      await panel.changePluginType('plugin-b');

      expect(panel.getPlugin()).toBe(pluginB);
      expect(transformer.getResolvedSystemTransformations().append).toEqual([]);
      expect(transformer.state.data?.series[0].fields[0].values).toEqual([1, 2, 3]);
    });

    it('drops what the previous plugin contributed when the new viz type does not implement the contract', async () => {
      const pluginA = pluginContributing('plugin-a', { append: [doubler] });
      // Not pluginContributing({}) - a plugin with no getSystemTransformations at all, which is the
      // common case and the one the capability guard can wrongly skip
      const pluginB = getPanelPlugin({ id: 'plugin-b' }, () => <div />);

      mockPluginCache = { 'plugin-a': pluginA, 'plugin-b': pluginB };

      const { panel, transformer } = setup({ pluginId: 'plugin-a' });

      panel.activate();

      expect(transformer.state.data?.series[0].fields[0].values).toEqual([2, 4, 6]);

      await panel.changePluginType('plugin-b');

      expect(panel.getPlugin()).toBe(pluginB);
      expect(transformer.getResolvedSystemTransformations().append).toEqual([]);
      expect(transformer.state.data?.series[0].fields[0].values).toEqual([1, 2, 3]);
    });

    it('reprocesses when the plugin finishes loading', async () => {
      const plugin = pluginContributing('custom-plugin-id', { append: [doubler] });
      let resolveImport: () => void = () => {};

      mockImportPanelPlugin = jest.fn(
        () =>
          new Promise<PanelPlugin | undefined>((resolve) => {
            resolveImport = () => {
              mockPluginCache['custom-plugin-id'] = plugin;
              resolve(plugin);
            };
          })
      );

      const { panel, transformer } = setup();

      panel.activate();

      // The first pass runs against the frames as they are, with no plugin resolved yet
      expect(transformer.state.data?.series[0].fields[0].values).toEqual([1, 2, 3]);
      expect(mockImportPanelPlugin).toHaveBeenCalledWith('custom-plugin-id');

      resolveImport();
      await new Promise((r) => setTimeout(r, 1));

      expect(transformer.state.data?.series[0].fields[0].values).toEqual([2, 4, 6]);
      expect(transformer.getResolvedSystemTransformations().append).toHaveLength(1);
    });

    it('runs one pass when the plugin is already cached', () => {
      mockPluginCache = { 'custom-plugin-id': pluginContributing('custom-plugin-id', { append: [doubler] }) };

      const { panel, transformer } = setup();
      const onTransformerState = jest.fn();
      transformer.subscribeToState(onTransformerState);

      panel.activate();

      expect(transformer.state.data?.series[0].fields[0].values).toEqual([2, 4, 6]);
      // The panel adopts the plugin from its activation handler, which runs before $data is
      // activated, so the transformer's own first pass already resolves it
      expect(onTransformerState).toHaveBeenCalledTimes(1);
    });

    it('does not re-run the pipeline when the loaded plugin does not implement the contract', async () => {
      const plugin = getPanelPlugin({ id: 'custom-plugin-id' }, () => <div />);
      let resolveImport: () => void = () => {};

      mockImportPanelPlugin = jest.fn(
        () =>
          new Promise<PanelPlugin | undefined>((resolve) => {
            resolveImport = () => {
              mockPluginCache['custom-plugin-id'] = plugin;
              resolve(plugin);
            };
          })
      );

      const { panel, transformer } = setup({}, [doubler]);

      panel.activate();

      // value * 2 from the user transformation, with no plugin resolved yet
      expect(transformer.state.data?.series[0].fields[0].values).toEqual([2, 4, 6]);

      const onTransformerState = jest.fn();
      transformer.subscribeToState(onTransformerState);

      resolveImport();
      await new Promise((r) => setTimeout(r, 1));

      expect(panel.getPlugin()).toBe(plugin);
      // The plugin contributes nothing, so forcing the whole user pipeline through a second pass
      // would be wasted work on every panel of a dashboard
      expect(onTransformerState).not.toHaveBeenCalled();
    });

    it('reprocesses on re-activation when the plugin arrived while the transformer was inactive', async () => {
      const plugin = pluginContributing('custom-plugin-id', { append: [doubler] });
      let resolveImport: () => void = () => {};

      mockImportPanelPlugin = jest.fn(
        () =>
          new Promise<PanelPlugin | undefined>((resolve) => {
            resolveImport = () => {
              mockPluginCache['custom-plugin-id'] = plugin;
              resolve(plugin);
            };
          })
      );

      const { panel, transformer } = setup();
      const deactivate = panel.activate();

      expect(transformer.state.data?.series[0].fields[0].values).toEqual([1, 2, 3]);

      deactivate();
      resolveImport();
      await new Promise((r) => setTimeout(r, 1));

      expect(transformer.isActive).toBe(false);

      panel.activate();

      expect(transformer.state.data?.series[0].fields[0].values).toEqual([2, 4, 6]);
    });

    it('contributes nothing and does not reject when the plugin import fails', async () => {
      mockImportPanelPlugin = jest.fn(() => Promise.reject(new Error('boom')));

      const { panel, transformer } = setup();

      panel.activate();
      await new Promise((r) => setTimeout(r, 1));

      expect(transformer.getResolvedSystemTransformations()).toEqual({ prepend: [], append: [] });
      expect(transformer.state.data?.state).toBe(LoadingState.Done);
      expect(transformer.state.data?.series[0].fields[0].values).toEqual([1, 2, 3]);
    });

    it('contributes nothing when the plugin does not implement the contract', () => {
      pluginToLoad = getPanelPlugin({ id: 'custom-plugin-id' }, () => <div />);
      const { panel, transformer } = setup();

      panel.activate();

      expect(transformer.getResolvedSystemTransformations()).toEqual({ prepend: [], append: [] });
    });

    it('drops anything the plugin contributes for a topic other than series', () => {
      const annotationsOnly: DataTransformerConfig = { id: 'transformer1', options: {}, topic: DataTopic.Annotations };
      pluginToLoad = pluginContributing('custom-plugin-id', { append: [annotationsOnly, doubler] });

      const { panel, transformer } = setup();

      panel.activate();

      expect(transformer.getResolvedSystemTransformations().append).toEqual([
        { ...doubler, origin: 'plugin', position: 'append' },
      ]);
    });

    it('contributes nothing when there are no frames', () => {
      pluginToLoad = pluginContributing('custom-plugin-id', { append: [doubler] });

      const source = new SceneDataNode({ data: { ...seriesData(), series: [] } });
      const transformer = new SceneDataTransformer({ $data: source, transformations: [] });
      const panel = new VizPanel({
        pluginId: 'custom-plugin-id',
        applyPluginTransformations: true,
        $data: transformer,
      });

      panel.activate();

      expect(transformer.getResolvedSystemTransformations()).toEqual({ prepend: [], append: [] });
    });

    it('contributes nothing when applyPluginTransformations is off', () => {
      pluginToLoad = pluginContributing('custom-plugin-id', { append: [doubler] });
      const { panel, transformer } = setup({ applyPluginTransformations: false });

      panel.activate();

      expect(transformer.getResolvedSystemTransformations()).toEqual({ prepend: [], append: [] });
      expect(transformer.state.data?.series[0].fields[0].values).toEqual([1, 2, 3]);
    });

    it('binds a clone to its own plugin rather than the panel it was cloned from', () => {
      const pluginA = pluginContributing('plugin-a', { append: [doubler] });
      const pluginB = pluginContributing('plugin-b', {});

      mockPluginCache = { 'plugin-a': pluginA, 'plugin-b': pluginB };

      const { panel, transformer } = setup({ pluginId: 'plugin-a' });

      panel.activate();

      expect(transformer.getResolvedSystemTransformations().append).toHaveLength(1);

      const clone = panel.clone({ pluginId: 'plugin-b' });
      clone.activate();

      const clonedTransformer = clone.state.$data as SceneDataTransformer;

      expect(clonedTransformer).not.toBe(transformer);
      expect(clonedTransformer.getResolvedSystemTransformations()).toEqual({ prepend: [], append: [] });
      // The original is unaffected by what the clone resolved
      expect(transformer.getResolvedSystemTransformations().append).toHaveLength(1);
    });
  });
});

function getDataNodeWithTestData() {
  return new SceneDataNode({
    data: getTestData(),
  });
}

function getTestData(): PanelData {
  return {
    state: LoadingState.Loading,
    timeRange: getDefaultTimeRange(),
    annotations: [
      toDataFrame({
        fields: [
          { name: 'time', values: [1, 2, 2, 5, 5] },
          { name: 'id', values: ['1', '2', '2', '5', '5'] },
          {
            name: 'text',
            values: ['t1', 't2', 't3', 't4', 't5'],
            config: {
              links: [
                {
                  title: 'some annotation link',
                  url: 'some-valid-annotation-url',
                },
              ],
            },
          },
        ],
      }),
    ],
    alertState: {
      dashboardUID: '1',
      panelId: 18,
      state: AlertState.Pending,
      id: 123,
    },
    series: [
      toDataFrame({
        fields: [
          { name: 'A', type: FieldType.string, values: ['A', 'B', 'C'] },
          { name: 'B', type: FieldType.string, values: ['A', 'B', 'C'] },
        ],
      }),
    ],
  };
}
