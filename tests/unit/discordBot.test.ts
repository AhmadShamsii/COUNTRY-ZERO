// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { shareIdFrom, strip, placeName, type SharedResult } from '../../discord-bot/src/kliminate';
import { compare, dayBoard, streaks, weekBoard, dailyPost, type ResultRow } from '../../discord-bot/src/logic';
import { verifySignature, completeDeferred } from '../../discord-bot/src/discord';
import { handleCommand, postDaily, type Env } from '../../discord-bot/src/index';
import { saveResult } from '../../discord-bot/src/db';
import type { D1 } from '../../discord-bot/src/db';

const req = createRequire(import.meta.url);
let sqlite: { DatabaseSync: new (p: string) => any } | null = null;
try {
  sqlite = req('node:sqlite');
} catch {
  sqlite = null; // Node without built-in SQLite: the database tests are skipped
}

/** A D1-shaped wrapper over Node's built-in SQLite, loaded with the bot's real schema. */
function fakeD1(): D1 {
  const db = new sqlite!.DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../discord-bot/schema.sql', import.meta.url), 'utf8'));
  const stmt = (sql: string, values: unknown[]) => ({
    run: async () => db.prepare(sql).run(...values),
    all: async () => ({ results: db.prepare(sql).all(...values) }),
    first: async () => db.prepare(sql).get(...values) ?? null,
  });
  return { prepare: (sql: string) => ({ ...stmt(sql, []), bind: (...v: unknown[]) => stmt(sql, v) }) } as unknown as D1;
}

const row = (user: string, no: number, status: string, score: number, rounds = 7): ResultRow => ({ user_id: user, puzzle_no: no, status, score, max_score: 25, rounds, squares: '🟩' });

describe('parsing pasted results', () => {
  it('finds the share id in the Share button text', () => {
    expect(shareIdFrom('Kliminate #21 🌍 Africa\n🟩🟩🟨\n🛡️ Hidden country survived · 21/25\nhttps://kliminate.com/c/abc2345?ref=share')).toBe('abc2345');
    expect(shareIdFrom('https://kliminate.com/c/0f8fad5b-d9cb-469f-a165-70867728950e')).toBe('0f8fad5b-d9cb-469f-a165-70867728950e');
    expect(shareIdFrom('I got 21/25 today')).toBeNull();
    expect(shareIdFrom('kliminate.com/c/abc23456')).toBeNull();
  });
  it('builds the same squares as the game', () => {
    const r = { round_count: 5, sharer: { status: 'lost', strip: [0, 2, 5] } } as unknown as SharedResult;
    expect(strip(r)).toBe('🟩🟨🟥⬛⬛');
  });
  it('names the place', () => {
    expect(placeName({ mode: 'continent', continent: 'americas_oceania' })).toBe('Americas & Oceania');
    expect(placeName({ mode: 'continent', continent: 'asia', mystery: true })).toBe('Mystery continent');
    expect(placeName({ mode: 'world', continent: null })).toBe('World');
  });
});

describe('boards and streaks', () => {
  it('ranks survivors first, then rounds, then score', () => {
    const list = [row('a', 5, 'lost', 0, 6), row('b', 5, 'won', 12), row('c', 5, 'won', 20), row('d', 5, 'lost', 0, 2)].sort(compare);
    expect(list.map((r) => r.user_id)).toEqual(['c', 'b', 'a', 'd']);
  });
  it('counts a streak that ends today or yesterday', () => {
    const s = streaks([row('a', 3, 'won', 1), row('a', 4, 'won', 1), row('a', 5, 'won', 1), row('b', 2, 'won', 1), row('b', 4, 'won', 1)], 5);
    expect(s.get('a')).toBe(3);
    expect(s.get('b')).toBe(1);
  });
  it('writes day and week boards without pinging names', () => {
    const rows = [row('a', 5, 'won', 20), row('b', 5, 'lost', 0, 3), row('a', 4, 'won', 10)];
    expect(dayBoard(rows, 5)).toContain('🥇 <@a> 🟩 20/25');
    expect(dayBoard(rows, 6)).toContain('Nobody here');
    expect(weekBoard(rows, 5)).toContain('🥇 <@a> 30 pts · 2/2 survived');
  });
  it('daily post has the link and yesterday’s winner', () => {
    const text = dailyPost({ date: '2026-12-11', puzzle_no: 6, due: { mode: 'continent', continent: 'europe' } }, [row('a', 5, 'won', 20)], new Map([['a', 4]]));
    expect(text).toContain('Kliminate #6 · Europe');
    expect(text).toContain('utm_source=discord');
    expect(text).toContain('🥇 <@a> 20/25');
    expect(text).toContain('🔥4');
    expect(text).not.toContain('Quiz of the day');
  });
  it('daily post hides the quiz answer and the last hidden country behind spoilers', () => {
    const text = dailyPost({ date: '2026-12-11', puzzle_no: 6, due: { mode: 'world', continent: null } }, [], new Map(), {
      quiz: { question: 'Can you name all 3 countries in the Benelux? 🌍', names: ['Belgium', 'Luxembourg', 'Netherlands'], slug: 'benelux' },
      last: { date: '2026-12-10', puzzle_no: 5, hidden: { name: 'Belarus' } },
    });
    expect(text).toContain('**Quiz of the day:** Can you name all 3 countries in the Benelux?');
    expect(text).toContain('||Belgium, Luxembourg and Netherlands||');
    expect(text).toContain("Kliminate #5's hidden country was ||Belarus||");
    expect(text).toContain('<https://kliminate.com/answers/2026-12-10?utm_source=discord&utm_medium=bot>');
    expect(text.length).toBeLessThan(2000);
  });
});

