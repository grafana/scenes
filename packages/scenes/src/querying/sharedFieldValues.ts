import { DataFrame } from '@grafana/data';
import { tap } from 'rxjs';

import { SceneDataProviderResult } from '../core/types';

const sharedFieldValues = new WeakSet<unknown[]>();

function markFrames(frames: DataFrame[] | undefined) {
  for (const frame of frames ?? []) {
    for (const field of frame.fields) {
      sharedFieldValues.add(field.values);
    }
  }
}

/**
 * Marks field value arrays handed to results stream subscribers (e.g. the dashboard datasource),
 * because they stay owned by the provider's cached data.
 */
export const markSharedFieldValues = tap<SceneDataProviderResult>(({ data }) => {
  markFrames(data.series);
  markFrames(data.annotations);
});

export function isSharedFieldValues(values: unknown[]): boolean {
  return sharedFieldValues.has(values);
}
