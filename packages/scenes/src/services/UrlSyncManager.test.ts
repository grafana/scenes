import { Location } from 'history';

import { locationService } from '@grafana/runtime';

import { SceneFlexItem, SceneFlexLayout } from '../components/layout/SceneFlexLayout';
import { SceneObjectBase } from '../core/SceneObjectBase';
import { SceneTimeRange } from '../core/SceneTimeRange';
import { SceneObjectState, SceneObjectUrlSyncHandler, SceneObjectUrlValues } from '../core/types';

import { SceneObjectUrlSyncConfig } from './SceneObjectUrlSyncConfig';
import { NewSceneObjectAddedEvent, SceneObjectRemovedEvent, UrlSyncManager } from './UrlSyncManager';
import { activateFullSceneTree } from '../utils/test/activateFullSceneTree';
import { updateUrlStateAndSyncState } from '../../utils/test/updateUrlStateAndSyncState';

interface TestObjectState extends SceneObjectState {
  name: string;
  optional?: string;
  array?: string[];
  other?: string;
  nested?: TestObj;
}

class TestObj extends SceneObjectBase<TestObjectState> {
  protected _urlSync = new SceneObjectUrlSyncConfig(this, { keys: ['name', 'array', 'optional', 'nested'] });

  public getUrlState() {
    return {
      name: this.state.name,
      array: this.state.array,
      optional: this.state.optional,
      nested: this.state.nested ? 'nested' : undefined,
    };
  }

  public updateFromUrl(values: SceneObjectUrlValues) {
    if (typeof values.name === 'string') {
      this.setState({ name: values.name ?? 'NA' });
    }

    if (Array.isArray(values.array)) {
      this.setState({ array: values.array });
    }

    if (values.hasOwnProperty('optional')) {
      this.setState({ optional: typeof values.optional === 'string' ? values.optional : undefined });
    }

    if (values.hasOwnProperty('nested') && !this.state.nested) {
      this.setState({ nested: new TestObj({ name: 'default name' }) });
    }
  }
}

interface DynamicKeyObjState extends SceneObjectState {
  urlKey: string;
  value: string;
}

class DynamicKeyObj extends SceneObjectBase<DynamicKeyObjState> {
  protected _urlSync: SceneObjectUrlSyncHandler = new DynamicKeyObjUrlSyncHandler(this);
}

class DynamicKeyObjUrlSyncHandler implements SceneObjectUrlSyncHandler {
  public constructor(private _sceneObject: DynamicKeyObj) {}

  private getKey() {
    return `var-${this._sceneObject.state.urlKey}`;
  }

  public getKeys() {
    return [this.getKey()];
  }

  public getUrlState() {
    return { [this.getKey()]: this._sceneObject.state.value };
  }

  public updateFromUrl(values: SceneObjectUrlValues) {
    const value = values[this.getKey()];
    if (typeof value === 'string') {
      this._sceneObject.setState({ value });
    }
  }
}

interface ConditionalClearObjState extends SceneObjectState {
  value: string;
  optional?: string;
  shouldClearOptional?: boolean;
}

class ConditionalClearObj extends SceneObjectBase<ConditionalClearObjState> {
  protected _urlSync = new SceneObjectUrlSyncConfig(this, { keys: ['value', 'optional'] });

  public getUrlState() {
    const urlState: SceneObjectUrlValues = {
      value: this.state.value,
    };

    if (this.state.shouldClearOptional) {
      urlState.optional = null;
    }

    return urlState;
  }

  public updateFromUrl(values: SceneObjectUrlValues) {
    if (typeof values.value === 'string') {
      this.setState({ value: values.value });
    }

    if (values.hasOwnProperty('optional')) {
      this.setState({ optional: typeof values.optional === 'string' ? values.optional : undefined });
    }
  }
}

