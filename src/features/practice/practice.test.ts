import { describe, expect, it, vi } from 'vitest';

const puzzle = {
  attempt_id: 'a1', challenge_id: 'c1', mode: 'continent', continent: 'europe', schedule_date: '2026-12-14', puzzle_no: 22,
  starting_points: 3, round_count: 2, initial_ids: ['A', 'B', 'C', 'D'], hidden_country_id: 'D',
  rounds: [
    { round_no: 1, statement: 'r1', statement_i18n: {}, category_id: 'geo', difficulty: 1, explanation: null, explanation_i18n: {}, source_name: null, source_url: null, reference_period: null, active_before: ['A', 'B', 'C', 'D'], eliminated: ['A', 'B'] },
    { round_no: 2, statement: 'r2', statement_i18n: {}, category_id: 'geo', difficulty: 2, explanation: null, explanation_i18n: {}, source_name: null, source_url: null, reference_period: null, active_before: ['C', 'D'], eliminated: ['C'] },
  ],
};
vi.mock('@/services/api', async (orig) => ({ ...(await orig<typeof import('@/services/api')>()), rpc: vi.fn(async () => puzzle) }));
const { practiceApi } = await import('@/features/practice/practice');

describe('practice replay (runs in the browser, never saved)', () => {
  it('plays a finished puzzle again with the real rules', async () => {
    const start = await practiceApi.start('a1');
    expect(start.id).toBe('practice:a1');
    expect(start.current?.active_ids).toEqual(['A', 'B', 'C', 'D']);
    const r1 = practiceApi.submit(1, ['A']); // missed B: -1
    expect(r1.outcome.points_lost).toBe(1);
    expect(r1.attempt.mistakes_remaining).toBe(2);
    const r2 = practiceApi.submit(2, ['C']);
    expect(r2.attempt.status).toBe('won');
    expect(r2.attempt.score).toBe(2);
    expect(r2.attempt.hidden_country_id).toBe('D');
  });
  it('loses when the wrong country is left in the final round and starts fresh on "again"', async () => {
    await practiceApi.start('a1');
    practiceApi.submit(1, ['A', 'B']);
    const r = practiceApi.submit(2, ['D']);
    expect(r.attempt.status).toBe('lost');
    expect(r.attempt.end_reason).toBe('wrong_final_country');
    const again = await practiceApi.start('a1');
    expect(again.history).toHaveLength(0);
  });
});
