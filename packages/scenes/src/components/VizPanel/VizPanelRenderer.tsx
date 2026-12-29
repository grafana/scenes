import { Trans, t } from '@grafana/i18n';
import React, { memo, RefCallback, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useMeasure } from 'react-use';

// @ts-ignore
import {
  AlertState,
  DataFrame,
  GrafanaTheme2,
  PanelData,
  PanelPlugin,
  PanelProps,
  PluginContextProvider,
  PluginType,
  QueryResultMetaNotice,
  renderMarkdown,
  SetPanelAttentionEvent,
} from '@grafana/data';

import { config, getAppEvents } from '@grafana/runtime';
import { PanelChrome, ErrorBoundaryAlert, PanelContextProvider, Tooltip, useStyles2, Icon } from '@grafana/ui';

import { emptyPanelData } from '../../core/SceneDataNode';
import { sceneGraph } from '../../core/sceneGraph';
import { isSceneObject, SceneComponentProps, SceneLayout, SceneObject } from '../../core/types';

import { VizPanel } from './VizPanel';
import { VizPanelFitContext } from './VizPanelFitContext';
import { css, cx } from '@emotion/css';
import { debounce } from 'lodash';
import { VizPanelSeriesLimit } from './VizPanelSeriesLimit';
import { useLazyLoaderIsInView } from '../layout/LazyLoader';

