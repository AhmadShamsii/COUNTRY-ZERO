/**
 * Quiz of the day for r/playkliminate: one clue from the live question pool as a plain text post, with the answer
 * behind a Reddit spoiler tag. It gives the sub a second, quick thing to answer in the comments each day.
 * Pure (no Redis or Reddit calls), so it can be tested; index.ts posts it once a day from the scheduler.
 */
import countries from '../../../src/data/countries.json';
import poolJson from './data/pool.json';

type PoolQuestion = { questionId: string; statement: string; matching: string[]; explanation: string | null };
const POOL = poolJson as unknown as PoolQuestion[];
const NAME = new Map((countries as unknown as { id: string; name: string }[]).map((c) => [c.id, c.name]));

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const list = (n: string[]) => (n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`);

export interface DailyQuiz {
  questionId: string;
  title: string;
  text: string;
}

/**
 * The same clue for the same date (a re-run never changes it), walking the whole pool before any repeat. Clues used in
 * the sub's recent or current puzzles (`exclude`, by question id) are skipped, so the quiz never spoils the game.
 */
export function quizFor(date: string, exclude: Set<string> = new Set(), playUrl?: string): DailyQuiz | null {
  const pool = POOL.filter((q) => q.matching.length >= 3 && q.matching.length <= 15 && q.matching.every((id) => NAME.has(id))).sort((a, b) =>
    a.questionId.localeCompare(b.questionId),
  );
  if (!pool.length) return null;
  const dayNo = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  let stride = Math.max(1, Math.round(pool.length * 0.618));
  while (gcd(stride, pool.length) !== 1) stride++;
  for (let k = 0; k < pool.length; k++) {
    const q = pool[((dayNo + k) * stride) % pool.length];
    if (exclude.has(q.questionId)) continue;
    const body = q.statement.trim().replace(/^eliminate\s+/i, '').replace(/[.!]+$/, '');
    const names = q.matching.map((id) => NAME.get(id)!).sort((a, b) => a.localeCompare(b));
    const title = `Quiz of the day: can you name ${body}?`;
    const fact = q.explanation ? `\n\n${q.explanation}` : '';
    const play = playUrl ? `\n\nThen try today's Kliminate puzzle: ${playUrl}` : "\n\nThen try today's Kliminate puzzle, posted in this sub every day at 13:00 UTC.";
    const text = `Comment your answer before you open the spoiler. No looking it up!\n\nAnswer: >!${list(names)}!<${fact}${play}`;
    return { questionId: q.questionId, title: title.length > 300 ? `${title.slice(0, 297)}…` : title, text };
  }
  return null;
}
