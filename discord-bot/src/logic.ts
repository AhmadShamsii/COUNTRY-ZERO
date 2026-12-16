/** Pure rules for scores, streaks and messages, kept apart from Discord and the database so they can be tested. */
import { answerUrl, placeName, playUrl, type DailyQuiz, type FinishedPuzzle, type Today } from './kliminate';

export interface ResultRow {
  user_id: string;
  puzzle_no: number;
  status: string; // won | lost
  score: number;
  max_score: number;
  rounds: number;
  squares: string;
}

/** Better result first: more rounds reached, then the higher score (the game's own friend-compare rule). */
export function compare(a: ResultRow, b: ResultRow): number {
  if (a.status !== b.status) return a.status === 'won' ? -1 : 1;
  return b.rounds - a.rounds || b.score - a.score;
}

/** Days in a row each player has played, ending at `latest` or the puzzle before it (today may not be played yet). */
export function streaks(rows: Pick<ResultRow, 'user_id' | 'puzzle_no'>[], latest: number): Map<string, number> {
  const played = new Map<string, Set<number>>();
  for (const r of rows) {
    if (!played.has(r.user_id)) played.set(r.user_id, new Set());
    played.get(r.user_id)!.add(r.puzzle_no);
  }
  const out = new Map<string, number>();
  for (const [user, set] of played) {
    let n = set.has(latest) ? latest : latest - 1;
    let count = 0;
    while (set.has(n)) {
      count++;
      n--;
    }
    if (count > 0) out.set(user, count);
  }
  return out;
}

const MEDALS = ['🥇', '🥈', '🥉'];
const place = (i: number) => MEDALS[i] ?? `${i + 1}.`;

/** One puzzle's board for this server. Mentions render as names; the message turns pings off. */
export function dayBoard(rows: ResultRow[], puzzleNo: number, limit = 10): string {
  const day = rows.filter((r) => r.puzzle_no === puzzleNo).sort(compare);
  if (!day.length) return `Nobody here has posted a result for #${puzzleNo} yet. Play, press Share, then use \`/kliminate score\`.`;
  const lines = day.slice(0, limit).map((r, i) => `${place(i)} <@${r.user_id}> ${r.squares} ${r.status === 'won' ? `${r.score}/${r.max_score}` : 'out'}`);
  const more = day.length > limit ? `\n…and ${day.length - limit} more` : '';
  return `**Kliminate #${puzzleNo}** in this server\n${lines.join('\n')}${more}`;
}

/** The last 7 puzzles: total score, then wins. Losses score 0. */
export function weekBoard(rows: ResultRow[], latest: number, limit = 10): string {
  const from = latest - 6;
  const totals = new Map<string, { score: number; wins: number; played: number }>();
  for (const r of rows) {
    if (r.puzzle_no < from || r.puzzle_no > latest) continue;
    const t = totals.get(r.user_id) ?? { score: 0, wins: 0, played: 0 };
    t.played++;
    if (r.status === 'won') {
      t.wins++;
      t.score += r.score;
    }
    totals.set(r.user_id, t);
  }
  const list = [...totals].sort((a, b) => b[1].score - a[1].score || b[1].wins - a[1].wins);
  if (!list.length) return 'No results in this server for the last 7 puzzles yet.';
  const lines = list.slice(0, limit).map(([u, t], i) => `${place(i)} <@${u}> ${t.score} pts · ${t.wins}/${t.played} survived`);
  return `**This week** (puzzles #${Math.max(1, from)} to #${latest})\n${lines.join('\n')}`;
}

/** Discord spoiler text: hidden until tapped. */
const spoiler = (s: string) => `||${s.replace(/\|/g, '')}||`;
const list = (n: string[]) => (n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`);

/** The daily post: today's puzzle, the link, yesterday's top 3 here, then the quiz of the day and the last answer. */
export function dailyPost(today: Today, yesterdayRows: ResultRow[], streak: Map<string, number>, extra: { quiz?: DailyQuiz | null; last?: FinishedPuzzle | null } = {}): string {
  const no = today.puzzle_no;
  const head = `🌍 **Kliminate${no ? ` #${no}` : ''} · ${placeName(today.due)}** is live.\nOne hidden country survives. Eliminate the rest without losing all your points.\n${playUrl()}`;
  const parts = [head];
  if (no && no > 1) {
    const prev = yesterdayRows.filter((r) => r.puzzle_no === no - 1).sort(compare).slice(0, 3);
    if (prev.length) parts.push(`Yesterday's best here: ${prev.map((r, i) => `${MEDALS[i]} <@${r.user_id}> ${r.status === 'won' ? `${r.score}/${r.max_score}` : 'out'}`).join(' · ')}`);
  }
  const top = [...streak].sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 3) parts.push(`Longest streak: <@${top[0]}> 🔥${top[1]}`);
  parts.push('Post your result with `/kliminate score` and paste the text from the Share button.');
  if (extra.quiz) parts.push(`🧠 **Quiz of the day:** ${extra.quiz.question}\nAnswer: ${spoiler(list(extra.quiz.names))}`);
  if (extra.last) {
    const label = extra.last.puzzle_no ? `Kliminate #${extra.last.puzzle_no}` : `The ${extra.last.date} puzzle`;
    parts.push(`🔎 ${label}'s hidden country was ${spoiler(extra.last.hidden.name)}. How it was found, round by round: <${answerUrl(extra.last.date)}>`);
  }
  return parts.join('\n\n');
}
