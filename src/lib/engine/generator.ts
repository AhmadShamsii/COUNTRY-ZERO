import { BitSet } from './bitset';
import { DEFAULT_CONFIG, stageFor, type GeneratorConfig, type ModeConfig } from './config';
import { createRng, shuffle } from './prng';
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
}

export interface GenerateReport {
  hiddenTried: number;
  nodesExplored: number;
  solutionsFound: number;
  failures: { hidden: CountryId; reason: string }[];
}

export type GenerateResult =
  | { ok: true; snapshot: ChallengeSnapshot; report: GenerateReport }
  | { ok: false; reasons: string[]; report: GenerateReport };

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

/** Target difficulty curve from ~1.5 in round 1 to ~4.5 in the final round. */
function targetDifficulty(r: number, planned: number) {
  return 1.5 + (3 * r) / Math.max(1, planned - 1);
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

export function scoreSequence(steps: { difficulty: number; category: string; pct: number; usage: number; sourceQuality: number; leakage: string }[], n0: number, finalPool: number): number {
  const planned = steps.length;
  const ideal = idealPct(n0, planned);
  let s = 0;
  const nonFinal = steps.slice(0, -1);
  s -= steps.reduce((a, st, i) => a + Math.abs(st.difficulty - targetDifficulty(i, planned)), 0) / planned;
  s -= nonFinal.reduce((a, st) => a + Math.abs(st.pct - ideal), 0) / Math.max(1, nonFinal.length) / 25;
  s += new Set(steps.map((st) => st.category)).size / planned;
  for (let i = 1; i < steps.length; i++) if (steps[i].category === steps[i - 1].category) s -= 0.5;
  s -= steps.reduce((a, st) => a + st.usage, 0) * 0.1;
  s -= Math.abs(finalPool - 6.5) * 0.1;
  s += steps[steps.length - 1].difficulty === 5 ? 0.3 : 0;
  s += (steps.reduce((a, st) => a + st.sourceQuality, 0) / planned) * 0.2;
  s -= steps.filter((st) => st.leakage === 'medium').length * 0.3;
  return Math.round(s * 1000) / 1000;
}

export function generateChallenge(input: GenerateInput): GenerateResult {
  const config = input.config ?? DEFAULT_CONFIG;
  const cfg = config.modes[input.mode];
  const report: GenerateReport = { hiddenTried: 0, nodesExplored: 0, solutionsFound: 0, failures: [] };
  if (input.mode === 'continent' && !input.continent) return { ok: false, reasons: ['continent_required'], report };

  const pool = initialPool(input.registry, input.mode, input.continent);
  const ids = pool.map((c) => c.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const size = ids.length;
  if (size < cfg.finalPoolMin + 1) return { ok: false, reasons: ['pool_too_small'], report };
  const full = BitSet.from(size, ids.map((_, i) => i));

  const prepared: PreparedQuestion[] = input.questions
    .filter((q) => q.leakageRisk !== 'high' && (cfg.allowMediumLeakage || q.leakageRisk === 'low'))
    .filter((q) => Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 5)
    .map((q) => ({
      q,
      match: BitSet.from(size, q.matching.map((id) => index.get(id)).filter((i): i is number => i !== undefined)),
      unknown: BitSet.from(size, q.unknown.map((id) => index.get(id)).filter((i): i is number => i !== undefined)),
    }))
    .filter((pq) => pq.match.count() > 0)
    .sort((a, b) => (a.q.versionId < b.q.versionId ? -1 : 1));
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

  const planned = Math.round((cfg.minRounds + cfg.maxRounds) / 2);
  const ideal = idealPct(size, planned);
  const usage = input.usage ?? {};
  // Novelty is relative: a bounded penalty so heavily used (often essential) questions are deprioritised, not excluded.
  const maxUsage = Math.max(1, ...Object.values(usage));
  const usagePenalty = (id: string) => ((usage[id] ?? 0) / maxUsage) * 0.6;

  type Solution = { steps: Step[]; hidden: CountryId; score: number };
  let best: Solution | null = null;
  let hiddenWithSolutions = 0;

  for (const hidden of candidates) {
    report.hiddenTried++;
    const h = index.get(hidden)!;
    const qs = prepared.filter((pq) => !pq.match.has(h) && !pq.unknown.has(h));
    const finals = qs.filter((pq) => pq.q.difficulty >= cfg.finalMinDifficulty);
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
      const n0 = size;
      const score = scoreSequence(
        steps.map((s) => ({
          difficulty: s.pq.q.difficulty,
          category: s.pq.q.category,
          pct: (s.eliminated.count() / s.activeBefore.count()) * 100,
          usage: usage[s.pq.q.questionId] ?? 0,
          sourceQuality: s.pq.q.sourceQuality,
          leakage: s.pq.q.leakageRisk,
        })),
        n0,
        steps[steps.length - 1].activeBefore.count(),
      );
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

      // Final round attempt
      if (n >= cfg.finalPoolMin && n <= cfg.finalPoolMax && r + 1 >= cfg.minRounds && r + 1 <= cfg.maxRounds) {
        const target = active.andNot(BitSet.from(size, [h]));
        for (const pq of finals) {
          if (families.has(pq.q.family) || (cats.get(pq.q.category) ?? 0) >= cfg.maxPerCategory) continue;
          if (prevD !== null && pq.q.difficulty < prevD - 1) continue;
          if (pq.unknown.intersects(active)) continue;
          if (!pq.match.and(active).equals(target)) continue;
          evaluate([...path, { pq, activeBefore: active, eliminated: target }]);
          if (found >= config.maxSolutionsPerHidden) return;
        }
      }
      if (r + 1 >= cfg.maxRounds) return; // no room for another non-final round

      const stage = stageFor(cfg, r, planned);
      const scored: { pq: PreparedQuestion; elim: BitSet; h: number }[] = [];
      for (const pq of qs) {
        if (families.has(pq.q.family) || (cats.get(pq.q.category) ?? 0) >= cfg.maxPerCategory) continue;
        if (r === 0 && pq.q.difficulty > cfg.firstRoundMaxDifficulty) continue;
        if (prevD !== null && pq.q.difficulty < prevD - 1) continue;
        if (pq.unknown.intersects(active)) continue;
        const elim = pq.match.and(active);
        const c = elim.count();
        if (c === 0) continue;
        const pct = (c / n) * 100;
        if (pct < stage.minPct || pct > stage.maxPct || c < stage.minCount) continue;
        const rem = n - c;
        if (rem < cfg.finalPoolMin) continue;
        if (rem > cfg.finalPoolMax && r + 2 >= cfg.maxRounds) continue;
        let hs = -Math.abs(pct - ideal) / 20;
        hs -= Math.abs(pq.q.difficulty - targetDifficulty(r, planned)) * 0.5;
        hs -= usagePenalty(pq.q.questionId);
        hs += pq.q.sourceQuality * 0.1;
        if (r && pq.q.category === path[r - 1].pq.q.category) hs -= 0.6;
        if (pq.q.leakageRisk === 'medium') hs -= 0.3;
        hs += rng() * 0.6; // seeded diversity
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

  if (!best) return { ok: false, reasons: ['no_valid_sequence_for_any_candidate'], report };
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
  const errors = validateSnapshot(snapshot, input.questions, input.registry, config);
  if (errors.length) return { ok: false, reasons: errors, report };
  return { ok: true, snapshot, report };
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
    if (i === s.rounds.length - 1) {
      if (before.length < cfg.finalPoolMin) errors.push('final_pool_too_small');
      if (before.length > cfg.finalPoolMax) errors.push('final_pool_too_large');
    }
    active = new Set([...active].filter((id) => !elim.includes(id)));
  });
  if (!(active.size === 1 && active.has(s.hiddenCountryId))) errors.push('final_not_single_hidden');
  for (const id of config.neverHidden) if (poolSet.has(id) && active.has(id)) errors.push(`${id.toLowerCase()}_not_eliminated`);
  if (diffs.length === s.rounds.length && !difficultyProgressionOk(diffs, cfg)) errors.push('difficulty_progression_invalid');
  return [...new Set(errors)];
}
