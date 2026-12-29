import { t } from '@grafana/i18n';
import {
  AbsoluteTimeRange,
  DataFrame,
  DataTopic,
  DataTransformerConfig,
  FieldConfigSource,
  PanelModel,
  PanelPlugin,
  toUtc,
  getPanelOptionsWithDefaults,
  ScopedVars,
  InterpolateFunction,
  CoreApp,
  DashboardCursorSync,
  PanelData,
  compareArrayValues,
  compareDataFrameStructures,
  applyFieldOverrides,
  PluginType,
  renderMarkdown,
  PanelPluginDataSupport,
} from '@grafana/data';
import { PanelContext, SeriesVisibilityChangeMode, VizLegendOptions } from '@grafana/ui';
import { config, getAppEvents, getPluginImportUtils } from '@grafana/runtime';
import { SceneObjectBase } from '../../core/SceneObjectBase';
import { sceneGraph } from '../../core/sceneGraph';
import { CustomTransformerDefinition, DeepPartial, SceneObject, SceneObjectState } from '../../core/types';

import { VizPanelRenderer } from './VizPanelRenderer';
import { VizPanelMenu } from './VizPanelMenu';
import { VariableDependencyConfig } from '../../variables/VariableDependencyConfig';
import { VariableCustomFormatterFn } from '../../variables/types';
import { seriesVisibilityConfigFactory } from './seriesVisibilityConfigFactory';
import { emptyPanelData } from '../../core/SceneDataNode';
import { changeSeriesColorConfigFactory } from './colorSeriesConfigFactory';
import { loadPanelPluginSync } from './registerRuntimePanelPlugin';
import { getCursorSyncScope } from '../../behaviors/CursorSync';
import { cloneDeep, isArray, isEmpty, isEqual, merge, mergeWith } from 'lodash';
import { UserActionEvent } from '../../core/events';
import { evaluateTimeRange } from '../../utils/evaluateTimeRange';
import { LiveNowTimer } from '../../behaviors/LiveNowTimer';
import { VizPanelRenderProfiler } from '../../performance/VizPanelRenderProfiler';
import { registerQueryWithController, wrapPromiseInStateObservable } from '../../querying/registerQueryWithController';
import { SceneDataTransformer } from '../../querying/SceneDataTransformer';
import { SceneQueryRunner } from '../../querying/SceneQueryRunner';
import { buildPathIdFor } from '../../utils/pathId';
import {
  SystemTransformationsProvider,
  TransformationOrigin,
} from '../../querying/systemTransformations/systemTransformationTypes';
import { VizPanelRuntimeTransformationsController } from './VizPanelRuntimeTransformations';
import { VizPanelRuntimeTransformations } from './VizPanelRuntimeTypes';

export interface VizPanelState<TOptions = {}, TFieldConfig = {}> extends SceneObjectState {
  /**
   * This is usually a plugin id that references a core plugin or an external plugin. But this can also reference a
   * runtime registered PanelPlugin registered via function registerScenePanelPlugin.
   */
  pluginId: string;
  title: string;
  /** Shown in info icon tooltip next to the title, supports markdown */
  description?: string;
  /** Shown as text below the title, supports markdown */
  subtitle?: string;
  options: DeepPartial<TOptions>;
  fieldConfig: FieldConfigSource<DeepPartial<TFieldConfig>>;
  pluginVersion?: string;
  displayMode?: 'default' | 'transparent';
  /**
   * Only shows header on hover, absolutly positioned above the panel.
   */
  hoverHeader?: boolean;
  /**
   * Offset hoverHeader position on the y axis
   */
  hoverHeaderOffset?: number;
  /**
   * Allows adding elements to the subheader of the panel.
   */
  subHeader?: React.ReactNode | SceneObject | SceneObject[];
  /**
   * Only shows vizPanelMenu on hover if false, otherwise the menu is always visible in the header
   */
  showMenuAlways?: boolean;
  /**
   * Defines a menu in the top right of the panel. The menu object is only activated when the dropdown menu itself is shown.
   * So the best way to add dynamic menu actions and links is by adding them in a behavior attached to the menu.
   */
  menu?: VizPanelMenu;
  /**
   * Defines a menu that renders panel link.
   **/
  titleItems?: React.ReactNode | SceneObject | SceneObject[];
  seriesLimit?: number;
  seriesLimitShowAll?: boolean;
  /**
   * Add action to the top right panel header
   */
  headerActions?: React.ReactNode | SceneObject | SceneObject[];
  /**
   * Mainly for advanced use cases that need custom handling of PanelContext callbacks.
   */
  extendPanelContext?: (vizPanel: VizPanel, context: PanelContext) => void;

