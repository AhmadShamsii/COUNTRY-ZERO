import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Points } from './Hud';

const seqs: number[][] = [[16, 12, 11], [14, 12, 14], [11, 12], [16, 12, 6, 11], [12, 12, 11], [14, 6, 12]];
describe('Points sequences', () => {
  for (const s of seqs) {
    for (const wait of [0, 500, 2000]) {
      it(`${s.join('>')} wait ${wait}`, () => {
        vi.useFakeTimers();
        const { container, rerender } = render(<Points value={s[0]} />);
        for (const v of s.slice(1)) {
          rerender(<Points value={v} />);
          act(() => vi.advanceTimersByTime(wait));
        }
        act(() => vi.advanceTimersByTime(3000));
        expect(container.textContent).toBe(String(s[s.length - 1]));
        vi.useRealTimers();
      });
    }
  }
});