export function VizPanelRenderer({ model }: SceneComponentProps<VizPanel>) {
  const {
    title,
    options,
    fieldConfig,
    _pluginLoadError,
    displayMode,
    hoverHeader,
    showMenuAlways,
    hoverHeaderOffset,
    menu,
    headerActions,
    subHeader,
    subtitle,
    titleItems,
    seriesLimit,
    seriesLimitShowAll,
    description,
    collapsible,
    collapsed,
    _renderCounter = 0,
    _UNSAFE_clearPreviousFieldValues = false,
  } = model.useState();
  let [ref, { width, height }] = useMeasure();
  const { enabled: fitContent, minHeight: fitMinHeight, maxHeight: fitMaxHeight } = useContext(VizPanelFitContext);
  const appEvents = useMemo(() => getAppEvents(), []);

  const setPanelAttention = useCallback(() => {
    if (model.state.key) {
      appEvents.publish(new SetPanelAttentionEvent({ panelId: model.getPathId() }));
    }
  }, [model, appEvents]);

  const debouncedMouseMove = useMemo(
    () => debounce(setPanelAttention, 100, { leading: true, trailing: false }),
    [setPanelAttention]
  );

  // S3.0 RENDER TRACKING: Simple timing for performance measurement
  const profiler = useMemo(() => model.getProfiler(), [model]);

  // Capture render start time immediately when component function runs
  const currentRenderStart = performance.now();

  const endRenderCallbackRef = React.useRef<((endTimestamp: number, duration: number) => void) | null>(null);

  useLayoutEffect(() => {
    if (profiler) {
      const callback = profiler.onSimpleRenderStart(currentRenderStart);
      endRenderCallbackRef.current = callback || null;
    }
  });

  const subtitleContent = useMemo(() => {
    if (subtitle) {
      return renderMarkdown(model.interpolate(subtitle, undefined, 'text'));
    }
    return undefined;
  }, [subtitle, model]);

  // Use useEffect (after DOM updates) to measure complete render cycle timing
  useEffect(() => {
    if (endRenderCallbackRef.current) {
      const timestamp = performance.now();
      // Measure from component start to after DOM updates AND effects (complete render cycle)
      const duration = timestamp - currentRenderStart;
      endRenderCallbackRef.current(timestamp, duration);
      endRenderCallbackRef.current = null; // Clear callback after use
    }
  });

  const plugin = model.getPlugin() ?? getLoadingPlugin();

  const { dragClass, dragClassCancel } = getDragClasses(model);
  const dragHooks = getDragHooks(model);
  const dataObject = sceneGraph.getData(model);

  const rawData = dataObject.useState();

  useClearPreviousData(
    model,
    rawData.data,
    _UNSAFE_clearPreviousFieldValues ? model.getRetainedDataFrameSources() : [],
    _UNSAFE_clearPreviousFieldValues
  );

  const dataWithSeriesLimit = useDataWithSeriesLimit(rawData.data, seriesLimit, seriesLimitShowAll);
  // A throw here would skip the ErrorBoundaryAlert below and take down the whole page,
  // so keep it and rethrow it inside the boundary to show the error on this panel only.
  let dataWithFieldConfig: PanelData;
  let fieldConfigError: unknown;
  try {
    dataWithFieldConfig = model.applyFieldConfig(dataWithSeriesLimit);
  } catch (err) {
    fieldConfigError = err;
    dataWithFieldConfig = dataWithSeriesLimit ?? emptyPanelData;
  }
  const sceneTimeRange = sceneGraph.getTimeRange(model);
  const timeZone = sceneTimeRange.getTimeZone();
  const timeRange = model.getTimeRange(dataWithFieldConfig);

  // Switch to manual query execution if the panel is outside viewport
  const isInView = useLazyLoaderIsInView();
  useEffect(() => {
    if (dataObject.isInViewChanged) {
      dataObject.isInViewChanged(isInView);
    }
  }, [isInView, dataObject]);

  // Interpolate title
  const titleInterpolated = model.interpolate(title, undefined, 'text');
  const alertStateStyles = useStyles2(getAlertStateStyles);

  if (!plugin.panel) {
    return (
      <div>
        <Trans i18nKey="grafana-scenes.components.viz-panel-renderer.panel-plugin-has-no-panel-component">
          Panel plugin has no panel component
        </Trans>
      </div>
    );
  }

  const PanelComponent = plugin.panel;

  // If we have a query runner on our level inform it of the container width (used to set auto max data points)
  if (dataObject && dataObject.setContainerWidth) {
    dataObject.setContainerWidth(Math.round(width));
  }

  let subHeaderElement: React.ReactNode[] = [];

  if (subHeader) {
    if (Array.isArray(subHeader)) {
      subHeaderElement = subHeaderElement.concat(
        subHeader.map((subHeaderItem) => {
          return <subHeaderItem.Component model={subHeaderItem} key={`${subHeaderItem.state.key}`} />;
        })
      );
    } else if (isSceneObject(subHeader)) {
      subHeaderElement.push(<subHeader.Component model={subHeader} key={`${subHeader.state.key}`} />);
    } else {
      subHeaderElement.push(subHeader);
    }
  }

  let titleItemsElement: React.ReactNode[] = [];

  if (titleItems) {
    if (Array.isArray(titleItems)) {
      titleItemsElement = titleItemsElement.concat(
        titleItems.map((titleItem) => {
          return <titleItem.Component model={titleItem} key={`${titleItem.state.key}`} />;
        })
      );
    } else if (isSceneObject(titleItems)) {
      titleItemsElement.push(<titleItems.Component model={titleItems} />);
    } else {
      titleItemsElement.push(titleItems);
    }
  }

  if (seriesLimit) {
    titleItemsElement.push(
      <VizPanelSeriesLimit
        key="series-limit"
        data={rawData.data}
        seriesLimit={seriesLimit}
        showAll={seriesLimitShowAll}
        onShowAllSeries={() => model.setState({ seriesLimitShowAll: !seriesLimitShowAll })}
      />
    );
  }

  // If we have local time range show that in panel header
  if (model.state.$timeRange) {
    titleItemsElement.push(<model.state.$timeRange.Component model={model.state.$timeRange} key={model.state.key} />);
  }

  if (dataWithFieldConfig.alertState) {
    const alertState = dataWithFieldConfig.alertState;
    // @ts-expect-error ruleUID is added in a newer @grafana/data version
    const ruleUID: string | undefined = alertState.ruleUID;
    const alertRuleHref = ruleUID ? `${config.appSubUrl ?? ''}/alerting/grafana/${ruleUID}/view` : undefined;

    titleItemsElement.push(
      <Tooltip content={alertState.state ?? 'unknown'} key={`alert-states-icon-${model.state.key}`}>
        <PanelChrome.TitleItem
          href={alertRuleHref}
          className={cx({
            [alertStateStyles.ok]: alertState.state === AlertState.OK,
            [alertStateStyles.pending]: alertState.state === AlertState.Pending,
            [alertStateStyles.alerting]: alertState.state === AlertState.Alerting,
          })}
        >
          <Icon
            name="bell"
            type={alertState.state === AlertState.Alerting ? 'mono' : 'default'}
            className="panel-alert-icon"
            size="md"
          />
        </PanelChrome.TitleItem>
      </Tooltip>
    );
  }

  let panelMenu;
  if (menu) {
    panelMenu = <menu.Component model={menu} />;
  }

  let actionsElement: React.ReactNode | undefined;

  if (headerActions) {
    if (Array.isArray(headerActions)) {
      actionsElement = (
        <>
          {headerActions.map((action) => {
            return <action.Component model={action} key={`${action.state.key}`} />;
          })}
        </>
      );
    } else if (isSceneObject(headerActions)) {
      actionsElement = <headerActions.Component model={headerActions} />;
    } else {
      actionsElement = headerActions;
    }
  }

  // Data is always returned. For non-data panels, empty PanelData is returned.
  const data = dataWithFieldConfig!;

  const isReadyToRender = dataObject.isDataReadyToDisplay ? dataObject.isDataReadyToDisplay() : true;

  const context = model.getPanelContext();
  // The host (e.g. dashboard) only provides an inspector opener when the new panel errors UI
  // is enabled. Use its presence to decide between the new errors/notices popover and the
  // legacy single status message.
  // @ts-expect-error onOpenInspector is added in a newer @grafana/ui version
  const showNewPanelErrorsUI = Boolean(context.onOpenInspector);
  const panelId = model.getLegacyPanelId();
  const outdatedPluginError = t(
    'grafana-scenes.components.viz-panel-renderer.outdated-plugin-error',
    'An unexpected error occurred. Updating the "{{pluginName}}" plugin to the latest version may fix the problem.',
    { pluginName: plugin.meta.name }
  );

  // Wraps the whole chrome, not just the panel body, so header-slot content
  // can also reach PanelContext via usePanelContext() instead of being passed
  // props explicitly. PanelChrome itself reads onOpenInspector/onInvestigateErrors from this
  // context rather than through props.
  const panelChrome = (
    <PanelContextProvider value={context}>
      <PanelChrome
        title={titleInterpolated}
        description={description?.trim() ? model.getDescription : undefined}
        // @ts-expect-error remove this on next grafana/ui update
        subtitle={subtitleContent}
        loadingState={data.state}
        statusMessage={getChromeStatusMessage(data, _pluginLoadError)}
        statusItems={showNewPanelErrorsUI ? getChromeStatusItems(data, _pluginLoadError) : undefined}
        // Report the interaction for analytics; PanelChrome opens the inspector itself via
        // PanelContext's onOpenInspector.
        statusMessageOnClick={() => model.onStatusMessageClick()}
        width={width === 0 ? undefined : width}
        // In fit-content mode the height is content-driven: leave it undefined so
        // PanelChrome flows. A min-height floor keeps the chrome filled when
        // content is short; the layout's CSS caps the max.
        height={fitContent ? undefined : height === 0 ? undefined : height}
        minHeight={fitContent ? fitMinHeight : undefined}
        maxHeight={fitContent ? fitMaxHeight : undefined}
        selectionId={model.state.key}
        displayMode={displayMode}
        titleItems={titleItemsElement.length > 0 ? titleItemsElement : undefined}
        dragClass={dragClass}
        actions={actionsElement}
        dragClassCancel={dragClassCancel}
        padding={plugin.noPadding ? 'none' : 'md'}
        menu={panelMenu}
        onCancelQuery={model.onCancelQuery}
        onFocus={setPanelAttention}
        onMouseEnter={setPanelAttention}
        onMouseMove={debouncedMouseMove}
        subHeaderContent={subHeaderElement.length ? subHeaderElement : undefined}
        onDragStart={(e: React.PointerEvent) => {
          dragHooks.onDragStart?.(e, model);
        }}
        showMenuAlways={showMenuAlways}
        {...(collapsible
          ? {
              collapsible: Boolean(collapsible),
              collapsed,
              onToggleCollapse: model.onToggleCollapse,
            }
          : { hoverHeader, hoverHeaderOffset })}
      >
        {(innerWidth, innerHeight) => {
          // In fit-content mode height is auto (innerHeight is 0/undefined by
          // design), so only width gates rendering.
          if (innerWidth === 0 || (!fitContent && innerHeight === 0)) {
            return null;
          }

          return (
            <ErrorBoundaryAlert
              title={plugin.meta.hasUpdate ? outdatedPluginError : undefined}
              // The fallback data can be the same object as the next good data, so also reset when the error clears
              dependencies={[plugin, data, fieldConfigError !== undefined]}
            >
              <PluginContextProvider meta={plugin.meta}>
                {fieldConfigError !== undefined && <RethrowError error={fieldConfigError} />}
                {fieldConfigError === undefined && isReadyToRender && (
                  <PanelComponent
                    id={panelId}
                    data={data}
                    title={title}
                    timeRange={timeRange}
                    timeZone={timeZone}
                    options={options}
                    fieldConfig={fieldConfig}
                    transparent={displayMode === 'transparent'}
                    width={innerWidth}
                    // In fit-content mode innerHeight is the cap from maxHeight, not a size to fill.
                    height={fitContent ? 0 : innerHeight || 0}
                    // @ts-expect-error remove on next @grafana/data update (adds PanelProps.fitContent)
                    fitContent={fitContent || undefined}
                    fitMaxHeight={fitContent && innerHeight > 0 ? innerHeight : undefined}
                    renderCounter={_renderCounter}
                    replaceVariables={model.interpolate}
                    onOptionsChange={model.onOptionsChange}
                    onFieldConfigChange={model.onFieldConfigChange}
                    onChangeTimeRange={model.onTimeRangeChange}
                    eventBus={context.eventBus}
                  />
                )}
              </PluginContextProvider>
            </ErrorBoundaryAlert>
          );
        }}
      </PanelChrome>
    </PanelContextProvider>
  );

  // Fit-content: render the panel in normal flow (no absolute positioning) so
  // its content drives the height. `useMeasure` still tracks width; height is
  // ignored. The cell's CSS min/max bounds the final size.
  if (fitContent) {
    return (
      <div
        ref={ref as RefCallback<HTMLDivElement>}
        className={fitContentWrapper}
        data-viz-panel-key={model.state.key}
        data-viz-panel-id={model.getPathId()}
        data-testid={`${plugin.meta.id}-${model.state.key}`}
        data-plugin-id={plugin.meta.id}
      >
        {panelChrome}
      </div>
    );
  }

  return (
    <div className={relativeWrapper}>
      <div
        ref={ref as RefCallback<HTMLDivElement>}
        className={absoluteWrapper}
        data-viz-panel-key={model.state.key}
        data-viz-panel-id={model.getPathId()}
        data-testid={`${plugin.meta.id}-${model.state.key}`}
        data-plugin-id={plugin.meta.id}
      >
        {panelChrome}
      </div>
    </div>
  );
}

