import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Points } from './Hud';

describe('Points', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the value once after a loss and after the loss cue fades', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<Points value={11} />);
    expect(container.textContent).toBe('11');
    rerender(<Points value={3} />);
    expect(container.textContent).toBe('3−8');
    act(() => vi.advanceTimersByTime(2000));
    expect(container.textContent).toBe('3');
  });
});
