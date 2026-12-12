/**
 * Daily geography teaser, posted automatically to Kliminate's own Bluesky and Mastodon accounts
 * (.github/workflows/social-post.yml). One post a day, picked from the published quiz clues (the same
 * public_quiz_pages() RPC as /quiz, so it never spoils a daily puzzle that is still playable).
 *
 * Both platforms allow automated posting from your own account through their official APIs; we post once a
 * day, never reply, follow, like or DM, and the bio should say the account posts automatically.
 *
 * Env: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (public), and for each platform that should post:
 *   BLUESKY_HANDLE + BLUESKY_APP_PASSWORD       (bsky.app > Settings > Privacy and security > App passwords)
 *   MASTODON_INSTANCE + MASTODON_TOKEN           (instance > Preferences > Development > New application, scope write:statuses)
 * A platform without its secrets is skipped. DRY_RUN=1 prints the posts without sending anything.
 * Usage: pnpm social:post [YYYY-MM-DD]
 */
import { buildQuizzes, clueBody, type Quiz, type QuizRow } from '../pages-lib/quiz.ts';

const SITE = 'https://kliminate.com';
const TAGS = ['geography', 'trivia', 'quiz'];

const env = (k: string) => (process.env[k] ?? '').trim();
const dryRun = env('DRY_RUN') === '1';
const date = process.argv[2] ?? new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`bad date ${date}`);

async function quizzes(): Promise<Quiz[]> {
  const base = (env('VITE_SUPABASE_URL') || 'https://rpfjxndnedltqajxoweu.supabase.co').replace(/\/$/, '');
  const key = env('VITE_SUPABASE_ANON_KEY');
  if (!key) throw new Error('VITE_SUPABASE_ANON_KEY is required');
  const r = await fetch(`${base}/rest/v1/rpc/public_quiz_pages`, { headers: { apikey: key } });
  if (!r.ok) throw new Error(`public_quiz_pages: HTTP ${r.status}`);
  return buildQuizzes((await r.json()) as QuizRow[]);
}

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
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

export function compose(q: Quiz, source: 'bluesky' | 'mastodon') {
  const url = `${SITE}/quiz/${q.slug}?utm_source=${source}&utm_medium=social&utm_campaign=daily-teaser`;
  const body = clueBody(q.s); // "all 5 countries with a Caspian Sea coastline"
  const question = `Can you name ${body}? 🌍`;
  const tags = TAGS.map((t) => `#${t}`).join(' ');
  // Bluesky shows the link text as written (the facet carries the full URL), so it gets a short, readable one.
  const shown = source === 'bluesky' ? short(`kliminate.com/quiz/${q.slug}`) : url;
  const text = `${question}\n\nAnswers and map: ${shown}\n\n${tags}`;
  return { text, url, shown, question, tags };
}

const short = (s: string) => (s.length > 42 ? `${s.slice(0, 41)}…` : s);

/** Bluesky needs explicit facets (byte ranges) for links and hashtags to be clickable. */
function facets(text: string, shown: string, url: string) {
  const enc = new TextEncoder();
  const byteAt = (i: number) => enc.encode(text.slice(0, i)).length;
  const out: unknown[] = [];
  const u = text.indexOf(shown);
  if (u >= 0) out.push({ index: { byteStart: byteAt(u), byteEnd: byteAt(u + shown.length) }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: url }] });
  for (const m of text.matchAll(/#([a-z]+)/g)) {
    out.push({ index: { byteStart: byteAt(m.index!), byteEnd: byteAt(m.index! + m[0].length) }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: m[1] }] });
  }
  return out;
}

async function postBluesky(q: Quiz) {
  const handle = env('BLUESKY_HANDLE').replace(/^@/, '');
  const password = env('BLUESKY_APP_PASSWORD');
  const p = compose(q, 'bluesky');
  if ([...new Intl.Segmenter().segment(p.text)].length > 300) throw new Error('Bluesky post over 300 characters');
  if (dryRun || !handle || !password) return console.log(`[bluesky ${!handle || !password ? 'skipped: no secrets' : 'dry run'}]\n${p.text}\n`);
  const s = await fetch('https://bsky.social/xrpc/com.atproto.server.createSession', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: handle, password }),
  });
  if (!s.ok) throw new Error(`Bluesky login: HTTP ${s.status} ${await s.text()}`);
  const { accessJwt, did } = (await s.json()) as { accessJwt: string; did: string };
  const record = {
    $type: 'app.bsky.feed.post',
    text: p.text,
    facets: facets(p.text, p.shown, p.url),
    langs: ['en'],
    createdAt: new Date().toISOString(),
    embed: { $type: 'app.bsky.embed.external', external: { uri: p.url, title: q.heading, description: 'The answer, on a map. Then play the daily Kliminate puzzle, free.' } },
  };
  const r = await fetch('https://bsky.social/xrpc/com.atproto.repo.createRecord', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${accessJwt}` },
    body: JSON.stringify({ repo: did, collection: 'app.bsky.feed.post', record }),
  });
  if (!r.ok) throw new Error(`Bluesky post: HTTP ${r.status} ${await r.text()}`);
  console.log(`[bluesky] posted: ${((await r.json()) as { uri: string }).uri}`);
}

async function postMastodon(q: Quiz) {
  const instance = env('MASTODON_INSTANCE').replace(/\/$/, '');
  const token = env('MASTODON_TOKEN');
  const p = compose(q, 'mastodon');
  if (dryRun || !instance || !token) return console.log(`[mastodon ${!instance || !token ? 'skipped: no secrets' : 'dry run'}]\n${p.text}\n`);
  const r = await fetch(`${instance.startsWith('http') ? instance : `https://${instance}`}/api/v1/statuses`, {
    method: 'POST',
    // Same key for the same day: a re-run of the workflow can never post twice.
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'idempotency-key': `kliminate-${date}` },
    body: JSON.stringify({ status: p.text, visibility: 'public', language: 'en' }),
  });
  if (!r.ok) throw new Error(`Mastodon post: HTTP ${r.status} ${await r.text()}`);
  console.log(`[mastodon] posted: ${((await r.json()) as { url: string }).url}`);
}

async function main() {
  const q = pick(await quizzes(), date);
  console.log(`${date}: ${q.slug} (${q.n.length} countries)\n`);
  const results = await Promise.allSettled([postBluesky(q), postMastodon(q)]);
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  for (const f of failed) console.error(String(f.reason));
  if (failed.length) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
