import { describe, expect, it } from 'vitest';
import { periodRange, takeaways } from './GrowthReport';
import type { GrowthReport } from './adminApi';

const sum = (o: Partial<GrowthReport['summary']['cur']>) => ({ players_per_day: 0, players: 0, games: 0, new_players: 0, first_won: 0, first_done: 0, d1_n: 0, d1: 0, shares: 0, ...o });

describe('growth report', () => {
  it('picks the week, this month and last month', () => {
    const now = new Date(2026, 11, 16, 12);
    expect(periodRange('week', now)).toEqual(['2026-12-09', '2026-12-15']);
    expect(periodRange('month', now)).toEqual(['2026-12-01', '2026-12-16']);
    expect(periodRange('last-month', now)).toEqual(['2026-11-01', '2026-11-30']);
  });

  it('writes takeaways from the numbers', () => {
    const r: GrowthReport = {
      from: '2026-12-09', to: '2026-12-15', prev_from: '2026-12-02', prev_to: '2026-12-08',
      summary: { cur: sum({ players_per_day: 22.9, first_won: 16, first_done: 85 }), prev: sum({ players_per_day: 7 }) },
      sources: [{ src: 'google.com', cur: 72, prev: 21 }, { src: 'dles.io', cur: 3, prev: 10 }],
      hardest: [{ question_id: 'q', statement: 'Eliminate all 21 EU countries that use the euro.', reached: 49, lost_here: 34 }],
      reports: [{ question_id: 'r', statement: 'x', n: 3, latest: '2026-12-15' }],
    };
    const t = takeaways(r, (s) => s);
    expect(t[0]).toBe('Players a day rose 227% (7 → 22.9).');
    expect(t.join(' ')).toContain('google.com grew the most: 21 → 72');
    expect(t.join(' ')).toContain('dles.io dropped: 10 → 3');
    expect(t.join(' ')).toContain('Only 19% of new players won');
    expect(t.join(' ')).toContain('ended 34 of 49 games');
    expect(t.join(' ')).toContain('3 open player reports');
  });
});
