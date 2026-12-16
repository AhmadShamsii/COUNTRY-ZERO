import { Hono, type Context } from 'hono';
import { serve } from '@hono/node-server';
import { context, createServer, getServerPort, reddit, redis, type TaskResponse } from '@devvit/web/server';
import type { TriggerResponse, UiResponse } from '@devvit/web/shared';
import { GameError, isFinished, meta, newAttempt, submit, view, type AttemptState, type Puzzle } from '../shared/game';
import type { Board, BoardRow, CommentRequest, InitResponse, MyStats } from '../shared/api';
import { attachPost, ensurePuzzle, getPuzzle, latestDate, placeName, postTitle, puzzleForPost, utcDate } from './puzzle';
import { squares, placeEmoji, outcomeLine } from '../../../src/features/game/shareCard';
import { quizFor } from './quiz';

const app = new Hono();

// ---------------------------------------------------------------- players and storage

type Player = { key: string; userId: string | null; username: string | null };

/** Logged-in players are keyed by their Reddit user id. Logged-out players can play too, keyed by a random browser id. */
function player(c: Context): Player | null {
  if (context.userId) return { key: context.userId, userId: context.userId, username: context.username ?? null };
  const anon = c.req.header('x-kliminate-anon') ?? '';
  return /^[a-z0-9-]{16,64}$/.test(anon) ? { key: `anon:${anon}`, userId: null, username: null } : null;
}

const K = {
  attempt: (date: string, key: string) => `att:${date}:${key}`,
  board: (date: string) => `lb:${date}`,
  dayStats: (date: string) => `day:${date}`,
  stats: (userId: string) => `stats:${userId}`,
  names: 'names',
  pinned: (postId: string) => `pin:${postId}`,
  commented: (date: string, userId: string) => `cmt:${date}:${userId}`,
  reports: 'reports',
  events: (date: string) => `ev:${date}`,
};

async function loadAttempt(date: string, key: string): Promise<AttemptState | null> {
  const raw = await redis.get(K.attempt(date, key));
  return raw ? (JSON.parse(raw) as AttemptState) : null;
}
const saveAttempt = (date: string, key: string, st: AttemptState) => redis.set(K.attempt(date, key), JSON.stringify(st));

/** The puzzle this post shows: the post's own, or (outside a puzzle post) the latest one. */
async function currentPuzzle(): Promise<Puzzle | null> {
  if (context.postId) {
    const p = await puzzleForPost(context.postId);
    if (p) return p;
  }
  const latest = await latestDate();
  return latest ? getPuzzle(latest) : null;
}

/** Leaderboard order: higher score first, then faster. Losses score 0 and rank by time among themselves. */
const boardScore = (score: number, ms: number) => score * 1e7 + Math.max(0, 1e7 - 1 - Math.min(Math.round(ms / 1000), 1e7 - 1));

async function myStats(userId: string | null): Promise<MyStats | null> {
  if (!userId) return null;
  const h = (await redis.hGetAll(K.stats(userId))) ?? {};
  const n = (k: string) => Number(h[k] ?? 0);
  return { played: n('played'), won: n('won'), streak: n('streak'), maxStreak: n('maxStreak'), best: n('best') };
}

/** Records a finished game once: day totals, leaderboard and (for the newest puzzle) the daily streak. */
async function recordFinish(p: Puzzle, st: AttemptState, who: Player) {
  const v = view(p, st);
  const won = v.status === 'won';
  await redis.hIncrBy(K.dayStats(p.date), 'played', 1);
  if (won) await redis.hIncrBy(K.dayStats(p.date), 'won', 1);
  await redis.hIncrBy(K.dayStats(p.date), 'points', v.score ?? 0);
  if (!who.userId) return;
  if (who.username) await redis.hSet(K.names, { [who.userId]: who.username });
  await redis.zAdd(K.board(p.date), { member: who.userId, score: boardScore(v.score ?? 0, v.completion_ms ?? 0) });
  const key = K.stats(who.userId);
  const h = (await redis.hGetAll(key)) ?? {};
  const latest = await latestDate();
  const fields: Record<string, string> = {
    played: String(Number(h.played ?? 0) + 1),
    won: String(Number(h.won ?? 0) + (won ? 1 : 0)),
    best: String(Math.max(Number(h.best ?? 0), v.score ?? 0)),
  };
  // Streak: finishing the newest puzzle on consecutive puzzle numbers (playing an old post never extends it).
  if (latest === p.date) {
    const lastNo = Number(h.streakNo ?? 0);
    const streak = lastNo === p.no - 1 ? Number(h.streak ?? 0) + 1 : lastNo === p.no ? Number(h.streak ?? 0) : 1;
    fields.streak = String(streak);
    fields.streakNo = String(p.no);
    fields.maxStreak = String(Math.max(Number(h.maxStreak ?? 0), streak));
  }
  await redis.hSet(key, fields);
}

