import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BitSet,
  DEFAULT_CONFIG,
  accuracy,
  addDays,
  applyPoints,
  bandFloors,
  competitiveScore,
  finalRoundSurvivors,
  STARTING_POINTS,
  continentStartingPoints,
  cooldownActive,
  cooldownUntil,
  createRng,
  dateEligibility,
  difficultyProgressionOk,
  evaluateRule,
  generateChallenge,
  inFinalPool,
  isValidTimeZone,
  localDate,
  performanceBand,
  recoveryWindow,
  resolveAttributeRule,
  resolveExplicitSet,
  scoreRound,
  startsCooldown,
  statementSimilarity,
  validateQuestion,
  validateSnapshot,
  scoreSequence,
  type EngineQuestion,
  type QuestionDraft,
  type RegistryCountry,
} from '@/lib/engine';
import { engineQuestionsFromSeed } from '../../scripts/lib/load';
import { windowPool } from './syntheticPool';

const seed = engineQuestionsFromSeed();
// Continents use the fixture library; World uses the synthetic window pool (the fixtures have too few small questions
// for the 2026-12 World tier caps of 20/25/35/35).
const lib = engineQuestionsFromSeed({ includeLibrary: true });
const worldQs = windowPool(seed.registry);
let worldCache: ReturnType<typeof generateChallenge> | null = null;
const worldRun = () => (worldCache ??= generateChallenge({ registry: seed.registry, questions: worldQs, mode: 'world', seed: 'w0' }));

describe('ENG-BIT bitset', () => {
  it('ENG-BIT-01 set algebra and popcount', () => {
    const a = BitSet.from(70, [0, 5, 33, 69]);
    const b = BitSet.from(70, [5, 69, 40]);
    expect(a.and(b).indices()).toEqual([5, 69]);
    expect(a.andNot(b).indices()).toEqual([0, 33]);
    expect(a.count()).toBe(4);
    expect(a.intersects(b)).toBe(true);
    expect(a.equals(BitSet.from(70, [69, 33, 5, 0]))).toBe(true);
  });
});

describe('ENG-RULE attribute rules and explicit sets', () => {
  const facts = { AAA: { pop: { v: 30, src: 's', year: 2023 }, ll: { v: true, src: 's', year: null }, lang: { v: ['eng'], src: 's', year: null } }, BBB: { pop: { v: 10, src: 's', year: 2023 } }, CCC: {} };
  it('ENG-RULE-01 numeric operators', () => {
    expect(evaluateRule({ attribute: 'pop', operator: 'gt', value: 20 }, 30)).toBe(true);
    expect(evaluateRule({ attribute: 'pop', operator: 'lte', value: 10 }, 10)).toBe(true);
    expect(evaluateRule({ attribute: 'pop', operator: 'between', value: 5, value2: 15 }, 10)).toBe(true);
    expect(evaluateRule({ attribute: 'pop', operator: 'between', value: 5 }, 10)).toBeNull();
  });
  it('ENG-RULE-02 missing data is unknown, never false', () => {
    const r = resolveAttributeRule({ attribute: 'pop', operator: 'gt', value: 20 }, ['AAA', 'BBB', 'CCC'], facts);
    expect(r).toEqual({ matching: ['AAA'], unknown: ['CCC'] });
    const l = resolveAttributeRule({ attribute: 'lang', operator: 'contains', value: 'eng' }, ['AAA', 'BBB'], facts);
    expect(l).toEqual({ matching: ['AAA'], unknown: ['BBB'] });
  });
  it('ENG-RULE-03 wrong types are unknown', () => {
    expect(evaluateRule({ attribute: 'll', operator: 'gt', value: 1 }, true)).toBeNull();
    expect(evaluateRule({ attribute: 'pop', operator: 'is_true' }, 3)).toBeNull();
  });
  it('ENG-RULE-04 explicit sets dedupe and sort', () => {
    expect(resolveExplicitSet(['FRA', 'DEU', 'FRA'])).toEqual({ matching: ['DEU', 'FRA'], unknown: [] });
  });
});

