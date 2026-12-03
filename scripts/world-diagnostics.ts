/**
 * World generation diagnostics: runs the real generator many times on a pool export and reports success rate, round
 * counts, why searches fail (by tier, category, overlap, too few answers), per-round eliminations and remaining
 * countries, hidden-country frequency and category use. Every success is re-checked: independent snapshot validation,
 * exactly one survivor (the hidden country), the hidden country never eliminated, and no country eliminated twice.
 *
 * Usage: pnpm world:diagnostics --pool pool.json [--attempts 100] [--rounds 12] [--shard 0/4] [--json out.json]
 *        pnpm world:diagnostics --merge a.json b.json ... [--json out.json]
 *   --rounds  force one puzzle length (default: the configured 10 to 15, shortest valid first)
 *   --shard   i/k runs every k-th attempt starting at i (to run several processes in parallel)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_CONFIG, type GeneratorConfig } from '../src/lib/engine/config';
import { generateChallenge, initialPool, validateSnapshot } from '../src/lib/engine/generator';
import type { EngineQuestion, RegistryCountry } from '../src/lib/engine/types';
import { loadRegistry } from './lib/load';

const argv = process.argv.slice(2);
const arg = (n: string, d: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
type Bag = Record<string, number>;
const add = (b: Bag, k: string | number, n = 1) => (b[k] = (b[k] ?? 0) + n);
const addBag = (a: Bag, b: Bag) => Object.entries(b).forEach(([k, n]) => add(a, k, n));

interface Stats {
  calls: number;
  hiddenTried: number;
  ok: number;
  seconds: number;
  byRounds: Bag;
  failReasons: Bag;
  exhaustedTier: Bag;
  rejects: Bag;
  rejectsByTier: Record<string, Bag>;
  rejectsByCategory: Bag;
  overlap: number;
  insufficient: number;
  deadEndsByTier: Bag;
  finalDeadEnds: number;
  hidden: Bag;
  categories: Bag;
  consecutiveRepeats: number;
  elimByRound: Record<string, number[]>;
  remainingByRound: Record<string, number[]>;
  invalid: string[];
}

function run(): Stats {
  const questions: EngineQuestion[] = JSON.parse(readFileSync(resolve(arg('--pool', '')), 'utf8'));
  const registry = loadRegistry() as RegistryCountry[];
  const attempts = Number(arg('--attempts', '100'));
  const [si, sk] = arg('--shard', '0/1').split('/').map(Number);
  const forced = argv.includes('--rounds') ? Number(arg('--rounds', '12')) : null;
  const config: GeneratorConfig = structuredClone(DEFAULT_CONFIG);
  if (forced) Object.assign(config.modes.world, { minRounds: forced, maxRounds: forced });
  const pool = initialPool(registry, 'world', null).map((c) => c.id);
  const st: Stats = { calls: 0, hiddenTried: 0, ok: 0, seconds: 0, byRounds: {}, failReasons: {}, exhaustedTier: {}, rejects: {}, rejectsByTier: {}, rejectsByCategory: {}, overlap: 0, insufficient: 0, deadEndsByTier: {}, finalDeadEnds: 0, hidden: {}, categories: {}, consecutiveRepeats: 0, elimByRound: {}, remainingByRound: {}, invalid: [] };
  const t0 = Date.now();
  for (let i = si; i < attempts; i += sk) {
    const seed = `diag-${forced ?? 'any'}-${i}`;
    const r = generateChallenge({ registry, questions, mode: 'world', continent: null, seed, config, diagnostics: true });
    st.calls++;
    st.hiddenTried += r.report.hiddenTried;
    const d = r.report.diagnostics!;
    addBag(st.rejects, d.rejects);
    for (const [t, b] of Object.entries(d.rejectsByTier)) addBag((st.rejectsByTier[t] ??= {}), b);
    addBag(st.rejectsByCategory, d.rejectsByCategory);
    addBag(st.deadEndsByTier, d.deadEndsByTier);
    st.overlap += d.overlap;
    st.insufficient += d.insufficient;
    st.finalDeadEnds += d.finalDeadEnds;
    if (!r.ok) {
      for (const x of r.reasons) add(st.failReasons, x);
      if (r.report.exhausted) add(st.exhaustedTier, r.report.exhausted.tier);
      continue;
    }
    const s = r.snapshot;
    st.ok++;
    add(st.byRounds, s.rounds.length);
    add(st.hidden, s.hiddenCountryId);
    // Independent checks of the survivor and elimination rules.
    const errors = validateSnapshot(s, questions, registry, config, 100);
    const seen = new Set<string>();
    let active = new Set(pool);
    let prevCat = '';
    s.rounds.forEach((round, k) => {
      for (const id of round.eliminated) {
        if (seen.has(id)) errors.push(`round_${k + 1}_eliminates_twice_${id}`);
        if (!active.has(id)) errors.push(`round_${k + 1}_eliminates_inactive_${id}`);
        seen.add(id);
      }
      if (round.eliminated.includes(s.hiddenCountryId)) errors.push(`round_${k + 1}_eliminates_hidden`);
      active = new Set([...active].filter((id) => !round.eliminated.includes(id)));
      (st.elimByRound[k + 1] ??= []).push(round.eliminated.length);
      (st.remainingByRound[k + 1] ??= []).push(active.size);
      const q = questions.find((x) => x.versionId === round.versionId)!;
      add(st.categories, q.category);
      if (q.category === prevCat) st.consecutiveRepeats++;
      prevCat = q.category;
    });
    if (!(active.size === 1 && active.has(s.hiddenCountryId))) errors.push('survivor_not_only_hidden');
    if (errors.length) st.invalid.push(`${seed}: ${errors.join(',')}`);
  }
  st.seconds = Math.round((Date.now() - t0) / 1000);
  return st;
}

function merge(files: string[]): Stats {
  const all = files.map((f) => JSON.parse(readFileSync(f, 'utf8')) as Stats);
  const m = all[0];
  for (const s of all.slice(1)) {
    for (const k of ['calls', 'hiddenTried', 'ok', 'overlap', 'insufficient', 'finalDeadEnds', 'consecutiveRepeats'] as const) m[k] += s[k];
    m.seconds = Math.max(m.seconds, s.seconds);
    for (const k of ['byRounds', 'failReasons', 'exhaustedTier', 'rejects', 'rejectsByCategory', 'deadEndsByTier', 'hidden', 'categories'] as const) addBag(m[k], s[k]);
    for (const [t, b] of Object.entries(s.rejectsByTier)) addBag((m.rejectsByTier[t] ??= {}), b);
    for (const k of ['elimByRound', 'remainingByRound'] as const) for (const [r, xs] of Object.entries(s[k])) (m[k][r] ??= []).push(...xs);
    m.invalid.push(...s.invalid);
  }
  return m;
}

const st = argv.includes('--merge') ? merge(argv.slice(argv.indexOf('--merge') + 1).filter((x) => !x.startsWith('--') && x !== arg('--json', ''))) : run();
const top = (b: Bag, n = 8) =>
  Object.entries(b)
    .sort((a, c) => c[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0);
const rounds = Object.entries(st.byRounds).flatMap(([r, n]) => Array(n).fill(Number(r)));
console.log(`World diagnostics: ${st.ok} of ${st.calls} generator runs built a puzzle (${st.calls ? Math.round((1000 * st.ok) / st.calls) / 10 : 0}%), ${st.hiddenTried} hidden countries tried, ${st.seconds}s`);
console.log(`  Successes by round count: ${top(st.byRounds, 6) || 'none'}; average ${avg(rounds)}, most ${rounds.length ? Math.max(...rounds) : 0}`);
console.log(`  Failures: ${top(st.failReasons) || 'none'}; ran out in tier: ${top(st.exhaustedTier) || '-'}`);
console.log(`  Dead ends by tier: ${top(st.deadEndsByTier)}; final round dead ends: ${st.finalDeadEnds}`);
console.log(`  Too few answers still on the map (overlap): ${st.overlap}; too few answers at all: ${st.insufficient}`);
console.log(`  Rejections by reason: ${top(st.rejects)}`);
for (const [t, b] of Object.entries(st.rejectsByTier)) console.log(`    tier ${t}: ${top(b, 5)}`);
console.log(`  Rejections by category: ${top(st.rejectsByCategory, 14)}`);
console.log(`  Per round (average eliminated / remaining after): ${Object.keys(st.elimByRound).map((r) => `${r}: ${avg(st.elimByRound[r])}/${avg(st.remainingByRound[r])}`).join(', ') || '-'}`);
console.log(`  Hidden countries: ${Object.keys(st.hidden).length} different; most used ${top(st.hidden, 5) || '-'}`);
console.log(`  Categories used: ${top(st.categories, 14) || '-'}; same category twice in a row: ${st.consecutiveRepeats}`);
console.log(`  Invalid successes: ${st.invalid.length}${st.invalid.length ? ` (${st.invalid.slice(0, 3).join(' | ')})` : ''}`);
const out = arg('--json', '');
if (out) writeFileSync(out, JSON.stringify(st));
