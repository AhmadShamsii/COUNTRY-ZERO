/**
 * Daily puzzles for the Reddit app. Each day's puzzle is generated here with kliminate.com's own engine from a snapshot
 * of the live question pool (data/pool.json, refreshed by the "Reddit pool export" workflow), then stored in Redis.
 * Weekly schedule, as on kliminate.com: Monday Europe, Tuesday Africa, Wednesday Asia, Thursday the Americas & Oceania,
 * Friday and Saturday a mystery continent, Sunday World.
 */
import { redis } from '@devvit/web/server';
import { generateChallenge, generateChallengeVaried } from '../../../src/lib/engine/generator';
import { STARTING_POINTS } from '../../../src/lib/engine/scoring';
import type { EngineQuestion, RegistryCountry } from '../../../src/lib/engine/types';
import countries from '../../../src/data/countries.json';
import poolJson from './data/pool.json';
import type { Puzzle, PuzzleRound } from '../shared/game';
import { dueOn } from './dueOn';

type PoolQuestion = EngineQuestion & { explanation: string | null; sourceName: string | null; sourceUrl: string | null; referencePeriod: string | null };
const POOL = poolJson as unknown as PoolQuestion[];
const BY_VERSION = new Map(POOL.map((q) => [q.versionId, q]));
const REGISTRY = countries as unknown as RegistryCountry[];

export const utcDate = (d = new Date()) => d.toISOString().slice(0, 10);

const K = {
  puzzle: (date: string) => `pz:${date}`,
  byPost: (postId: string) => `pz:post:${postId}`,
  count: 'pz:count',
  latest: 'pz:latest',
  usage: 'pz:usage',
  recentHidden: 'pz:recent-hidden',
  lastContinent: 'pz:last-continent',
};

export async function getPuzzle(date: string): Promise<Puzzle | null> {
  const raw = await redis.get(K.puzzle(date));
  return raw ? (JSON.parse(raw) as Puzzle) : null;
}

export async function puzzleForPost(postId: string): Promise<Puzzle | null> {
  const date = await redis.get(K.byPost(postId));
  return date ? getPuzzle(date) : null;
}

export async function latestDate(): Promise<string | null> {
  return (await redis.get(K.latest)) ?? null;
}

/** Generates (once) and stores the puzzle for a date. Returns the stored puzzle if it already exists. */
export async function ensurePuzzle(date: string): Promise<Puzzle> {
  const existing = await getPuzzle(date);
  if (existing) return existing;
  const [usageRaw, recentRaw, lastContinent] = await Promise.all([redis.hGetAll(K.usage), redis.get(K.recentHidden), redis.get(K.lastContinent)]);
  const usage: Record<string, number> = Object.fromEntries(Object.entries(usageRaw ?? {}).map(([k, v]) => [k, Number(v)]));
  const recentHidden: string[] = recentRaw ? (JSON.parse(recentRaw) as string[]) : [];
  const due = dueOn(date, lastContinent ?? null);
  let snapshot = null;
  for (let k = 0; k < 4 && !snapshot; k++) {
    const input = { registry: REGISTRY, questions: POOL, mode: due.mode, continent: due.continent, seed: `reddit-${date}-${k}`, usage, recentHidden };
    const r = due.mode === 'world' ? generateChallenge(input) : generateChallengeVaried(input);
    if (r.ok) snapshot = r.snapshot;
    else console.log(`puzzle ${date}: seed ${k} found nothing (${r.reasons.join(', ')})`);
  }
  if (!snapshot) throw new Error(`no valid puzzle for ${date}`);
  const rounds: PuzzleRound[] = snapshot.rounds.map((r) => {
    const q = BY_VERSION.get(r.versionId)!;
    return {
      versionId: r.versionId,
      questionId: q.questionId,
      statement: q.statement,
      category: q.category,
      difficulty: q.difficulty,
      explanation: q.explanation,
      sourceName: q.sourceName,
      sourceUrl: q.sourceUrl,
      referencePeriod: q.referencePeriod,
      activeBefore: r.activeBefore,
      eliminated: r.eliminated,
    };
  });
  const no = await redis.incrBy(K.count, 1);
  const puzzle: Puzzle = {
    date,
    no,
    mode: due.mode,
    continent: due.continent,
    mystery: due.mystery,
    startingPoints: STARTING_POINTS[due.mode],
    hidden: snapshot.hiddenCountryId,
    initial: snapshot.initialCountryIds,
    rounds,
    postId: null,
  };
  await redis.set(K.puzzle(date), JSON.stringify(puzzle));
  for (const r of rounds) await redis.hIncrBy(K.usage, r.questionId, 1);
  await redis.set(K.recentHidden, JSON.stringify([puzzle.hidden, ...recentHidden].slice(0, 60)));
  if (due.continent) await redis.set(K.lastContinent, due.continent);
  return puzzle;
}

export async function attachPost(p: Puzzle, postId: string): Promise<Puzzle> {
  const next = { ...p, postId };
  await redis.set(K.puzzle(p.date), JSON.stringify(next));
  await redis.set(K.byPost(postId), p.date);
  const latest = await latestDate();
  if (!latest || latest < p.date) await redis.set(K.latest, p.date);
  return next;
}

const PLACE: Record<string, string> = { europe: 'Europe', africa: 'Africa', asia: 'Asia', americas_oceania: 'the Americas & Oceania' };
export function placeName(p: Pick<Puzzle, 'mode' | 'continent' | 'mystery'>): string {
  if (p.mode === 'world') return 'World';
  if (p.mystery) return 'Mystery continent';
  return PLACE[p.continent ?? ''] ?? 'Continent';
}

export function postTitle(p: Puzzle): string {
  const place = p.mode === 'world' ? 'World (Sunday special)' : placeName(p);
  return `Kliminate #${p.no} · ${place}: eliminate countries and find the last one standing`;
}
