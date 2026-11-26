import { BitSet } from './bitset';
import { DEFAULT_CONFIG, stageFor, type GeneratorConfig, type ModeConfig } from './config';
import { createRng, shuffle } from './prng';
import { continentStartingPoints, WORLD_STARTING_POINTS } from './scoring';
import { expectedRoundLoss, PLAYER_MODELS } from './simulation';
import type {
  ChallengeRound,
  ChallengeSnapshot,
  ContinentGroup,
  CountryId,
  EngineQuestion,
  GameMode,
  RegistryCountry,
} from './types';

export interface GenerateInput {
  registry: readonly RegistryCountry[];
  questions: readonly EngineQuestion[];
  mode: GameMode;
  continent?: ContinentGroup | null;
  seed: string;
  hiddenCountryId?: CountryId | null;
  /** How often each question id has been used in existing challenges (novelty). */
  usage?: Record<string, number>;
  config?: GeneratorConfig;
  /** Optional tuning (admin explorer / preview). Leaving it out keeps the default behaviour. */
  preferences?: GeneratorPreferences;
  /** Also return an explanation of every round (eligible and rejected questions, with reasons). Read-only. */
  trace?: boolean;
  /**
   * Starting points of the challenge, for point-budget checks. Defaults to the value computed from the registry the same
   * way the server does (World: 100; every Continents region: 25).
   */
  startingPoints?: number;
}

const TYPICAL = PLAYER_MODELS.find((m) => m.id === 'typical')!;

/** Starting points for a mode, like public.mode_budget / public.continent_starting_points (fixed per mode). */
export function startingPointsFor(mode: GameMode): number {
  return mode === 'world' ? WORLD_STARTING_POINTS : continentStartingPoints();
}

export interface GeneratorPreferences {
  /** Only questions with difficulty in [min, max] are used. */
  difficultyMin?: number;
  difficultyMax?: number;
  /** Elimination % bounds for non-final rounds (replace the stage thresholds when set). */
  minPct?: number;
  maxPct?: number;
  /** Exact number of rounds (clamped to the mode's allowed range). */
  rounds?: number;
  /** Weight per category group, 0..2 (1 = neutral, 0 = never use that group). */
  groupWeights?: Record<string, number>;
  /** 0..2 multiplier for category/group repetition penalties (1 = default). */
  variety?: number;
  /** 0..2 multiplier for the "used before" penalty (1 = default). */
  novelty?: number;
}

/** Why a question cannot be used at a point in the sequence. */
export type RejectReason =
  | 'leakage_high'
  | 'leakage_medium_not_allowed'
  | 'round_penalty_too_high'
  | 'difficulty_invalid'
  | 'outside_difficulty_range'
  | 'group_excluded'
  | 'no_match_in_pool'
  | 'eliminates_hidden'
  | 'hidden_data_missing'
  | 'family_already_used'
  | 'category_limit_reached'
  | 'first_round_too_hard'
  | 'difficulty_drops_too_much'
  | 'early_round_too_big'
  | 'missing_data_for_active_country'
  | 'eliminates_no_active_country'
  | 'eliminates_too_few_pct'
  | 'eliminates_too_many_pct'
  | 'eliminates_too_few_countries'
  | 'leaves_too_few_for_final'
  | 'leaves_too_many_for_remaining_rounds'
  | 'final_difficulty_too_low'
  | 'not_in_final_pool'
  | 'does_not_leave_only_hidden';

export const REJECT_REASON_TEXT: Record<RejectReason, string> = {
  leakage_high: 'High leakage risk: never used.',
  leakage_medium_not_allowed: 'Medium leakage risk is not allowed in this mode.',
  difficulty_invalid: 'Difficulty is not a whole number from 1 (easy) to 4 (expert).',
  round_penalty_too_high: 'Too many matching countries for this round: missing them all would cost more points than the round budget allows.',
  outside_difficulty_range: 'Outside the chosen difficulty range.',
  group_excluded: 'Its category group is switched off for this simulation.',
  no_match_in_pool: 'No country in this mode’s pool matches it.',
  eliminates_hidden: 'It would eliminate the hidden country.',
  hidden_data_missing: 'The hidden country has no data for it.',
  family_already_used: 'A question from the same family is already in the sequence.',
  category_limit_reached: 'The category already reached its per-challenge limit.',
  first_round_too_hard: 'Too hard for the first round.',
  difficulty_drops_too_much: 'Difficulty would drop more than one level.',
  early_round_too_big: 'Too many countries for an opening round (the first rounds stay small so new players get going).',
  missing_data_for_active_country: 'An active country has no data for it (never treated as “no”).',
  eliminates_no_active_country: 'Eliminates none of the countries still in play.',
  eliminates_too_few_pct: 'Eliminates too small a share of the active countries for this stage.',
  eliminates_too_many_pct: 'Eliminates too large a share of the active countries for this stage.',
  eliminates_too_few_countries: 'Eliminates fewer countries than this stage requires.',
  leaves_too_few_for_final: 'Would leave too few countries for a fair final round.',
  leaves_too_many_for_remaining_rounds: 'Would leave too many countries for the rounds left.',
  final_difficulty_too_low: 'Too easy for the final round.',
  not_in_final_pool: 'Not a curated final-round candidate for this mode.',
  does_not_leave_only_hidden: 'As a final question it would not leave exactly the hidden country.',
};

