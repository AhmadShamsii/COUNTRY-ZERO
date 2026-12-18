import { describe, expect, it } from 'vitest';
import { ALLOWED_CATEGORIES, DEFAULT_CONFIG, tierCap, tierFor, tierPlan } from '@/lib/engine/config';
import { generateChallenge, validateSnapshot } from '@/lib/engine/generator';
import { borderlineCountries } from '@/lib/engine/rules';
import type { ContinentGroup, EngineQuestion, FactTable } from '@/lib/engine/types';
import { engineQuestionsFromSeed } from '../../scripts/lib/load';

// 2026-12 rework, phase 1: tiers by round position, caps by tier, allowed categories, the borderline rule, no relaxing.
const { questions, registry } = engineQuestionsFromSeed({ includeLibrary: true });
const regions: ContinentGroup[] = ['europe', 'africa', 'asia', 'americas_oceania'];

describe('TIER plan by round position', () => {
  it('TIER-01 the tier plan for 5, 6, 7, 10 and 12 rounds', () => {
    expect(tierPlan(5)).toEqual([1, 1, 2, 3, 4]);
    expect(tierPlan(6)).toEqual([1, 1, 2, 2, 3, 4]);
    expect(tierPlan(7)).toEqual([1, 1, 1, 2, 2, 3, 4]);
    expect(tierPlan(10)).toEqual([1, 1, 1, 1, 2, 2, 2, 3, 3, 4]);
    expect(tierPlan(12)).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4]);
    expect(tierFor(5, 6)).toBe(4); // the final round is always tier 4
    // World: proportional split (Ahmad, 2026-12-03), mirrored by public.round_tier_prop.
    const counts = (n: number) => [1, 2, 3, 4].map((t) => tierPlan(n, 'proportional').filter((x) => x === t).length);
    expect(counts(10)).toEqual([4, 3, 2, 1]);
    expect(counts(12)).toEqual([5, 4, 2, 1]);
    expect(counts(15)).toEqual([6, 4, 3, 2]);
    expect(tierPlan(13, 'proportional').join('')).toBe('1111122223334');
    expect(tierPlan(14, 'proportional').join('')).toBe('11111122223334');
    for (let n = 10; n <= 15; n++) expect(tierFor(n - 1, n, 'proportional')).toBe(4);
  });

  it('TIER-02 every generated round uses its tier (never harder; one level easier at most; tier 1 may use medium)', () => {
    for (const c of regions) {
      const r = generateChallenge({ registry, questions, mode: 'continent', continent: c, seed: `tier-${c}` });
      if (!r.ok) throw new Error(`${c}: ${r.reasons.join(',')}`);
      const plan = tierPlan(r.snapshot.rounds.length);
      r.snapshot.rounds.forEach((round, i) => {
        const allowed = DEFAULT_CONFIG.modes.continent.tierDifficulties[plan[i] - 1];
        expect(allowed, `${c} round ${i + 1}`).toContain(round.difficulty);
      });
      expect(r.snapshot.rounds.length).toBeGreaterThanOrEqual(5);
      expect(r.snapshot.rounds.length).toBeLessThanOrEqual(7);
    }
  });
});

describe('TIER caps', () => {
  it('TIER-03 caps per tier: Continents 8/12/15/20, World 20/25/35/35', () => {
    const c = DEFAULT_CONFIG.modes.continent;
    const w = DEFAULT_CONFIG.modes.world;
    expect([1, 2, 3, 4].map((t) => tierCap(c, t as 1 | 2 | 3 | 4))).toEqual([8, 12, 15, 20]);
    expect([1, 2, 3, 4].map((t) => tierCap(w, t as 1 | 2 | 3 | 4))).toEqual([20, 25, 35, 35]);
    expect([w.minRounds, w.maxRounds, c.minRounds, c.maxRounds]).toEqual([10, 15, 5, 7]);
  });

  it('TIER-04 no generated round exceeds its tier cap, counted against the countries still in play', () => {
    for (const c of regions) {
      const r = generateChallenge({ registry, questions, mode: 'continent', continent: c, seed: `cap-${c}`, trace: true });
      if (!r.ok) throw new Error(`${c}: ${r.reasons.join(',')}`);
      r.snapshot.rounds.forEach((round, i) => {
        const tier = tierFor(i, r.snapshot.rounds.length);
        expect(round.eliminated.length).toBeLessThanOrEqual(tierCap(DEFAULT_CONFIG.modes.continent, tier));
      });
      // The explorer names the cap rejection.
      const rejectedOverCap = r.trace!.rounds.flatMap((t) => t.rejected.filter((x) => x.reason === 'tier_cap_exceeded').map((x) => [x.eliminated, t.cap]));
      for (const [elim, cap] of rejectedOverCap) expect(elim).toBeGreaterThan(cap);
    }
  });

  it('TIER-05 validateSnapshot rejects a round over its cap', () => {
    const r = generateChallenge({ registry, questions, mode: 'continent', continent: 'europe', seed: 'cap-snap' });
    if (!r.ok) throw new Error(r.reasons.join(','));
    const strict = { ...DEFAULT_CONFIG, modes: { ...DEFAULT_CONFIG.modes, continent: { ...DEFAULT_CONFIG.modes.continent, tierCaps: [1, 1, 1, 20] as [number, number, number, number] } } };
    expect(validateSnapshot(r.snapshot, questions, registry, strict)).toContain('round_1_tier_cap_exceeded');
  });
});

