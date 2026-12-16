/**
 * Quiz of the day, posted automatically to Kliminate's own Bluesky and Mastodon accounts
 * (.github/workflows/social-post.yml). Each run:
 *   1. answers yesterday's quiz as a reply to yesterday's post (the answer card with flags, and the list in text);
 *   2. posts today's quiz: the question card image, the question, and the link to the answers page.
 * The clue comes from the same public_quiz_pages() RPC as /quiz (pages-lib/daily-quiz.ts), so it never spoils a daily
 * puzzle that is still playable. Re-runs are safe: a day that already has its question or its answer is skipped.
 *
 * Both platforms allow automated posting from your own account through their official APIs; we post and reply to
 * our own posts only, never follow, like, DM or reply to anyone else, and the bio should say the account posts
 * automatically.
 *
 * Env: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (public), and for each platform that should post:
 *   BLUESKY_HANDLE + BLUESKY_APP_PASSWORD       (bsky.app > Settings > Privacy and security > App passwords)
 *   MASTODON_INSTANCE + MASTODON_TOKEN           (instance > Preferences > Development > New application, scopes
 *                                                 read:accounts read:statuses write:statuses write:media)
 * A platform without its secrets is skipped. DRY_RUN=1 renders the cards and prints the posts without sending anything.
 * Usage: pnpm social:post [YYYY-MM-DD]
 */
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildQuizzes, type Quiz, type QuizRow } from '../pages-lib/quiz.ts';
import { answerList, dayBefore, pick, questionText } from '../pages-lib/daily-quiz.ts';
import { renderCards } from './quiz-cards.ts';

export { pick } from '../pages-lib/daily-quiz.ts';

const SITE = 'https://kliminate.com';
const TAGS = ['geography', 'trivia', 'quiz'];
type Source = 'bluesky' | 'mastodon';

const env = (k: string) => (process.env[k] ?? '').trim();
const dryRun = env('DRY_RUN') === '1';

export async function fetchQuizzes(): Promise<Quiz[]> {
  const base = (env('VITE_SUPABASE_URL') || 'https://rpfjxndnedltqajxoweu.supabase.co').replace(/\/$/, '');
  const key = env('VITE_SUPABASE_ANON_KEY') || 'sb_publishable_ereKyjpZN8ExFEASe34Orw_pcGg-pyL';
  const r = await fetch(`${base}/rest/v1/rpc/public_quiz_pages`, { headers: { apikey: key } });
  if (!r.ok) throw new Error(`public_quiz_pages: HTTP ${r.status}`);
  return buildQuizzes((await r.json()) as QuizRow[]);
}

const link = (q: Quiz, source: Source, campaign: string) => `${SITE}/quiz/${q.slug}?utm_source=${source}&utm_medium=social&utm_campaign=${campaign}`;
const short = (s: string) => (s.length > 42 ? `${s.slice(0, 41)}…` : s);
const graphemes = (s: string) => [...new Intl.Segmenter().segment(s)].length;
/** Bluesky shows the link text as written (the facet carries the full URL), so it gets a short, readable one. */
const shownLink = (q: Quiz, source: Source, url: string) => (source === 'bluesky' ? short(`kliminate.com/quiz/${q.slug}`) : url);

/** Today's question post. */
export function compose(q: Quiz, source: Source) {
  const url = link(q, source, 'daily-teaser');
  const shown = shownLink(q, source, url);
  const question = questionText(q);
  const tags = TAGS.map((t) => `#${t}`).join(' ');
  const text = `${question}\n\nReply with your guess. Answer tomorrow, or now with the map: ${shown}\n\n${tags}`;
  const alt = `Kliminate daily geography quiz: ${question.replace(/ 🌍$/, '')} The number ${q.n.length} is shown large.`;
  return { text, url, shown, question, tags, alt };
}

/** Yesterday's answer, as a reply. Fits Bluesky's 300 characters: drops the fun fact, then the names, if it must. */
export function composeAnswer(q: Quiz, source: Source) {
  const url = link(q, source, 'daily-answer');
  const shown = shownLink(q, source, url);
  const names = answerList(q.n);
  const fact = q.x ? `\n\n💡 ${q.x}` : '';
  const end = `\n\nSee them on the map: ${shown}`;
  const options = [`Answer: ${names}.${fact}${end}`, `Answer: ${names}.${end}`, `The answer is in the picture: all ${q.n.length}.${end}`];
  const text = options.find((t) => graphemes(t) <= 300) ?? options[options.length - 1];
  const alt = `Answer: ${names}, each with its flag.`;
  return { text, url, shown, alt };
}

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

