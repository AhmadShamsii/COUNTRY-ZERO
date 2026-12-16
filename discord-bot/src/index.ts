/**
 * Kliminate companion bot for Discord (a Cloudflare Worker, no always-on connection).
 * - /kliminate today | score | board | setup | stop, answered over Discord's HTTP interactions endpoint.
 * - An hourly cron posts the day's puzzle in every server whose chosen UTC hour it is, with the quiz of the day and the
 *   last finished puzzle's hidden country, both behind spoiler tags.
 * It reads only public Kliminate data and stores only what people post with /kliminate score.
 */
import { verifySignature, postMessage, say, json, completeDeferred, InteractionType, Reply, EPHEMERAL, type Answer } from './discord';
import { fetchLastAnswer, fetchQuiz, fetchShared, fetchToday, placeName, playUrl, shareIdFrom, strip } from './kliminate';
import { dailyPost, dayBoard, streaks, weekBoard } from './logic';
import { guildsDue, markPosted, removeChannel, resultsBetween, saveResult, setChannel, type D1 } from './db';

export interface Env {
  DB: D1;
  DISCORD_PUBLIC_KEY: string;
  DISCORD_BOT_TOKEN: string;
}

const MANAGE_GUILD = 1n << 5n;
const ADMINISTRATOR = 1n << 3n;

const utcDate = (d = new Date()) => d.toISOString().slice(0, 10);

interface Option {
  name: string;
  value?: string | number;
  options?: Option[];
}
interface Interaction {
  type: number;
  application_id?: string;
  token?: string;
  guild_id?: string;
  member?: { permissions?: string; user?: { id: string } };
  user?: { id: string };
  data?: { name: string; options?: Option[] };
}