describe('ENG-VAL question validation', () => {
  const ctx = {
    playableIds: new Set(['FRA', 'DEU', 'ITA']),
    allIds: new Set(['FRA', 'DEU', 'ITA', 'X_KOS']),
    categoryIds: new Set(['geography']),
    attributes: new Map([['population', { id: 'population', valueType: 'number' as const, unit: 'people', referencePeriod: '2023' }]]),
  };
  const base: QuestionDraft = {
    statement: 'Eliminate countries with more than 50 million people.',
    categoryId: 'geography',
    difficulty: 2,
    answerType: 'explicit_country_set',
    explicitCountryIds: ['FRA', 'DEU'],
    definition: 'Population above fifty million in 2023 (World Bank).',
    sourceName: 'World Bank',
    sourceUrl: 'https://data.worldbank.org',
    referencePeriod: '2023',
    isHistorical: false,
    isDisputed: false,
    answerComplete: true,
    leakageRisk: 'low',
  };
  const codes = (d: Partial<QuestionDraft>, extra = {}) => validateQuestion({ ...base, ...d }, { ...ctx, ...extra }).map((i) => i.code);
  it('ENG-VAL-01 a valid explicit question has no issues', () => expect(codes({})).toEqual([]));
  it('ENG-VAL-02 empty statement, bad category and difficulty', () => {
    expect(codes({ statement: '' })).toContain('statement_empty');
    expect(codes({ categoryId: 'x' })).toContain('category_invalid');
    expect(codes({ difficulty: 6 })).toContain('difficulty_invalid');
    expect(codes({ difficulty: 2.5 })).toContain('difficulty_invalid');
  });
  it('ENG-VAL-03 duplicate, unknown and non-playable countries', () => {
    const c = codes({ explicitCountryIds: ['FRA', 'FRA', 'QQQ', 'X_KOS'] });
    expect(c).toEqual(expect.arrayContaining(['country_duplicate', 'country_unknown', 'country_not_playable']));
  });
  it('ENG-VAL-04 sources, period, leakage, name-based wording, completeness', () => {
    expect(codes({ sourceName: '' })).toContain('source_missing');
    expect(codes({ sourceUrl: 'http://x' })).toContain('source_url_invalid');
    expect(codes({ isHistorical: true, referencePeriod: '' })).toContain('historical_period_missing');
    expect(codes({ leakageRisk: 'high' })).toContain('leakage_high');
    expect(codes({ statement: 'Eliminate countries whose name starts with the letter B' })).toContain('name_based');
    expect(codes({ answerComplete: false })).toContain('answer_not_confirmed_complete');
    expect(codes({ explicitCountryIds: [] })).toContain('answer_empty');
    expect(codes({ explicitCountryIds: ['FRA', 'DEU', 'ITA'] })).toContain('answer_all');
  });
  it('ENG-VAL-05 data-driven rules need a valid attribute, operator and value', () => {
    const r = (rule: any) => codes({ answerType: 'attribute_rule', rule, explicitCountryIds: null }, { resolved: { matching: ['FRA'], unknown: ['ITA'] } });
    expect(r({ attribute: 'nope', operator: 'gt', value: 1 })).toContain('attribute_unknown');
    expect(r({ attribute: 'population', operator: 'contains', value: 'x' })).toContain('operator_invalid_for_type');
    expect(r({ attribute: 'population', operator: 'gt', value: 'abc' })).toContain('rule_value_invalid');
    expect(r({ attribute: 'population', operator: 'gt', value: 1 })).toContain('missing_data');
  });
  it('ENG-VAL-06 near-duplicate statements and identical answer sets are flagged', () => {
    const issues = validateQuestion(base, { ...ctx, others: [{ id: 'q1', statement: 'Eliminate countries with more than 50 million people!', matching: ['DEU', 'FRA'] }] });
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(['near_duplicate_statement', 'duplicate_answer_set']));
    expect(statementSimilarity('population over 20 million', 'landlocked countries')).toBeLessThan(0.2);
  });
});

