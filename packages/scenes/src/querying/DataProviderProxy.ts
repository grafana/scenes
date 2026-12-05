import { Observable } from 'rxjs';
import { SceneObjectBase } from '../core/SceneObjectBase';
import { SceneObjectRef } from '../core/SceneObjectRef';
import { SceneDataState, SceneDataProvider, SceneDataProviderResult } from '../core/types';

export interface DataProviderSharerState extends SceneDataState {
  source: SceneObjectRef<SceneDataProvider>;
}

export class DataProviderProxy extends SceneObjectBase<DataProviderSharerState> implements SceneDataProvider {
  public constructor(state: DataProviderSharerState) {
    super({
      source: state.source,
      data: state.source.resolve().state.data,
    });

    this.addActivationHandler(() => {
      let wasReady = this.isDataReadyToDisplay();

      this._subs.add(
        this.state.source.resolve().subscribeToState((newState, oldState) => {
          const isReady = this.isDataReadyToDisplay();

          // The source can become ready to display without a change of its data,
          // and the panel reads the readiness only when this publishes
          if (newState.data !== oldState.data || isReady !== wasReady) {
            this.setState({ data: newState.data });
          }

          wasReady = isReady;
        })
      );
    });
  }

  public setContainerWidth(width: number) {
    this.state.source.resolve().setContainerWidth?.(width);
  }

  public isDataReadyToDisplay() {
    return this.state.source.resolve().isDataReadyToDisplay?.() ?? true;
  }

  public cancelQuery() {
    this.state.source.resolve().cancelQuery?.();
  }

  public getResultsStream(): Observable<SceneDataProviderResult> {
    return this.state.source.resolve().getResultsStream();
  }
}
