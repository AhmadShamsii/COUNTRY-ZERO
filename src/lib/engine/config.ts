import type { GameMode } from './types';

/** Stage-based elimination thresholds. Stage is chosen by the fraction of the planned rounds already played. */
export interface StageThreshold {
  /** Applies while (roundIndex / plannedRounds) < upTo */
  upTo: number;
  minPct: number;
  maxPct: number;
  minCount: number;
}

export interface ModeConfig {
  minRounds: number;
  maxRounds: number;
  finalPoolMin: number;
  finalPoolMax: number;
  finalMinDifficulty: number;
  firstRoundMaxDifficulty: number;
  /**
   * Easy start: the most countries a clue may match in each opening round (index 0 = round 1). New players
   * should reach round 4+, so the first rounds stay small and the big clues come later (2026-11-26).
   */
  earlyRoundMaxCounts?: number[];
  maxPerCategory: number;
  allowMediumLeakage: boolean;
  stages: StageThreshold[];
  pointBudget: PointBudget;
}

/**
 * Point-budget awareness. Scoring is one point per missed or wrong country, so a round's matching set is the most a
 * player can lose in it by missing every match. These limits are shares of the challenge's starting points.
 */
export interface PointBudget {
  /** Hard limit: a non-final round may not have more matching countries than this share of the starting points. */
  maxRoundShare: number;
  /** Soft limit: above this share the question is ranked lower, so smaller matching sets are preferred. */
  softRoundShare: number;
  /**
   * Whole-sequence check: the expected loss of the 'typical' simulation player over all rounds may not exceed this
   * share of the starting points (a sequence that a typical player is expected to lose is rejected).
   */
  maxTypicalLossShare: number;
}

export interface GeneratorConfig {
  modes: Record<GameMode, ModeConfig>;
  /** Countries that may never be the hidden country (by id). */
  neverHidden: string[];
  /** Search limits (prevent runaway computation). */
  maxNodesPerHidden: number;
  maxSolutionsPerHidden: number;
  maxHiddenCandidates: number;
  branchFactor: number;
  generatorVersion: string;
}

export const DEFAULT_CONFIG: GeneratorConfig = {
  modes: {
    world: {
      minRounds: 8,
      maxRounds: 10,
      finalPoolMin: 5,
      finalPoolMax: 8,
      finalMinDifficulty: 3,
      firstRoundMaxDifficulty: 2,
      earlyRoundMaxCounts: [12, 25],
      maxPerCategory: 3,
      allowMediumLeakage: true,
      // World starts with 100 points: at most 75 matching countries per round (75 / 100), preferably at most 50 (50 / 100),
      // the same match limits as before (public.question_eligibility also caps World questions at 75 matches).
      pointBudget: { maxRoundShare: 75 / 100, softRoundShare: 50 / 100, maxTypicalLossShare: 0.85 },
      stages: [
        { upTo: 0.3, minPct: 10, maxPct: 50, minCount: 5 },
        { upTo: 0.7, minPct: 12, maxPct: 60, minCount: 3 },
        { upTo: 1.01, minPct: 12, maxPct: 75, minCount: 2 },
      ],
    },
    continent: {
      minRounds: 5,
      maxRounds: 7,
      finalPoolMin: 5,
      finalPoolMax: 8,
      finalMinDifficulty: 3,
      firstRoundMaxDifficulty: 2,
      earlyRoundMaxCounts: [8, 12],
      maxPerCategory: 2,
      allowMediumLeakage: true,
      pointBudget: { maxRoundShare: 1, softRoundShare: 0.6, maxTypicalLossShare: 0.85 },
      stages: [
        { upTo: 0.4, minPct: 12, maxPct: 55, minCount: 3 },
        { upTo: 1.01, minPct: 15, maxPct: 75, minCount: 2 },
      ],
    },
  },
  neverHidden: ['ISR'],
  maxNodesPerHidden: 6000,
  maxSolutionsPerHidden: 12,
  maxHiddenCandidates: 120,
  branchFactor: 7,
  generatorVersion: 'cz-gen-2',
};

export function stageFor(cfg: ModeConfig, roundIndex: number, plannedRounds: number): StageThreshold {
  const f = roundIndex / plannedRounds;
  return cfg.stages.find((s) => f < s.upTo) ?? cfg.stages[cfg.stages.length - 1];
}
