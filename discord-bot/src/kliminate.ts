/** Public Kliminate data the bot reads: today's puzzle, shared results, quiz clues and finished answers. Same public RPCs as the site. */
import { buildQuizzes, type QuizRow } from '../../pages-lib/quiz';
import { pick, questionText } from '../../pages-lib/daily-quiz';

export const SUPABASE_URL = 'https://rpfjxndnedltqajxoweu.supabase.co';
// Public by design: the same key ships in the site's browser bundle.
export const SUPABASE_KEY = 'sb_publishable_ereKyjpZN8ExFEASe34Orw_pcGg-pyL';
export const SITE = 'https://kliminate.com';

export interface Today {
  date: string;
  puzzle_no: number | null;
  due: { mode: string; continent: string | null; mystery?: boolean | null };
}

export interface SharedResult {
  share_id: string | null;
  kind: string;
  mode: string;
  continent: string | null;
  puzzle_no: number | null;
  round_count: number;
  retired?: boolean;
  sharer: { name: string | null; status: string; score: number; starting_points: number; rounds_played: number; strip: number[] } | null;
}

const PLACES: Record<string, string> = {
  world: 'World',
  asia: 'Asia',
  europe: 'Europe',
  africa: 'Africa',
  americas_oceania: 'Americas & Oceania',
};

/** "Europe", "World", or "Mystery continent" for a puzzle whose continent is hidden until you play. */
export function placeName(due: { mode: string; continent: string | null; mystery?: boolean | null }): string {
  if (due.mystery) return 'Mystery continent';
  if (due.mode === 'world') return 'World';
  return (due.continent && PLACES[due.continent]) || 'Continents';
}

/** The daily page, tagged so the site's analytics count Discord as the source. */
export const playUrl = () => `${SITE}/daily?utm_source=discord&utm_medium=bot`;

/** The share id inside a pasted result or link: /c/abc2345 or /c/<uuid>. */
export function shareIdFrom(text: string): string | null {
  const m = /\/c\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{7})(?![a-z0-9])/i.exec(text);
  return m ? m[1] : null;
}

/** One square per round, the same rule as the game's share text. */
export function strip(r: SharedResult): string {
  const s = r.sharer;
  if (!s) return '';
  const lost = s.status === 'lost';
  return Array.from({ length: Math.max(r.round_count, s.strip.length) }, (_, i) => {
    if (i >= s.strip.length) return '⬛';
    if (lost && i === s.strip.length - 1) return '🟥';
    const p = s.strip[i];
    return p === 0 ? '🟩' : p <= 3 ? '🟨' : '🟥';
  }).join('');
}

async function rpc<T>(fn: string, args: Record<string, unknown>, fetcher: typeof fetch): Promise<T | null> {
  const r = await fetcher(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) return null;
  return (await r.json()) as T | null;
}

export const fetchToday = (date: string, fetcher: typeof fetch = fetch) => rpc<Today>('public_today', { p_date: date }, fetcher);

export async function fetchShared(id: string, fetcher: typeof fetch = fetch): Promise<SharedResult | null> {
  const r = await rpc<SharedResult>('get_share_public', { p_id: id }, fetcher);
  return r && !r.retired ? r : null;
}

/** The quiz of the day: the same clue Kliminate's Bluesky posts that day (pages-lib/daily-quiz.ts). */
export interface DailyQuiz {
  question: string;
  names: string[];
  slug: string;
}

export async function fetchQuiz(date: string, fetcher: typeof fetch = fetch): Promise<DailyQuiz | null> {
  const rows = await rpc<QuizRow[]>('public_quiz_pages', {}, fetcher).catch(() => null);
  const all = Array.isArray(rows) ? buildQuizzes(rows) : [];
  if (!all.length) return null;
  const q = pick(all, date);
  return { question: questionText(q), names: q.n, slug: q.slug };
}

/** A finished daily puzzle's hidden country (public_answer only answers once the day is over everywhere). */
export interface FinishedPuzzle {
  date: string;
  puzzle_no: number | null;
  hidden: { name: string };
}

/** The newest finished puzzle: yesterday's once it is over everywhere (12:00 UTC), before that the one before. */
export async function fetchLastAnswer(today: string, fetcher: typeof fetch = fetch): Promise<FinishedPuzzle | null> {
  const back = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  for (const d of [back(1), back(2)]) {
    const a = await rpc<FinishedPuzzle>('public_answer', { p_date: d }, fetcher).catch(() => null);
    if (a?.hidden?.name) return a;
  }
  return null;
}

/** The page that shows how a finished puzzle was solved, round by round. */
export const answerUrl = (date: string) => `${SITE}/answers/${date}?utm_source=discord&utm_medium=bot`;
