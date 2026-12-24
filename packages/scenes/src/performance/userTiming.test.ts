import { performance as nodePerformance } from 'node:perf_hooks';

import { recordPerformanceMeasure } from './userTiming';

// jsdom's performance has no User Timing buffer, so use Node's real implementation.
const jsdomPerformance = global.performance;

beforeAll(() => {
  Object.defineProperty(global, 'performance', { value: nodePerformance, configurable: true, writable: true });
});

afterAll(() => {
  Object.defineProperty(global, 'performance', { value: jsdomPerformance, configurable: true, writable: true });
});

afterEach(() => {
  jest.restoreAllMocks();
  performance.clearMeasures();
});

describe('recordPerformanceMeasure', () => {
  it('records the span and does not keep it in the performance timeline', () => {
    const measureSpy = jest.spyOn(performance, 'measure');

    for (let i = 0; i < 100; i++) {
      recordPerformanceMeasure('Interaction_dashboard_refresh', i * 10, i * 10 + 5);
    }

    expect(measureSpy).toHaveBeenLastCalledWith('Interaction_dashboard_refresh', { start: 990, end: 995 });
    expect(performance.getEntriesByType('measure')).toHaveLength(0);
  });

  it('does not throw when the browser rejects the measure', () => {
    jest.spyOn(performance, 'measure').mockImplementation(() => {
      throw new Error('unsupported');
    });

    expect(() => recordPerformanceMeasure('Long Frame (Manual): 60.0ms', 0, 60)).not.toThrow();
  });

  it('does nothing when the User Timing API is unavailable', () => {
    Object.defineProperty(global, 'performance', { value: { now: () => 0 }, configurable: true, writable: true });

    expect(() => recordPerformanceMeasure('Network entry /api/ds/query', 0, 10)).not.toThrow();

    Object.defineProperty(global, 'performance', { value: nodePerformance, configurable: true, writable: true });
  });
});
