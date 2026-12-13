/**
 * Local preview without Reddit: serves dist/client and answers the app's /api routes from memory, using the same
 * game rules. For screenshots and quick checks only (npx tsx tests/local-server.ts, then open http://127.0.0.1:5199/game.html).
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { generateChallengeVaried, generateChallenge } from '../../src/lib/engine/generator';
import { STARTING_POINTS } from '../../src/lib/engine/scoring';
import countries from '../../src/data/countries.json' with { type: 'json' };
import pool from '../src/server/data/pool.json' with { type: 'json' };
import { meta, newAttempt, submit, view, type AttemptState, type Puzzle } from '../src/shared/game';
import { dueOn } from '../src/server/dueOn';

const date = process.argv[2] ?? new Date().toISOString().slice(0, 10);
const due = dueOn(date, null);
const BY = new Map((pool as any[]).map((q) => [q.versionId, q]));
const input = { registry: countries as any, questions: pool as any, mode: due.mode, continent: due.continent, seed: `local-${date}`, usage: {}, recentHidden: [] };
const r = due.mode === 'world' ? generateChallenge(input) : generateChallengeVaried(input);
if (!r.ok) throw new Error('no puzzle');
const p: Puzzle = {
  date, no: 1, mode: due.mode, continent: due.continent, mystery: due.mystery, startingPoints: STARTING_POINTS[due.mode], hidden: r.snapshot.hiddenCountryId, initial: r.snapshot.initialCountryIds, postId: 't3_local',
  rounds: r.snapshot.rounds.map((x) => { const q = BY.get(x.versionId); return { versionId: x.versionId, questionId: q.questionId, statement: q.statement, category: q.category, difficulty: q.difficulty, explanation: q.explanation, sourceName: q.sourceName, sourceUrl: q.sourceUrl, referencePeriod: q.referencePeriod, activeBefore: x.activeBefore, eliminated: x.eliminated }; }),
};
console.log(`puzzle ${date}: ${p.mode} ${p.continent} hidden ${p.hidden}, ${p.rounds.length} rounds`);
let st: AttemptState | null = null;
const root = resolve(import.meta.dirname, '../dist/client');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.pmtiles': 'application/octet-stream', '.json': 'application/json' };

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const body = await new Promise<string>((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => ok(b)); });
  const json = (v: unknown, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
  if (url.pathname === '/api/init') return json({ puzzle: meta(p), isLatest: true, attempt: st ? view(p, st) : null, loggedIn: true, username: 'blackswordninja', stats: { played: 3, won: 2, streak: 2, maxStreak: 2, best: 18 }, board: { rows: [{ rank: 1, name: 'blackswordninja', score: st ? (view(p, st).score ?? 0) : 0, me: true }], me: null, players: 1, won: 1, loggedInPlayers: 1 }, commented: false });
  if (url.pathname === '/api/start') { st ??= newAttempt(p); return json(view(p, st)); }
  if (url.pathname.startsWith('/api/rpc/')) {
    const fn = url.pathname.slice(9); const a = JSON.parse(body || '{}');
    if (fn === 'get_attempt' && st) return json({ data: view(p, st) });
    if (fn === 'submit_round' && st) { try { const x = submit(p, st, a.p_round_no, a.p_selected); st = x.state; return json({ data: { replayed: x.replayed, outcome: x.outcome, attempt: view(p, st) } }); } catch (e) { return json({ error: { message: (e as Error).message } }, 400); } }
    return json({ data: null });
  }
  if (url.pathname === '/api/comment') return json({ ok: true });
  if (url.pathname === '/answers') return json(p.rounds.map((x) => x.eliminated));
  const f = join(root, url.pathname === '/' ? 'game.html' : url.pathname);
  if (!f.startsWith(root) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' });
  res.end(readFileSync(f));
}).listen(5199, '127.0.0.1');
