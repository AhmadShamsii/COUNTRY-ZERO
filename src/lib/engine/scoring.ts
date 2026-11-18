import type { CountryId } from './types';

export const MISTAKE_BUDGET = 100;

export interface RoundOutcome {
  correct: CountryId[];
  missed: CountryId[];
  incorrect: CountryId[];
  pointsLost: number;
}

/**
 * Scores one submitted round. Mirrors public.submit_round in SQL, which is authoritative.
 * Throws if the selection contains countries that are not active this round.
 */
export function scoreRound(active: readonly CountryId[], eliminated: readonly CountryId[], selected: readonly CountryId[]): RoundOutcome {
  const activeSet = new Set(active);
  const sel = new Set(selected);
  if (sel.size !== selected.length) throw new Error('duplicate_selection');
  for (const id of sel) if (!activeSet.has(id)) throw new Error('invalid_selection');
  const elim = new Set(eliminated);
  const correct = [...sel].filter((id) => elim.has(id)).sort();
  const incorrect = [...sel].filter((id) => !elim.has(id)).sort();
  const missed = [...elim].filter((id) => !sel.has(id)).sort();
  return { correct, missed, incorrect, pointsLost: missed.length + incorrect.length };
}

export function applyPoints(remaining: number, pointsLost: number): number {
  return Math.max(0, remaining - Math.max(0, pointsLost));
}

export type PerformanceBand = 'cartographer' | 'navigator' | 'explorer' | 'voyager' | 'wanderer' | 'stranded';

export function accuracy(correct: number, missed: number, incorrect: number): number {
  const denom = correct + missed + incorrect;
  return denom === 0 ? 1 : correct / denom;
}

/** Performance band from completion status and remaining points (time never affects it). */
export function performanceBand(won: boolean, remaining: number): PerformanceBand {
  if (!won) return 'stranded';
  if (remaining >= 95) return 'cartographer';
  if (remaining >= 85) return 'navigator';
  if (remaining >= 70) return 'explorer';
  if (remaining >= 50) return 'voyager';
  return 'wanderer';
}

/** Competitive score: remaining points on a win, 0 on a loss. */
export function competitiveScore(won: boolean, remaining: number): number {
  return won ? Math.max(0, Math.min(MISTAKE_BUDGET, remaining)) : 0;
}
