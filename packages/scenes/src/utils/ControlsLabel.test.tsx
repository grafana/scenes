import { selectors } from '@grafana/e2e-selectors';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ControlsLabel } from './ControlsLabel';

describe('ControlsLabel', () => {
  it('reserves a fixed inline loading slot in horizontal layout without covering label content', () => {
    const { container, rerender } = render(
      <ControlsLabel label="Environment" description="Target environment" suffix={<span>ext</span>} isLoading={false} />
    );

    expect(screen.queryByLabelText(selectors.components.LoadingIndicator.icon)).not.toBeInTheDocument();
    const labelEl = container.querySelector('label')!;
    const placeholderSlot = labelEl.querySelector(':scope > div[aria-hidden="true"]') as HTMLElement;
    expect(placeholderSlot).toBeInTheDocument();
    const idleSlotClass = placeholderSlot.className;
    const idleSlotStyles = window.getComputedStyle(placeholderSlot);
    expect(idleSlotStyles.position).not.toBe('absolute');
    expect(idleSlotStyles.width).toBe(idleSlotStyles.height);

    rerender(
      <ControlsLabel label="Environment" description="Target environment" suffix={<span>ext</span>} isLoading={true} />
    );

    const activeSlot = screen.getByLabelText(selectors.components.LoadingIndicator.icon);
    expect(labelEl.querySelector(':scope > div[aria-hidden="true"]')).not.toBeInTheDocument();
    expect(activeSlot.className).toBe(idleSlotClass);
    expect(window.getComputedStyle(activeSlot).position).not.toBe('absolute');
    expect(screen.getByText('Environment')).toBeVisible();
    expect(screen.getByText('ext')).toBeVisible();
  });

  it('reserves the slot on initial render when onCancel is provided even before isLoading is set', () => {
    const { container, rerender } = render(<ControlsLabel label="Environment" onCancel={jest.fn()} />);

    const labelEl = container.querySelector('label')!;
    const initialSlot = labelEl.querySelector(':scope > div[aria-hidden="true"]') as HTMLElement;
    expect(initialSlot).toBeInTheDocument();

    rerender(<ControlsLabel label="Environment" isLoading onCancel={jest.fn()} />);
    expect(screen.getByLabelText(selectors.components.LoadingIndicator.icon).className).toBe(initialSlot.className);
  });

  it('does not reserve a loading slot when isLoading and onCancel are omitted on static horizontal labels', () => {
    const { container } = render(<ControlsLabel label="Static" />);
    expect(container.querySelector('label')!.querySelector(':scope > div[aria-hidden="true"]')).not.toBeInTheDocument();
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