/** The quiz slug a post of ours links to, from a URL or a post's text/HTML. */
export const slugIn = (s: string) => /kliminate\.com\/quiz\/([a-z0-9-]+)/.exec(s)?.[1] ?? null;

interface Plan {
  date: string;
  today: Quiz;
  all: Quiz[];
  cards: { question: string };
  answerCard: (q: Quiz) => Promise<string>;
}

// ---------------------------------------------------------------- Bluesky

interface FeedPost {
  uri: string;
  cid: string;
  record: { text?: string; createdAt?: string; reply?: { parent?: { uri: string } }; facets?: { features?: { uri?: string }[] }[] };
}

async function postBluesky(plan: Plan) {
  const handle = env('BLUESKY_HANDLE').replace(/^@/, '');
  const password = env('BLUESKY_APP_PASSWORD');
  const p = compose(plan.today, 'bluesky');
  if (graphemes(p.text) > 300) throw new Error('Bluesky post over 300 characters');
  if (dryRun || !handle || !password) {
    const a = composeAnswer(pick(plan.all, dayBefore(plan.date)), 'bluesky');
    return console.log(`[bluesky ${!handle || !password ? 'skipped: no secrets' : 'dry run'}]\n${p.text}\n\n[bluesky reply to yesterday]\n${a.text}\n`);
  }
  const xrpc = 'https://bsky.social/xrpc';
  const s = await fetch(`${xrpc}/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: handle, password }),
  });
  if (!s.ok) throw new Error(`Bluesky login: HTTP ${s.status} ${await s.text()}`);
  const { accessJwt, did } = (await s.json()) as { accessJwt: string; did: string };
  const auth = { authorization: `Bearer ${accessJwt}` };

  const upload = async (path: string) => {
    const r = await fetch(`${xrpc}/com.atproto.repo.uploadBlob`, { method: 'POST', headers: { ...auth, 'content-type': 'image/jpeg' }, body: readFileSync(path) });
    if (!r.ok) throw new Error(`Bluesky upload: HTTP ${r.status} ${await r.text()}`);
    return ((await r.json()) as { blob: unknown }).blob;
  };
  const create = async (record: Record<string, unknown>) => {
    const r = await fetch(`${xrpc}/com.atproto.repo.createRecord`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ repo: did, collection: 'app.bsky.feed.post', record: { $type: 'app.bsky.feed.post', langs: ['en'], createdAt: new Date().toISOString(), ...record } }),
    });
    if (!r.ok) throw new Error(`Bluesky post: HTTP ${r.status} ${await r.text()}`);
    return ((await r.json()) as { uri: string }).uri;
  };
  const image = async (path: string, alt: string) => ({ $type: 'app.bsky.embed.images', images: [{ image: await upload(path), alt, aspectRatio: { width: 1080, height: 1350 } }] });

  const f = await fetch(`${xrpc}/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(did)}&filter=posts_with_replies&limit=40`, { headers: auth });
  if (!f.ok) throw new Error(`Bluesky feed: HTTP ${f.status}`);
  const mine = ((await f.json()) as { feed: { post: FeedPost & { author: { did: string } } }[] }).feed.map((x) => x.post).filter((x) => x.author.did === did);
  const quizSlug = (x: FeedPost) => slugIn(x.record.facets?.flatMap((fc) => fc.features ?? []).find((ft) => ft.uri?.includes('/quiz/'))?.uri ?? '') ?? slugIn(x.record.text ?? '');
  const questions = mine.filter((x) => !x.record.reply && quizSlug(x));

  // 1. Yesterday's answer: the newest question posted before today that has no reply of ours yet.
  const prev = questions.find((x) => (x.record.createdAt ?? '').slice(0, 10) < plan.date);
  if (prev && !mine.some((x) => x.record.reply?.parent?.uri === prev.uri)) {
    const q = plan.all.find((x) => x.slug === quizSlug(prev));
    if (q) {
      const a = composeAnswer(q, 'bluesky');
      const ref = { uri: prev.uri, cid: prev.cid };
      const uri = await create({ text: a.text, facets: facets(a.text, a.shown, a.url), reply: { root: ref, parent: ref }, embed: await image(await plan.answerCard(q), a.alt) });
      console.log(`[bluesky] answered ${q.slug}: ${uri}`);
    } else console.log(`[bluesky] yesterday's quiz (${quizSlug(prev)}) is no longer public; no answer posted`);
  }

  // 2. Today's question, once.
  if (questions.some((x) => (x.record.createdAt ?? '').slice(0, 10) === plan.date)) return console.log('[bluesky] today is already posted');
  const uri = await create({ text: p.text, facets: facets(p.text, p.shown, p.url), embed: await image(plan.cards.question, p.alt) });
  console.log(`[bluesky] posted: ${uri}`);
}