describe('ENG-GEN challenge generator', () => {
  const run = (mode: 'world' | 'continent', continent: any, s: string) =>
    mode === 'world' ? worldRun() : generateChallenge({ registry: lib.registry, questions: lib.questions, mode, continent, seed: s });

  it('ENG-GEN-01 generates a valid World challenge (10–15 rounds, final 5–8, ends with only the hidden country)', () => {
    const r = run('world', null, 'unit-1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = r.snapshot;
    expect(s.rounds.length).toBeGreaterThanOrEqual(10);
    expect(s.rounds.length).toBeLessThanOrEqual(15);
    const final = s.rounds[s.rounds.length - 1];
    expect(final.activeBefore.length).toBeGreaterThanOrEqual(5);
    expect(final.activeBefore.length).toBeLessThanOrEqual(8);
    expect(final.activeBefore.filter((x) => !final.eliminated.includes(x))).toEqual([s.hiddenCountryId]);
    expect(final.difficulty).toBeGreaterThanOrEqual(3); // hard or expert
    for (const round of s.rounds) {
      expect(round.eliminated.length).toBeGreaterThan(0);
      expect(round.eliminated).not.toContain(s.hiddenCountryId);
    }
    expect(validateSnapshot(s, worldQs, seed.registry)).toEqual([]);
  }, 60_000);
  it('ENG-GEN-02 generates valid Continent challenges (5–7 rounds) for every continent', () => {
    for (const c of ['europe', 'africa', 'asia', 'americas_oceania']) {
      const r = run('continent', c, `unit-${c}`);
      expect(r.ok, c).toBe(true);
      if (r.ok) {
        expect(r.snapshot.rounds.length).toBeGreaterThanOrEqual(5);
        expect(r.snapshot.rounds.length).toBeLessThanOrEqual(7);
        expect(r.snapshot.initialCountryIds.every((id) => seed.registry.find((x) => x.id === id)?.continent === c)).toBe(true);
      }
    }
  }, 20000);
  it('ENG-GEN-03 is deterministic for the same seed', () => {
    const a = run('continent', 'europe', 'same');
    const b = run('continent', 'europe', 'same');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('ENG-GEN-04 never selects Israel or a disabled entity as hidden; Israel is eliminated by a normal question', () => {
    const r = run('world', null, 'isr');
    if (r.ok) {
      expect(r.snapshot.hiddenCountryId).not.toBe('ISR');
      expect(r.snapshot.rounds.some((x) => x.eliminated.includes('ISR'))).toBe(true);
    }
    const forced = generateChallenge({ ...seed, mode: 'world', seed: 'x', hiddenCountryId: 'ISR' });
    expect(forced).toMatchObject({ ok: false, reasons: ['hidden_forbidden'] });
    const disabled = generateChallenge({ ...seed, mode: 'world', seed: 'x', hiddenCountryId: 'X_KOS' });
    expect(disabled).toMatchObject({ ok: false, reasons: ['hidden_not_in_pool'] });
  }, 60_000);
  it('ENG-GEN-05 rejects with a reason when no valid questions exist', () => {
    const r = generateChallenge({ registry: seed.registry, questions: [], mode: 'world', seed: 'x' });
    expect(r).toMatchObject({ ok: false, reasons: ['no_valid_questions'] });
    const high = seed.questions.map((q) => ({ ...q, leakageRisk: 'high' as const }));
    expect(generateChallenge({ registry: seed.registry, questions: high, mode: 'world', seed: 'x' })).toMatchObject({ ok: false });
  });
  it('ENG-GEN-06 rejects when no hidden country can be preserved (no final question)', () => {
    const noFinal = lib.questions.map((q) => ({ ...q, difficulty: Math.min(q.difficulty, 2) }));
    const r = generateChallenge({ registry: lib.registry, questions: noFinal, mode: 'continent', continent: 'europe', seed: 'x' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.report.failures.every((f) => f.reason === 'no_final_question')).toBe(true);
  });
  it('ENG-GEN-07 questions with missing data for active countries are not used', () => {
    const r = run('world', null, 'unit-1');
    if (!r.ok) throw new Error('generation failed');
    let active = new Set(r.snapshot.initialCountryIds);
    for (const round of r.snapshot.rounds) {
      const q = worldQs.find((x) => x.versionId === round.versionId)!;
      expect(q.unknown.filter((u) => active.has(u))).toEqual([]);
      active = new Set([...active].filter((x) => !round.eliminated.includes(x)));
    }
  }, 30_000);
  it('ENG-GEN-08 uses each question family at most once and respects category limits', () => {
    const r = run('world', null, 'unit-2');
    if (!r.ok) throw new Error('generation failed');
    const fams = r.snapshot.rounds.map((x) => worldQs.find((q) => q.versionId === x.versionId)!.family);
    expect(new Set(fams).size).toBe(fams.length);
    const cats = r.snapshot.rounds.map((x) => x.category);
    for (const c of new Set(cats)) expect(cats.filter((x) => x === c).length).toBeLessThanOrEqual(DEFAULT_CONFIG.modes.world.maxPerCategory);
  }, 20000);
  it('ENG-GEN-09 search is bounded (finishes within budget)', () => {
    const t0 = performance.now();
    const r = generateChallenge({ registry: seed.registry, questions: worldQs, mode: 'world', seed: 'perf' });
    expect(r.report.nodesExplored).toBeLessThanOrEqual(DEFAULT_CONFIG.maxTotalNodes + DEFAULT_CONFIG.maxNodesPerHidden);
    expect(performance.now() - t0).toBeLessThan(45_000);
  }, 60_000);
});

describe('ENG-SNAP snapshot validation edge cases', () => {
  const registry: RegistryCountry[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'ISR'].map((id) => ({ id, name: id, continent: 'europe', playable: true }));
  const q = (versionId: string, matching: string[], difficulty: number, family = versionId): EngineQuestion => ({ versionId, questionId: versionId, statement: versionId, category: 'geography', difficulty, family, leakageRisk: 'low', sourceQuality: 3, matching, unknown: [] });
  const cfg = { ...DEFAULT_CONFIG, modes: { ...DEFAULT_CONFIG.modes, continent: { ...DEFAULT_CONFIG.modes.continent, minRounds: 2, maxRounds: 3 } } };
  const qs = [q('q1', ['I', 'J', 'ISR', 'H'], 2), q('q2', ['B', 'C', 'D', 'E', 'F', 'G'], 4), q('q3', ['B', 'C'], 4), q('q4', ['I', 'J', 'H'], 2)];
  const snap = (hidden: string, rounds: [string, string[], string[]][]) => ({
    mode: 'continent' as const, continent: 'europe' as const, hiddenCountryId: hidden, initialCountryIds: registry.map((r) => r.id).sort(),
    rounds: rounds.map(([v, a, e], i) => ({ roundNo: i + 1, versionId: v, activeBefore: a, eliminated: e, difficulty: qs.find((x) => x.versionId === v)?.difficulty ?? 0, category: v })),
    seed: 's', generatorVersion: 't', score: 0,
  });
  const all = registry.map((r) => r.id);
  const after1 = all.filter((x) => !['I', 'J', 'ISR', 'H'].includes(x));
  it('ENG-SNAP-01 valid two-round snapshot', () => {
    expect(validateSnapshot(snap('A', [['q1', all, ['H', 'I', 'ISR', 'J']], ['q2', after1, ['B', 'C', 'D', 'E', 'F', 'G']]]), qs, registry, cfg)).toEqual([]);
  });
  it('ENG-SNAP-02 final question leaving more than one country', () => {
    expect(validateSnapshot(snap('A', [['q1', all, ['H', 'I', 'ISR', 'J']], ['q3', after1, ['B', 'C']]]), qs, registry, cfg)).toContain('final_not_single_hidden');
  });
  it('ENG-SNAP-03 hidden country eliminated', () => {
    expect(validateSnapshot(snap('B', [['q1', all, ['H', 'I', 'ISR', 'J']], ['q2', after1, ['B', 'C', 'D', 'E', 'F', 'G']]]), qs, registry, cfg)).toContain('round_2_eliminates_hidden');
  });
  it('ENG-SNAP-04 Israel not eliminated / Israel hidden', () => {
    const errs = validateSnapshot(snap('A', [['q4', all, ['H', 'I', 'J']], ['q2', all.filter((x) => !['H', 'I', 'J'].includes(x)), ['B', 'C', 'D', 'E', 'F', 'G']]]), qs, registry, cfg);
    expect(errs).toEqual(expect.arrayContaining(['isr_not_eliminated', 'final_not_single_hidden']));
    expect(validateSnapshot(snap('ISR', []), qs, registry, cfg)).toContain('hidden_forbidden');
  });
  it('ENG-SNAP-05 final round pool too small / too large', () => {
    const big = [q('b1', ['I'], 2), q('b2', ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'ISR'], 4)];
    const errs = validateSnapshot(snap('A', [['b1', all, ['I']], ['b2', all.filter((x) => x !== 'I'), ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'ISR', 'J']]]), big, registry, cfg);
    expect(errs).toContain('final_pool_too_large');
    const small = [q('s1', ['C', 'D', 'E', 'F', 'G', 'H', 'I'], 2), q('s2', ['B', 'J', 'ISR'], 4)];
    const errs2 = validateSnapshot(snap('A', [['s1', all, ['C', 'D', 'E', 'F', 'G', 'H', 'I']], ['s2', ['A', 'B', 'ISR', 'J'], ['B', 'ISR', 'J']]]), small, registry, cfg);
    expect(errs2).toContain('final_pool_too_small');
  });
  it('ENG-SNAP-06 question eliminating zero countries', () => {
    const z = [...qs, q('z', ['ZZZ'], 2)];
    expect(validateSnapshot(snap('A', [['z', all, []], ['q2', all, []]]), z, registry, cfg)).toContain('round_1_eliminates_zero');
  });
  it('ENG-SNAP-07 all countries eliminated', () => {
    const allq = [q('all', all, 2)];
    expect(validateSnapshot(snap('A', [['all', all, all]]), allq, registry, cfg)).toEqual(expect.arrayContaining(['round_1_eliminates_hidden', 'final_not_single_hidden']));
  });
  it('ENG-SNAP-08 difficulty progression', () => {
    // 4 rounds with the midpoint split (Continents) = tiers 1, 1, 2, 4
    const w = DEFAULT_CONFIG.modes.continent;
    expect(difficultyProgressionOk([1, 2, 2, 4], w)).toBe(true);
    expect(difficultyProgressionOk([1, 1, 2, 3], w)).toBe(true); // hard final is enough
    expect(difficultyProgressionOk([4, 4, 4, 4], w)).toBe(false); // first round too hard for tier 1
    expect(difficultyProgressionOk([1, 2, 3, 4], w)).toBe(false); // round 3 is tier 2: hard is above its tier
    expect(difficultyProgressionOk([2, 2, 2, 2], w)).toBe(false); // final below hard
    expect(difficultyProgressionOk([2, 2, 1, 3], w)).toBe(true); // one level easier than the tier is allowed
    expect(difficultyProgressionOk([2, 2, 2, 4], w)).toBe(true);
  });
  it('ENG-SNAP-09 the final round only uses curated final-round candidates for the mode', () => {
    const q = seed.questions[0];
    expect(inFinalPool({ ...q, finalWorld: undefined, finalContinents: undefined }, 'world', null)).toBe(true);
    expect(inFinalPool({ ...q, finalWorld: false, finalContinents: ['europe'] }, 'world', null)).toBe(false);
    expect(inFinalPool({ ...q, finalWorld: false, finalContinents: ['europe'] }, 'continent', 'europe')).toBe(true);
    expect(inFinalPool({ ...q, finalWorld: true, finalContinents: [] }, 'continent', 'africa')).toBe(false);
    // With no World final candidates, no World challenge can be built.
    const none = seed.questions.map((x) => ({ ...x, finalWorld: false, finalContinents: [] }));
    const r = generateChallenge({ registry: seed.registry, questions: none, mode: 'world', seed: 'x' });
    expect(r.ok).toBe(false);
  });
});

describe('ENG-SCORE scoring', () => {
  it('ENG-SCORE-01 correct costs 0, missed and incorrect cost 1', () => {
    const r = scoreRound(['A', 'B', 'C', 'D'], ['A', 'B'], ['A', 'C']);
    expect(r).toEqual({ correct: ['A'], missed: ['B'], incorrect: ['C'], pointsLost: 2 });
  });
  it('ENG-SCORE-02 rejects inactive or duplicate selections', () => {
    expect(() => scoreRound(['A'], ['A'], ['Z'])).toThrow('invalid_selection');
    expect(() => scoreRound(['A'], ['A'], ['A', 'A'])).toThrow('duplicate_selection');
  });
  it('ENG-SCORE-03 points never go negative; exact zero', () => {
    expect(applyPoints(3, 5)).toBe(0);
    expect(applyPoints(3, 3)).toBe(0);
    expect(applyPoints(3, -4)).toBe(3);
  });
  it('ENG-SCORE-04 bands, accuracy and competitive score (time never used)', () => {
    expect(performanceBand(true, 50, 50)).toBe('cartographer');
    expect(performanceBand(true, 30, 50)).toBe('voyager');
    expect(performanceBand(false, 40, 50)).toBe('stranded');
    // ratio based: 24/25 in Continents is the same band as 48/50 in World
    expect(performanceBand(true, 24, 25)).toBe('cartographer');
    expect(performanceBand(true, 48, 50)).toBe('cartographer');
    expect(performanceBand(true, 12, 25)).toBe('wanderer');
    expect(accuracy(0, 0, 0)).toBe(1);
    expect(accuracy(3, 1, 0)).toBe(0.75);
    expect(competitiveScore(false, 90)).toBe(0);
    expect(competitiveScore(true, 40)).toBe(40);
    expect(competitiveScore(true, 90, 25)).toBe(25);
  });
  it('UNIT-SCORE-10 World starts at 80 (Ahmad 2026-12-04); band floors scale with the starting points', () => {
    expect(STARTING_POINTS).toEqual({ world: 80, continent: 30 });
    expect(bandFloors(50)).toEqual({ cartographer: 48, navigator: 43, explorer: 35, voyager: 25, wanderer: 1 });
    expect(bandFloors(25).cartographer).toBe(24);
  });
  it('UNIT-SCORE-12 every Continents region starts with a fixed 30 points; regions come from the playable registry', () => {
    expect(continentStartingPoints()).toBe(30);
    const reg = JSON.parse(readFileSync('src/data/countries.json', 'utf8')) as { id: string; continent: string; playable: boolean }[];
    const count = (c: string, onlyPlayable = true) => reg.filter((x) => x.continent === c && (!onlyPlayable || x.playable)).length;
    // Oceania plays with the Americas (2026-11-25).
    for (const id of ['AUS', 'NZL', 'FJI', 'PNG']) expect(reg.find((x) => x.id === id)?.continent).toBe('americas_oceania');
    for (const id of ['JPN', 'IDN', 'TLS']) expect(reg.find((x) => x.id === id)?.continent).toBe('asia');
    for (const c of ['africa', 'americas_oceania', 'asia', 'europe']) expect(count(c)).toBeGreaterThan(25);
    // The registry also holds disabled entities (territories, disputed areas); only playable ones are counted.
    expect(reg.filter((x) => !x.playable).length).toBeGreaterThan(0);
    const total = ['africa', 'americas_oceania', 'asia', 'europe'].reduce((n, c) => n + count(c), 0);
    expect(total).toBe(reg.filter((x) => x.playable).length);
    expect(count('europe', false)).toBeGreaterThanOrEqual(count('europe'));
  });
  it('UNIT-SCORE-13 every miss and every wrong pick cost exactly one point; correct picks and time cost nothing; never below zero', () => {
    const active = ['A', 'B', 'C', 'D', 'E', 'F'];
    expect(scoreRound(active, ['A', 'B'], ['A', 'B']).pointsLost).toBe(0);
    expect(scoreRound(active, ['A', 'B', 'C'], ['A']).pointsLost).toBe(2);
    expect(scoreRound(active, ['A'], ['A', 'D', 'E']).pointsLost).toBe(2);
    expect(scoreRound(active, ['A', 'B'], ['C']).pointsLost).toBe(3);
    expect(applyPoints(2, 3)).toBe(0);
    expect(applyPoints(11, 0)).toBe(11);
    // Scoring takes no time input at all, and World and Continents use the same function.
    expect(scoreRound.length).toBe(3);
  });
  it('UNIT-SCORE-11 the final round must leave exactly one country', () => {
    const active = ['AAA', 'BBB', 'CCC'];
    expect(finalRoundSurvivors(active, ['AAA', 'BBB'])).toBe(1);
    expect(finalRoundSurvivors(active, ['AAA'])).toBe(2);
    expect(finalRoundSurvivors(active, active)).toBe(0);
  });
});

describe('ENG-PROG calendar, recovery and cooldown', () => {
  it('ENG-PROG-01 recovery window is today plus the previous six days', () => {
    expect(recoveryWindow('2026-03-01')).toEqual({ from: '2026-02-23', to: '2026-03-01' });
    expect(dateEligibility('2026-02-23', '2026-03-01')).toBe('recoverable');
    expect(dateEligibility('2026-02-22', '2026-03-01')).toBe('expired');
    expect(dateEligibility('2026-03-02', '2026-03-01')).toBe('future');
    expect(dateEligibility('2026-03-01', '2026-03-01')).toBe('today');
  });
  it('ENG-PROG-02 timezone boundaries and DST', () => {
    const t = new Date('2026-11-18T20:30:00Z');
    expect(localDate(t, 'Asia/Karachi')).toBe('2026-11-19');
    expect(localDate(t, 'America/Los_Angeles')).toBe('2026-11-18');
    expect(localDate(new Date('2026-03-08T07:30:00Z'), 'America/New_York')).toBe('2026-03-08');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(isValidTimeZone('Mars/Base')).toBe(false);
  });
  it('ENG-PROG-03 cooldown: 12 hours, rules for starting and expiry at midnight', () => {
    const until = cooldownUntil(new Date('2026-11-18T12:00:00Z'));
    expect(until.toISOString()).toBe('2026-11-19T00:00:00.000Z');
    expect(cooldownActive(until, new Date('2026-11-18T23:59:59Z'))).toBe(true);
    expect(cooldownActive(until, new Date('2026-11-19T00:00:00Z'))).toBe(false);
    expect(startsCooldown(false, 1, 3)).toBe(false);
    expect(startsCooldown(false, 3, 3)).toBe(true);
    expect(startsCooldown(true, 2, 3)).toBe(false);
    expect(startsCooldown(true, 3, 3)).toBe(true);
  });
  it('ENG-PRNG-01 seeded rng is deterministic', () => {
    const a = createRng('x');
    const b = createRng('x');
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('ENG-TRACE explainable selection (admin explorer)', () => {
  const base = { registry: seed.registry, questions: seed.questions, mode: 'continent' as const, continent: 'europe' as const, seed: 'trace-1' };
  it('ENG-TRACE-01 a trace replays the chosen sequence with eligible and rejected questions and reasons', () => {
    const r = generateChallenge({ ...base, trace: true });
    if (!r.ok || !r.trace) throw new Error('generation failed');
    expect(r.trace.rounds.map((t) => t.chosen.versionId)).toEqual(r.snapshot.rounds.map((x) => x.versionId));
    for (const t of r.trace.rounds) {
      expect(t.eligible.some((e) => e.versionId === t.chosen.versionId)).toBe(true);
      expect(t.rejected.every((x) => x.reason !== null)).toBe(true);
      expect(t.why.length).toBeGreaterThan(0);
      // Nothing eligible ever eliminates the hidden country.
      expect(t.rejected.filter((x) => x.reason === 'eliminates_hidden').every((x) => !t.eligible.some((e) => e.versionId === x.versionId))).toBe(true);
    }
    const last = r.trace.rounds.at(-1)!;
    expect(last.isFinal).toBe(true);
    expect(last.remaining).toBe(1);
  });
  it('ENG-TRACE-02 tracing does not change the result', () => {
    const a = generateChallenge(base);
    const b = generateChallenge({ ...base, trace: true });
    if (!a.ok || !b.ok) throw new Error('generation failed');
    expect(b.snapshot).toEqual(a.snapshot);
  });
  it('ENG-PREF-01 difficulty range, fixed rounds and an excluded group are respected; hard rules still hold', () => {
    // The larger pool (library included as if approved): with the seed pool alone, switching off Demographics leaves no
    // Europe sequence that also fits the point budget (one round may not cost more than the 11 starting points).
    const lib = engineQuestionsFromSeed({ includeLibrary: true });
    const groups = Object.fromEntries(lib.questions.map((q) => [q.category, 1]));
    const off = seed.questions[0].category;
    const r = generateChallenge({ ...base, questions: lib.questions, preferences: { rounds: 6, groupWeights: { ...groups, [off]: 0 } }, trace: true });
    if (!r.ok) throw new Error(`generation failed: ${r.reasons}`);
    expect(r.snapshot.rounds).toHaveLength(6);
    expect(r.snapshot.rounds.some((x) => x.category === off)).toBe(false);
    expect(r.trace!.excluded.filter((e) => e.category === off).every((e) => e.reason === 'group_excluded')).toBe(true);
    expect(validateSnapshot(r.snapshot, lib.questions, seed.registry)).toEqual([]);
    const narrow = generateChallenge({ ...base, preferences: { difficultyMin: 5, difficultyMax: 5 } });
    expect(narrow.ok).toBe(false);
  });
  it('ENG-PREF-02 rounds outside the mode range are clamped, never broken', () => {
    const r = generateChallenge({ ...base, preferences: { rounds: 30 } });
    if (r.ok) expect(r.snapshot.rounds.length).toBeLessThanOrEqual(7);
  });
  it('ENG-VAR-01 with category groups, repeated groups are penalised in sequence scoring', () => {
    const steps = (gs: string[]) => gs.map((g, i) => ({ difficulty: 2 + (i > 2 ? 2 : 0), category: `${g}_${i}`, group: g, pct: 30, usage: 0, sourceQuality: 3, leakage: 'low' }));
    expect(scoreSequence(steps(['a', 'b', 'c', 'd', 'e']), 44, 6)).toBeGreaterThan(scoreSequence(steps(['a', 'a', 'a', 'a', 'a']), 44, 6));
  });
});
