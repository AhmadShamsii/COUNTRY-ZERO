/**
 * The "quiz of the day": one published clue a day, the same on every channel that shows it (Bluesky, Mastodon,
 * the Discord bot's daily post). Picked from public_quiz_pages(), which already leaves out clues used in daily
 * puzzles that are still playable, so it never spoils the game.
 */
import { clueBody, type Quiz } from './quiz.ts';

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Same pick for the same date on every run (so a re-run never posts a different clue), and no repeats for months. */
export function pick(all: Quiz[], day: string): Quiz {
  // Guessable sizes make the best teasers: 3 to 15 countries.
  const pool = all.filter((q) => q.n.length >= 3 && q.n.length <= 15).sort((a, b) => a.slug.localeCompare(b.slug));
  const list = pool.length ? pool : [...all].sort((a, b) => a.slug.localeCompare(b.slug));
  const dayNo = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  // A fixed stride co-prime with the list length walks every clue once before repeating, in a shuffled order.
  let stride = Math.max(1, Math.round(list.length * 0.618));
  while (gcd(stride, list.length) !== 1) stride++;
  return list[(dayNo * stride) % list.length];
}

/** "Can you name all 5 countries with a Caspian Sea coastline? 🌍" */
export const questionText = (q: Pick<Quiz, 's'>) => `Can you name ${clueBody(q.s)}? 🌍`;

/** "Azerbaijan, Iran, Kazakhstan, Russia and Turkmenistan" */
export function answerList(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The day before a YYYY-MM-DD date. */
export const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