describe('signature check', () => {
  it('accepts Discord-signed bodies and rejects changed ones', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const pub = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
    const sig = Buffer.from(await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode('123{"type":1}'))).toString('hex');
    expect(await verifySignature(pub, sig, '123', '{"type":1}')).toBe(true);
    expect(await verifySignature(pub, sig, '123', '{"type":2}')).toBe(false);
    expect(await verifySignature(pub, 'zz', '123', '{"type":1}')).toBe(false);
  });
});

describe('deferred replies', () => {
  it('edits the placeholder for public answers and sends private ones privately', async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const f = (async (url: string, init: { method: string; body?: string }) => {
      calls.push({ url: String(url), method: init.method, body: init.body });
      return new Response('{}');
    }) as unknown as typeof fetch;
    await completeDeferred('app', 'tok', { content: 'hi' }, false, f);
    expect(calls.map((c) => c.method)).toEqual(['PATCH']);
    calls.length = 0;
    await completeDeferred('app', 'tok', { content: 'oops', private: true }, false, f);
    expect(calls.map((c) => c.method)).toEqual(['DELETE', 'POST']);
    expect(JSON.parse(calls[1].body!).flags).toBe(64);
    calls.length = 0;
    await completeDeferred('app', 'tok', { content: 'done', private: true }, true, f);
    expect(calls.map((c) => c.method)).toEqual(['PATCH']);
  });
});