export interface TraceCandidate {
  versionId: string;
  statement: string;
  category: string;
  group: string;
  difficulty: number;
  eliminated: number;
  pct: number;
  reason: RejectReason | null;
  /** Ranking score at this round (eligible questions only; higher is better). */
  rank?: number;
}

export interface TraceRound {
  roundNo: number;
  isFinal: boolean;
  activeBefore: number;
  eliminated: number;
  remaining: number;
  pct: number;
  targetDifficulty: number;
  idealPct: number;
  chosen: TraceCandidate;
  why: string[];
  eligible: TraceCandidate[];
  rejected: TraceCandidate[];
}

export interface GenerateTrace {
  poolSize: number;
  plannedRounds: number;
  /** Questions removed before the search (same for every hidden country, except hidden-specific reasons). */
  excluded: TraceCandidate[];
  finalCandidates: number;
  rounds: TraceRound[];
  categoryDistribution: Record<string, number>;
  groupDistribution: Record<string, number>;
  difficulty: number[];
  /** Starting points used for the point-budget checks, and the typical simulated player's expected loss over the sequence. */
  startingPoints?: number;
  typicalExpectedLoss?: number;
}

export interface GenerateReport {
  hiddenTried: number;
  nodesExplored: number;
  solutionsFound: number;
  failures: { hidden: CountryId; reason: string }[];
  /** Complete sequences rejected by the whole-sequence point-budget check. */
  sequencesRejected?: number;
  /** True when no sequence fitted the small opening rounds, so they were generated without that cap. */
  earlyCapsRelaxed?: boolean;
}

export type GenerateResult =
  | { ok: true; snapshot: ChallengeSnapshot; report: GenerateReport; trace?: GenerateTrace }
  | { ok: false; reasons: string[]; report: GenerateReport; trace?: GenerateTrace };

interface PreparedQuestion {
  q: EngineQuestion;
  match: BitSet;
  unknown: BitSet;
}

interface Step {
  pq: PreparedQuestion;
  activeBefore: BitSet;
  eliminated: BitSet;
}