  /**
   * @internal
   * experimental / temporary
   *
   * clears field.values arrays of previous/stale/retained series and annotations frames in PanelData
   *
   * see https://github.com/facebook/react/issues/36176
   * see https://github.com/grafana/grafana/pull/121682
   * see https://github.com/grafana/grafana/pull/120190
   **/
  _UNSAFE_clearPreviousFieldValues?: boolean;

  /**
   * Whether to check the panel plugin for system transformations. Set by host to gate rollout (feature toggle)
   */
  applyPluginTransformations?: boolean;

  /**
   * Sets panel chrome collapsed state
   */
  collapsible?: boolean;
  collapsed?: boolean;
  /** Marks object as a repeated object and a key pointer to source object */
  repeatSourceKey?: string;
  /**
   * @internal
   * Only for use from core to handle migration from old angular panels
   **/
  _UNSAFE_customMigrationHandler?: (panel: PanelModel, plugin: PanelPlugin) => void;
  /** Internal */
  _pluginLoadError?: string;
  /** Internal */
  _pluginInstanceState?: any;
  _renderCounter?: number;
}

export class VizPanel<TOptions = {}, TFieldConfig extends {} = {}>
  extends SceneObjectBase<VizPanelState<TOptions, TFieldConfig>>
  implements SystemTransformationsProvider
{
  public static Component = VizPanelRenderer;

  protected _variableDependency = new VariableDependencyConfig(this, {
    statePaths: ['title', 'options', 'fieldConfig'],
    onReferencedVariableValueChanged: () => {
      this.clearFieldConfigCache();
      this.forceRender();
    },
  });

  // Not part of state as this is not serializable
  protected _panelContext?: PanelContext;
  /**
   * The plugin this panel has adopted: options have been migrated and defaulted against it, so it
   * deliberately lags state.pluginId while a viz type change is still loading.
   */
  private _plugin?: PanelPlugin;
  /** The in-flight import, so concurrent callers share one. */
  private _pluginImport?: { pluginId: string; promise: Promise<PanelPlugin> };
  /** Counts _loadPlugin calls, so an older load cannot replace a newer one. */
  private _pluginLoadId = 0;
  /** Adopting the plugin threw, so _plugin is a placeholder that shows the error. */
  private _pluginAdoptionFailed = false;
  private _prevData?: PanelData;
  private _dataWithFieldConfig?: PanelData;
  private _structureRev = 0;
  private _runtimeTransformations: VizPanelRuntimeTransformationsController;

  public constructor(state: Partial<VizPanelState<TOptions, TFieldConfig>>) {
    super({
      options: {} as TOptions,
      fieldConfig: { defaults: {}, overrides: [] },
      title: t('grafana-scenes.components.viz-panel.title.title', 'Title'),
      pluginId: 'timeseries',
      _renderCounter: 0,
      ...state,
    });

    this._runtimeTransformations = new VizPanelRuntimeTransformationsController(this);

    this.addActivationHandler(() => {
      this._onActivate();
    });

    state.menu?.addActivationHandler(() => {
      this.publishEvent(new UserActionEvent({ origin: this, interaction: 'panel-menu-shown' }), true);
    });
  }

  /** Returns this panel's non-serializable runtime transformation controller. */
  public getRuntimeTransformations(): VizPanelRuntimeTransformations {
    return this._runtimeTransformations;
  }

  /** @internal Source array identities let renderer cleanup skip unchanged frames without scanning their fields. */
  public getRetainedDataFrameSources(): ReadonlyArray<readonly DataFrame[]> {
    const sources = this._runtimeTransformations.getRetainedDataFrameSources();
    let provider = sceneGraph.getData(this);

    while (provider instanceof SceneDataTransformer) {
      provider = provider.getSourceData();
      const data = provider.state.data;
      if (data?.series) {
        sources.push(data.series);
      }
      if (data?.annotations) {
        sources.push(data.annotations);
      }
    }

    return sources;
  }

  /**
   * Get the VizPanelRenderProfiler behavior if attached
   */
  public getProfiler(): VizPanelRenderProfiler | undefined {
    if (!this.state.$behaviors) {
      return undefined;
    }

    for (const behavior of this.state.$behaviors) {
      if (behavior instanceof VizPanelRenderProfiler) {
        return behavior;
      }
    }

    return undefined;
  }

  private _onActivate() {
    if (!this._plugin || this._pluginAdoptionFailed) {
      this._loadPlugin(this.state.pluginId);
    }

    // Options and field config can be fixed in place, for example by applying panel JSON, so try again
    this._subs.add(
      this.subscribeToState((newState, prevState) => {
        if (
          this._pluginAdoptionFailed &&
          (newState.fieldConfig !== prevState.fieldConfig || newState.options !== prevState.options)
        ) {
          this._loadPlugin(newState.pluginId);
        }
      })
    );
  }

  public forceRender(): void {
    // Incrementing the render counter means VizRepeater and its children will also re-render
    this.setState({ _renderCounter: (this.state._renderCounter ?? 0) + 1 });
  }

  private async _loadPlugin(
    pluginId: string,
    overwriteOptions?: DeepPartial<{}>,
    overwriteFieldConfig?: FieldConfigSource,
    isAfterPluginChange?: boolean
  ) {
    const profiler = this.getProfiler();
    const plugin = loadPanelPluginSync(pluginId);
    const loadId = ++this._pluginLoadId;

    if (plugin) {
      // Plugin was loaded from cache
      const endPluginLoadCallback = profiler?.onPluginLoadStart(pluginId);
      endPluginLoadCallback?.(plugin, true);
      this._pluginLoaded(loadId, plugin, overwriteOptions, overwriteFieldConfig, isAfterPluginChange).catch((err) =>
        this._onPluginLoadedError(loadId, pluginId, err)
      );
    } else {
      try {
        // Start profiling plugin load - get end callback
        const endPluginLoadCallback = profiler?.onPluginLoadStart(pluginId);

        const result = await this._importPlugin(pluginId);

        // End profiling plugin load (not from cache)
        endPluginLoadCallback?.(result, false);

        this._pluginLoaded(loadId, result, overwriteOptions, overwriteFieldConfig, isAfterPluginChange).catch((err) =>
          this._onPluginLoadedError(loadId, pluginId, err)
        );
      } catch (err: unknown) {
        this._pluginLoaded(loadId, getPanelPluginNotFound(pluginId)).catch((loadedErr) =>
          this._onPluginLoadedError(loadId, pluginId, loadedErr)
        );

        if (err instanceof Error && loadId === this._pluginLoadId) {
          this.setState({ _pluginLoadError: err.message });
        }
      }
    }
  }

  /**
   * A throw while adopting the plugin, for example from a saved field config with the wrong shape, would
   * otherwise leave the panel loading forever. Show it on this panel instead, and keep the saved state as is.
   */
  private _onPluginLoadedError(loadId: number, pluginId: string, err: unknown) {
    if (loadId !== this._pluginLoadId) {
      return;
    }

    this._plugin = getPanelPluginLoadError(pluginId, err);
    this._pluginAdoptionFailed = true;
    this.forceRender();
  }

  /**
   * The only place the plugin is imported. Concurrent callers (_loadPlugin, getPluginAsync) share one import,
   * and a rejection stays cached so a plugin that fails to load is not retried on every call.
   */
  private _importPlugin(pluginId: string): Promise<PanelPlugin> {
    if (this._pluginImport?.pluginId === pluginId) {
      return this._pluginImport.promise;
    }

    const promise = getPluginImportUtils().importPanelPlugin(pluginId);

    const queryControler = sceneGraph.getQueryController(this);
    if (queryControler && queryControler.state.enableProfiling) {
      wrapPromiseInStateObservable(promise)
        .pipe(registerQueryWithController({ type: `VizPanel/loadPlugin/${pluginId}`, origin: this }))
        .subscribe(() => {});
    }

    this._pluginImport = { pluginId, promise };

    return promise;
  }

  public getLegacyPanelId() {
    /**
     * The `/` part is here because a panel key can be in a clone chain
     * A clone chain looks like `panel-1-clone-0/grid-item-5/panel-14` where the last part is the panel key
     */
    const parts = this.state.key?.split('/') ?? [];

    if (parts.length === 0) {
      return 0;
    }

    const part = parts[parts.length - 1];
    const panelId = parseInt(part!.replace('panel-', ''), 10);

    if (isNaN(panelId)) {
      return 0;
    }

    return panelId;
  }

  /**
   * Unique id string that includes local variable values (for repeated panels)
   */
  public getPathId() {
    return buildPathIdFor(this);
  }

  private async _pluginLoaded(
    loadId: number,
    plugin: PanelPlugin,
    overwriteOptions?: DeepPartial<{}>,
    overwriteFieldConfig?: FieldConfigSource,
    isAfterPluginChange?: boolean
  ) {
    // A later load replaced this one while it waited on the import
    if (loadId !== this._pluginLoadId) {
      return;
    }

    const { options, fieldConfig, title, pluginVersion, _UNSAFE_customMigrationHandler } = this.state;

    const panel: PanelModel = {
      title,
      options,
      fieldConfig,
      id: this.getLegacyPanelId(),
      type: plugin.meta.id,
      pluginVersion: pluginVersion,
    };

    if (overwriteOptions) {
      panel.options = overwriteOptions;
    }

    if (overwriteFieldConfig) {
      panel.fieldConfig = overwriteFieldConfig;
    }

    const currentVersion = this._getPluginVersion(plugin);

    _UNSAFE_customMigrationHandler?.(panel, plugin);

    const needsMigration = currentVersion !== pluginVersion || plugin.shouldMigrate?.(panel);

    if (plugin.onPanelMigration && needsMigration && !isAfterPluginChange) {
      // These migration handlers also mutate panel.fieldConfig to migrate fieldConfig
      panel.options = await plugin.onPanelMigration(panel);

      // A later load replaced this one while it waited on the migration, and adopting it would write stale state
      if (loadId !== this._pluginLoadId) {
        return;
      }
    }

    // Some panels mutate the transformations on the panel as part of migrations.
    // Unfortunately, these mutations are not available until the panel plugin is loaded.
    // At this time, the data provider is already set, so this is the easiest way to fix it.
    let $data = this.state.$data;
    if (panel.transformations && $data) {
      if ($data instanceof SceneDataTransformer) {
        $data.setState({ transformations: panel.transformations });
      } else if ($data instanceof SceneQueryRunner) {
        $data.clearParent();
        $data = new SceneDataTransformer({
          transformations: panel.transformations,
          $data,
        });
      }
    }

    const withDefaults = getPanelOptionsWithDefaults({
      plugin,
      currentOptions: panel.options,
      currentFieldConfig: panel.fieldConfig,
      isAfterPluginChange: isAfterPluginChange ?? false,
    });

    // Data processed with another plugin, such as the error placeholder, lacks this plugin's field config
    if (this._plugin !== plugin) {
      this._dataWithFieldConfig = undefined;
    }

    this._plugin = plugin;
    this._pluginAdoptionFailed = false;

    this.setState({
      $data,
      options: withDefaults.options as DeepPartial<TOptions>,
      fieldConfig: withDefaults.fieldConfig,
      pluginVersion: currentVersion,
      pluginId: plugin.meta.id,
    });

    // The plugin arrives async so the pipeline may have already run a pass without its system
    // transformations.
    if (
      this.state.applyPluginTransformations && // does panel support system transformations?
      $data instanceof SceneDataTransformer &&
      $data.isActive &&
      // the plugin supplies a provider method, or a previous one did and its transformations must come back out
      (pluginProvidesSystemTransformations(plugin) || $data.hasAppliedSystemTransformations())
    ) {
      $data.reprocessTransformations();
    }

    // Non data panels needs to be re-rendered when time range change
    if (plugin.meta.skipDataQuery) {
      const sceneTimeRange = sceneGraph.getTimeRange(this);
      this._subs.add(sceneTimeRange.subscribeToState(() => this.forceRender()));
    }
  }

  private _getPluginVersion(plugin: PanelPlugin): string {
    return plugin && plugin.meta.info.version ? plugin.meta.info.version : config.buildInfo.version;
  }

  /**
   * The plugin this panel has adopted, or undefined while it is still loading.
   */
  public getPlugin(): PanelPlugin | undefined {
    return this._plugin;
  }

  /**
   * The plugin for the current state.pluginId, importing it if it is not loaded yet. Rejects when
   * the import does, like the host's importPanelPlugin.
   *
   * Unlike getPlugin this does not return undefined merely because the import has not finished, and
   * it does not wait on the panel being activated. It does not adopt what it resolves: option
   * migrations and the state write stay with _loadPlugin, on the render and viz change paths.
   */
  public getPluginAsync(): Promise<PanelPlugin> {
    const resolved = this._resolvePluginSync();

    return resolved ? Promise.resolve(resolved) : this._importPlugin(this.state.pluginId);
  }

  /**
   * The plugin for the current state.pluginId when it is available without importing: the one this
   * panel adopted, or one already in the host's cache.
   */
  private _resolvePluginSync(): PanelPlugin | undefined {
    const { pluginId } = this.state;

    const adopted = this._pluginAdoptionFailed ? undefined : this._plugin;

    return adopted?.meta.id === pluginId ? adopted : loadPanelPluginSync(pluginId);
  }

  /**
   * @internal
   * Marks this panel as a SystemTransformationsProvider; not for app code.
   */
  public readonly isSystemTransformationsProvider: true = true;

  /**
   * @internal
   * Identifies this panel's tier in its data pipeline; not for app code.
   */
  public readonly origin: TransformationOrigin = 'plugin';

  /**
   * @internal
   * Called by the SceneDataTransformer that discovered this panel with the frames about to enter the pipeline.
   */
  public getSystemTransformations({ series }: { series: DataFrame[] }): {
    prepend?: Array<DataTransformerConfig | CustomTransformerDefinition>;
    append?: Array<DataTransformerConfig | CustomTransformerDefinition>;
  } {
    const plugin = series.length > 0 ? this._pluginForTransformations() : undefined;
    const { prepend = [], append = [] } = plugin ? getPluginSystemTransformations(plugin, { series }) : {};
    const runtime = this._runtimeTransformations.getOperators();

    if (prepend.length === 0 && append.length === 0 && runtime.length === 0) {
      return {};
    }

    // runtime transforms are appended after any plugin (system) transformations
    return { prepend, append: [...append, ...runtime] };
  }

  /**
   * The plugin that contributes the transformations for this panel.
   */
  private _pluginForTransformations(): PanelPlugin | undefined {
    return this.state.applyPluginTransformations ? this._resolvePluginSync() : undefined;
  }

  public getPanelContext(): PanelContext {
    this._panelContext ??= this.buildPanelContext();

    return this._panelContext!;
  }

  public onTimeRangeChange = (timeRange: AbsoluteTimeRange) => {
    const sceneTimeRange = sceneGraph.getTimeRange(this);
    sceneTimeRange.onTimeRangeChange({
      raw: {
        from: toUtc(timeRange.from),
        to: toUtc(timeRange.to),
      },
      from: toUtc(timeRange.from),
      to: toUtc(timeRange.to),
    });
  };

  public getTimeRange = (data?: PanelData) => {
    const liveNowTimer = sceneGraph.findObject(this, (o) => o instanceof LiveNowTimer);
    const sceneTimeRange = sceneGraph.getTimeRange(this);

    if (liveNowTimer instanceof LiveNowTimer && liveNowTimer.isEnabled) {
      return evaluateTimeRange(
        sceneTimeRange.state.from,
        sceneTimeRange.state.to,
        sceneTimeRange.getTimeZone(),
        sceneTimeRange.state.fiscalYearStartMonth,
        sceneTimeRange.state.UNSAFE_nowDelay,
        sceneTimeRange.state.weekStart
      );
    }

    const plugin = this.getPlugin();
    if (plugin && !plugin.meta.skipDataQuery && data && data.timeRange) {
      return data.timeRange;
    }

    return sceneTimeRange.state.value;
  };

  public async changePluginType(pluginId: string, newOptions?: DeepPartial<{}>, newFieldConfig?: FieldConfigSource) {
    const { options: prevOptions, fieldConfig: prevFieldConfig, pluginId: prevPluginId } = this.state;

    //clear field config cache to update it later
    this._dataWithFieldConfig = undefined;

    // If state.pluginId is already the correct plugin we don't treat this as plain user panel type change
    const isAfterPluginChange = this.state.pluginId !== pluginId;
    await this._loadPlugin(pluginId, newOptions ?? {}, newFieldConfig, isAfterPluginChange);

    const panel: PanelModel = {
      title: this.state.title,
      options: this.state.options,
      fieldConfig: cloneDeep(this.state.fieldConfig),
      id: 1,
      type: pluginId,
    };

    // onPanelTypeChanged is mainly used by plugins to migrate from Angular to React.
    // For example, this will migrate options from 'graph' to 'timeseries' if the previous and new plugin ID matches.
    const updatedOptions = this._plugin?.onPanelTypeChanged?.(panel, prevPluginId, prevOptions, prevFieldConfig);

    // Clear the cache after onPanelTypeChanged in case a render repopulated it while
    // _loadPlugin was awaited, and apply any fieldConfig updates written by the handler.
    this._dataWithFieldConfig = undefined;
    if (!isEqual(panel.fieldConfig, this.state.fieldConfig)) {
      this.onFieldConfigChange(panel.fieldConfig, true);
    }

    if (updatedOptions && !isEmpty(updatedOptions)) {
      this.onOptionsChange(updatedOptions, true, true);
    }
  }

  public onTitleChange = (title: string) => {
    this.setState({ title });
  };

  public onDescriptionChange = (description: string) => {
    this.setState({ description });
  };

  public onDisplayModeChange = (displayMode: 'default' | 'transparent') => {
    this.setState({ displayMode });
  };

  public onToggleCollapse = (collapsed: boolean) => {
    this.setState({
      collapsed,
    });
  };

  public onOptionsChange = (optionsUpdate: DeepPartial<TOptions>, replace = false, isAfterPluginChange = false) => {
    const { fieldConfig, options } = this.state;

    // When replace is true, we want to replace the entire options object. Default will be applied.
    const nextOptions = replace
      ? optionsUpdate
      : mergeWith(cloneDeep(options), optionsUpdate, (objValue, srcValue, key, obj) => {
          if (isArray(srcValue)) {
            return srcValue;
          }
          // If customizer returns undefined, merging is handled by the method instead
          // so we need to override the value in the object instead
          if (objValue !== srcValue && typeof srcValue === 'undefined') {
            obj[key] = srcValue;
            return;
          }
          return;
        });

    // After a failed adoption _plugin is the error placeholder, and defaults from it can throw on the saved
    // field config. The state change loads the real plugin again, and that load applies its defaults.
    if (this._pluginAdoptionFailed) {
      this.setState({ options: nextOptions, _renderCounter: (this.state._renderCounter ?? 0) + 1 });
      return;
    }

    const withDefaults = getPanelOptionsWithDefaults({
      plugin: this._plugin!,
      currentOptions: nextOptions,
      currentFieldConfig: fieldConfig,
      isAfterPluginChange: isAfterPluginChange,
    });

    this.setState({
      options: withDefaults.options as DeepPartial<TOptions>,
      _renderCounter: (this.state._renderCounter ?? 0) + 1,
    });
  };

  public onFieldConfigChange = (fieldConfigUpdate: FieldConfigSource<DeepPartial<TFieldConfig>>, replace?: boolean) => {
    const { fieldConfig, options } = this.state;

    // When replace is true, we want to replace the entire field config. Default will be applied.
    const nextFieldConfig = replace ? fieldConfigUpdate : merge(cloneDeep(fieldConfig), fieldConfigUpdate);

    // After a failed adoption _plugin is the error placeholder. It registers none of the plugin's field config,
    // so defaults from it would drop saved custom config. The state change loads the real plugin again, and
    // that load applies its defaults.
    if (this._pluginAdoptionFailed) {
      this._dataWithFieldConfig = undefined;
      this.setState({ fieldConfig: nextFieldConfig });
      return;
    }

    const withDefaults = getPanelOptionsWithDefaults({
      plugin: this._plugin!,
      currentOptions: options,
      currentFieldConfig: nextFieldConfig,
      isAfterPluginChange: false,
    });

    this._dataWithFieldConfig = undefined;
    this.setState({ fieldConfig: withDefaults.fieldConfig });
  };

  public interpolate = ((value: string, scoped?: ScopedVars, format?: string | VariableCustomFormatterFn) => {
    return sceneGraph.interpolate(this, value, scoped, format);
  }) as InterpolateFunction;

  public getDescription = () => {
    this.publishEvent(new UserActionEvent({ origin: this, interaction: 'panel-description-shown' }), true);

    const { description } = this.state;
    if (description) {
      const markdown = this.interpolate(description);
      return renderMarkdown(markdown);
    }
    return '';
  };

  public clearFieldConfigCache() {
    this._dataWithFieldConfig = undefined;
  }

  /**
   * Called from the react render path to apply the field config to the data provided by the data provider
   */
  public applyFieldConfig(rawData?: PanelData): PanelData {
    const timestamp = performance.now();
    const plugin = this._plugin;

    const profiler = this.getProfiler();

    if (!plugin || plugin.meta.skipDataQuery || !rawData) {
      // TODO setup time range subscription instead
      return emptyPanelData;
    }

    // SceneQueryRunner preserves series array identity when frames haven't changed, but
    // still emits new PanelData on state transitions (onDataReceived). Detect this and skip
    // the expensive applyFieldOverrides step.
    if (this._prevData && this._dataWithFieldConfig) {
      if (this._prevData === rawData) {
        return this._dataWithFieldConfig;
      }
      if (this._prevData.series === rawData.series) {
        this._prevData = rawData;
        this._dataWithFieldConfig = {
          ...rawData,
          structureRev: this._dataWithFieldConfig.structureRev,
          series: this._dataWithFieldConfig.series,
        };
        return this._dataWithFieldConfig;
      }
    }

    // Start profiling data processing - get end callback
    const endFieldConfigCallback = profiler?.onFieldConfigStart(timestamp);

    const pluginDataSupport: PanelPluginDataSupport = plugin.dataSupport || { alertStates: false, annotations: false };

    const fieldConfigRegistry = plugin.fieldConfigRegistry;
    const prevFrames = this._dataWithFieldConfig?.series ?? [];
    const newFrames = applyFieldOverrides({
      data: rawData.series,
      fieldConfig: this.state.fieldConfig,
      fieldConfigRegistry,
      replaceVariables: this.interpolate,
      theme: config.theme2,
      timeZone: rawData.request?.timezone,
      // @ts-ignore - @grafana/data is getting this type in Grafana 13.
      featureToggles: config.featureToggles,
    });

    if (!compareArrayValues(newFrames, prevFrames, compareDataFrameStructures)) {
      this._structureRev++;
    }

    this._dataWithFieldConfig = {
      ...rawData,
      structureRev: this._structureRev,
      series: newFrames,
    };

    if (this._dataWithFieldConfig.annotations) {
      this._dataWithFieldConfig.annotations = applyFieldOverrides({
        data: this._dataWithFieldConfig.annotations,
        fieldConfig: {
          defaults: {},
          overrides: [],
        },
        fieldConfigRegistry,
        replaceVariables: this.interpolate,
        theme: config.theme2,
        timeZone: rawData.request?.timezone,
        // @ts-ignore - @grafana/data is getting this type in Grafana 13.
        featureToggles: config.featureToggles,
      });
    }

    if (!pluginDataSupport.alertStates) {
      this._dataWithFieldConfig.alertState = undefined;
    }

    if (!pluginDataSupport.annotations) {
      this._dataWithFieldConfig.annotations = undefined;
    }

    this._prevData = rawData;

    // End profiling data processing
    if (profiler) {
      endFieldConfigCallback?.(performance.now());
    }

    return this._dataWithFieldConfig;
  }

  public onCancelQuery = () => {
    this.publishEvent(new UserActionEvent({ origin: this, interaction: 'panel-cancel-query-clicked' }), true);
    const data = sceneGraph.getData(this);
    data.cancelQuery?.();
  };

  public onStatusMessageClick = () => {
    this.publishEvent(new UserActionEvent({ origin: this, interaction: 'panel-status-message-clicked' }), true);
  };

  /**
   * Panel context functions
   */
  private _onSeriesColorChange = (label: string, color: string) => {
    this.onFieldConfigChange(changeSeriesColorConfigFactory(label, color, this.state.fieldConfig));
  };

  private _onSeriesVisibilityChange = (label: string, mode: SeriesVisibilityChangeMode) => {
    if (!this._dataWithFieldConfig) {
      return;
    }

    this.onFieldConfigChange(
      seriesVisibilityConfigFactory(label, mode, this.state.fieldConfig, this._dataWithFieldConfig.series),
      true
    );
  };

  private _onInstanceStateChange = (state: any) => {
    if (this._panelContext) {
      this._panelContext = {
        ...this._panelContext,
        instanceState: state,
      };
    }

    this.setState({ _pluginInstanceState: state });
  };

  private _onToggleLegendSort = (sortKey: string) => {
    const legendOptions: VizLegendOptions = (this.state.options as any).legend;

    // We don't want to do anything when legend options are not available
    if (!legendOptions) {
      return;
    }

    let sortDesc = legendOptions.sortDesc;
    let sortBy = legendOptions.sortBy;
    if (sortKey !== sortBy) {
      sortDesc = undefined;
    }

    // if already sort ascending, disable sorting
    if (sortDesc === false) {
      sortBy = undefined;
      sortDesc = undefined;
    } else {
      sortDesc = !sortDesc;
      sortBy = sortKey;
    }

    this.onOptionsChange(
      {
        ...this.state.options,
        legend: { ...legendOptions, sortBy, sortDesc },
      } as TOptions,
      true
    );
  };

  public clone(withState?: Partial<VizPanelState>) {
    const dataWithoutRuntimeOutput =
      this._runtimeTransformations.getOperators().length > 0 && this.state.$data instanceof SceneDataTransformer
        ? { $data: this.state.$data.clone({ data: undefined }) }
        : {};

    // Clear _pluginInstanceState and _pluginLoadError as it's not safe to clone
    return super.clone({
      _pluginInstanceState: undefined,
      _pluginLoadError: undefined,
      ...dataWithoutRuntimeOutput,
      ...withState,
    });
  }

  private buildPanelContext(): PanelContext {
    const sync = getCursorSyncScope(this);

    const context = {
      eventsScope: sync ? sync.getEventsScope() : '__global_',
      eventBus: sync ? sync.getEventsBus(this) : getAppEvents(),
      app: CoreApp.Unknown,
      sync: () => {
        if (sync) {
          return sync.state.sync;
        }
        return DashboardCursorSync.Off;
      },
      onSeriesColorChange: this._onSeriesColorChange,
      onToggleSeriesVisibility: this._onSeriesVisibilityChange,
      onToggleLegendSort: this._onToggleLegendSort,
      onInstanceStateChange: this._onInstanceStateChange,
    };

    if (this.state.extendPanelContext) {
      this.state.extendPanelContext(this, context);
    }

    return context;
  }
}