async function board(p: Puzzle, userId: string | null): Promise<Board> {
  const [top, total, day] = await Promise.all([
    redis.zRange(K.board(p.date), 0, 9, { by: 'rank', reverse: true }),
    redis.zCard(K.board(p.date)),
    redis.hGetAll(K.dayStats(p.date)),
  ]);
  const ids = top.map((x) => x.member);
  const names = ids.length ? await redis.hMGet(K.names, ids) : [];
  const decode = (score: number) => Math.floor(score / 1e7);
  const rows: BoardRow[] = top.map((x, i) => ({ rank: i + 1, name: names[i] ?? 'player', score: decode(x.score), me: x.member === userId }));
  let me: BoardRow | null = null;
  if (userId) {
    const [rank, score] = await Promise.all([redis.zRank(K.board(p.date), userId), redis.zScore(K.board(p.date), userId)]);
    if (rank != null && score != null) me = { rank: total - rank, name: context.username ?? 'you', score: decode(score), me: true };
  }
  const played = Number(day?.played ?? 0);
  return { rows, me, players: played, won: Number(day?.won ?? 0), loggedInPlayers: total };
}

// ---------------------------------------------------------------- API used by the game screen

app.get('/api/init', async (c) => {
  const p = await currentPuzzle();
  const who = player(c);
  const st = p && who ? await loadAttempt(p.date, who.key) : null;
  const latest = await latestDate();
  const res: InitResponse = {
    puzzle: p ? meta(p) : null,
    isLatest: !!p && p.date === latest,
    attempt: p && st ? view(p, st) : null,
    loggedIn: !!context.userId,
    username: context.username ?? null,
    stats: await myStats(context.userId ?? null),
    board: p ? await board(p, context.userId ?? null) : null,
    commented: p && context.userId ? !!(await redis.get(K.commented(p.date, context.userId))) : false,
  };
  return c.json(res);
});

app.post('/api/start', async (c) => {
  const p = await currentPuzzle();
  const who = player(c);
  if (!p) return c.json({ error: { message: 'not_found' } }, 404);
  if (!who) return c.json({ error: { message: 'not_authenticated' } }, 401);
  let st = await loadAttempt(p.date, who.key);
  if (!st) {
    st = newAttempt(p);
    await saveAttempt(p.date, who.key, st);
    await redis.hIncrBy(K.dayStats(p.date), 'started', 1);
  }
  return c.json(view(p, st));
});

