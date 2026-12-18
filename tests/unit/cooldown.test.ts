import { describe, expect, it } from 'vitest';
import { addDays, blockedQuestions, cooldownLadder, topicClusters } from '../../scripts/lib/cooldown';
import type { EngineQuestion } from '../../src/lib/engine/types';

const q = (id: string, matching: string[], family = id): EngineQuestion =>
  ({ versionId: `v${id}`, questionId: id, statement: id, category: 'borders', difficulty: 2, family, leakageRisk: 'low', sourceQuality: 3, matching, unknown: [] }) as EngineQuestion;

const cont = new Map<string, string>([
  ...['A1', 'A2', 'A3', 'A4', 'A5', 'A6'].map((c) => [c, 'africa'] as [string, string]),
  ...['E1', 'E2', 'E3', 'E4', 'E5', 'E6'].map((c) => [c, 'europe'] as [string, string]),
]);

describe('question cooldown', () => {
  it('treats near-duplicates as one topic', () => {
    const pool = [
      q('worldLandlocked', ['A1', 'A2', 'A3', 'A4', 'A5', 'E1', 'E2']),
      q('africaLandlocked', ['A1', 'A2', 'A3', 'A4', 'A5']),
      q('splitPart', ['E3', 'E4', 'E5', 'E6', 'E1'], 'fam1'),
      q('otherPart', ['A6', 'A2', 'A3', 'A4', 'A5'], 'fam1'),
      q('unrelated', ['E1', 'E2', 'E3', 'E4', 'E6']),
    ];
    const t = topicClusters(pool, cont);
    expect(t.get('worldLandlocked')).toBe(t.get('africaLandlocked'));
    expect(t.get('splitPart')).toBe(t.get('otherPart'));
    expect(t.get('unrelated')).not.toBe(t.get('africaLandlocked'));
  });

  it('blocks a topic for the cooldown window on both sides', () => {
    const pool = [q('a', ['A1', 'A2', 'A3', 'A4', 'A5']), q('a2', ['A1', 'A2', 'A3', 'A4', 'A5']), q('b', ['E1', 'E2', 'E3', 'E4', 'E5'])];
    const t = topicClusters(pool, cont);
    const used = new Map([['2027-01-01', ['a']]]);
    expect([...blockedQuestions('2027-01-21', used, 21, t)].sort()).toEqual(['a', 'a2']);
    expect(blockedQuestions('2027-01-22', used, 21, t).size).toBe(0);
    expect(blockedQuestions('2026-12-20', used, 21, t).has('a')).toBe(true);
    expect(blockedQuestions('2027-01-01', used, 21, t).size).toBe(0);
    expect(blockedQuestions('2027-01-05', used, 0, t).size).toBe(0);
  });

  it('shortens the cooldown step by step', () => {
    expect(cooldownLadder(21)).toEqual([21, 14, 11, 7, 4, 0]);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
