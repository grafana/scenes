/**
 * Records a User Timing measure for DevTools and live PerformanceObservers, then clears it from the
 * browser's performance timeline. The timeline keeps every entry until it is cleared, so entries created
 * on every interaction, long frame or network request would otherwise grow memory for as long as the
 * page stays open.
 */
export function recordPerformanceMeasure(name: string, start: number, end: number): void {
  if (typeof performance === 'undefined' || typeof performance.measure !== 'function') {
    return;
  }

  try {
    performance.measure(name, { start, end });
  } catch {
    return;
  }

  performance.clearMeasures?.(name);
}