function collectValues(frames: readonly DataFrame[] | undefined, values: Set<unknown[]>): void {
  for (const frame of frames ?? []) {
    // Legacy streaming frames own mutable buffers that must not be truncated.
    if ('appendRow' in frame) {
      continue;
    }
    for (const field of frame.fields) {
      values.add(field.values);
    }
  }
}

interface CleanupTracking {
  owner: object;
  previousValues: Set<unknown[]>;
  currentValues: Set<unknown[]>;
  retainedValues: Set<unknown[]>;
  series?: DataFrame[];
  annotations?: DataFrame[];
  sources?: ReadonlyArray<readonly DataFrame[]>;
}

function resetCleanupTracking(cache: CleanupTracking, owner: object) {
  cache.owner = owner;
  cache.previousValues.clear();
  cache.currentValues.clear();
  cache.retainedValues.clear();
  cache.series = undefined;
  cache.annotations = undefined;
  cache.sources = undefined;
}

/**
 * @param owner Identity of the model whose data is tracked (the VizPanel). The renderer can be reused for a
 *   different model instance, so tracking is reset when the owner changes.
 */
export function useClearPreviousData(
  owner: object,
  data: PanelData | undefined,
  retainedSources: ReadonlyArray<readonly DataFrame[]>,
  enabled = true
) {
  const tracking = useRef<CleanupTracking | null>(null);
  const cache = (tracking.current ??= {
    owner,
    previousValues: new Set(),
    currentValues: new Set(),
    retainedValues: new Set(),
  });

  // A renderer reused for another model must not empty the previous model's arrays: that model may
  // be restored (e.g. by undo) and still owns them. Start tracking from scratch instead.
  if (cache.owner !== owner) {
    resetCleanupTracking(cache, owner);
  }

  if (!enabled) {
    resetCleanupTracking(cache, owner);
    return;
  }

  // Missing data can be temporary; keep candidates until the next result can establish ownership.
  if (!data) {
    return;
  }

  // Upstream data and runtime captures can change before an asynchronous pass publishes new output.
  if (
    cache.series === data.series &&
    cache.annotations === data.annotations &&
    cache.sources?.length === retainedSources.length &&
    cache.sources.every((source, index) => source === retainedSources[index])
  ) {
    return;
  }

  const { previousValues, currentValues, retainedValues } = cache;
  collectValues(data.series, currentValues);
  collectValues(data.annotations, currentValues);
  for (const source of retainedSources) {
    collectValues(source, retainedValues);
  }

  // React can retain old panel props. Empty obsolete rendered arrays, but preserve shared arrays
  // still needed by upstream data or a runtime stage, even when hidden from the current output.
  for (const values of previousValues) {
    if (currentValues.has(values)) {
      continue;
    }
    if (retainedValues.has(values)) {
      // Keep deferred candidates so a later query refresh can release them.
      currentValues.add(values);
    } else {
      values.length = 0;
    }
  }
  previousValues.clear();
  retainedValues.clear();
  cache.previousValues = currentValues;
  cache.currentValues = previousValues;
  cache.series = data.series;
  cache.annotations = data.annotations;
  cache.sources = retainedSources.slice();
}