/** A plugin whose panel rethrows the load error, so the panel's error boundary shows it. */
function getPanelPluginLoadError(id: string, error: unknown): PanelPlugin {
  const plugin = getPanelPluginNotFound(id);
  plugin.panel = () => {
    throw error;
  };
  return plugin;
}

function getPanelPluginNotFound(id: string): PanelPlugin {
  const plugin = new PanelPlugin(() => null);

  plugin.meta = {
    id: id,
    name: id,
    sort: 100,
    type: PluginType.panel,
    module: '',
    baseUrl: '',
    info: {
      author: {
        name: '',
      },
      description: '',
      links: [],
      logos: {
        large: '',
        small: 'public/img/grafana_icon.svg',
      },
      screenshots: [],
      updated: '',
      version: '',
    },
  };

  return plugin;
}

/**
 * The subset of PanelPlugin that carries panel plugin defined transformations.
 * This is a Grafana 13 addition to PanelPlugin, while scenes builds against
 * @grafana/data >= 11.6, so this file has to compile and behave against versions that lack it.
 */
interface PluginWithSystemTransformations {
  getSystemTransformations(ctx: { series: DataFrame[] }): {
    prepend?: Array<DataTransformerConfig | CustomTransformerDefinition>;
    append?: Array<DataTransformerConfig | CustomTransformerDefinition>;
  };
}

