import { Location } from 'history';

import { LocationService, locationService as locationServiceRuntime } from '@grafana/runtime';

import { SceneObjectStateChangedEvent } from '../core/events';
import { SceneObject, SceneObjectUrlValues, SceneUrlSyncOptions } from '../core/types';
import { writeSceneLog } from '../utils/writeSceneLog';
import { Subscription } from 'rxjs';
import { UniqueUrlKeyMapper } from './UniqueUrlKeyMapper';
import { getUrlState, isUrlValueEqual, syncStateFromUrl } from './utils';
import { BusEventWithPayload } from '@grafana/data';
import { useMemo } from 'react';
import { getClosest } from '../core/sceneGraph/utils';

export interface UrlSyncManagerLike {
  initSync(root: SceneObject): void;
  cleanUp(root: SceneObject): void;
  handleNewLocation(location: Location): void;
  handleNewObject(sceneObj: SceneObject): void;
}

/**
 * Notify the url sync manager of a new object that has been added to the scene
 * that needs to init state from URL.
 */
export class NewSceneObjectAddedEvent extends BusEventWithPayload<SceneObject> {
  public static readonly type = 'new-scene-object-added';
}

/**
 * Notify the url sync manager of a scene object that has been removed from the scene
 * and needs to clean up state from URL.
 */
export class SceneObjectRemovedEvent extends BusEventWithPayload<SceneObject> {
  public static readonly type = 'scene-object-removed';
}

export class UrlSyncManager implements UrlSyncManagerLike {
  private _urlKeyMapper: UniqueUrlKeyMapper;
  private _lastSyncedObjectKeys = new WeakMap<SceneObject, string[]>();
  private _sceneRoot?: SceneObject;
  private _subs: Subscription | undefined;
  private _removeActivationHandler: (() => void) | undefined;
  private _urlStateBeforeDeactivation: Map<SceneObject, string> | undefined;
  private _lastLocation: Location | undefined;
  private _locationService: LocationService;
  private _paramsCache: UrlParamsCache;
  private _options: SceneUrlSyncOptions;

  public constructor(_options: SceneUrlSyncOptions = {}, locationService: LocationService = locationServiceRuntime) {
    this._options = _options;
    this._locationService = locationService;
    this._paramsCache = new UrlParamsCache(locationService);

    this._urlKeyMapper = new UniqueUrlKeyMapper({
      namespace: _options.namespace,
      excludeFromNamespace: _options.excludeFromNamespace,
    });
  }

  /**
   * Updates the current scene state to match URL state.
   */
  public initSync(root: SceneObject) {
    if (this._subs) {
      writeSceneLog('UrlSyncManager', 'Unregister previous scene state subscription', this._sceneRoot?.state.key);
    }

    writeSceneLog('UrlSyncManager', 'init', root.state.key);

    this._removeActivationHandler?.();
    this._sceneRoot = root;
    this._subscribeToRoot(root);

    // Deactivating the root removes every listener on it, ours included. React StrictMode deactivates
    // and activates scenes once in development, so subscribe again on each activation that follows a
    // deactivation. The first activation of a root that was inactive here follows none, and keeps the
    // subscriptions above so listeners on the root run in the same order as before.
    // Children can activate again before the root and change state while we have no listeners, so
    // save each object's URL state on deactivation and handle the objects that changed on reactivation.
    let isFirstActivation = !root.isActive;
    this._removeActivationHandler = root.addActivationHandler(() => {
      if (isFirstActivation) {
        isFirstActivation = false;
      } else if (this._sceneRoot === root) {
        writeSceneLog('UrlSyncManager', 'Root reactivated, subscribe again', root.state.key);
        this._subscribeToRoot(root);
        this._handleStateChangedWhileInactive(root);
      }

      return () => {
        if (this._sceneRoot === root) {
          this._urlStateBeforeDeactivation = getUrlStatePerObject(root);
        }
      };
    });

    this._urlKeyMapper.clear();
    this._lastSyncedObjectKeys = new WeakMap<SceneObject, string[]>();
    this._lastLocation = this._locationService.getLocation();

    // Sync current url with state
    this.handleNewObject(this._sceneRoot);

    // The current activation of an active root has no deactivation handler of ours to save its state,
    // so save it now and keep it current while we have listeners
    this._urlStateBeforeDeactivation = root.isActive ? getUrlStatePerObject(root) : undefined;

    if (this._options.updateUrlOnInit) {
      // Get current url state and update url to match
      const urlState = getUrlState(root, this._urlKeyMapper.getOptions());

      if (isUrlStateDifferent(urlState, this._paramsCache.getParams())) {
        this._locationService.partial(urlState, true);
      }
    }
  }