export async function handleCommand(i: Interaction, env: Env, fetcher: typeof fetch = fetch): Promise<Answer> {
  const sub = i.data?.options?.[0];
  const opt = (name: string) => sub?.options?.find((o) => o.name === name)?.value;
  const guild = i.guild_id;
  const userId = i.member?.user?.id ?? i.user?.id ?? '';

  if (sub?.name === 'today') {
    const t = await fetchToday(utcDate(), fetcher);
    if (!t) return say(`Couldn't reach Kliminate just now. Play here: ${playUrl()}`);
    return say(`🌍 **Kliminate${t.puzzle_no ? ` #${t.puzzle_no}` : ''} · ${placeName(t.due)}**\n${playUrl()}`);
  }

  if (!guild) return say('Use this in a server channel, so there is a server board to join.', { private: true });

  if (sub?.name === 'score') {
    const text = String(opt('result') ?? '');
    const id = shareIdFrom(text);
    if (!id) return say('Paste the whole text from the Share button on your result. It ends with a kliminate.com/c/… link.', { private: true });
    const [r, t] = await Promise.all([fetchShared(id, fetcher), fetchToday(utcDate(), fetcher)]);
    if (!r || !r.sharer) return say("That link doesn't point to a result I can read. Share again from the results screen and paste the new text.", { private: true });
    if (r.sharer.status !== 'won' && r.sharer.status !== 'lost') return say('Finish the puzzle first, then share and paste the result.', { private: true });
    if (r.kind !== 'daily' || !r.puzzle_no) return say('Only the daily puzzle counts for the server board. Practice games stay off it.', { private: true });
    const todayNo = t?.puzzle_no ?? r.puzzle_no;
    if (r.puzzle_no < todayNo - 1 || r.puzzle_no > todayNo + 1) return say(`That's puzzle #${r.puzzle_no}. The board takes today's puzzle (#${todayNo}) and yesterday's.`, { private: true });
    const s = r.sharer;
    const row = {
      user_id: userId,
      puzzle_no: r.puzzle_no,
      status: s.status,
      score: s.score,
      max_score: s.starting_points,
      rounds: s.rounds_played,
      squares: strip(r),
      share_id: id,
    };
    const saved = await saveResult(env.DB, guild, row);
    if (saved === 'taken') return say('Someone in this server already posted that result.', { private: true });
    if (saved === 'duplicate') return say(`You already have a result for #${r.puzzle_no} here. The first one counts.`, { private: true });
    const rows = await resultsBetween(env.DB, guild, r.puzzle_no - 60, r.puzzle_no);
    const st = streaks(rows, r.puzzle_no).get(userId) ?? 1;
    const day = rows.filter((x) => x.puzzle_no === r.puzzle_no);
    const outcome = row.status === 'won' ? `survived with ${row.score}/${row.max_score}` : `ran out in round ${Math.max(1, row.rounds)}`;
    return say(`<@${userId}> **Kliminate #${r.puzzle_no}** ${outcome}${st > 1 ? ` · 🔥${st}` : ''}\n${row.squares}\n${day.length} played here today. \`/kliminate board\` for the standings.`);
  }

  if (sub?.name === 'board') {
    const t = await fetchToday(utcDate(), fetcher);
    const latest = t?.puzzle_no;
    if (!latest) return say("Couldn't reach Kliminate just now. Try again in a minute.", { private: true });
    const week = opt('period') === 'week';
    const rows = await resultsBetween(env.DB, guild, latest - 7, latest + 1);
    return say(week ? weekBoard(rows, latest) : dayBoard(rows, latest));
  }

  if (sub?.name === 'setup' || sub?.name === 'stop') {
    const perms = BigInt(i.member?.permissions ?? '0');
    if (!(perms & MANAGE_GUILD) && !(perms & ADMINISTRATOR)) return say('Only people who can manage this server can change the daily post.', { private: true });
    if (sub.name === 'stop') {
      await removeChannel(env.DB, guild);
      return say('Daily Kliminate posts are off for this server. Results and boards still work.', { private: true });
    }
    const channel = String(opt('channel') ?? '');
    const hour = Math.min(23, Math.max(0, Math.trunc(Number(opt('hour') ?? 8))));
    const test = await postMessage(env.DISCORD_BOT_TOKEN, channel, `Kliminate will post the daily puzzle here every day at ${String(hour).padStart(2, '0')}:00 UTC.`, fetcher);
    if (!test.ok) return say("I can't post in that channel. Give the Kliminate bot View Channel and Send Messages there, then run setup again.", { private: true });
    await setChannel(env.DB, guild, channel, hour);
    return say(`Done. The daily puzzle goes to <#${channel}> at ${String(hour).padStart(2, '0')}:00 UTC.`, { private: true });
  }

  return say('Unknown command.', { private: true });
}

/** Setup and stop only ever answer the person who ran them. */
export const isPrivateCommand = (i: Interaction) => ['setup', 'stop'].includes(i.data?.options?.[0]?.name ?? '');

/** Hourly: post today's puzzle in every server whose hour it is and that hasn't had today's post. */
export async function postDaily(env: Env, now = new Date(), fetcher: typeof fetch = fetch): Promise<number> {
  const today = utcDate(now);
  const due = await guildsDue(env.DB, now.getUTCHours(), today);
  if (!due.length) return 0;
  const t = await fetchToday(today, fetcher);
  if (!t) return 0;
  // Extras are optional: if either lookup fails, the puzzle still goes out without it.
  const [quiz, last] = await Promise.all([fetchQuiz(today, fetcher).catch(() => null), fetchLastAnswer(today, fetcher).catch(() => null)]);
  let sent = 0;
  for (const g of due) {
    const latest = t.puzzle_no ?? 0;
    const rows = latest ? await resultsBetween(env.DB, g.guild_id, latest - 60, latest) : [];
    const res = await postMessage(env.DISCORD_BOT_TOKEN, g.channel_id, dailyPost(t, rows, streaks(rows, latest), { quiz, last }), fetcher);
    if (res.ok) {
      await markPosted(env.DB, g.guild_id, today);
      sent++;
    } else if (res.status === 403 || res.status === 404) {
      await removeChannel(env.DB, g.guild_id); // channel deleted or bot lost access: stop trying until setup is run again
    }
  }
  return sent;
}

export default {
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    if (req.method !== 'POST') return new Response('Kliminate Discord bot', { status: 200 });
    const body = await req.text();
    const ok = await verifySignature(env.DISCORD_PUBLIC_KEY, req.headers.get('x-signature-ed25519') ?? '', req.headers.get('x-signature-timestamp') ?? '', body);
    if (!ok) return new Response('bad signature', { status: 401 });
    const i = JSON.parse(body) as Interaction;
    if (i.type === InteractionType.PING) return json({ type: Reply.PONG });
    if (i.type === InteractionType.COMMAND && i.data?.name === 'kliminate' && i.application_id && i.token) {
      // Answer "thinking…" at once and finish in the background: Supabase and D1 can take longer than Discord's 3 seconds.
      const privately = isPrivateCommand(i);
      ctx.waitUntil(
        handleCommand(i, env)
          .catch(() => say('Something went wrong. Try again in a minute.', { private: true }))
          .then((a) => completeDeferred(i.application_id!, i.token!, a, privately)),
      );
      return json({ type: Reply.DEFERRED, ...(privately ? { data: { flags: EPHEMERAL } } : {}) });
    }
    return json({ type: Reply.MESSAGE, data: { content: 'Unknown command.', flags: EPHEMERAL } });
  },
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void> {
    ctx.waitUntil(postDaily(env));
  },
};
