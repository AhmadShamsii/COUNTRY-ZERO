/**
 * Comment radar: once a day, list NEW public posts about geography games that Ahmad may want to answer by hand.
 * It only reads. It never posts, comments, likes, follows or DMs anywhere: every reply is written by a person.
 *
 * Sources (each is skipped, with a note, when its key is missing or the site refuses the request):
 *   YouTube   Data API v3 search, videos published in the last WINDOW_HOURS      env YOUTUBE_API_KEY (free, Google Cloud)
 *   Reddit    public search JSON, posts from the last day                         no key; Reddit often blocks CI servers,
 *                                                                                 so F5Bot (f5bot.com) email alerts are the backup
 *   Bluesky   app.bsky.feed.searchPosts                                           env BLUESKY_HANDLE + BLUESKY_APP_PASSWORD
 *   Hacker News  Algolia search API                                               no key
 * Instagram and TikTok have no public search API for this, so they are not covered.
 *
 * Output: a Markdown digest on stdout (the workflow puts it in the job summary) and, when DISCORD_RADAR_WEBHOOK is set,
 * the same digest posted to that Discord channel (use a private channel only Ahmad can see).
 * Usage: pnpm comment:radar   (DRY_RUN=1 prints without posting to Discord)
 */

const env = (k: string) => (process.env[k] ?? '').trim();
const WINDOW_HOURS = Number(env('WINDOW_HOURS') || 26);
const since = new Date(Date.now() - WINDOW_HOURS * 3_600_000);
const UA = 'kliminate-comment-radar/1.0 (read-only daily digest)';

/** Searches. Kept short: each YouTube search costs 100 of the free 10,000 daily quota units. */
const QUERIES = [
  'geography game',
  'daily geography game',
  'geography quiz game',
  'krillion',
  'worldle',
  'globle',
  'games like wordle geography',
  'country guessing game',
];

/** Posts that ask for game suggestions are the ones where mentioning Kliminate is welcome, not spam. */
const ASKING = /\b(games? like|similar to|alternatives?|recommend|suggestions?|looking for|any good|what (geo|geography )?games?|favou?rite (daily|geo))/i;
/** Drop obvious noise. */
const NOISE = /\b(nft|crypto|casino|bet(ting)?|onlyfans|giveaway|type beat|prod\.?|gta ?\d?)\b/i;
/** "globle" is also a username and a hashtag on unrelated clips: keep those hits only when they look like geography. */
const GEO = /\b(geo|geography|countr|map|flag|quiz|capital|world|guess|daily|wordle)/i;
/** At most this many items per source, so one busy source can't push the others out of the digest. */
const PER_SOURCE = 15;
/** Our own posts. */
const OURS = /kliminate/i;

type Hit = { source: string; title: string; url: string; where: string; at: Date; asking: boolean };

async function getJson(url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { 'user-agent': UA, ...(init.headers ?? {}) } });
  if (!r.ok) {
    // Include the service's own error code (e.g. Bluesky's "AuthFactorTokenRequired"); these bodies never echo secrets.
    const body = (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    throw new Error(`HTTP ${r.status}${body ? ` ${body}` : ''}`);
  }
  return r.json() as Promise<any>;
}

const notes: string[] = [];

async function youtube(): Promise<Hit[]> {
  const key = env('YOUTUBE_API_KEY');
  if (!key) return notes.push('YouTube skipped: add the YOUTUBE_API_KEY secret.'), [];
  const out: Hit[] = [];
  for (const q of QUERIES) {
    const u = new URL('https://www.googleapis.com/youtube/v3/search');
    Object.entries({ part: 'snippet', type: 'video', order: 'date', maxResults: '15', relevanceLanguage: 'en', q, publishedAfter: since.toISOString(), key }).forEach(([k, v]) => u.searchParams.set(k, v));
    const j = await getJson(u.toString());
    for (const it of j.items ?? []) {
      const s = it.snippet;
      out.push({ source: 'YouTube', title: decode(s.title), url: `https://www.youtube.com/watch?v=${it.id.videoId}`, where: s.channelTitle, at: new Date(s.publishedAt), asking: ASKING.test(`${s.title} ${s.description}`) });
    }
  }
  return out;
}

async function reddit(): Promise<Hit[]> {
  const out: Hit[] = [];
  for (const q of QUERIES) {
    const j = await getJson(`https://www.reddit.com/search.json?q=${encodeURIComponent(q)}&sort=new&t=day&limit=25&type=link`);
    for (const c of j.data?.children ?? []) {
      const d = c.data;
      out.push({ source: 'Reddit', title: decode(d.title), url: `https://www.reddit.com${d.permalink}`, where: `r/${d.subreddit}`, at: new Date(d.created_utc * 1000), asking: ASKING.test(`${d.title} ${d.selftext ?? ''}`) });
    }
  }
  return out;
}

