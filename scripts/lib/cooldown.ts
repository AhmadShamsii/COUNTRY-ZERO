/**
 * Question cooldown (Ahmad 2026-12-18): once a question is used in a daily puzzle (any continent or World), it should
 * not come back for a few weeks. Near-duplicates count as the same question: two library questions are one "topic"
 * when they share a family (parts of one split question), when their answers in some Continents region are the same
 * (e.g. "landlocked countries of Africa" and "countries in Africa that are landlocked"), or when their full answer
 * sets overlap by at least 80%.
 */
import type { EngineQuestion } from '../../src/lib/engine/types';

export type DayRounds = Map<string, string[]>; // ISO date -> question ids used that day

const DAY = 86_400_000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Topic id for every question id (union-find over the rules above). */
export function topicClusters(pool: readonly EngineQuestion[], continentOf: Map<string, string | null>): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let y = x;
    while (parent.get(y) !== r) { const n = parent.get(y)!; parent.set(y, r); y = n; }
    return r;
  };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const qs = [...new Map(pool.map((q) => [q.questionId, q])).values()];
  for (const q of qs) parent.set(q.questionId, q.questionId);

  const byKey = new Map<string, string>();
  const link = (key: string, id: string) => { const o = byKey.get(key); if (o) union(o, id); else byKey.set(key, id); };
  for (const q of qs) {
    if (q.family) link(`f:${q.family}`, q.questionId);
    const per = new Map<string, string[]>();
    for (const c of q.matching) {
      const ct = continentOf.get(c);
      if (!ct) continue;
      (per.get(ct) ?? per.set(ct, []).get(ct)!).push(c);
    }
    for (const [ct, ids] of per) if (ids.length >= 5) link(`r:${ct}:${[...ids].sort().join(',')}`, q.questionId);
  }
  const sets = qs.map((q) => ({ id: q.questionId, s: new Set(q.matching) }));
  for (let i = 0; i < sets.length; i++) {
    for (let j = i + 1; j < sets.length; j++) {
      const a = sets[i].s, b = sets[j].s;
      const small = a.size < b.size ? a : b, big = small === a ? b : a;
      if (small.size / big.size < 0.8) continue;
      let inter = 0;
      for (const x of small) if (big.has(x)) inter++;
      if (inter / (a.size + b.size - inter) >= 0.8) union(sets[i].id, sets[j].id);
    }
  }
  return new Map(qs.map((q) => [q.questionId, find(q.questionId)]));
}

/**
 * Question ids that may not be used on `date`: every question whose topic appears on a day less than `days` days away
 * (before or after) in `used`. `date` itself is ignored (it is the day being built).
 */
export function blockedQuestions(date: string, used: DayRounds, days: number, topicOf: Map<string, string>): Set<string> {
  const topics = new Set<string>();
  if (days > 0) {
    for (let k = -(days - 1); k <= days - 1; k++) {
      if (k === 0) continue;
      for (const qid of used.get(addDays(date, k)) ?? []) topics.add(topicOf.get(qid) ?? qid);
    }
  }
  const out = new Set<string>();
  for (const [qid, t] of topicOf) if (topics.has(t)) out.add(qid);
  return out;
}

/** Cooldowns tried in order when a day cannot be built: the full gap first, then shorter ones, then none. */
/** Cooldowns to try in turn when a day cannot be built (21: 21, 14, 11, 7, 4, 0). */
export const cooldownLadder = (days: number) =>
  [...new Set([days, Math.round((days * 2) / 3), Math.round(days / 2), Math.round(days / 3), Math.round(days / 5), 0])].filter((d) => d >= 0);
