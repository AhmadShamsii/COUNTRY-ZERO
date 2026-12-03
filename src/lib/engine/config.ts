import type { GameMode } from './types';

/** Difficulty tiers by round position (2026-12 rework): 1 easy, 2 medium, 3 hard, 4 extra hard (final). */
export type Tier = 1 | 2 | 3 | 4;

/**
 * Categories the generator may use, in every mode. Kept in one place so it is easy to edit.
 * Blocked everywhere: animal or plant ranges, UNESCO listings, "partly" history, Olympic medal tables and niche
 * statistics. Those live in other categories (wildlife, landmarks, history, sports, technology, ...), so leaving those
 * categories out of this list blocks them. Questions outside the list are rejected with `category_not_allowed`.
 */
export const ALLOWED_CATEGORIES: readonly string[] = [
  'flags',
  'capitals',
  'country_names',
  'globe_lines',
  'borders',
  'waters_mountains',
  'government_history',
  'everyday_life',
  'alliances',
  'sports_fame',
  'size_bands',
  // Existing categories kept when their questions pass the rules.
  'geography',
  'organizations',
  'economy',
];

export interface ModeConfig {
  minRounds: number;
  maxRounds: number;
  finalPoolMin: number;
  finalPoolMax: number;
  /**
   * Most countries a round may eliminate, by tier (index 0 = tier 1), counted against the countries still active in
   * that round. Continents 8/12/15/20; World 20/25/30/30 (Ahmad, 2026-12-03; was 15/20/25/30 from 2026-12-02: a 20 cap cannot bring 195 countries
   * down to one in 10 to 12 rounds).
   */
  tierCaps: [number, number, number, number];
  /**
   * Question difficulties each tier may use (index 0 = tier 1). A round never uses a question harder than its tier,
   * except tier 1, which may also use medium questions (Ahmad, 2026-12-02). A question at exactly the tier ranks higher.
   */
  tierDifficulties: [number[], number[], number[], number[]];
  /** Fewest countries a non-final round may eliminate. */
  minCount: number;
  maxPerCategory: number;
  allowMediumLeakage: boolean;
  /** Categories this mode may use (see ALLOWED_CATEGORIES). */
  allowedCategories: readonly string[];
  /**
   * Numeric-rule questions are rejected in a round when an active country's value is within this share of the cutoff
   * (0.05 = 5%; Ahmad, 2026-12-02). The countries are precomputed into EngineQuestion.borderline.
   */
  borderlineShare: number;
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
  /** Search nodes over all hidden countries; the search stops (keeping the best sequence so far) once reached. */
  maxTotalNodes: number;
  maxSolutionsPerHidden: number;
  maxHiddenCandidates: number;
  branchFactor: number;
  generatorVersion: string;
}

const TIER_DIFFICULTIES: ModeConfig['tierDifficulties'] = [[1, 2], [2, 1], [3, 2], [4, 3]];

export const DEFAULT_CONFIG: GeneratorConfig = {
  modes: {
    world: {
      minRounds: 10,
      maxRounds: 12,
      finalPoolMin: 5,
      finalPoolMax: 8,
      tierCaps: [20, 25, 30, 30],
      tierDifficulties: TIER_DIFFICULTIES,
      minCount: 3,
      maxPerCategory: 3,
      allowMediumLeakage: true,
      allowedCategories: ALLOWED_CATEGORIES,
      borderlineShare: 0.05,
      pointBudget: { maxRoundShare: 30 / 100, softRoundShare: 20 / 100, maxTypicalLossShare: 0.85 },
    },
    continent: {
      minRounds: 5,
      maxRounds: 7,
      finalPoolMin: 5,
      finalPoolMax: 8,
      tierCaps: [8, 12, 15, 20],
      tierDifficulties: TIER_DIFFICULTIES,
      minCount: 2,
      maxPerCategory: 2,
      allowMediumLeakage: true,
      allowedCategories: ALLOWED_CATEGORIES,
      borderlineShare: 0.05,
      pointBudget: { maxRoundShare: 20 / 25, softRoundShare: 0.6, maxTypicalLossShare: 0.85 },
    },
  },
  neverHidden: ['ISR'],
  maxNodesPerHidden: 6000,
  maxTotalNodes: 150000,
  maxSolutionsPerHidden: 12,
  maxHiddenCandidates: 120,
  branchFactor: 7,
  generatorVersion: 'cz-gen-3',
};

/**
 * Tier of a round from its midpoint (i + 0.5) / planned: first 40% tier 1, next 30% tier 2, next 20% tier 3, last 10%
 * tier 4. The final round is always tier 4. For 6 rounds: 1, 1, 2, 2, 3, 4.
 */
export function tierFor(roundIndex: number, plannedRounds: number): Tier {
  if (roundIndex >= plannedRounds - 1) return 4;
  const m = (roundIndex + 0.5) / plannedRounds + 1e-9;
  if (m < 0.4) return 1;
  if (m < 0.7) return 2;
  if (m < 0.9) return 3;
  return 4;
}

export const tierPlan = (plannedRounds: number): Tier[] => Array.from({ length: plannedRounds }, (_, i) => tierFor(i, plannedRounds));

/** Most countries a round may eliminate. Never more than the tier cap. */
export const tierCap = (cfg: ModeConfig, tier: Tier) => cfg.tierCaps[tier - 1];

/** Whether a question difficulty may be used in a round of this tier. */
export const difficultyAllowed = (cfg: ModeConfig, tier: Tier, difficulty: number) => cfg.tierDifficulties[tier - 1].includes(difficulty);