async function bluesky(): Promise<Hit[]> {
  const handle = env('BLUESKY_HANDLE').replace(/^@/, '');
  const password = env('BLUESKY_APP_PASSWORD');
  if (!handle || !password) return notes.push('Bluesky skipped: no BLUESKY_HANDLE / BLUESKY_APP_PASSWORD.'), [];
  console.error(`Bluesky: handle has ${handle.length} chars, app password has ${password.length} chars (${/^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/.test(password) ? 'app-password format' : 'NOT the xxxx-xxxx-xxxx-xxxx app-password format'})`);
  const s = await getJson('https://bsky.social/xrpc/com.atproto.server.createSession', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: handle, password }),
  }).catch((e) => {
    throw new Error(`sign-in ${e.message}: check BLUESKY_HANDLE (e.g. kliminate.bsky.social, no @) and that BLUESKY_APP_PASSWORD is an app password`);
  });
  const out: Hit[] = [];
  for (const q of QUERIES) {
    const u = `https://bsky.social/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(q)}&sort=latest&limit=25&since=${since.toISOString()}`;
    const j = await getJson(u, { headers: { authorization: `Bearer ${s.accessJwt}` } }).catch((e) => {
      throw new Error(`search ${e.message}`);
    });
    for (const p of j.posts ?? []) {
      if (p.author?.handle === handle) continue;
      const rkey = String(p.uri).split('/').pop();
      const text: string = p.record?.text ?? '';
      out.push({ source: 'Bluesky', title: oneLine(text, 140), url: `https://bsky.app/profile/${p.author.handle}/post/${rkey}`, where: `@${p.author.handle}`, at: new Date(p.indexedAt ?? p.record?.createdAt), asking: ASKING.test(text) });
    }
  }
  return out;
}

async function hackerNews(): Promise<Hit[]> {
  const out: Hit[] = [];
  for (const q of ['geography game', 'geography quiz', 'geography puzzle']) {
    const j = await getJson(`https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(q)}&tags=(story,comment)&numericFilters=created_at_i>${Math.floor(since.getTime() / 1000)}`);
    for (const h of j.hits ?? []) {
      const text = h.title ?? stripTags(h.comment_text ?? '');
      out.push({ source: 'Hacker News', title: oneLine(text, 140), url: `https://news.ycombinator.com/item?id=${h.objectID}`, where: h.title ? 'story' : 'comment', at: new Date(h.created_at), asking: ASKING.test(text) });
    }
  }
  return out;
}

/** A starting point to rewrite in your own words, never to paste as is. */
function draft(h: Hit): string {
  if (h.asking) return 'Answer their question first (name 2-3 games you genuinely like), then: "I also made one called Kliminate, you cross out countries that match a clue, new puzzle daily. Would love to know if it\'s too hard." Say you made it.';
  if (h.source === 'YouTube') return 'Play along, then comment your score or the one you got wrong, e.g. "Got 7/10, Bhutan got me every time". No link. Only mention Kliminate if someone asks for similar games.';
  if (h.source === 'Reddit') return 'Join in with a real answer or score. No link unless the thread asks for games or the sub allows it; read the sub rules first.';
  return 'Reply with your own answer or a fun fact about one of the countries. No link.';
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const stripTags = (s: string) => decode(s.replace(/<[^>]+>/g, ' '));
const oneLine = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

async function main() {
  const sources: [string, () => Promise<Hit[]>][] = [['YouTube', youtube], ['Reddit', reddit], ['Bluesky', bluesky], ['Hacker News', hackerNews]];
  const all: Hit[] = [];
  for (const [name, fn] of sources) {
    try {
      all.push(...(await fn()));
    } catch (e) {
      notes.push(`${name} failed (${(e as Error).message})${name === 'Reddit' ? ': Reddit often blocks CI servers, so rely on F5Bot email alerts for Reddit.' : '.'}`);
    }
  }
  const seen = new Set<string>();
  const perSource = new Map<string, number>();
  const hits = all
    .filter((h) => h.at >= since && !NOISE.test(h.title) && !OURS.test(`${h.title} ${h.where}`))
    .filter((h) => !/globle/i.test(h.title) || GEO.test(h.title.replace(/globle/gi, '')))
    .filter((h) => (seen.has(h.url) ? false : (seen.add(h.url), true)))
    .sort((a, b) => Number(b.asking) - Number(a.asking) || b.at.getTime() - a.at.getTime())
    .filter((h) => {
      const n = (perSource.get(h.source) ?? 0) + 1;
      perSource.set(h.source, n);
      return n <= PER_SOURCE;
    })
    .slice(0, 40);

  const day = new Date().toISOString().slice(0, 10);
  const lines = [`## Comment radar ${day}`, `${hits.length} new posts in the last ${WINDOW_HOURS} h. Asking-for-games posts first. Reply by hand, in your own words, and say you made Kliminate whenever you mention it.`, ''];
  for (const h of hits) {
    lines.push(`${h.asking ? '⭐ ' : ''}**${h.source}** · ${h.where} · [${h.title.replace(/[[\]]/g, '')}](<${h.url}>)`);
    lines.push(`> ${draft(h)}`, '');
  }
  if (!hits.length) lines.push('Nothing new today.', '');
  for (const n of notes) lines.push(`_${n}_`);
  const md = lines.join('\n');
  console.log(md);

  const hook = env('DISCORD_RADAR_WEBHOOK');
  if (!hook || env('DRY_RUN') === '1') return;
  // Discord messages are capped at 2,000 characters: send the digest in chunks, splitting between lines.
  let chunk = '';
  const chunks: string[] = [];
  for (const l of lines) {
    if (chunk.length + l.length + 1 > 1900) chunks.push(chunk), (chunk = '');
    chunk += `${l}\n`;
  }
  if (chunk.trim()) chunks.push(chunk);
  for (const content of chunks) {
    const r = await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content, flags: 4 /* no link previews */, allowed_mentions: { parse: [] } }) });
    if (!r.ok) throw new Error(`Discord webhook: HTTP ${r.status}`);
    await new Promise((res) => setTimeout(res, 600));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
