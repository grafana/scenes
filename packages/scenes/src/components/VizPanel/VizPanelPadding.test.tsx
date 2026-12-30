import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { PanelProps } from '@grafana/data';

import { getPanelPlugin } from '../../../utils/test/__mocks__/pluginMocks';
import { SceneTimeRange } from '../../core/SceneTimeRange';
import { VizPanel } from './VizPanel';

let panelProps: PanelProps | undefined;
let panelChromeProps: Record<string, unknown> | undefined;

const paddedPlugin = getPanelPlugin({ id: 'padded-plugin', skipDataQuery: true }, (props) => {
  panelProps = props;
  return <div>My panel</div>;
});

const unpaddedPlugin = getPanelPlugin({ id: 'unpadded-plugin', skipDataQuery: true }, (props) => {
  panelProps = props;
  return <div>My panel</div>;
}).setNoPadding();

const mockPlugins: Record<string, unknown> = {
  'padded-plugin': paddedPlugin,
  'unpadded-plugin': unpaddedPlugin,
};

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  getPluginImportUtils: () => ({
    getPanelPluginFromCache: (id: string) => mockPlugins[id],
    importPanelPlugin: (id: string) => Promise.resolve(mockPlugins[id]),
  }),
}));

jest.mock('react-use', () => ({
  ...jest.requireActual('react-use'),
  useMeasure: () => [() => {}, { width: 500, height: 500 }],
}));

jest.mock('@grafana/ui', () => {
  const actual = jest.requireActual('@grafana/ui');
  const PanelChrome = Object.assign((props: Record<string, unknown>) => {
    panelChromeProps = props;
    return <actual.PanelChrome {...props} />;
  }, actual.PanelChrome);
  return { ...actual, PanelChrome };
});

async function renderPanel(pluginId: string, noPadding?: boolean) {
  const panel = new VizPanel({ pluginId, title: '', noPadding, $timeRange: new SceneTimeRange() });
  const { unmount } = render(<panel.Component model={panel} />);
  expect(await screen.findByText('My panel')).toBeInTheDocument();
  return { panel, unmount };
}

describe('VizPanel padding', () => {
  beforeEach(() => {
    panelProps = undefined;
    panelChromeProps = undefined;
  });

  it.each`
    pluginId             | noPadding    | expected
    ${'padded-plugin'}   | ${undefined} | ${'md'}
    ${'padded-plugin'}   | ${false}     | ${'md'}
    ${'padded-plugin'}   | ${true}      | ${'none'}
    ${'unpadded-plugin'} | ${undefined} | ${'none'}
    ${'unpadded-plugin'} | ${false}     | ${'none'}
    ${'unpadded-plugin'} | ${true}      | ${'none'}
  `('uses padding $expected for $pluginId when noPadding is $noPadding', async ({ pluginId, noPadding, expected }) => {
    await renderPanel(pluginId, noPadding);

    expect(panelChromeProps?.padding).toBe(expected);
  });

  it('gives the panel content the padding back as width and height', async () => {
    const { unmount } = await renderPanel('padded-plugin');
    const padded = { width: panelProps!.width, height: panelProps!.height };
    unmount();

    await renderPanel('padded-plugin', true);
    const unpadded = { width: panelProps!.width, height: panelProps!.height };

    expect(unpadded.width).toBeGreaterThan(padded.width);
    expect(unpadded.height).toBeGreaterThan(padded.height);
  });

  it('updates the padding when noPadding changes', async () => {
    const { panel } = await renderPanel('padded-plugin');
    expect(panelChromeProps?.padding).toBe('md');

    act(() => panel.setState({ noPadding: true }));
    expect(panelChromeProps?.padding).toBe('none');

    act(() => panel.setState({ noPadding: false }));
    expect(panelChromeProps?.padding).toBe('md');
  });
});
