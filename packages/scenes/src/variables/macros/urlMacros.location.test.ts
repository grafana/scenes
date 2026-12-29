/**
 * The location fields read window.location, which jsdom only lets us set per test file.
 *
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://grafana.example.com:3000/grafana/d/abc?from=now-1h"}
 */
import { config } from '@grafana/runtime';
import { TestScene } from '../TestScene';

import { sceneInterpolator } from '../interpolation/sceneInterpolator';

describe('url macro location fields', () => {
  const scene = new TestScene({});

  it('Can get the protocol without the trailing colon via ${__url.protocol}', () => {
    expect(sceneInterpolator(scene, '${__url.protocol}')).toBe('https');
  });

  it('Can get the hostname via ${__url.hostname}', () => {
    expect(sceneInterpolator(scene, '${__url.hostname}')).toBe('grafana.example.com');
  });

  it('Can get the port via ${__url.port}', () => {
    expect(sceneInterpolator(scene, '${__url.port}')).toBe('3000');
  });

  it('Can get hostname and port via ${__url.host}', () => {
    expect(sceneInterpolator(scene, '${__url.host}')).toBe('grafana.example.com:3000');
  });

  it('Can get the origin via ${__url.origin}', () => {
    expect(sceneInterpolator(scene, '${__url.origin}')).toBe('https://grafana.example.com:3000');
  });

  it('Can build links to services on the same host', () => {
    expect(sceneInterpolator(scene, '${__url.protocol}://${__url.hostname}:9090/graph')).toBe(
      'https://grafana.example.com:9090/graph'
    );
  });

  it('Can build absolute links to Grafana itself with ${__url.origin} and ${__url.subPath}', () => {
    config.appSubUrl = '/grafana';

    expect(sceneInterpolator(scene, '${__url.origin}${__url.subPath}/d/other')).toBe(
      'https://grafana.example.com:3000/grafana/d/other'
    );

    config.appSubUrl = '';
  });
});