/**
 * Whether the plugin implements the contract
 */
function pluginProvidesSystemTransformations(
  plugin: PanelPlugin
): plugin is PanelPlugin & PluginWithSystemTransformations {
  // @todo remove type assertion after scenes builds against updated PanelPlugin in Grafana 13
  return typeof (plugin as Partial<PluginWithSystemTransformations>).getSystemTransformations === 'function';
}

/**
 * Internal helper - resolves system transformations from the plugin
 */
function getPluginSystemTransformations(
  plugin: PanelPlugin,
  ctx: { series: DataFrame[] }
): {
  prepend?: Array<DataTransformerConfig | CustomTransformerDefinition>;
  append?: Array<DataTransformerConfig | CustomTransformerDefinition>;
} {
  if (!pluginProvidesSystemTransformations(plugin)) {
    return {};
  }

  const { prepend = [], append = [] } = plugin.getSystemTransformations(ctx) ?? {};

  // The contract supports the series topic only.
  return { prepend: prepend.filter(appliesToSeriesTopic), append: append.filter(appliesToSeriesTopic) };
}

/**
 * Internal helper - checks if the transformation applies to series
 */
function appliesToSeriesTopic(transformation: DataTransformerConfig | CustomTransformerDefinition): boolean {
  if (typeof transformation === 'function') {
    return true;
  }

  return transformation.topic == null || transformation.topic === DataTopic.Series;
}