  public cleanUp(root: SceneObject) {
    // Ignore this if we have a new or different root
    if (this._sceneRoot !== root) {
      return;
    }

    writeSceneLog('UrlSyncManager', 'Clean up');

    this._removeActivationHandler?.();
    this._removeActivationHandler = undefined;

    if (this._subs) {
      this._subs.unsubscribe();
      this._subs = undefined;

      writeSceneLog(
        'UrlSyncManager',
        'Root deactived, unsub to state',
        'same key',
        this._sceneRoot.state.key === root.state.key
      );
    }

    this._sceneRoot = undefined;
    this._lastLocation = undefined;
    this._urlStateBeforeDeactivation = undefined;
  }

  public handleNewLocation(location: Location) {
    if (!this._sceneRoot || this._lastLocation === location) {
      return;
    }

    writeSceneLog('UrlSyncManager', 'handleNewLocation');

    this._lastLocation = location;

    // Sync scene state tree from url
    syncStateFromUrl(this._sceneRoot!, this._paramsCache.getParams(), this._urlKeyMapper);
  }

  public handleNewObject(sceneObj: SceneObject) {
    if (!this._sceneRoot) {
      return;
    }

    syncStateFromUrl(sceneObj, this._paramsCache.getParams(), this._urlKeyMapper);
    this.cacheObjectUrlKeys(sceneObj);

    // Objects missing from the saved state are skipped on reactivation, so save the new ones. Skip an
    // object not yet attached under the root: its URL state can differ once attached, such as an
    // inherited time zone, and would look like a change on reactivation.
    const root = this._sceneRoot;
    if (this._urlStateBeforeDeactivation && getClosest(sceneObj, (obj) => obj === root || undefined)) {
      for (const [obj, urlState] of getUrlStatePerObject(sceneObj)) {
        this._urlStateBeforeDeactivation.set(obj, urlState);
      }
    }
  }

  private _subscribeToRoot(root: SceneObject) {
    this._subs?.unsubscribe();
    this._subs = new Subscription();

    this._subs.add(
      root.subscribeToEvent(SceneObjectStateChangedEvent, (evt) => {
        this.handleSceneObjectStateChanged(evt.payload.changedObject);
      })
    );

    this._subs.add(
      root.subscribeToEvent(NewSceneObjectAddedEvent, (evt) => {
        this.handleNewObject(evt.payload);
      })
    );

    this._subs.add(
      root.subscribeToEvent(SceneObjectRemovedEvent, (evt) => {
        this.handleObjectRemoved(evt.payload);
      })
    );
  }

  private _handleStateChangedWhileInactive(root: SceneObject) {
    const before = this._urlStateBeforeDeactivation;
    this._urlStateBeforeDeactivation = undefined;

    if (!before) {
      return;
    }

    const visitNode = (obj: SceneObject) => {
      const previous = before.get(obj);
      if (obj.urlSync && previous !== undefined && previous !== JSON.stringify(obj.urlSync.getUrlState())) {
        this.handleSceneObjectStateChanged(obj);
      }

      obj.forEachChild(visitNode);
    };

    visitNode(root);
  }

  /**
   * When a scene object is removed from the scene we clean up the URL keys it owned.
   * The removed object may already be detached from the scene tree, so we rely on the
   * unique keys cached while it was synced rather than recomputing them from the tree.
   */
  private handleObjectRemoved(sceneObj: SceneObject) {
    if (!this._sceneRoot) {
      return;
    }

    const searchParams = this._locationService.getSearch();
    const mappedUpdated: SceneObjectUrlValues = {};

    const visitNode = (obj: SceneObject) => {
      const keys = this._lastSyncedObjectKeys.get(obj);
      if (keys) {
        for (const uniqueKey of keys) {
          if (searchParams.has(uniqueKey)) {
            mappedUpdated[uniqueKey] = null;
          }
        }
      }

      this._lastSyncedObjectKeys.delete(obj);

      obj.forEachChild(visitNode);
    };

    visitNode(sceneObj);

    if (Object.keys(mappedUpdated).length > 0) {
      writeSceneLog('UrlSyncManager', 'handleObjectRemoved, cleaning up URL keys');
      this._locationService.partial(mappedUpdated, true);

      // Mark the location already handled
      this._lastLocation = this._locationService.getLocation();
    }
  }