export function initialPool(registry: readonly RegistryCountry[], mode: GameMode, continent?: ContinentGroup | null): RegistryCountry[] {
  return registry
    .filter((c) => c.playable && (mode === 'world' || c.continent === continent))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Target difficulty curve from ~1.3 (easy) in round 1 to ~3.7 (hard to expert) in the final round. */
export function targetDifficulty(r: number, planned: number) {
  return 1.3 + (2.4 * r) / Math.max(1, planned - 1);
}

/** Ideal elimination % so that the pool shrinks geometrically towards ~6.5 before the final round. */
function idealPct(n0: number, planned: number) {
  const ratio = Math.pow(6.5 / n0, 1 / Math.max(1, planned - 1));
  return (1 - ratio) * 100;
}

export function difficultyProgressionOk(diffs: number[], cfg: ModeConfig): boolean {
  if (!diffs.length) return false;
  if (diffs[0] > cfg.firstRoundMaxDifficulty) return false;
  for (let i = 1; i < diffs.length; i++) if (diffs[i] < diffs[i - 1] - 1) return false;
  if (diffs[diffs.length - 1] < cfg.finalMinDifficulty) return false;
  const half = Math.floor(diffs.length / 2);
  const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  return mean(diffs.slice(half)) >= mean(diffs.slice(0, half));
}

export function scoreSequence(
  steps: { difficulty: number; category: string; group?: string; pct: number; usage: number; sourceQuality: number; leakage: string }[],
  n0: number,
  finalPool: number,
  variety = 1,
): number {
  const planned = steps.length;
  const ideal = idealPct(n0, planned);
  const g = (st: (typeof steps)[number]) => st.group ?? st.category;
  let s = 0;
  const nonFinal = steps.slice(0, -1);
  s -= steps.reduce((a, st, i) => a + Math.abs(st.difficulty - targetDifficulty(i, planned)), 0) / planned;
  s -= nonFinal.reduce((a, st) => a + Math.abs(st.pct - ideal), 0) / Math.max(1, nonFinal.length) / 25;
  s += (new Set(steps.map((st) => st.category)).size / planned) * variety;
  const grouped = steps.every((st) => st.group !== undefined);
  if (grouped) s += (new Set(steps.map(g)).size / planned) * 0.5 * variety;
  for (let i = 1; i < steps.length; i++) {
    if (steps[i].category === steps[i - 1].category) s -= 0.5 * variety;
    else if (grouped && g(steps[i]) === g(steps[i - 1])) s -= 0.2 * variety;
  }
  s -= steps.reduce((a, st) => a + st.usage, 0) * 0.1;
  s -= Math.abs(finalPool - 6.5) * 0.1;
  s += steps[steps.length - 1].difficulty === 4 ? 0.3 : 0;
  s += (steps.reduce((a, st) => a + st.sourceQuality, 0) / planned) * 0.2;
  s -= steps.filter((st) => st.leakage === 'medium').length * 0.3;
  return Math.round(s * 1000) / 1000;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const groupOf = (q: EngineQuestion) => q.group ?? q.category;

/** Context for checking one question at one point of a sequence (shared by the search and the explorer). */
interface CheckCtx {
  size: number;
  cfg: ModeConfig;
  active: BitSet;
  round: number;
  planned: number;
  prevDifficulty: number | null;
  families: Set<string>;
  cats: Map<string, number>;
  minPct: number;
  maxPct: number;
  minCount: number;
  /** Most matching countries a non-final round may have (point budget). */
  maxRoundPenalty: number;
  mode: GameMode;
  continent: ContinentGroup | null;
}

/**
 * The final round only uses curated final-round candidates for the mode (World pool, or the continent's pool).
 * Questions without pool flags (older data, tests) are treated as candidates so they keep working.
 */
export function inFinalPool(q: EngineQuestion, mode: GameMode, continent: ContinentGroup | null): boolean {
  if (q.finalWorld === undefined && q.finalContinents === undefined) return true;
  return mode === 'world' ? q.finalWorld === true : !!continent && (q.finalContinents ?? []).includes(continent);
}

/** Hard eligibility for a non-final round. Returns the reason it fails, or null with the elimination set. */
function checkRound(pq: PreparedQuestion, x: CheckCtx): { reason: RejectReason | null; elim: BitSet | null } {
  if (x.families.has(pq.q.family)) return { reason: 'family_already_used', elim: null };
  if ((x.cats.get(pq.q.category) ?? 0) >= x.cfg.maxPerCategory) return { reason: 'category_limit_reached', elim: null };
  if (x.round === 0 && pq.q.difficulty > x.cfg.firstRoundMaxDifficulty) return { reason: 'first_round_too_hard', elim: null };
  if (x.prevDifficulty !== null && pq.q.difficulty < x.prevDifficulty - 1) return { reason: 'difficulty_drops_too_much', elim: null };
  if (pq.unknown.intersects(x.active)) return { reason: 'missing_data_for_active_country', elim: null };
  const elim = pq.match.and(x.active);
  const c = elim.count();
  if (c === 0) return { reason: 'eliminates_no_active_country', elim };
  const n = x.active.count();
  const pct = (c / n) * 100;
  const early = x.cfg.earlyRoundMaxCounts?.[x.round];
  // Opening rounds are capped by count, so the stage's minimum share does not apply to them.
  if (pct < x.minPct && early === undefined) return { reason: 'eliminates_too_few_pct', elim };
  if (pct > x.maxPct) return { reason: 'eliminates_too_many_pct', elim };
  if (c < x.minCount) return { reason: 'eliminates_too_few_countries', elim };
  if (c > x.maxRoundPenalty) return { reason: 'round_penalty_too_high', elim };
  if (early !== undefined && c > early) return { reason: 'early_round_too_big', elim };
  const rem = n - c;
  if (rem < x.cfg.finalPoolMin) return { reason: 'leaves_too_few_for_final', elim };
  if (rem > x.cfg.finalPoolMax && x.round + 2 >= x.cfg.maxRounds) return { reason: 'leaves_too_many_for_remaining_rounds', elim };
  return { reason: null, elim };
}

/** Hard eligibility for the final round: it must leave exactly the hidden country. */
function checkFinal(pq: PreparedQuestion, x: CheckCtx, target: BitSet): RejectReason | null {
  if (!inFinalPool(pq.q, x.mode, x.continent)) return 'not_in_final_pool';
  if (pq.q.difficulty < x.cfg.finalMinDifficulty) return 'final_difficulty_too_low';
  if (x.families.has(pq.q.family)) return 'family_already_used';
  if ((x.cats.get(pq.q.category) ?? 0) >= x.cfg.maxPerCategory) return 'category_limit_reached';
  if (x.prevDifficulty !== null && pq.q.difficulty < x.prevDifficulty - 1) return 'difficulty_drops_too_much';
  if (pq.unknown.intersects(x.active)) return 'missing_data_for_active_country';
  if (!pq.match.and(x.active).equals(target)) return 'does_not_leave_only_hidden';
  return null;
}

function stageBounds(cfg: ModeConfig, round: number, planned: number, prefs: GeneratorPreferences) {
  const st = stageFor(cfg, round, planned);
  return { minPct: prefs.minPct ?? st.minPct, maxPct: prefs.maxPct ?? st.maxPct, minCount: st.minCount };
}

export function generateChallenge(input: GenerateInput): GenerateResult {
  const first = generateOnce(input);
  const config = input.config ?? DEFAULT_CONFIG;
  const modeCfg = config.modes[input.mode];
  if (first.ok || !modeCfg?.earlyRoundMaxCounts) return first;
  // A small question pool may not fit the easy opening rounds; never leave the admin without a challenge.
  const relaxed = generateOnce({ ...input, config: { ...config, modes: { ...config.modes, [input.mode]: { ...modeCfg, earlyRoundMaxCounts: undefined } } } });
  relaxed.report.earlyCapsRelaxed = true;
  return relaxed;
}

function generateOnce(input: GenerateInput): GenerateResult {
  const config = input.config ?? DEFAULT_CONFIG;
  const prefs = input.preferences ?? {};
  const baseCfg = config.modes[input.mode];
  const report: GenerateReport = { hiddenTried: 0, nodesExplored: 0, solutionsFound: 0, failures: [] };
  if (!baseCfg) return { ok: false, reasons: ['mode_invalid'], report };
  if (input.mode === 'continent' && !input.continent) return { ok: false, reasons: ['continent_required'], report };
  // A fixed round count narrows the mode's range; it never goes outside it (the live rules still apply).
  const fixedRounds = prefs.rounds ? clamp(Math.round(prefs.rounds), baseCfg.minRounds, baseCfg.maxRounds) : null;
  const cfg: ModeConfig = fixedRounds ? { ...baseCfg, minRounds: fixedRounds, maxRounds: fixedRounds } : baseCfg;
  const variety = clamp(prefs.variety ?? 1, 0, 2);
  const novelty = clamp(prefs.novelty ?? 1, 0, 2);
  const dMin = prefs.difficultyMin ?? 1;
  const dMax = prefs.difficultyMax ?? 4;
  const weight = (q: EngineQuestion) => clamp(prefs.groupWeights?.[groupOf(q)] ?? 1, 0, 2);

  const pool = initialPool(input.registry, input.mode, input.continent);
  const ids = pool.map((c) => c.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const size = ids.length;
  if (size < cfg.finalPoolMin + 1) return { ok: false, reasons: ['pool_too_small'], report };
  const full = BitSet.from(size, ids.map((_, i) => i));
  const points = Math.max(1, Math.round(input.startingPoints ?? startingPointsFor(input.mode)));
  const budget = cfg.pointBudget;
  const maxRoundPenalty = Math.floor(points * budget.maxRoundShare);
  const softRoundPenalty = points * budget.softRoundShare;
  /** Ranking penalty for matching sets above the soft budget (in starting-point shares). */
  const budgetPenalty = (elimCount: number) => (elimCount > softRoundPenalty ? ((elimCount - softRoundPenalty) / points) * 2 : 0);

  const excluded: { q: EngineQuestion; reason: RejectReason }[] = [];
  const prefilter = (q: EngineQuestion): RejectReason | null => {
    if (q.leakageRisk === 'high') return 'leakage_high';
    if (q.leakageRisk === 'medium' && !cfg.allowMediumLeakage) return 'leakage_medium_not_allowed';
    if (!Number.isInteger(q.difficulty) || q.difficulty < 1 || q.difficulty > 4) return 'difficulty_invalid';
    if (q.difficulty < dMin || q.difficulty > dMax) return 'outside_difficulty_range';
    if (weight(q) === 0) return 'group_excluded';
    return null;
  };
  const prepared: PreparedQuestion[] = [];
  for (const q of input.questions) {
    const r = prefilter(q);
    if (r) {
      excluded.push({ q, reason: r });
      continue;
    }
    const pq = {
      q,
      match: BitSet.from(size, q.matching.map((id) => index.get(id)).filter((i): i is number => i !== undefined)),
      unknown: BitSet.from(size, q.unknown.map((id) => index.get(id)).filter((i): i is number => i !== undefined)),
    };
    if (pq.match.count() === 0) excluded.push({ q, reason: 'no_match_in_pool' });
    else prepared.push(pq);
  }
  prepared.sort((a, b) => (a.q.versionId < b.q.versionId ? -1 : 1));
  if (!prepared.length) return { ok: false, reasons: ['no_valid_questions'], report };

  const rng = createRng(`${input.seed}|${input.mode}|${input.continent ?? ''}`);
  let candidates: CountryId[];
  if (input.hiddenCountryId) {
    if (!index.has(input.hiddenCountryId)) return { ok: false, reasons: ['hidden_not_in_pool'], report };
    if (config.neverHidden.includes(input.hiddenCountryId)) return { ok: false, reasons: ['hidden_forbidden'], report };
    candidates = [input.hiddenCountryId];
  } else {
    candidates = shuffle(
      ids.filter((id) => !config.neverHidden.includes(id)),
      rng,
    ).slice(0, config.maxHiddenCandidates);
  }
  if (!candidates.length) return { ok: false, reasons: ['no_valid_hidden_country'], report };

  const planned = fixedRounds ?? Math.round((cfg.minRounds + cfg.maxRounds) / 2);
  const ideal = idealPct(size, planned);
  const usage = input.usage ?? {};
  // Novelty is relative: a bounded penalty so heavily used (often essential) questions are deprioritised, not excluded.
  const maxUsage = Math.max(1, ...Object.values(usage));
  const usagePenalty = (id: string) => ((usage[id] ?? 0) / maxUsage) * 0.6 * novelty;

  /**
   * Ranking of an eligible question (soft factors only; facts and completeness are hard checks above).
   * Returns the parts so the explorer can explain the choice.
   */
  const rankParts = (pq: PreparedQuestion, elimCount: number, n: number, r: number, path: Step[]) => {
    const pct = (elimCount / n) * 100;
    const parts = {
      elimination: -Math.abs(pct - ideal) / 20,
      difficulty: -Math.abs(pq.q.difficulty - targetDifficulty(r, planned)) * 0.5,
      novelty: -usagePenalty(pq.q.questionId),
      source: pq.q.sourceQuality * 0.1,
      variety:
        (r && pq.q.category === path[r - 1].pq.q.category ? -0.6 * variety : 0) +
        (pq.q.group !== undefined
          ? (r && pq.q.group === path[r - 1].pq.q.group ? -0.3 * variety : 0) - path.filter((s) => s.pq.q.group === pq.q.group).length * 0.15 * variety
          : 0),
      leakage: pq.q.leakageRisk === 'medium' ? -0.3 : 0,
      preference: (weight(pq.q) - 1) * 0.5,
      pointBudget: -budgetPenalty(elimCount),
      feedback: ((pq.q.interest ?? 3) - 3) * 0.08 - Math.min(3, pq.q.reports ?? 0) * 0.15,
    };
    return { parts, total: Object.values(parts).reduce((a, b) => a + b, 0) };
  };

  // Same sum as rankParts, without allocations (hot path of the search).
  const rankTotal = (pq: PreparedQuestion, elimCount: number, n: number, r: number, path: Step[]) => {
    const q = pq.q;
    let t =
      -Math.abs((elimCount / n) * 100 - ideal) / 20 -
      Math.abs(q.difficulty - targetDifficulty(r, planned)) * 0.5 -
      usagePenalty(q.questionId) +
      q.sourceQuality * 0.1 -
      budgetPenalty(elimCount);
    if (r) {
      const prev = path[r - 1].pq.q;
      if (q.category === prev.category) t -= 0.6 * variety;
      if (q.group !== undefined) {
        if (q.group === prev.group) t -= 0.3 * variety;
        let same = 0;
        for (const st of path) if (st.pq.q.group === q.group) same++;
        t -= same * 0.15 * variety;
      }
    }
    if (q.leakageRisk === 'medium') t -= 0.3;
    t += (weight(q) - 1) * 0.5 + ((q.interest ?? 3) - 3) * 0.08 - Math.min(3, q.reports ?? 0) * 0.15;
    return t;
  };

  type Solution = { steps: Step[]; hidden: CountryId; score: number };
  let best: Solution | null = null;
  let hiddenWithSolutions = 0;
  let lastFinals = 0;

  for (const hidden of candidates) {
    report.hiddenTried++;
    const h = index.get(hidden)!;
    const qs = prepared.filter((pq) => !pq.match.has(h) && !pq.unknown.has(h));
    const finals = qs.filter((pq) => pq.q.difficulty >= cfg.finalMinDifficulty && inFinalPool(pq.q, input.mode, input.continent ?? null));
    lastFinals = finals.length;
    if (!finals.length) {
      report.failures.push({ hidden, reason: 'no_final_question' });
      continue;
    }
    let nodes = 0;
    let found = 0;
    let localBest: Solution | null = null;

    const evaluate = (steps: Step[]) => {
      const diffs = steps.map((s) => s.pq.q.difficulty);
      if (!difficultyProgressionOk(diffs, cfg)) return;
      // Whole-sequence point budget: a sequence a typical player is expected to lose is not acceptable,
      // even when every round passes on its own.
      let typicalLoss = 0;
      for (const st of steps) typicalLoss += expectedRoundLoss(st.eliminated.count(), st.activeBefore.count(), TYPICAL);
      if (typicalLoss > points * budget.maxTypicalLossShare) {
        report.sequencesRejected = (report.sequencesRejected ?? 0) + 1;
        return;
      }
      const score = scoreSequence(
        steps.map((s) => ({
          difficulty: s.pq.q.difficulty,
          category: s.pq.q.category,
          group: s.pq.q.group,
          pct: (s.eliminated.count() / s.activeBefore.count()) * 100,
          usage: (usage[s.pq.q.questionId] ?? 0) * novelty,
          sourceQuality: s.pq.q.sourceQuality,
          leakage: s.pq.q.leakageRisk,
        })),
        size,
        steps[steps.length - 1].activeBefore.count(),
        variety,
      ) - Math.round((typicalLoss / points) * 1000) / 1000;
      found++;
      report.solutionsFound++;
      if (!localBest || score > localBest.score) localBest = { steps: [...steps], hidden, score };
    };

    const dfs = (active: BitSet, path: Step[], families: Set<string>, cats: Map<string, number>) => {
      if (nodes >= config.maxNodesPerHidden || found >= config.maxSolutionsPerHidden) return;
      nodes++;
      const r = path.length;
      const n = active.count();
      const prevD = r ? path[r - 1].pq.q.difficulty : null;
      const ctx: CheckCtx = { size, cfg, active, round: r, planned, prevDifficulty: prevD, families, cats, maxRoundPenalty, mode: input.mode, continent: input.continent ?? null, ...stageBounds(cfg, r, planned, prefs) };

      // Final round attempt
      if (n >= cfg.finalPoolMin && n <= cfg.finalPoolMax && r + 1 >= cfg.minRounds && r + 1 <= cfg.maxRounds) {
        const target = active.andNot(BitSet.from(size, [h]));
        for (const pq of finals) {
          if (checkFinal(pq, ctx, target)) continue;
          evaluate([...path, { pq, activeBefore: active, eliminated: target }]);
          if (found >= config.maxSolutionsPerHidden) return;
        }
      }
      if (r + 1 >= cfg.maxRounds) return; // no room for another non-final round

      const scored: { pq: PreparedQuestion; elim: BitSet; h: number }[] = [];
      for (const pq of qs) {
        const { reason, elim } = checkRound(pq, ctx);
        if (reason || !elim) continue;
        const hs = rankTotal(pq, elim.count(), n, r, path) + rng() * 0.6; // seeded diversity
        scored.push({ pq, elim, h: hs });
      }
      scored.sort((a, b) => b.h - a.h);
      for (const { pq, elim } of scored.slice(0, config.branchFactor)) {
        const nextFamilies = new Set(families).add(pq.q.family);
        const nextCats = new Map(cats).set(pq.q.category, (cats.get(pq.q.category) ?? 0) + 1);
        path.push({ pq, activeBefore: active, eliminated: elim });
        dfs(active.andNot(elim), path, nextFamilies, nextCats);
        path.pop();
        if (nodes >= config.maxNodesPerHidden || found >= config.maxSolutionsPerHidden) return;
      }
    };

    dfs(full, [], new Set(), new Map());
    report.nodesExplored += nodes;
    if (!localBest) {
      report.failures.push({ hidden, reason: nodes >= config.maxNodesPerHidden ? 'search_budget_exhausted' : 'no_valid_sequence' });
      continue;
    }
    hiddenWithSolutions++;
    const lb = localBest as Solution;
    if (!best || lb.score > best.score) best = lb;
    if (!input.hiddenCountryId && hiddenWithSolutions >= 4) break;
  }

  const tc = (q: EngineQuestion, eliminated: number, n: number, reason: RejectReason | null, rank?: number): TraceCandidate => ({
    versionId: q.versionId,
    statement: q.statement,
    category: q.category,
    group: groupOf(q),
    difficulty: q.difficulty,
    eliminated,
    pct: n ? Math.round((eliminated / n) * 1000) / 10 : 0,
    reason,
    ...(rank !== undefined ? { rank: Math.round(rank * 100) / 100 } : {}),
  });
  const baseTrace = (): GenerateTrace => ({
    poolSize: size,
    plannedRounds: planned,
    excluded: excluded.map((e) => tc(e.q, 0, size, e.reason)),
    finalCandidates: lastFinals,
    rounds: [],
    categoryDistribution: {},
    groupDistribution: {},
    difficulty: [],
  });

  if (!best) return { ok: false, reasons: ['no_valid_sequence_for_any_candidate'], report, ...(input.trace ? { trace: baseTrace() } : {}) };
  const b = best as Solution;
  const rounds: ChallengeRound[] = b.steps.map((s, i) => ({
    roundNo: i + 1,
    versionId: s.pq.q.versionId,
    activeBefore: s.activeBefore.indices().map((i2) => ids[i2]),
    eliminated: s.eliminated.indices().map((i2) => ids[i2]),
    difficulty: s.pq.q.difficulty,
    category: s.pq.q.category,
  }));
  const snapshot: ChallengeSnapshot = {
    mode: input.mode,
    continent: input.mode === 'continent' ? (input.continent ?? null) : null,
    hiddenCountryId: b.hidden,
    initialCountryIds: ids,
    rounds,
    seed: input.seed,
    generatorVersion: config.generatorVersion,
    score: b.score,
  };

  let trace: GenerateTrace | undefined;
  if (input.trace) {
    // Replay the chosen sequence and re-check every question at every round with the same rules (read-only).
    trace = baseTrace();
    const h = index.get(b.hidden)!;
    const families = new Set<string>();
    const cats = new Map<string, number>();
    trace.startingPoints = points;
    trace.typicalExpectedLoss =
      Math.round(b.steps.reduce((a, st) => a + expectedRoundLoss(st.eliminated.count(), st.activeBefore.count(), TYPICAL), 0) * 10) / 10;
    b.steps.forEach((step, r) => {
      const path = b.steps.slice(0, r);
      const active = step.activeBefore;
      const n = active.count();
      const isFinal = r === b.steps.length - 1;
      const ctx: CheckCtx = { size, cfg, active, round: r, planned, prevDifficulty: r ? b.steps[r - 1].pq.q.difficulty : null, families, cats, maxRoundPenalty, mode: input.mode, continent: input.continent ?? null, ...stageBounds(cfg, r, planned, prefs) };
      const target = active.andNot(BitSet.from(size, [h]));
      const eligible: TraceCandidate[] = [];
      const rejected: TraceCandidate[] = [];
      for (const pq of prepared) {
        const elimCount = pq.match.and(active).count();
        let reason: RejectReason | null;
        if (pq.match.has(h)) reason = 'eliminates_hidden';
        else if (pq.unknown.has(h)) reason = 'hidden_data_missing';
        else reason = isFinal ? checkFinal(pq, ctx, target) : checkRound(pq, ctx).reason;
        if (reason) rejected.push(tc(pq.q, elimCount, n, reason));
        else eligible.push(tc(pq.q, elimCount, n, null, rankParts(pq, elimCount, n, r, path).total));
      }
      eligible.sort((a, c) => (c.rank ?? 0) - (a.rank ?? 0));
      const q = step.pq.q;
      const elimCount = step.eliminated.count();
      const { parts } = rankParts(step.pq, elimCount, n, r, path);
      const why: string[] = [];
      const pct = Math.round((elimCount / n) * 1000) / 10;
      if (isFinal) why.push(`Final round: it leaves exactly the hidden country out of ${n} (${eligible.length} question(s) could do this).`);
      else why.push(`Eliminates ${elimCount} of ${n} (${pct}%), target about ${Math.round(ideal)}% for an even shrink.`);
      why.push(`Difficulty ${q.difficulty} against a target of ${targetDifficulty(r, planned).toFixed(1)} for round ${r + 1}.`);
      if (r && groupOf(q) !== groupOf(b.steps[r - 1].pq.q)) why.push(`Changes topic (${groupOf(b.steps[r - 1].pq.q)} → ${groupOf(q)}).`);
      if (!isFinal) {
        why.push(
          `Point budget: missing every match would cost ${elimCount} of ${points} starting points (limit ${maxRoundPenalty}${parts.pointBudget < 0 ? '; above the preferred ' + Math.floor(softRoundPenalty) + ', so it was ranked lower' : ''}).`,
        );
      }
      if (parts.novelty < -0.05) why.push('Used before in other challenges, but still the best fit here.');
      else why.push('Not used much before (novelty).');
      if (q.sourceQuality >= 3) why.push('Official statistics source (highest source quality).');
      if (parts.preference > 0) why.push('Its group is preferred in this simulation.');
      if ((q.reports ?? 0) > 0) why.push(`Has ${q.reports} open player report(s): ranked lower.`);
      if (!isFinal) {
        const better = eligible.findIndex((e) => e.versionId === q.versionId);
        if (better > 0) why.push(`Ranked #${better + 1} at this point; the whole-sequence search picked it because the higher-ranked options led to a weaker or impossible finish.`);
      }
      trace!.rounds.push({
        roundNo: r + 1,
        isFinal,
        activeBefore: n,
        eliminated: elimCount,
        remaining: n - elimCount,
        pct,
        targetDifficulty: Math.round(targetDifficulty(r, planned) * 10) / 10,
        idealPct: Math.round(ideal * 10) / 10,
        chosen: tc(q, elimCount, n, null),
        why,
        eligible,
        rejected,
      });
      families.add(q.family);
      cats.set(q.category, (cats.get(q.category) ?? 0) + 1);
      trace!.categoryDistribution[q.category] = (trace!.categoryDistribution[q.category] ?? 0) + 1;
      trace!.groupDistribution[groupOf(q)] = (trace!.groupDistribution[groupOf(q)] ?? 0) + 1;
      trace!.difficulty.push(q.difficulty);
    });
  }

  const errors = validateSnapshot(snapshot, input.questions, input.registry, config, points);
  if (errors.length) return { ok: false, reasons: errors, report, ...(trace ? { trace } : {}) };
  return { ok: true, snapshot, report, ...(trace ? { trace } : {}) };
}

/**
 * Independent validation of a challenge snapshot (also mirrored in SQL by
 * admin_save_challenge). Returns a list of error codes; empty means valid.
 */
export function validateSnapshot(
  s: ChallengeSnapshot,
  questions: readonly EngineQuestion[],
  registry: readonly RegistryCountry[],
  config: GeneratorConfig = DEFAULT_CONFIG,
  /** When given, the point-budget checks also run (per-round limit and the whole-sequence typical-player check). */
  startingPoints?: number,
): string[] {
  const errors: string[] = [];
  const cfg = config.modes[s.mode];
  if (!cfg) return ['mode_invalid'];
  const pool = initialPool(registry, s.mode, s.continent).map((c) => c.id);
  const poolSet = new Set(pool);
  const byVersion = new Map(questions.map((q) => [q.versionId, q]));
  if (s.initialCountryIds.length !== pool.length || s.initialCountryIds.some((id) => !poolSet.has(id))) errors.push('initial_pool_mismatch');
  if (!poolSet.has(s.hiddenCountryId)) errors.push('hidden_not_playable_in_pool');
  if (config.neverHidden.includes(s.hiddenCountryId)) errors.push('hidden_forbidden');
  if (s.rounds.length < cfg.minRounds || s.rounds.length > cfg.maxRounds) errors.push('round_count_out_of_range');

  let active = new Set(pool);
  const families = new Set<string>();
  const diffs: number[] = [];
  let typicalLoss = 0;
  s.rounds.forEach((r, i) => {
    const q = byVersion.get(r.versionId);
    if (!q) {
      errors.push(`round_${i + 1}_question_missing`);
      return;
    }
    if (q.leakageRisk === 'high') errors.push(`round_${i + 1}_leakage_high`);
    if (families.has(q.family)) errors.push(`round_${i + 1}_family_repeated`);
    families.add(q.family);
    diffs.push(q.difficulty);
    const before = [...active].sort();
    if (before.join() !== [...r.activeBefore].sort().join()) errors.push(`round_${i + 1}_active_mismatch`);
    if (q.unknown.some((id) => active.has(id))) errors.push(`round_${i + 1}_missing_data_in_pool`);
    const elim = q.matching.filter((id) => active.has(id)).sort();
    if (elim.join() !== [...r.eliminated].sort().join()) errors.push(`round_${i + 1}_elimination_mismatch`);
    if (!elim.length) errors.push(`round_${i + 1}_eliminates_zero`);
    if (elim.includes(s.hiddenCountryId)) errors.push(`round_${i + 1}_eliminates_hidden`);
    if (startingPoints !== undefined) {
      if (i < s.rounds.length - 1 && elim.length > Math.floor(startingPoints * cfg.pointBudget.maxRoundShare)) errors.push(`round_${i + 1}_penalty_too_high`);
      typicalLoss += expectedRoundLoss(elim.length, before.length, TYPICAL);
    }
    if (i === s.rounds.length - 1) {
      if (before.length < cfg.finalPoolMin) errors.push('final_pool_too_small');
      if (before.length > cfg.finalPoolMax) errors.push('final_pool_too_large');
    }
    active = new Set([...active].filter((id) => !elim.includes(id)));
  });
  if (!(active.size === 1 && active.has(s.hiddenCountryId))) errors.push('final_not_single_hidden');
  for (const id of config.neverHidden) if (poolSet.has(id) && active.has(id)) errors.push(`${id.toLowerCase()}_not_eliminated`);
  if (diffs.length === s.rounds.length && !difficultyProgressionOk(diffs, cfg)) errors.push('difficulty_progression_invalid');
  if (startingPoints !== undefined && typicalLoss > startingPoints * cfg.pointBudget.maxTypicalLossShare) errors.push('sequence_point_budget_exceeded');
  return [...new Set(errors)];
}
