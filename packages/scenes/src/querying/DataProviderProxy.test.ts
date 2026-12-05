import { getDefaultTimeRange, LoadingState } from '@grafana/data';

import { SceneDataNode } from '../core/SceneDataNode';
import { DataProviderProxy } from './DataProviderProxy';

class TestReadinessDataNode extends SceneDataNode {
  public isReady = false;

  public isDataReadyToDisplay() {
    return this.isReady;
  }
}

describe('DataProviderProxy', () => {
  function setup() {
    const source = new TestReadinessDataNode({
      data: { state: LoadingState.Done, series: [], timeRange: getDefaultTimeRange() },
    });
    const proxy = new DataProviderProxy({ source: source.getRef() });

    proxy.activate();

    const stateUpdates = jest.fn();
    proxy.subscribeToState(stateUpdates);

    return { source, proxy, stateUpdates };
  }

  it('publishes when the source data changes', () => {
    const { source, proxy, stateUpdates } = setup();
    const data = { ...source.state.data, state: LoadingState.Loading };

    source.setState({ data });

    expect(stateUpdates).toHaveBeenCalledTimes(1);
    expect(proxy.state.data).toBe(data);
  });

  it('does not publish when the source data and readiness are unchanged', () => {
    const { source, stateUpdates } = setup();

    source.setState({ data: source.state.data });

    expect(stateUpdates).not.toHaveBeenCalled();
  });

  it('publishes when the source becomes ready to display without new data', () => {
    const { source, proxy, stateUpdates } = setup();

    expect(proxy.isDataReadyToDisplay()).toBe(false);

    source.isReady = true;
    source.setState({ data: source.state.data });

    expect(proxy.isDataReadyToDisplay()).toBe(true);
    expect(stateUpdates).toHaveBeenCalledTimes(1);

    source.setState({ data: source.state.data });

    expect(stateUpdates).toHaveBeenCalledTimes(1);
  });
});