/** The shared game screen calls kliminate.com's RPC names; the ones a Reddit game needs are answered here. */
app.post('/api/rpc/:fn', async (c) => {
  const fn = c.req.param('fn');
  const args = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const fail = (message: string, status: 400 | 401 | 404 = 400) => c.json({ error: { message } }, status);
  if (fn === 'track_event') {
    const ev = typeof args.p_event === 'string' ? args.p_event.slice(0, 40) : 'unknown';
    await redis.hIncrBy(K.events(utcDate()), ev, 1);
    return c.json({ data: null });
  }
  const who = player(c);
  if (!who) return fail('not_authenticated', 401);
  const date = String(args.p_attempt_id ?? '');
  const p = /^\d{4}-\d{2}-\d{2}$/.test(date) ? await getPuzzle(date) : null;
  if (!p) return fail('not_found', 404);
  const st = await loadAttempt(p.date, who.key);
  if (!st) return fail('not_found', 404);
  if (fn === 'get_attempt') return c.json({ data: view(p, st) });
  if (fn === 'submit_round') {
    try {
      const r = submit(p, st, Number(args.p_round_no), args.p_selected);
      if (!r.replayed) {
        await saveAttempt(p.date, who.key, r.state);
        if (isFinished(p, r.state)) await recordFinish(p, r.state, who);
      }
      return c.json({ data: { replayed: r.replayed, outcome: r.outcome, attempt: view(p, r.state) } });
    } catch (e) {
      if (e instanceof GameError) return fail(e.message);
      throw e;
    }
  }
  if (fn === 'submit_question_report') {
    // Reports are kept for the developer (no free text is shown to anyone else).
    const ids = Array.isArray(args.p_country_ids) ? (args.p_country_ids as unknown[]).filter((x) => typeof x === 'string').slice(0, 30) : [];
    const explanation = typeof args.p_explanation === 'string' ? args.p_explanation.slice(0, 500) : '';
    const id = Date.now();
    await redis.zAdd(K.reports, { member: JSON.stringify({ id, date: p.date, round: args.p_round_no, ids, explanation, user: who.username }), score: id });
    return c.json({ data: { id, status: 'pending_review' } });
  }
  return fail('not_found', 404);
});

app.get('/api/board', async (c) => {
  const p = await currentPuzzle();
  if (!p) return c.json(null);
  return c.json(await board(p, context.userId ?? null));
});