// ---------------------------------------------------------------- Mastodon

interface Status {
  id: string;
  url: string;
  content: string;
  created_at: string;
  in_reply_to_id: string | null;
}

async function postMastodon(plan: Plan) {
  const instance = env('MASTODON_INSTANCE').replace(/\/$/, '');
  const token = env('MASTODON_TOKEN');
  const p = compose(plan.today, 'mastodon');
  if (dryRun || !instance || !token) return console.log(`[mastodon ${!instance || !token ? 'skipped: no secrets' : 'dry run'}]\n${p.text}\n`);
  const base = instance.startsWith('http') ? instance : `https://${instance}`;
  const auth = { authorization: `Bearer ${token}` };
  const get = async <T>(path: string) => {
    const r = await fetch(`${base}${path}`, { headers: auth });
    if (!r.ok) throw new Error(`Mastodon ${path}: HTTP ${r.status}`);
    return (await r.json()) as T;
  };
  const media = async (path: string, alt: string) => {
    const form = new FormData();
    form.append('file', new Blob([readFileSync(path)], { type: 'image/jpeg' }), 'quiz.jpg');
    form.append('description', alt);
    const r = await fetch(`${base}/api/v2/media`, { method: 'POST', headers: auth, body: form });
    if (!r.ok) throw new Error(`Mastodon upload: HTTP ${r.status} ${await r.text()}`);
    return ((await r.json()) as { id: string }).id;
  };
  const status = async (body: Record<string, unknown>, key: string) => {
    const r = await fetch(`${base}/api/v1/statuses`, {
      method: 'POST',
      // Same key for the same day: a quick re-run of the workflow can never post twice.
      headers: { ...auth, 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify({ visibility: 'public', language: 'en', ...body }),
    });
    if (!r.ok) throw new Error(`Mastodon post: HTTP ${r.status} ${await r.text()}`);
    return ((await r.json()) as { url: string }).url;
  };

  const me = await get<{ id: string }>('/api/v1/accounts/verify_credentials');
  const mine = await get<Status[]>(`/api/v1/accounts/${me.id}/statuses?limit=40`);
  const questions = mine.filter((x) => !x.in_reply_to_id && slugIn(x.content));

  const prev = questions.find((x) => x.created_at.slice(0, 10) < plan.date);
  if (prev && !mine.some((x) => x.in_reply_to_id === prev.id)) {
    const q = plan.all.find((x) => x.slug === slugIn(prev.content));
    if (q) {
      const a = composeAnswer(q, 'mastodon');
      const url = await status({ status: a.text, in_reply_to_id: prev.id, media_ids: [await media(await plan.answerCard(q), a.alt)] }, `kliminate-answer-${plan.date}`);
      console.log(`[mastodon] answered ${q.slug}: ${url}`);
    }
  }

  if (questions.some((x) => x.created_at.slice(0, 10) === plan.date)) return console.log('[mastodon] today is already posted');
  const url = await status({ status: p.text, media_ids: [await media(plan.cards.question, p.alt)] }, `kliminate-${plan.date}`);
  console.log(`[mastodon] posted: ${url}`);
}

async function main() {
  const date = process.argv[2] ?? new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`bad date ${date}`);
  const all = await fetchQuizzes();
  const today = pick(all, date);
  const dir = join(env('CARDS_DIR') || tmpdir(), `kliminate-cards-${date}`);
  const cards = await renderCards(today, join(dir, today.slug));
  // Answer cards are rendered only when a reply is due, and once per quiz for both platforms.
  const answers = new Map<string, Promise<string>>();
  const answerCard = (q: Quiz) => {
    if (!answers.has(q.slug)) answers.set(q.slug, renderCards(q, join(dir, q.slug)).then((c) => c.answer));
    return answers.get(q.slug)!;
  };
  if (dryRun) await answerCard(pick(all, dayBefore(date)));
  console.log(`${date}: ${today.slug} (${today.n.length} countries), cards in ${dir}\n`);
  const plan: Plan = { date, today, all, cards, answerCard };
  const results = await Promise.allSettled([postBluesky(plan), postMastodon(plan)]);
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  for (const f of failed) console.error(String(f.reason));
  if (failed.length) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