function RethrowError({ error }: { error: unknown }): null {
  throw error;
}

function useDataWithSeriesLimit(data: PanelData | undefined, seriesLimit?: number, showAllSeries?: boolean) {
  return useMemo(() => {
    if (!data?.series || !seriesLimit || showAllSeries) {
      return data;
    }

    return {
      ...data,
      series: data.series.slice(0, seriesLimit),
    };
  }, [data, seriesLimit, showAllSeries]);
}

function getDragClasses(panel: VizPanel) {
  const parentLayout = sceneGraph.getLayout(panel);
  const isDraggable = parentLayout?.isDraggable();

  if (!parentLayout || !isDraggable || itemDraggingDisabled(panel, parentLayout)) {
    return { dragClass: '', dragClassCancel: '' };
  }

  return { dragClass: parentLayout.getDragClass?.(), dragClassCancel: parentLayout?.getDragClassCancel?.() };
}

function getDragHooks(panel: VizPanel) {
  const parentLayout = sceneGraph.getLayout(panel);
  return parentLayout?.getDragHooks?.() ?? {};
}

/**
 * Walks up the parent chain until it hits the layout object, trying to find the closest SceneGridItemLike ancestor.
 * It is not always the direct parent, because the VizPanel can be wrapped in other objects.
 */
