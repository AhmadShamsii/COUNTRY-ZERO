import { describe, expect, it } from 'vitest';
import { eliminatedOf, regionCount, toughestRound, weekStrip } from '@/features/game/ResultExtras';
import type { AttemptView } from '@/services/api';

describe('results screen extras', () => {
  it('counts the playable countries of a region', () => {
    expect(regionCount('world', null)).toBe(195);
    expect(regionCount('continent', 'africa')).toBe(54);
  });
  it('counts eliminated countries out of the starting set', () => {
    const a = { initial_count: 47, history: [{ correct: ['A', 'B'], eliminated: ['A', 'B', 'C'] }, { correct: ['D'] }] } as unknown as AttemptView;
    expect(eliminatedOf(a)).toEqual({ done: 4, total: 47 });
  });
  it('finds the toughest round reached, only when it was hard', () => {
    const a = { history: [{ round_no: 1 }, { round_no: 2 }, { round_no: 3 }] } as unknown as AttemptView;
    expect(toughestRound(a, { '1': 80, '2': 22, '3': 40, '4': 5 })).toEqual({ round: 2, pct: 22 });
    expect(toughestRound(a, { '1': 80, '2': 70 })).toBeNull();
  });
  it('draws the week Monday to Sunday', () => {
    expect(weekStrip('2026-12-14', { '2026-12-14': 'won', '2026-12-16': 'lost', '2026-12-20': 'won' })).toBe('🟩⬛🟥⬛⬛⬛🟩');
  });
});