describe('TIER allowed categories', () => {
  it('TIER-06 questions outside the allowed list are rejected with category_not_allowed', () => {
    expect(ALLOWED_CATEGORIES).toEqual(expect.arrayContaining(['flags', 'capitals', 'borders', 'alliances', 'geography', 'organizations', 'economy']));
    for (const banned of ['music_film', 'landmarks', 'history', 'sports', 'technology']) expect(ALLOWED_CATEGORIES).not.toContain(banned);
    const mixed = questions.map((q, i) => (i % 2 ? { ...q, category: 'music_film' } : q));
    const r = generateChallenge({ registry, questions: mixed, mode: 'continent', continent: 'europe', seed: 'cat', trace: true });
    const excluded = r.trace?.excluded.filter((e) => e.category === 'music_film') ?? [];
    if (r.ok) {
      expect(r.snapshot.rounds.every((x) => x.category !== 'music_film')).toBe(true);
      expect(excluded.length).toBe(mixed.filter((q) => q.category === 'music_film').length);
      expect(excluded.every((e) => e.reason === 'category_not_allowed')).toBe(true);
    }
    // Only banned categories: nothing can be generated.
    const allBanned = questions.map((q) => ({ ...q, category: 'music_film' }));
    expect(generateChallenge({ registry, questions: allBanned, mode: 'continent', continent: 'europe', seed: 'cat' })).toMatchObject({ ok: false, reasons: ['no_valid_questions'] });
  });

  it('TIER-07 validateSnapshot flags a round with a banned category', () => {
    const r = generateChallenge({ registry, questions, mode: 'continent', continent: 'asia', seed: 'cat-snap' });
    if (!r.ok) throw new Error(r.reasons.join(','));
    const first = r.snapshot.rounds[0].versionId;
    const changed = questions.map((q) => (q.versionId === first ? { ...q, category: 'music_film' } : q));
    expect(validateSnapshot(r.snapshot, changed, registry)).toContain('round_1_category_not_allowed');
  });
});

describe('TIER borderline number questions', () => {
  const facts: FactTable = {
    A: { pop: { v: 96, src: 's', year: null } }, // within 5% of 100
    B: { pop: { v: 94, src: 's', year: null } }, // 6% away
    C: { pop: { v: 105, src: 's', year: null } }, // exactly 5% away: borderline
    D: { pop: { v: 200, src: 's', year: null } },
    E: { flag: { v: true, src: 's', year: null } },
  };
  it('TIER-08 countries within 5% of a numeric cutoff are borderline; other rules have none', () => {
    const ids = ['A', 'B', 'C', 'D', 'E'];
    expect(borderlineCountries({ attribute: 'pop', operator: 'gt', value: 100 }, ids, facts)).toEqual(['A', 'C']);
    expect(borderlineCountries({ attribute: 'pop', operator: 'lte', value: 100 }, ids, facts)).toEqual(['A', 'C']);
    expect(borderlineCountries({ attribute: 'pop', operator: 'between', value: 50, value2: 195 }, ids, facts)).toEqual(['D']);
    expect(borderlineCountries({ attribute: 'flag', operator: 'is_true' }, ids, facts)).toEqual([]);
    expect(borderlineCountries(null, ids, facts)).toEqual([]);
  });

  it('TIER-09 a question is never used while a borderline country is still in play', () => {
    const europe = registry.filter((c) => c.playable && c.continent === 'europe').map((c) => c.id);
    // Mark every question as borderline for all of Europe: no Europe challenge can use any of them.
    const marked: EngineQuestion[] = questions.map((q) => ({ ...q, borderline: europe }));
    const r = generateChallenge({ registry, questions: marked, mode: 'continent', continent: 'europe', seed: 'bl', trace: true });
    expect(r.ok).toBe(false);
    // A normal challenge fails validation once one of its questions becomes borderline for a country in play.
    const ok = generateChallenge({ registry, questions, mode: 'continent', continent: 'europe', seed: 'bl-2' });
    if (!ok.ok) throw new Error(ok.reasons.join(','));
    const v = ok.snapshot.rounds[0].versionId;
    const one = questions.map((q) => (q.versionId === v ? { ...q, borderline: [ok.snapshot.hiddenCountryId] } : q));
    expect(validateSnapshot(ok.snapshot, one, registry)).toContain('round_1_borderline_value');
  });
});

describe('TIER no quiet relaxing', () => {
  it('TIER-10 when no sequence fits, generation fails and names the tier and pool that ran out', () => {
    // The fixture pool has far too few small easy questions for World's 15-country tier-1 rounds.
    const r = generateChallenge({ registry, questions, mode: 'world', seed: 'no-relax' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reasons[0]).toBe('no_valid_sequence_for_any_candidate');
    expect(r.reasons[1]).toMatch(/^tier_[1-4]_ran_out_in_world_pool$/);
    expect(r.report.exhausted).toMatchObject({ pool: 'world' });
    expect(r.report.exhausted!.tier).toBeGreaterThanOrEqual(1);
  }, 60_000);

  it('TIER-11 a pool with only hard questions fails instead of loosening the easy tiers', () => {
    const hard = questions.map((q) => ({ ...q, difficulty: Math.max(3, q.difficulty) }));
    const r = generateChallenge({ registry, questions: hard, mode: 'continent', continent: 'africa', seed: 'hard-only' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reasons).toContain('tier_1_ran_out_in_africa_pool');
  });

  it('TIER-12 new hidden country first: recent hidden countries are tried last', () => {
    const a = generateChallenge({ registry, questions, mode: 'continent', continent: 'americas_oceania', seed: 'fresh' });
    if (!a.ok) throw new Error(a.reasons.join(','));
    const b = generateChallenge({ registry, questions, mode: 'continent', continent: 'americas_oceania', seed: 'fresh', recentHidden: [a.snapshot.hiddenCountryId] });
    if (!b.ok) throw new Error(b.reasons.join(','));
    expect(b.snapshot.hiddenCountryId).not.toBe(a.snapshot.hiddenCountryId);
  });
});