describe.skipIf(!sqlite)('commands and daily post', () => {
  it('treats a same-moment duplicate share as taken, not an error', async () => {
    const db = fakeD1();
    const r = { ...row('u1', 6, 'won', 20), share_id: 'zzz0001' };
    // Simulate the race: the other person's row lands between the checks and the insert.
    await db.prepare("insert into results values ('g1','u2',6,'won',18,25,7,'x','zzz0001','t')").run();
    const realFirst = db.prepare;
    let calls = 0;
    const racy = { prepare: (sql: string) => (sql.startsWith('select') && calls++ < 2 ? { bind: () => ({ first: async () => null }) } : realFirst(sql)) } as unknown as D1;
    expect(await saveResult(racy, 'g1', r)).toBe('taken');
  });

  const shared = (id: string, no: number, score: number) => ({
    share_id: id, kind: 'daily', mode: 'continent', continent: 'europe', puzzle_no: no, round_count: 7,
    sharer: { name: null, status: 'won', score, starting_points: 25, rounds_played: 7, strip: [0, 0, 1, 0, 0, 0, 0] },
  });
  const posts: { url: string; body: string }[] = [];
  const fakeFetch = (async (url: string, init?: { body?: string }) => {
    const u = String(url);
    const body = init?.body ?? '';
    if (u.endsWith('/rpc/public_quiz_pages')) return Response.json([{ id: 'q1', s: 'Eliminate all 3 countries in the Benelux.', c: 'Alliances', n: ['Belgium', 'Luxembourg', 'Netherlands'], f: ['be', 'lu', 'nl'], x: '', d: '' }]);
    if (u.endsWith('/rpc/public_answer')) return Response.json(JSON.parse(body).p_date === '2026-12-09' ? { date: '2026-12-09', puzzle_no: 4, hidden: { name: 'Chile' } } : null);
    if (u.endsWith('/rpc/public_today')) return Response.json({ date: '2026-12-11', puzzle_no: 6, due: { mode: 'continent', continent: 'europe' } });
    if (u.endsWith('/rpc/get_share_public')) {
      const id = JSON.parse(body).p_id as string;
      return Response.json(id === 'old0001' ? shared(id, 2, 10) : shared(id, 6, id === 'aaa0001' ? 22 : 18));
    }
    if (u.includes('/channels/')) {
      posts.push({ url: u, body });
      return new Response('{}', { status: u.includes('/channels/gone/') ? 404 : 200 });
    }
    return new Response('nope', { status: 500 });
  }) as unknown as typeof fetch;
  const cmd = (user: string, sub: string, options: { name: string; value: string | number }[] = [], permissions = '0') => ({
    type: 2, guild_id: 'g1', member: { user: { id: user }, permissions }, data: { name: 'kliminate', options: [{ name: sub, options }] },
  });
  const body = async (a: Promise<{ content: string; private?: boolean }> | { content: string; private?: boolean }) => {
    const r = await a;
    return { data: { content: r.content, flags: r.private ? 64 : undefined } };
  };

  it('takes a pasted result once and shows it on the board', async () => {
    const env = { DB: fakeD1(), DISCORD_BOT_TOKEN: 't', DISCORD_PUBLIC_KEY: '' } as Env;
    const ok = await body(handleCommand(cmd('u1', 'score', [{ name: 'result', value: 'Kliminate #6\nhttps://kliminate.com/c/aaa0001?ref=share' }]), env, fakeFetch));
    expect(ok.data.content).toContain('survived with 22/25');
    expect(ok.data.flags).toBeUndefined();
    const again = await body(handleCommand(cmd('u1', 'score', [{ name: 'result', value: 'kliminate.com/c/aaa0001' }]), env, fakeFetch));
    expect(again.data.content).toContain('already have');
    const stolen = await body(handleCommand(cmd('u2', 'score', [{ name: 'result', value: 'kliminate.com/c/aaa0001' }]), env, fakeFetch));
    expect(stolen.data.content).toContain('already posted');
    const old = await body(handleCommand(cmd('u2', 'score', [{ name: 'result', value: 'kliminate.com/c/old0001' }]), env, fakeFetch));
    expect(old.data.content).toContain('puzzle #2');
    await handleCommand(cmd('u2', 'score', [{ name: 'result', value: 'kliminate.com/c/bbb0002' }]), env, fakeFetch);
    const board = await body(handleCommand(cmd('u3', 'board'), env, fakeFetch));
    expect(board.data.content).toMatch(/🥇 <@u1>.*22\/25\n🥈 <@u2>.*18\/25/);
  });

  it('lets only server managers set up the daily post, then posts once per day', async () => {
    const env = { DB: fakeD1(), DISCORD_BOT_TOKEN: 't', DISCORD_PUBLIC_KEY: '' } as Env;
    const denied = await body(handleCommand(cmd('u1', 'setup', [{ name: 'channel', value: 'c1' }, { name: 'hour', value: 9 }]), env, fakeFetch));
    expect(denied.data.content).toContain('Only people who can manage');
    const done = await body(handleCommand(cmd('u1', 'setup', [{ name: 'channel', value: 'c1' }, { name: 'hour', value: 9 }], String(1 << 5)), env, fakeFetch));
    expect(done.data.content).toContain('<#c1> at 09:00 UTC');
    posts.length = 0;
    expect(await postDaily(env, new Date('2026-12-11T08:05:00Z'), fakeFetch)).toBe(0);
    expect(await postDaily(env, new Date('2026-12-11T09:05:00Z'), fakeFetch)).toBe(1);
    expect(await postDaily(env, new Date('2026-12-11T09:35:00Z'), fakeFetch)).toBe(0);
    expect(posts[0].body).toContain('Kliminate #6');
    expect(posts[0].body).toContain('||Belgium, Luxembourg and Netherlands||');
    expect(posts[0].body).toContain("Kliminate #4's hidden country was ||Chile||");
    expect(JSON.parse(posts[0].body).allowed_mentions).toEqual({ parse: [] });
  });

  it('drops a server whose channel is gone', async () => {
    const env = { DB: fakeD1(), DISCORD_BOT_TOKEN: 't', DISCORD_PUBLIC_KEY: '' } as Env;
    await handleCommand(cmd('u1', 'setup', [{ name: 'channel', value: 'c2' }], String(1 << 3)), env, fakeFetch);
    await env.DB.prepare("update guilds set channel_id = 'gone'").run();
    expect(await postDaily(env, new Date('2026-12-11T08:05:00Z'), fakeFetch)).toBe(0);
    expect(await env.DB.prepare('select count(*) as n from guilds').first<{ n: number }>()).toEqual({ n: 0 });
  });
});
