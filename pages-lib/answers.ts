/**
 * /answers and /answers/<date>: "Kliminate answer" pages for finished daily puzzles, from the
 * public_answer / public_answer_days RPCs (migration 100). The database only returns a day once it
 * is over in every time zone (12:00 UTC the next day), so no page can spoil a puzzle that is still
 * someone's "today". The answer sits inside <details> so a visitor who wants to play first is not
 * spoiled by accident; it is still in the HTML for search engines.
 */
import { crumbs, doc, esc, slugify } from './quiz';
import { ARCHIVE_DAYS, isoDate, prettyDate } from './seo';
import { SUPABASE_KEY, SUPABASE_URL, type Env } from './share';

export interface AnswerDay {
  date: string;
  puzzle_no: number;
  mode: 'world' | 'continent';
  continent: string | null;
  hidden: { name: string; iso2: string };
  start_count: number;
  rounds: { no: number; s: string; n: string[] }[];
}

const MODE_NAME: Record<string, string> = { europe: 'Europe', africa: 'Africa', asia: 'Asia', americas_oceania: 'Americas & Oceania' };
export const modeLabel = (a: Pick<AnswerDay, 'mode' | 'continent'>) => (a.mode === 'world' ? 'World' : (MODE_NAME[a.continent ?? ''] ?? 'Continent'));
const dayMs = 86_400_000;
const validDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));

async function rpc<T>(env: Env, fn: string, body: unknown): Promise<T | null> {
  const url = (env.VITE_SUPABASE_URL || SUPABASE_URL).replace(/\/$/, '');
  const key = env.VITE_SUPABASE_ANON_KEY || SUPABASE_KEY;
  try {
    const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

export const fetchAnswer = (env: Env, date: string) => (validDate(date) ? rpc<AnswerDay | null>(env, 'public_answer', { p_date: date }) : Promise.resolve(null));

/** Finished days in the last `days` days, newest first, with their puzzle numbers. */
export async function fetchAnswerDays(env: Env, today: string, days = 60): Promise<[string, number][]> {
  const from = isoDate(Date.parse(today) - days * dayMs);
  const m = await rpc<Record<string, number>>(env, 'public_answer_days', { p_from: from, p_to: today });
  return Object.entries(m ?? {}).sort(([a], [b]) => b.localeCompare(a));
}

const cta = (campaign: string, label = "Play today's Kliminate puzzle →") => `<a class="cta" href="/?utm_source=seo&amp;utm_medium=answers&amp;utm_campaign=${campaign}">${label}</a>`;
const list = (ns: string[]) => (ns.length < 2 ? ns.map(esc).join('') : `${ns.slice(0, -1).map(esc).join(', ')} and ${esc(ns[ns.length - 1])}`);

export function answerTitle(a: AnswerDay): string {
  return `Kliminate #${a.puzzle_no} answer (${prettyDate(a.date)}, ${modeLabel(a)}) | Kliminate`;
}

export function answerPage(a: AnswerDay, today: string, recent: [string, number][]): string {
  const inArchive = a.date >= isoDate(Date.parse(today) - (ARCHIVE_DAYS - 1) * dayMs);
  const play = inArchive
    ? `<p>Haven't played it yet? Kliminate #${a.puzzle_no} is still in the ${ARCHIVE_DAYS}-day archive: <a href="/archive/${a.date}?utm_source=seo&amp;utm_medium=answers">play it first</a>, then come back.</p>`
    : '';
  const rounds = a.rounds
    .map(
      (r) =>
        `<li><strong>${esc(r.s)}</strong><br><span class="muted">Still on the map and eliminated (${r.n.length}):</span> ${r.n.length ? list(r.n) : '<span class="muted">none</span>'}</li>`,
    )
    .join('');
  const others = recent.filter(([d]) => d !== a.date).slice(0, 10);
  const body = `<p class="muted"><a href="/answers">Kliminate answers</a> › #${a.puzzle_no}</p>
<h1>Kliminate #${a.puzzle_no} answer: ${esc(prettyDate(a.date))}</h1>
<p>Kliminate #${a.puzzle_no} was a <strong>${esc(modeLabel(a))}</strong> puzzle: ${a.start_count} countries on the map and ${a.rounds.length} clues. Each clue eliminated the matching countries until one hidden country was left.</p>
${play}
<details class="answer"><summary><strong>Show the hidden country</strong></summary><p style="display:flex;gap:10px;align-items:center;margin:10px 0 0"><img src="/flags/${esc(a.hidden.iso2)}.svg" alt="" width="36" height="27" style="border-radius:4px;box-shadow:0 0 0 1px #0002"><span style="font-size:1.25rem"><strong><a href="/country/${slugify(a.hidden.name)}">${esc(a.hidden.name)}</a></strong></span></p></details>
<h2>All ${a.rounds.length} clues</h2>
<details><summary>Show every clue and the countries it eliminated</summary><ol>${rounds}</ol></details>
<h2>Today's puzzle is waiting</h2>
<p>A new Kliminate puzzle arrives every day at midnight your time, the same for everyone. Free, no sign-up.</p>
${cta(`answer-${a.date}`)}
${others.length ? `<h2>Earlier answers</h2><ul class="related">${others.map(([d, n]) => `<li><a href="/answers/${d}">Kliminate #${n} answer, ${esc(prettyDate(d))}</a></li>`).join('')}</ul>` : ''}`;
  return doc({
    path: `/answers/${a.date}`,
    title: answerTitle(a),
    description: `The hidden country and all ${a.rounds.length} clues of Kliminate #${a.puzzle_no} (${prettyDate(a.date)}, ${modeLabel(a)}), the daily geography puzzle where you eliminate countries until one is left.`,
    body,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        crumbs([
          ['Kliminate answers', '/answers'],
          [`#${a.puzzle_no}`, `/answers/${a.date}`],
        ]),
      ],
    },
  });
}

export function answersIndexPage(days: [string, number][]): string {
  const body = `<h1>Kliminate answers</h1>
<p>The hidden country and every clue for each finished Kliminate daily puzzle. A day's answer appears here once that date is over in every time zone, so nobody gets spoiled while it's still their "today".</p>
${cta('answers-index')}
${days.length ? `<ul class="related">${days.map(([d, n]) => `<li><a href="/answers/${d}">Kliminate #${n} answer, ${esc(prettyDate(d))}</a></li>`).join('')}</ul>` : '<p class="muted">The first answers appear here the day after the next puzzle.</p>'}`;
  return doc({
    path: '/answers',
    title: 'Kliminate answers: hidden country and clues for every daily puzzle | Kliminate',
    description: "Yesterday's Kliminate answer and every earlier one: the hidden country and all the clues for each daily geography puzzle, posted once the day is over everywhere.",
    body,
  });
}
