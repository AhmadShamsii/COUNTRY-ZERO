import type { ChallengeSnapshot, EngineQuestion } from './types';

/**
 * Player models used to judge a whole sequence under the live scoring rules: every missed matching country and every
 * wrongly selected country costs one point, with no multipliers. `recall` is the share of matching countries the player
 * finds; `falsePositive` is the share of the other active countries they select by mistake. These are planning
 * assumptions for simulations, not measurements of real players.
 */
export interface PlayerModel {
  id: string;
  recall: number;
  falsePositive: number;
}

export const PLAYER_MODELS: PlayerModel[] = [
  { id: 'expert', recall: 0.95, falsePositive: 0.005 },
  { id: 'typical', recall: 0.85, falsePositive: 0.02 },
  { id: 'novice', recall: 0.65, falsePositive: 0.05 },
];

/** Expected points lost in one round by a player model (no rounding: an expectation, not a score). */
export function expectedRoundLoss(matching: number, active: number, m: PlayerModel): number {
  return (1 - m.recall) * matching + m.falsePositive * Math.max(0, active - matching);
}

export interface RoundImpact {
  roundNo: number;
  category: string;
  difficulty: number;
  active: number;
  matching: number;
  nonMatching: number;
  pct: number;
  /** Points lost if the player selects none of the matching countries (and nothing else). */
  maxMissPenalty: number;
  /** maxMissPenalty as a share of the starting points. */
  shareOfPoints: number;
}

export interface SequenceSimulation {
  rounds: RoundImpact[];
  startingPoints: number;
  /** Expected points left at the end for each player model (0 means the run is expected to end early). */
  expectedPointsLeft: Record<string, number>;
  /** Round (1-based) in which each model is expected to run out of points, or null if it reaches the end. */
  expectedGameOverRound: Record<string, number | null>;
  categoryRepeats: number;
  distinctCategories: number;
  maxShareOfPoints: number;
}

/** Replays a challenge snapshot round by round and measures its point impact under each player model. */
export function simulateSequence(s: ChallengeSnapshot, byVersion: Map<string, EngineQuestion>, startingPoints: number, models: PlayerModel[] = PLAYER_MODELS): SequenceSimulation {
  const rounds: RoundImpact[] = s.rounds.map((r, i) => {
    const q = byVersion.get(r.versionId);
    const active = r.activeBefore.length;
    const matching = r.eliminated.length;
    return {
      roundNo: i + 1,
      category: q?.category ?? 'unknown',
      difficulty: q?.difficulty ?? 0,
      active,
      matching,
      nonMatching: active - matching,
      pct: Math.round((matching / Math.max(1, active)) * 1000) / 10,
      maxMissPenalty: matching,
      shareOfPoints: Math.round((matching / Math.max(1, startingPoints)) * 1000) / 1000,
    };
  });
  const expectedPointsLeft: Record<string, number> = {};
  const expectedGameOverRound: Record<string, number | null> = {};
  for (const m of models) {
    let left = startingPoints;
    let over: number | null = null;
    for (const r of rounds) {
      left -= expectedRoundLoss(r.matching, r.active, m);
      if (left <= 0 && over === null) over = r.roundNo;
    }
    expectedPointsLeft[m.id] = Math.max(0, Math.round(left * 10) / 10);
    expectedGameOverRound[m.id] = over;
  }
  let categoryRepeats = 0;
  for (let i = 1; i < rounds.length; i++) if (rounds[i].category === rounds[i - 1].category) categoryRepeats++;
  return {
    rounds,
    startingPoints,
    expectedPointsLeft,
    expectedGameOverRound,
    categoryRepeats,
    distinctCategories: new Set(rounds.map((r) => r.category)).size,
    maxShareOfPoints: Math.max(0, ...rounds.map((r) => r.shareOfPoints)),
  };
}

const pctile = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);

/** Aggregates many simulated sequences into the figures the admin and the tests look at. */
export function summarizeSimulations(sims: SequenceSimulation[], attempted: number) {
  const models = sims.length ? Object.keys(sims[0].expectedPointsLeft) : PLAYER_MODELS.map((m) => m.id);
  const curve: number[][] = [];
  for (const s of sims) s.rounds.forEach((r, i) => (curve[i] ??= []).push(r.difficulty));
  return {
    attempted,
    generated: sims.length,
    successRate: attempted ? Math.round((sims.length / attempted) * 1000) / 1000 : 0,
    rounds: { mean: mean(sims.map((s) => s.rounds.length)), min: pctile(sims.map((s) => s.rounds.length), 0), max: pctile(sims.map((s) => s.rounds.length), 1) },
    maxRoundShareOfPoints: { p50: pctile(sims.map((s) => s.maxShareOfPoints), 0.5), p95: pctile(sims.map((s) => s.maxShareOfPoints), 0.95), max: pctile(sims.map((s) => s.maxShareOfPoints), 1) },
    largestRoundPenalty: pctile(sims.flatMap((s) => s.rounds.map((r) => r.maxMissPenalty)), 1),
    categoryRepeats: { mean: mean(sims.map((s) => s.categoryRepeats)), max: pctile(sims.map((s) => s.categoryRepeats), 1) },
    distinctCategories: mean(sims.map((s) => s.distinctCategories)),
    difficultyByRound: curve.map((d) => mean(d)),
    players: Object.fromEntries(
      models.map((m) => [
        m,
        {
          meanPointsLeft: mean(sims.map((s) => s.expectedPointsLeft[m])),
          gameOverRate: sims.length ? Math.round((sims.filter((s) => s.expectedGameOverRound[m] !== null).length / sims.length) * 1000) / 1000 : 0,
        },
      ]),
    ),
  };
}
