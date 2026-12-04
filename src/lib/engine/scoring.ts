import type { CountryId, GameMode } from './types';

/**
 * Starting points (fixed). World starts with 80 and every Continents region with 20 (Ahmad 2026-12-04; were 100 and 25, briefly 30).
 * The server (game_config world_mistake_budget and continent_mistake_budget, public.continent_starting_points)
 * is authoritative and stores the value on the attempt when it starts, so finished and running games keep the
 * points they started with. These constants only label the UI and drive the generator's point-budget checks.
 */
export const WORLD_STARTING_POINTS = 80;
export const CONTINENT_STARTING_POINTS = 20;
export function continentStartingPoints(): number {
  return CONTINENT_STARTING_POINTS;
}
export const STARTING_POINTS: Record<GameMode, number> = { world: WORLD_STARTING_POINTS, continent: CONTINENT_STARTING_POINTS };
/** @deprecated kept for older callers; use STARTING_POINTS. */
export const MISTAKE_BUDGET = STARTING_POINTS.world;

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

/**
 * Performance band from completion status and the share of starting points kept
 * (time never affects it). Ratio based, so World and Continents read the same.
 */
export function performanceBand(won: boolean, remaining: number, startingPoints: number = MISTAKE_BUDGET): PerformanceBand {
  if (!won) return 'stranded';
  const r = startingPoints > 0 ? remaining / startingPoints : 0;
  if (r >= 0.95) return 'cartographer';
  if (r >= 0.85) return 'navigator';
  if (r >= 0.7) return 'explorer';
  if (r >= 0.5) return 'voyager';
  return 'wanderer';
}

/** Lower bound (in points) of each winning band for a given starting budget, for the results legend. */
export function bandFloors(startingPoints: number): Record<Exclude<PerformanceBand, 'stranded'>, number> {
  const f = (x: number) => Math.ceil(startingPoints * x);
  return { cartographer: f(0.95), navigator: f(0.85), explorer: f(0.7), voyager: f(0.5), wanderer: 1 };
}

/** Competitive score: remaining points on a win, 0 on a loss. */
export function competitiveScore(won: boolean, remaining: number, startingPoints: number = MISTAKE_BUDGET): number {
  return won ? Math.max(0, Math.min(startingPoints, remaining)) : 0;
}

/**
 * Final-round rule: the submission must leave exactly one country standing.
 * Returns how many would remain; the round may be submitted only when this is 1.
 * Mirrors the server check (final_must_leave_one), which is authoritative.
 */
export function finalRoundSurvivors(active: readonly CountryId[], selected: readonly CountryId[]): number {
  const sel = new Set(selected);
  return active.filter((id) => !sel.has(id)).length;
}