  private handleSceneObjectStateChanged(changedObject: SceneObject) {
    if (!changedObject.urlSync) {
      return;
    }

    const newUrlState = changedObject.urlSync.getUrlState();
    this._urlStateBeforeDeactivation?.set(changedObject, JSON.stringify(newUrlState));
    const searchParams = this._locationService.getSearch();
    const mappedUpdated: SceneObjectUrlValues = {};
    const nextKeys: string[] = [];

    for (const key of changedObject.urlSync.getKeys()) {
      const uniqueKey = this._urlKeyMapper.getUniqueKey(key, changedObject);
      nextKeys.push(uniqueKey);

      if (!Object.prototype.hasOwnProperty.call(newUrlState, key)) {
        continue;
      }

      const newUrlValue = newUrlState[key];
      const currentUrlValue = searchParams.getAll(uniqueKey);

      if (!isUrlValueEqual(currentUrlValue, newUrlValue)) {
        mappedUpdated[uniqueKey] = newUrlValue;
      }
    }

    const previousKeys = this._lastSyncedObjectKeys.get(changedObject) ?? [];
    for (const staleKey of previousKeys) {
      if (!nextKeys.includes(staleKey) && searchParams.has(staleKey)) {
        mappedUpdated[staleKey] = null;
      }
    }

    this._lastSyncedObjectKeys.set(changedObject, nextKeys);

    if (Object.keys(mappedUpdated).length > 0) {
      const shouldCreateHistoryEntry = changedObject.urlSync.shouldCreateHistoryStep?.(newUrlState);
      const shouldReplace = shouldCreateHistoryEntry !== true;

      writeSceneLog('UrlSyncManager', 'onStateChange updating URL');
      this._locationService.partial(mappedUpdated, shouldReplace);

      /// Mark the location already handled
      this._lastLocation = this._locationService.getLocation();
    }
  }

  public getUrlState(root: SceneObject): SceneObjectUrlValues {
    return getUrlState(root, this._urlKeyMapper.getOptions());
  }

  private cacheObjectUrlKeys(root: SceneObject) {
    const visitNode = (obj: SceneObject) => {
      if (obj.urlSync) {
        const keys = obj.urlSync.getKeys().map((key) => this._urlKeyMapper.getUniqueKey(key, obj));
        this._lastSyncedObjectKeys.set(obj, keys);
      }

      obj.forEachChild(visitNode);
    };

    visitNode(root);
  }
}

class UrlParamsCache {
  #cache: URLSearchParams | undefined;
  #location: Location | undefined;

  public constructor(private locationService: LocationService) {}

  public getParams(): URLSearchParams {
    const location = this.locationService.getLocation();

    if (this.#location === location) {
      return this.#cache!;
    }

    this.#location = location;
    this.#cache = new URLSearchParams(location.search);

    return this.#cache;
  }
}

function getUrlStatePerObject(root: SceneObject): Map<SceneObject, string> {
  const result = new Map<SceneObject, string>();

  const visitNode = (obj: SceneObject) => {
    if (obj.urlSync) {
      result.set(obj, JSON.stringify(obj.urlSync.getUrlState()));
    }

    obj.forEachChild(visitNode);
  };

  visitNode(root);
  return result;
}

function isUrlStateDifferent(sceneUrlState: SceneObjectUrlValues, currentParams: URLSearchParams) {
  for (let key in sceneUrlState) {
    if (!isUrlValueEqual(currentParams.getAll(key), sceneUrlState[key])) {
      return true;
    }
  }

  return false;
}

/**
 * Creates a new memoized instance of the UrlSyncManager based on options
 */
export function useUrlSyncManager(options: SceneUrlSyncOptions, locationService: LocationService): UrlSyncManagerLike {
  return useMemo(
    () =>
      new UrlSyncManager(
        {
          updateUrlOnInit: options.updateUrlOnInit,
          createBrowserHistorySteps: options.createBrowserHistorySteps,
          namespace: options.namespace,
          excludeFromNamespace: options.excludeFromNamespace,
        },
        locationService
      ),
    [
      options.updateUrlOnInit,
      options.createBrowserHistorySteps,
      options.namespace,
      options.excludeFromNamespace,
      locationService,
    ]
  );
}
