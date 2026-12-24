import React, { StrictMode } from 'react';
import { act, render } from '@testing-library/react';
import { locationService } from '@grafana/runtime';

import { SceneObjectBase } from '../core/SceneObjectBase';
import { SceneComponentProps, SceneObjectState, SceneObjectUrlValues } from '../core/types';
import { SceneFlexItem, SceneFlexLayout } from '../components/layout/SceneFlexLayout';
import { SceneObjectUrlSyncConfig } from './SceneObjectUrlSyncConfig';
import { TestContextProvider } from '../../utils/test/TestContextProvider';

interface TestObjState extends SceneObjectState {
  name: string;
}

class TestObj extends SceneObjectBase<TestObjState> {
  protected _urlSync = new SceneObjectUrlSyncConfig(this, { keys: ['name'] });

  public getUrlState() {
    return { name: this.state.name };
  }

  public updateFromUrl(values: SceneObjectUrlValues) {
    if (typeof values.name === 'string') {
      this.setState({ name: values.name });
    }
  }

  public static Component = ({ model }: SceneComponentProps<TestObj>) => <div>{model.useState().name}</div>;
}

function renderInStrictMode(scene: SceneFlexLayout) {
  return render(
    <StrictMode>
      <TestContextProvider scene={scene}>
        <scene.Component model={scene} />
      </TestContextProvider>
    </StrictMode>
  );
}

describe.each([false, true])('UrlSyncContextProvider under StrictMode, render before activation: %s', (rba) => {
  beforeEach(() => {
    SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = rba;
  });

  afterEach(() => {
    SceneObjectBase.RENDER_BEFORE_ACTIVATION_DEFAULT = false;
    act(() => locationService.push('/'));
  });

  it('writes state changes to the url', () => {
    const obj = new TestObj({ name: 'a' });
    const scene = new SceneFlexLayout({ children: [new SceneFlexItem({ body: obj })] });
    const { unmount } = renderInStrictMode(scene);

    act(() => obj.setState({ name: 'b' }));

    expect(locationService.getSearchObject().name).toBe('b');
    unmount();
  });

  it('writes a state change a child makes when it activates again', () => {
    const obj = new TestObj({ name: 'a' });
    let activations = 0;
    obj.addActivationHandler(() => {
      activations++;
      if (activations === 2) {
        obj.setState({ name: 'c' });
      }
    });
    const scene = new SceneFlexLayout({ children: [new SceneFlexItem({ body: obj })] });
    const { unmount } = renderInStrictMode(scene);

    expect(activations).toBe(2);
    expect(locationService.getSearchObject().name).toBe('c');
    unmount();
  });

  it('leaves the root inactive after unmount', () => {
    const scene = new SceneFlexLayout({ children: [new SceneFlexItem({ body: new TestObj({ name: 'a' }) })] });
    const { unmount } = renderInStrictMode(scene);

    unmount();

    expect(scene.isActive).toBe(false);
  });
});