describe.each([
  ['Without namespace', undefined],
  ['With a namespace', { namespace: 'ns' }],
])('UrlSyncManager', (msg, options) => {
  let urlManager: UrlSyncManager;
  let locationUpdates: Location[] = [];
  let listenUnregister: () => void;
  let scene: SceneFlexLayout;
  let deactivate = () => {};

  beforeEach(() => {
    locationUpdates = [];
    deactivate = () => {};
    listenUnregister = locationService.getHistory().listen((location) => {
      locationUpdates.push(location);
    });
  });

  afterEach(() => {
    deactivate();
    listenUnregister();
    urlManager.cleanUp(scene);
    locationService.push('/');
  });

  describe(msg, () => {
    describe('getUrlState', () => {
      it('returns the full url state', () => {
        const obj = new TestObj({ name: 'test', optional: 'handler', array: ['A', 'B'] });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);

        if (!options) {
          expect(urlManager.getUrlState(scene)).toEqual({
            name: 'test',
            optional: 'handler',
            array: ['A', 'B'],
          });
        } else {
          expect(urlManager.getUrlState(scene)).toEqual({
            'ns-name': 'test',
            'ns-optional': 'handler',
            'ns-array': ['A', 'B'],
          });
        }
      });
    });

    describe('When state changes', () => {
      it('should update url', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        // When making state change
        obj.setState({ name: 'test2' });

        // Should update url
        const searchObj = locationService.getSearchObject();

        const paramName = !options ? 'name' : `${options.namespace}-name`;
        expect(searchObj[paramName]).toBe('test2');

        // When making unrelated state change
        obj.setState({ other: 'not synced' });

        // Should not update url
        expect(locationUpdates.length).toBe(1);
      });

      it('should keep updating url after the root is deactivated and activated again', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        // React StrictMode does this in development
        scene.activate()();
        deactivate = scene.activate();

        obj.setState({ name: 'test2' });

        const paramName = !options ? 'name' : `${options.namespace}-name`;
        expect(locationService.getSearchObject()[paramName]).toBe('test2');
      });

      it('should update url for state changed while the root was inactive', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        // Under StrictMode, children activate again before the root and can change state then
        scene.activate()();
        obj.setState({ name: 'test2' });
        deactivate = scene.activate();

        const paramName = !options ? 'name' : `${options.namespace}-name`;
        expect(locationService.getSearchObject()[paramName]).toBe('test2');
      });

      it('should update url for state changed while the root was inactive when it was active at init', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        const firstDeactivate = scene.activate();
        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        firstDeactivate();
        obj.setState({ name: 'test2' });
        deactivate = scene.activate();

        const paramName = !options ? 'name' : `${options.namespace}-name`;
        expect(locationService.getSearchObject()[paramName]).toBe('test2');
      });

      it('should keep the state of an object added without an event when the root activates again', () => {
        scene = new SceneFlexLayout({ children: [] });

        const firstDeactivate = scene.activate();
        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        const obj = new TestObj({ name: 'test', optional: 'keep' });
        scene.setState({ children: [new SceneFlexItem({ body: obj })] });

        firstDeactivate();
        deactivate = scene.activate();

        expect(obj.state.optional).toBe('keep');
      });

      it('should not write unchanged state to the url when the root activates again', () => {
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: new TestObj({ name: 'test' }) })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        scene.activate()();
        deactivate = scene.activate();

        expect(locationUpdates.length).toBe(0);
      });

      it('should keep its subscriptions on the first activation after init', () => {
        scene = new SceneFlexLayout({ children: [new SceneFlexItem({ body: new TestObj({ name: 'test' }) })] });
        const subscribeSpy = jest.spyOn(scene, 'subscribeToEvent');

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);
        const callsAfterInit = subscribeSpy.mock.calls.length;

        deactivate = scene.activate();

        expect(subscribeSpy.mock.calls.length).toBe(callsAfterInit);
      });

      it('should keep updating url when the root was already active at init and activates again', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        const firstDeactivate = scene.activate();
        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        firstDeactivate();
        deactivate = scene.activate();

        obj.setState({ name: 'test2' });

        const paramName = !options ? 'name' : `${options.namespace}-name`;
        expect(locationService.getSearchObject()[paramName]).toBe('test2');
      });

      it('should update url for an object added while the root was active at init and changed while inactive', () => {
        scene = new SceneFlexLayout({ children: [] });

        const firstDeactivate = scene.activate();
        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        const obj = new TestObj({ name: 'test' });
        scene.setState({ children: [new SceneFlexItem({ body: obj })] });
        scene.publishEvent(new NewSceneObjectAddedEvent(obj), true);

        firstDeactivate();
        obj.setState({ name: 'test2' });
        deactivate = scene.activate();

        const paramName = !options ? 'name' : `${options.namespace}-name`;
        expect(locationService.getSearchObject()[paramName]).toBe('test2');
      });

      it('should keep url changes made while inactive for an object announced before it was attached', () => {
        scene = new SceneFlexLayout({
          $timeRange: new SceneTimeRange({ from: 'now-1h', to: 'now', timeZone: 'Europe/Berlin' }),
          children: [],
        });

        const firstDeactivate = scene.activate();
        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        // The time range has no time zone of its own, so it inherits Europe/Berlin only once attached
        const timeRange = new SceneTimeRange({ from: 'now-2h', to: 'now' });
        const item = new SceneFlexItem({ $timeRange: timeRange, body: new TestObj({ name: 'test' }) });
        scene.publishEvent(new NewSceneObjectAddedEvent(item), true);
        scene.setState({ children: [item] });

        firstDeactivate();
        const paramName = !options ? 'from-2' : `${options.namespace}-from-2`;
        locationService.partial({ [paramName]: 'now-12h' }, true);
        const urlWhileInactive = locationService.getSearchObject();

        deactivate = scene.activate();

        expect(locationService.getSearchObject()).toEqual(urlWhileInactive);
      });

      it('should update url for state changed back while inactive when the root was active at init', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        const firstDeactivate = scene.activate();
        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        obj.setState({ name: 'test2' });
        firstDeactivate();
        obj.setState({ name: 'test' });
        deactivate = scene.activate();

        const paramName = !options ? 'name' : `${options.namespace}-name`;
        expect(locationService.getSearchObject()[paramName]).toBe('test');
      });

      it('should not update url after clean up when the root activates again', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);
        urlManager.cleanUp(scene);

        deactivate = scene.activate();
        obj.setState({ name: 'test2' });

        expect(locationUpdates.length).toBe(0);
      });

      it('should remove stale URL key when object url key changes', () => {
        const obj = new DynamicKeyObj({ urlKey: 'custom1', value: 'value-a' });
        const keyPrefix = options?.namespace ? `${options.namespace}-` : '';
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene);
        deactivate = scene.activate();

        expect(locationService.getSearchObject()).toEqual({ [`${keyPrefix}var-custom1`]: 'value-a' });

        obj.setState({ urlKey: 'custom0' });

        expect(locationService.getSearchObject()).toEqual({ [`${keyPrefix}var-custom0`]: 'value-a' });
      });

      it('should not remove declared keys omitted from getUrlState', () => {
        const obj = new ConditionalClearObj({ value: 'a' });
        const keyPrefix = options?.namespace ? `${options.namespace}-` : '';
        const optionalKey = `${keyPrefix}optional`;
        const valueKey = `${keyPrefix}value`;

        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        locationService.partial({ [optionalKey]: 'keep-me' });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);
        deactivate = scene.activate();

        obj.setState({ value: 'b' });

        expect(locationService.getSearchObject()).toEqual({
          [optionalKey]: 'keep-me',
          [valueKey]: 'b',
        });
      });

      it('should still clear omitted key when handler explicitly sets null', () => {
        const obj = new ConditionalClearObj({ value: 'a' });
        const keyPrefix = options?.namespace ? `${options.namespace}-` : '';
        const optionalKey = `${keyPrefix}optional`;
        const valueKey = `${keyPrefix}value`;

        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        locationService.partial({ [optionalKey]: 'clear-me' });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);
        deactivate = scene.activate();

        obj.setState({ value: 'b', shouldClearOptional: true });

        expect(locationService.getSearchObject()).toEqual({
          [valueKey]: 'b',
        });
      });
    });

    describe('When a scene object is removed', () => {
      it('should clean up the URL keys the removed object owned', () => {
        const objToKeep = new TestObj({ name: 'keep' });
        const objToRemove = new TestObj({ name: 'remove' });
        const keyPrefix = options?.namespace ? `${options.namespace}-` : '';

        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: objToKeep }), new SceneFlexItem({ body: objToRemove })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);
        deactivate = scene.activate();

        // Populate the url for both objects
        objToKeep.setState({ optional: 'keep-optional' });
        objToRemove.setState({ optional: 'remove-optional' });

        expect(locationService.getSearchObject()).toEqual({
          [`${keyPrefix}name`]: 'keep',
          [`${keyPrefix}optional`]: 'keep-optional',
          [`${keyPrefix}name-2`]: 'remove',
          [`${keyPrefix}optional-2`]: 'remove-optional',
        });

        // When an object is removed from the scene
        scene.publishEvent(new SceneObjectRemovedEvent(objToRemove), true);

        // Should only remove the url keys that the removed object owned
        expect(locationService.getSearchObject()).toEqual({
          [`${keyPrefix}name`]: 'keep',
          [`${keyPrefix}optional`]: 'keep-optional',
        });
      });
    });

    describe('Initiating url from state', () => {
      it('Should sync initial scene state with url', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene);

        expect(locationUpdates.length).toBe(1);

        const paramName = !options ? 'name' : `${options.namespace}-name`;
        expect(locationUpdates[0].search).toBe(`?${paramName}=test`);
      });

      it('Should not update url if there is no difference', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        locationService.partial({ name: 'test' });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        expect(locationUpdates.length).toBe(1);
      });
    });

    describe('Initiating state from url', () => {
      it('Should sync nested objects created during sync', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        const query = !options
          ? { name: 'name-from-url', nested: 'nested', 'name-2': 'nested name from initial url' }
          : {
              [`${options.namespace}-name`]: 'name-from-url',
              [`${options.namespace}-nested`]: 'nested',
              [`${options.namespace}-name-2`]: 'nested name from initial url',
            };

        locationService.partial(query);

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        expect(obj.state.nested?.state.name).toBe('nested name from initial url');
      });

      it('Should update scene state from url for objects created after initial sync', () => {
        scene = new SceneFlexLayout({ children: [] });

        const query = !options
          ? { name: 'name-from-url' }
          : {
              [`${options.namespace}-name`]: 'name-from-url',
            };

        locationService.partial(query);

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        const obj = new TestObj({ name: 'test' });
        urlManager.handleNewObject(obj);

        scene.setState({ children: [new SceneFlexItem({ body: obj })] });

        expect(obj.state.name).toEqual('name-from-url');
      });
    });

    describe('When url changes', () => {
      it('should update state', () => {
        const obj = new TestObj({ name: 'test' });
        const initialObjState = obj.state;
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        // When non relevant key changes in url
        updateUrlStateAndSyncState({ someOtherProp: 'test2' }, urlManager);

        // Should not affect state
        expect(obj.state).toBe(initialObjState);

        const paramName = !options ? 'name' : `${options.namespace}-name`;

        // When relevant key changes in url
        updateUrlStateAndSyncState({ [paramName]: 'test2' }, urlManager);

        // Should update state
        expect(obj.state.name).toBe('test2');

        // When relevant key is cleared
        updateUrlStateAndSyncState({ [paramName]: null }, urlManager);

        // When relevant key is set to current state
        const currentState = obj.state;
        updateUrlStateAndSyncState({ [paramName]: currentState.name }, urlManager);
        // Should not affect state (same instance)
        expect(obj.state).toBe(currentState);
      });

      it('should ignore location update when handleNewLocation is not called', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        obj.setState({ optional: 'newValue' });

        // Should not affect state
        const paramName = !options ? 'optional' : `${options.namespace}-optional`;
        expect(locationService.getSearchObject()[paramName]).toBe('newValue');

        // Move to new path
        locationService.push('/new/path');

        // Expect state to remain
        expect(obj.state.optional).toBe('newValue');
      });
    });

    describe('When multiple scene objects wants to set same url keys', () => {
      it('should give each object a unique key', () => {
        const outerTimeRange = new SceneTimeRange();
        const innerTimeRange = new SceneTimeRange();

        scene = new SceneFlexLayout({
          children: [
            new SceneFlexItem({
              body: new SceneFlexLayout({
                $timeRange: innerTimeRange,
                children: [],
              }),
            }),
          ],
          $timeRange: outerTimeRange,
        });

        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene);

        deactivate = scene.activate();

        // When making state changes for second object with same key
        innerTimeRange.setState({ from: 'now-10m' });

        // Should use unique key based where it is in the scene
        expect(locationService.getSearchObject()).toEqual({
          from: 'now-6h',
          ['from-2']: 'now-10m',
          timezone: 'browser',
          to: 'now',
          ['to-2']: 'now',
          ['timezone-2']: 'browser',
        });

        outerTimeRange.setState({ from: 'now-20m' });

        // Should not suffix key for first object
        expect(locationService.getSearchObject()).toEqual({
          from: 'now-20m',
          to: 'now',
          timezone: 'browser',
          ['from-2']: 'now-10m',
          ['to-2']: 'now',
          ['timezone-2']: 'browser',
        });

        // When updating via url
        updateUrlStateAndSyncState({ ['from-2']: 'now-10s' }, urlManager);
        // should find the correct object
        expect(innerTimeRange.state.from).toBe('now-10s');
        // should not update the first object
        expect(outerTimeRange.state.from).toBe('now-20m');
        // Should not cause another url update
        expect(locationUpdates.length).toBe(4);
      });

      it('should handle dynamically added objects that use same key', () => {
        const outerTimeRange = new SceneTimeRange();
        const layout = new SceneFlexLayout({ children: [] });

        scene = new SceneFlexLayout({
          children: [
            new SceneFlexItem({
              body: layout,
            }),
          ],
          $timeRange: outerTimeRange,
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        outerTimeRange.setState({ from: 'now-20m' });

        const dynamicallyAddedTimeRange = new SceneTimeRange();
        layout.setState({ $timeRange: dynamicallyAddedTimeRange });

        dynamicallyAddedTimeRange.setState({ from: 'now-5m' });

        // Should use unique key based where it is in the scene
        expect(locationService.getSearchObject()['from-2']).toBe('now-5m');

        // Now set a new instance of the time range (making the prevous time range an orphan)
        const dynamicallyAddedTimeRange2 = new SceneTimeRange();
        layout.setState({ $timeRange: dynamicallyAddedTimeRange2 });

        dynamicallyAddedTimeRange2.setState({ from: 'now-1s' });
        // should still use same key
        expect(locationService.getSearchObject()['from-2']).toBe('now-1s');
      });

      it('should use scene order when duplicate key appears after rename', () => {
        const dashboardObj = new DynamicKeyObj({ urlKey: 'custom0', value: 'dashboard' });
        const sectionObj = new DynamicKeyObj({ urlKey: 'custom1', value: 'section' });
        const keyPrefix = options?.namespace ? `${options.namespace}-` : '';

        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: dashboardObj }), new SceneFlexItem({ body: sectionObj })],
        });

        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene);
        deactivate = scene.activate();

        sectionObj.setState({ urlKey: 'custom0' });

        expect(locationService.getSearchObject()).toEqual({
          [`${keyPrefix}var-custom0`]: 'dashboard',
          [`${keyPrefix}var-custom0-2`]: 'section',
        });
      });

      it('should keep duplicate-key values mapped after re-init from URL', () => {
        const dashboardObj = new DynamicKeyObj({ urlKey: 'custom0', value: 'dashboard' });
        const sectionObj = new DynamicKeyObj({ urlKey: 'custom1', value: 'section' });

        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: dashboardObj }), new SceneFlexItem({ body: sectionObj })],
        });

        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene);
        deactivate = scene.activate();

        sectionObj.setState({ urlKey: 'custom0' });
        const stableSearch = locationService.getLocation().search;

        deactivate();
        urlManager.cleanUp(scene);

        const refreshedDashboardObj = new DynamicKeyObj({ urlKey: 'custom0', value: 'initial-dashboard' });
        const refreshedSectionObj = new DynamicKeyObj({ urlKey: 'custom0', value: 'initial-section' });

        scene = new SceneFlexLayout({
          children: [
            new SceneFlexItem({ body: refreshedDashboardObj }),
            new SceneFlexItem({ body: refreshedSectionObj }),
          ],
        });

        locationService.replace({ search: stableSearch });
        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);
        deactivate = scene.activate();

        expect(refreshedDashboardObj.state.value).toBe('dashboard');
        expect(refreshedSectionObj.state.value).toBe('section');
      });

      it('should keep distinct values when URL updates duplicate keys directly', () => {
        const keyPrefix = options?.namespace ? `${options.namespace}-` : '';
        const dashboardObj = new DynamicKeyObj({ urlKey: 'custom0', value: 'dashboard' });
        const sectionObj = new DynamicKeyObj({ urlKey: 'custom0', value: 'section' });

        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: dashboardObj }), new SceneFlexItem({ body: sectionObj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);
        deactivate = scene.activate();

        updateUrlStateAndSyncState(
          {
            [`${keyPrefix}var-custom0`]: 'foo',
            [`${keyPrefix}var-custom0-2`]: 'bar',
          },
          urlManager
        );

        expect(dashboardObj.state.value).toBe('foo');
        expect(sectionObj.state.value).toBe('bar');
      });

      it('should keep global key unsuffixed through rename and re-init flow', () => {
        const keyPrefix = options?.namespace ? `${options.namespace}-` : '';
        const globalVar = new DynamicKeyObj({ urlKey: 'custom0', value: 'foo' });
        const sectionVar = new DynamicKeyObj({ urlKey: 'custom1', value: '' });

        scene = new SceneFlexLayout({
          children: [
            new SceneFlexItem({ body: globalVar }),
            new SceneFlexItem({
              body: new SceneFlexLayout({
                children: [new SceneFlexItem({ body: sectionVar })],
              }),
            }),
          ],
        });

        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene);
        deactivate = scene.activate();

        // Initial edit state mirrors URL like: var-custom0=foo&var-custom1=
        expect(locationService.getSearchObject()).toEqual({
          [`${keyPrefix}var-custom0`]: 'foo',
          [`${keyPrefix}var-custom1`]: '',
        });

        // Rename section variable to collide with global variable name
        sectionVar.setState({ urlKey: 'custom0' });

        expect(locationService.getSearchObject()).toEqual({
          [`${keyPrefix}var-custom0`]: 'foo',
          [`${keyPrefix}var-custom0-2`]: '',
        });

        // User edits URL directly and then clears URL params before reload
        updateUrlStateAndSyncState({ [`${keyPrefix}var-custom0`]: 'bar' }, urlManager);
        locationService.replace({ search: '' });

        // Simulate reload/init behavior that writes URL from current scene state
        urlManager.cleanUp(scene);
        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene);
        deactivate = scene.activate();

        expect(locationService.getSearchObject()).toEqual({
          [`${keyPrefix}var-custom0`]: 'bar',
          [`${keyPrefix}var-custom0-2`]: '',
        });
      });

      it('should not swap key ownership when only unsuffixed key is edited', () => {
        const keyPrefix = options?.namespace ? `${options.namespace}-` : '';
        const globalVar = new DynamicKeyObj({ urlKey: 'custom0', value: 'foo' });
        const sectionVar = new DynamicKeyObj({ urlKey: 'custom1', value: 'section' });

        scene = new SceneFlexLayout({
          children: [
            new SceneFlexItem({ body: globalVar }),
            new SceneFlexItem({
              body: new SceneFlexLayout({
                children: [new SceneFlexItem({ body: sectionVar })],
              }),
            }),
          ],
        });

        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene);
        deactivate = scene.activate();

        sectionVar.setState({ urlKey: 'custom0' });
        expect(locationService.getSearchObject()).toEqual({
          [`${keyPrefix}var-custom0`]: 'foo',
          [`${keyPrefix}var-custom0-2`]: 'section',
        });

        // User edits only unsuffixed key directly in URL
        updateUrlStateAndSyncState({ [`${keyPrefix}var-custom0`]: 'bar' }, urlManager);

        expect(globalVar.state.value).toBe('bar');
        expect(sectionVar.state.value).toBe('section');

        // Clear params and re-init to mimic reload after manual URL edits
        locationService.replace({ search: '' });
        urlManager.cleanUp(scene);
        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene);
        deactivate = scene.activate();

        expect(locationService.getSearchObject()).toEqual({
          [`${keyPrefix}var-custom0`]: 'bar',
          [`${keyPrefix}var-custom0-2`]: 'section',
        });
      });
    });

    describe('When updating array value', () => {
      it('Should update url correctly', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        // When making state change
        obj.setState({ array: ['A', 'B'] });

        // Should update url
        const searchObj = locationService.getSearchObject();
        const paramName = !options ? 'array' : `${options.namespace}-array`;
        expect(searchObj[paramName]).toEqual(['A', 'B']);

        // When making unrelated state change
        obj.setState({ other: 'not synced' });

        // Should not update url
        expect(locationUpdates.length).toBe(1);

        // When updating via url
        updateUrlStateAndSyncState({ [paramName]: ['A', 'B', 'C'] }, urlManager);

        // Should update state
        expect(obj.state.array).toEqual(['A', 'B', 'C']);
      });
    });

    describe('When initial state is undefined', () => {
      it('Should update from url correctly', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        const paramName = !options ? 'optional' : `${options.namespace}-optional`;

        // When setting value via url
        updateUrlStateAndSyncState({ [paramName]: 'handler' }, urlManager);

        // Should update state
        expect(obj.state.optional).toBe('handler');

        // When updating via url and remove optional
        updateUrlStateAndSyncState({ [paramName]: null }, urlManager);

        // Should update state
        expect(obj.state.optional).toBe(undefined);
      });

      it('When updating via state and removing from url', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        obj.setState({ optional: 'handler' });

        const paramName = !options ? 'optional' : `${options.namespace}-optional`;

        // Should update url
        expect(locationService.getSearchObject()[paramName]).toEqual('handler');

        // When updating via url and remove optional
        updateUrlStateAndSyncState({ [paramName]: null }, urlManager);

        // Should update state
        expect(obj.state.optional).toBe(undefined);
      });

      it('When removing optional state via state change', () => {
        const obj = new TestObj({ name: 'test' });
        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj })],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene);

        deactivate = scene.activate();

        obj.setState({ optional: 'handler' });

        const paramName = !options ? 'optional' : `${options.namespace}-optional`;

        expect(locationService.getSearchObject()[paramName]).toEqual('handler');

        obj.setState({ optional: undefined });

        expect(locationService.getSearchObject()[paramName]).toEqual(undefined);
      });
    });

    describe('When moving between scene roots', () => {
      it('Should unsub from previous scene', () => {
        const obj1 = new TestObj({ name: 'A' });
        const scene1 = new SceneFlexLayout({
          children: [obj1],
        });

        urlManager = new UrlSyncManager(options);
        urlManager.initSync(scene1);

        deactivate = scene1.activate();

        obj1.setState({ name: 'B' });

        const paramName = !options ? 'name' : `${options.namespace}-name`;

        // Should update url
        expect(locationService.getSearchObject()[paramName]).toEqual('B');

        const obj2 = new TestObj({ name: 'test' });
        const scene2 = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj2 })],
        });

        urlManager.initSync(scene2);

        obj1.setState({ name: 'new name' });

        // Should not update url
        expect(locationService.getSearchObject()[paramName]).toEqual('B');
      });

      it('cleanUp should unsub from state', () => {
        const obj1 = new TestObj({ name: 'A' });
        const scene1 = new SceneFlexLayout({
          children: [obj1],
        });

        urlManager = new UrlSyncManager({ ...options, updateUrlOnInit: true });
        urlManager.initSync(scene1);

        deactivate = scene1.activate();

        urlManager.cleanUp(scene1);

        obj1.setState({ name: 'B' });

        const paramName = !options ? 'name' : `${options.namespace}-name`;

        // Should not update url
        expect(locationService.getSearchObject()[paramName]).toBe('A');

        // When updating via url
        updateUrlStateAndSyncState({ [paramName]: 'Hello' }, urlManager);

        // Should not update state
        expect(obj1.state.name).toBe('B');
      });
    });

    describe('When a state update triggers another state update with url sync', () => {
      it('Should update url correctly', async () => {
        const obj1 = new TestObj({ name: 'test1' });
        const obj2 = new TestObj({ name: 'test2' });

        scene = new SceneFlexLayout({
          children: [new SceneFlexItem({ body: obj1 }), new SceneFlexItem({ body: obj2 })],
        });

        urlManager = new UrlSyncManager(options);

        // subscribe to obj1 state and set obj2 state name
        obj1.subscribeToState((state) => {
          obj2.setState({ name: state.name });
        });

        const location = !options
          ? '?name=test1&name-2=test2'
          : `?${options.namespace}-name=test1&${options.namespace}-name-2=test2`;

        locationService.push(location);
        urlManager.initSync(scene);

        deactivate = activateFullSceneTree(scene);

        obj1.setState({ name: 'A' });

        if (!options) {
          expect(locationService.getLocation().search).toEqual('?name=A&name-2=A');
        } else {
          expect(locationService.getLocation().search).toEqual(
            `?${options.namespace}-name=A&${options.namespace}-name-2=A`
          );
        }
      });
    });

    describe('When init sync root is not scene root', () => {
      it('Should sync init root', async () => {
        const scene = new TestObj({
          name: 'scene-root',
          nested: new TestObj({
            name: 'url-sync-root',
          }),
        });

        urlManager = new UrlSyncManager(options);

        const location = !options ? '?name=test1' : `?${options.namespace}-name=test1`;

        locationService.push(location);
        urlManager.initSync(scene.state.nested!);

        deactivate = activateFullSceneTree(scene);

        // Only updated the nested scene (as it's the only part of scene tree that is synced)
        expect(scene.state.nested?.state.name).toEqual('test1');

        // Unchanged
        expect(scene.state.name).toEqual('scene-root');
      });
    });
  });
});