/** "Comment my score": only when the player taps it, posted as the player (Reddit's game-score rules). */
app.post('/api/comment', async (c) => {
  const p = await currentPuzzle();
  if (!p || !p.postId || !context.userId) return c.json({ ok: false, error: 'not_authenticated' }, 401);
  const st = await loadAttempt(p.date, context.userId);
  if (!st || !isFinished(p, st)) return c.json({ ok: false, error: 'not_finished' }, 400);
  if (await redis.get(K.commented(p.date, context.userId))) return c.json({ ok: false, error: 'already_commented' }, 400);
  const body = (await c.req.json().catch(() => ({}))) as CommentRequest;
  const note = typeof body.message === 'string' ? body.message.trim().slice(0, 500) : '';
  const v = view(p, st);
  const stats = await myStats(context.userId);
  const streak = stats && stats.streak > 0 && p.date === (await latestDate()) ? ` · 🔥${stats.streak}` : '';
  const strip = squares(v.history.map((h) => h.points_lost), v.round_count, v.status === 'lost');
  const text = [`Kliminate #${p.no} ${placeEmoji(p.mode, p.continent)} ${placeName(p)}`, strip, `${outcomeLine(v)}${streak}`, ...(note ? ['', note] : [])].join('\n\n');
  const pinned = await redis.get(K.pinned(p.postId));
  const parent = note || !pinned ? p.postId : pinned;
  await reddit.submitComment({ id: parent as `t1_${string}` | `t3_${string}`, text, runAs: 'USER' });
  await redis.set(K.commented(p.date, context.userId), '1');
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- daily post

/**
 * Posts a date's puzzle once. The scheduler, the install trigger and the moderator menu can overlap, so creation and
 * posting run under a per-date Redis lock (INCRBY is atomic); a caller that loses the race waits for the winner's post.
 */
async function postPuzzle(date: string): Promise<Puzzle> {
  const done = await getPuzzle(date);
  if (done?.postId) return done;
  const lock = `pz:lock:${date}`;
  if ((await redis.incrBy(lock, 1)) !== 1) {
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const p = await getPuzzle(date);
      if (p?.postId) return p;
    }
    throw new Error(`puzzle ${date} is being posted by another request`);
  }
  await redis.expire(lock, 120);
  try {
    return await createPost(date);
  } finally {
    await redis.del(lock);
  }
}

async function createPost(date: string): Promise<Puzzle> {
  let p = await ensurePuzzle(date);
  if (p.postId) return p;
  const subredditName = context.subredditName;
  if (!subredditName) throw new Error('no subreddit in context');
  const post = await reddit.submitCustomPost({
    subredditName,
    title: postTitle(p),
    entry: 'default',
    postData: { date: p.date, no: p.no },
    textFallback: {
      text: `Kliminate #${p.no} (${placeName(p)}). Each round names a group of countries: eliminate them on the map. The last country standing is the hidden one. Open this post in the Reddit app or on reddit.com to play.`,
    },
  });
  p = await attachPost(p, post.id);
  try {
    const comment = await reddit.submitComment({
      id: post.id,
      text: `Finished today's puzzle? Reply here with your result (the game's "Comment my score" button does it for you). Please no spoilers about the hidden country: use >!spoiler tags!< if you discuss answers.`,
      runAs: 'APP',
    });
    await comment.distinguish(true);
    await redis.set(K.pinned(post.id), comment.id);
  } catch (e) {
    console.error('pinned comment failed', e);
  }
  return p;
}

app.post('/internal/scheduler/daily-post', async (c) => {
  try {
    const p = await postPuzzle(utcDate());
    console.log(`daily post: #${p.no} ${p.date} ${p.postId}`);
    return c.json<TaskResponse>({ status: 'ok' }, 200);
  } catch (e) {
    console.error('daily post failed', e);
    return c.json<TaskResponse>({ status: 'error' } as TaskResponse, 500);
  }
});

// ---------------------------------------------------------------- quiz of the day

/**
 * A plain text post with one clue and the answer behind a spoiler, once a day (5 hours after the puzzle). It skips
 * clues from the last 14 days of puzzles here, and marks its own clue as used so the next puzzles avoid it too.
 */
async function postQuiz(date: string): Promise<string | null> {
  const key = `quiz:${date}`;
  if ((await redis.incrBy(key, 1)) !== 1) return null; // already posted (or being posted) today
  await redis.expire(key, 3 * 86_400);
  try {
    const subredditName = context.subredditName;
    if (!subredditName) throw new Error('no subreddit in context');
    const exclude = new Set<string>();
    const days = Array.from({ length: 15 }, (_, i) => new Date(Date.parse(`${date}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10));
    const puzzles = await Promise.all(days.map((d) => getPuzzle(d)));
    for (const p of puzzles) for (const r of p?.rounds ?? []) exclude.add(r.questionId);
    const today = puzzles[0];
    const play = today?.postId ? `https://www.reddit.com/r/${subredditName}/comments/${today.postId.replace(/^t3_/, '')}` : undefined;
    const q = quizFor(date, exclude, play);
    if (!q) throw new Error('no quiz clue available');
    const post = await reddit.submitPost({ subredditName, title: q.title, text: q.text });
    await redis.hIncrBy('pz:usage', q.questionId, 3);
    return post.id;
  } catch (e) {
    await redis.del(key); // let the next run try again
    throw e;
  }
}

app.post('/internal/scheduler/quiz-post', async (c) => {
  try {
    const id = await postQuiz(utcDate());
    console.log(`quiz post: ${id ?? 'already posted'}`);
    return c.json<TaskResponse>({ status: 'ok' }, 200);
  } catch (e) {
    console.error('quiz post failed', e);
    return c.json<TaskResponse>({ status: 'error' } as TaskResponse, 500);
  }
});

app.post('/internal/menu/post-today', async (c) => {
  try {
    const p = await postPuzzle(utcDate());
    return c.json<UiResponse>({ navigateTo: `https://www.reddit.com/r/${context.subredditName}/comments/${p.postId!.replace(/^t3_/, '')}` }, 200);
  } catch (e) {
    console.error(e);
    return c.json<UiResponse>({ showToast: "Couldn't post today's puzzle (see the app logs)" }, 200);
  }
});

app.post('/internal/triggers/on-app-install', async (c) => {
  try {
    await postPuzzle(utcDate());
    return c.json<TriggerResponse>({ status: 'success', message: 'first puzzle posted' }, 200);
  } catch (e) {
    console.error('install post failed', e);
    return c.json<TriggerResponse>({ status: 'error', message: 'first puzzle failed' }, 400);
  }
});

serve({ fetch: app.fetch, createServer, port: getServerPort() });
