import { selectors } from '@grafana/e2e-selectors';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ControlsLabel } from './ControlsLabel';

describe('ControlsLabel', () => {
  it('overlays the loading indicator out of flow in horizontal layout', () => {
    render(<ControlsLabel label="Environment" isLoading />);

    const indicatorWrapper = screen.getByLabelText(selectors.components.LoadingIndicator.icon);
    const styles = window.getComputedStyle(indicatorWrapper);
    expect(styles.position).toBe('absolute');
    expect(styles.right).toBe('0px');
    expect(indicatorWrapper.style.marginLeft).toBe('');
  });

  it('keeps inline spacing in vertical layout and invokes onCancel when clicked', () => {
    const onCancel = jest.fn();
    render(<ControlsLabel label="Environment" layout="vertical" isLoading onCancel={onCancel} />);

    const indicatorWrapper = screen.getByLabelText(selectors.components.LoadingIndicator.icon);
    expect(window.getComputedStyle(indicatorWrapper).position).not.toBe('absolute');
    expect(indicatorWrapper.style.marginLeft).not.toBe('');

    fireEvent.mouseDown(screen.getByRole('button'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