function itemDraggingDisabled(item: SceneObject, layout: SceneLayout) {
  let obj: SceneObject | undefined = item;

  while (obj && obj !== layout) {
    if ('isDraggable' in obj.state && obj.state.isDraggable === false) {
      return true;
    }

    if ('repeatSourceKey' in obj.state && obj.state.repeatSourceKey) {
      return true;
    }

    obj = obj.parent;
  }

  return false;
}

function getChromeStatusMessage(data: PanelData, pluginLoadingError: string | undefined) {
  if (pluginLoadingError) {
    return pluginLoadingError;
  }

  let message = data.error ? data.error.message : undefined;

  // Handling multiple errors with a single string until we integrate VizPanel with inspector
  if (data.errors) {
    message = data.errors.map((e) => e.message).join(', ');
  }
  return message;
}

type PanelStatusSeverity = QueryResultMetaNotice['severity'];

interface PanelStatusItem {
  severity: PanelStatusSeverity;
  text: string;
}

/**
 * Builds the combined list of query errors and result notices shown in the panel header
 * status popover. Errors come from the query response, notices from the frame metadata.
 */
function getChromeStatusItems(data: PanelData, pluginLoadingError: string | undefined): PanelStatusItem[] {
  const items: PanelStatusItem[] = [];

  if (pluginLoadingError) {
    items.push({ severity: 'error', text: pluginLoadingError });
  }

  const errors = data.errors ?? (data.error ? [data.error] : []);
  for (const error of errors) {
    items.push({ severity: 'error', text: error.message ?? 'Query error' });
  }

  const seen = new Set<string>();
  for (const frame of data.series ?? []) {
    for (const notice of frame.meta?.notices ?? []) {
      const severity: PanelStatusSeverity = notice.severity ?? 'info';
      const key = `${severity}:${notice.text}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      items.push({ severity, text: notice.text });
    }
  }

  return items;
}

const relativeWrapper = css({
  position: 'relative',
  width: '100%',
  height: '100%',
});

/**
 * Sadly this this absolute wrapper is needed for the panel to adopt smaller sizes.
 * The combo of useMeasure and PanelChrome makes the panel take up the width it get's but that makes it impossible to
 * Then adapt to smaller space (say resizing the browser window or undocking menu).
 */
const absoluteWrapper = css({
  position: 'absolute',
  width: '100%',
  height: '100%',
});

/**
 * Fit-content wrapper: in normal flow so the panel content defines the height.
 * Width is still 100% of the (layout-constrained) cell.
 *
 * The single-cell grid + minHeight combo makes the chrome fill the cell when
 * the layout stretches it (e.g. matched row heights, where a sibling made the
 * row taller) while staying content-sized when the cell is auto: percentage
 * min-height resolves to nothing against an indefinite parent, and a grid's
 * lone auto row absorbs any extra height the min-height creates.
 */
const fitContentWrapper = css({
  position: 'relative',
  width: '100%',
  display: 'grid',
  minHeight: '100%',
  // PanelChrome gets a measured pixel width; without inline-size containment
  // that becomes the subtree's min-content width and flex/grid ancestors with
  // `min-width: auto` can never shrink again (the absolute wrapper provides
  // this decoupling in the default path). Containment zeroes the wrapper's
  // intrinsic inline size while keeping the block axis content-driven.
  contain: 'inline-size',
});

const getAlertStateStyles = (theme: GrafanaTheme2) => {
  return {
    ok: css({
      color: theme.colors.text.primary,
    }),
    pending: css({
      color: theme.colors.warning.text,
    }),
    alerting: css({
      color: theme.colors.error.text,
      // The mono bell draws its body at reduced opacity; render the whole bell in one solid color
      '.panel-alert-icon path': {
        opacity: 1,
      },
    }),
  };
};

let loadingPluginInstance: PanelPlugin | null = null;

export function getLoadingPlugin(): PanelPlugin {
  if (loadingPluginInstance) {
    return loadingPluginInstance;
  }

  const LoadingPluginComp = memo<PanelProps>(() => {
    return (
      <div>
        <Trans i18nKey="grafana-scenes.components.viz-panel-renderer.loading-plugin-panel">
          Loading plugin panel...
        </Trans>
      </div>
    );
  });

  LoadingPluginComp.displayName = 'LoadingPlugin';

  loadingPluginInstance = new PanelPlugin(LoadingPluginComp);

  loadingPluginInstance.meta = {
    id: 'loading-plugin',
    name: 'Loading Plugin',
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
        small: '',
      },
      screenshots: [],
      updated: '',
      version: '',
    },
  };

  return loadingPluginInstance;
}
