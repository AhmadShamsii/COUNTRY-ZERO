/**
 * Crawlable pages (Cloudflare Pages Functions): the normal SPA shell with real content rendered into
 * #root, so search engines and link previews see text without running JavaScript. React replaces it
 * on load. English only; no answers or hidden countries are ever included.
 */
import regions from './regions.json';
import type { Env } from './share';

export const FIRST_PUZZLE = '2026-11-22'; // Kliminate #1
export const ARCHIVE_DAYS = 7;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const dayMs = 86_400_000;
export const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const puzzleNo = (date: string) => Math.round((Date.parse(date) - Date.parse(FIRST_PUZZLE)) / dayMs) + 1;
export const prettyDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });

export const REGION_SLUGS: Record<string, { key: keyof typeof regions; name: string }> = {
  europe: { key: 'europe', name: 'Europe' },
  africa: { key: 'africa', name: 'Africa' },
  asia: { key: 'asia', name: 'Asia' },
  'americas-oceania': { key: 'americas_oceania', name: 'the Americas & Oceania' },
};

interface Page {
  path: string;
  title: string;
  description: string;
  body: string;
}

const nav = `<nav style="margin:24px 0;display:flex;flex-wrap:wrap;gap:12px"><a href="/">Play today's puzzle</a><a href="/how-to-play">How to play</a><a href="/daily">Daily puzzle</a>${Object.entries(REGION_SLUGS)
  .map(([slug, r]) => `<a href="/continents/${slug}">${esc(r.name.replace(/^the /, ''))}</a>`)
  .join('')}</nav>`;

const wrap = (h1: string, inner: string) =>
  `<main style="max-width:720px;margin:0 auto;padding:32px 16px;font-family:system-ui,sans-serif;line-height:1.6"><h1>${esc(h1)}</h1>${inner}${nav}</main>`;

export function howToPlayPage(): Page {
  const steps: [string, string][] = [
    ['Read the clue', 'Each round gives a statement such as "Eliminate all 12 countries in South America". It applies only to countries still on the map.'],
    ['Select countries', 'Tap matching countries on the world map, or find them in the list. Tap again to deselect.'],
    ['Eliminate', 'Submit your selection. Every matching country is removed, including any you missed.'],
    ['Protect your points', 'World games start with 100 points, Continents games with 25. Each missed country and each wrong pick costs 1 point.'],
    ['Find the last country standing', 'In the final round, leave exactly one country. Win if it is the hidden country.'],
  ];
  return {
    path: '/how-to-play',
    title: 'How to play Kliminate, the daily geography game',
    description: 'Learn Kliminate in 30 seconds: read the clue, eliminate matching countries on the world map, protect your points and find the last country standing.',
    body: wrap(
      'How to play Kliminate',
      `<p>Kliminate is a free daily geography game. Each challenge hides one country. Eliminate every other country, round by round, until only the hidden one is left.</p><ol>${steps
        .map(([t, d]) => `<li><strong>${esc(t)}.</strong> ${esc(d)}</li>`)
        .join('')}</ol><h2>Daily puzzles</h2><p>Three new World challenges arrive every day at midnight your time, the same for everyone on that date. Play them in any order. Missed a day? Each puzzle stays playable for ${ARCHIVE_DAYS} days in the archive.</p><h2>Continents</h2><p>Play Europe, Africa, Asia or the Americas &amp; Oceania as often as you like, with 25 points per game.</p>`,
    ),
  };
}

export function dailyPage(today: string): Page {
  const n = puzzleNo(today);
  return {
    path: '/daily',
    title: `Kliminate #${n}: today's daily geography puzzle`,
    description: `Play Kliminate #${n} for ${prettyDate(today)}: three new World challenges. Eliminate countries round by round and find the last country standing.`,
    body: wrap(
      `Kliminate #${n}, ${prettyDate(today)}`,
      `<p>Today's Kliminate has three World challenges with up to 10 rounds each. Start with 100 points, eliminate the countries each clue describes and keep the hidden country on the map until the end.</p><p><a href="/">Play Kliminate #${n} now</a>, free and with no sign-up.</p><h2>Recent puzzles</h2><ul>${archiveDates(today)
        .map((d) => `<li><a href="/archive/${d}">Kliminate #${puzzleNo(d)}, ${prettyDate(d)}</a></li>`)
        .join('')}</ul>`,
    ),
  };
}

/** Dates still playable in the archive, newest first, excluding today. */
export function archiveDates(today: string): string[] {
  const out: string[] = [];
  for (let i = 1; i < ARCHIVE_DAYS; i++) {
    const d = isoDate(Date.parse(today) - i * dayMs);
    if (d >= FIRST_PUZZLE) out.push(d);
  }
  return out;
}

export function archivePage(date: string, today: string): Page | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < FIRST_PUZZLE || date > today || Number.isNaN(Date.parse(date))) return null;
  const n = puzzleNo(date);
  const open = date >= isoDate(Date.parse(today) - (ARCHIVE_DAYS - 1) * dayMs);
  return {
    path: `/archive/${date}`,
    title: `Kliminate #${n} (${prettyDate(date)}): daily geography puzzle`,
    description: `Kliminate #${n} from ${prettyDate(date)}: three World geography challenges. ${open ? 'Still playable in the archive.' : 'Play today’s puzzle instead.'}`,
    body: wrap(
      `Kliminate #${n}, ${prettyDate(date)}`,
      `<p>Kliminate #${n} was the daily geography puzzle for ${prettyDate(date)}: three World challenges where you eliminate countries round by round to find the hidden one.</p><p>${
        open ? `It is still in the ${ARCHIVE_DAYS}-day archive. <a href="/archive/${date}">Play Kliminate #${n}</a>.` : `It has left the ${ARCHIVE_DAYS}-day archive. <a href="/">Play today's puzzle</a>.`
      }</p>`,
    ),
  };
}

export function continentPage(slug: string): Page | null {
  const r = REGION_SLUGS[slug];
  if (!r) return null;
  const names = regions[r.key];
  const title = r.name.replace(/^the /, '');
  return {
    path: `/continents/${slug}`,
    title: `${title} geography game: eliminate ${names.length} countries | Kliminate`,
    description: `Test your geography of ${r.name}. Eliminate countries round by round from ${names.length} countries and find the last one standing. Free, unlimited, no sign-up.`,
    body: wrap(
      `${title} geography game`,
      `<p>Kliminate Continents puts ${names.length} countries of ${esc(r.name)} on the map. Each round gives a clue; eliminate every matching country and keep the hidden one until the end. Every game starts with 25 points, and you can play as often as you like.</p><p><a href="/?play=continents">Play ${esc(title)} now</a></p><h2>Countries in play</h2><p>${names.map(esc).join(', ')}</p>`,
    ),
  };
}

/** Serves the SPA shell with this page's tags and content. */
export async function renderPage(env: Env, request: Request, page: Page): Promise<Response> {
  const url = new URL(request.url);
  const shell = await env.ASSETS.fetch(new URL('/', url).toString());
  const canonical = `https://kliminate.com${page.path}`;
  const set = (value: string) => ({ element: (el: Element) => el.setAttribute('content', value) });
  const res = new HTMLRewriter()
    .on('title', { element: (el: Element) => el.setInnerContent(page.title) })
    .on('meta[name="description"]', set(page.description))
    .on('link[rel="canonical"]', { element: (el: Element) => el.setAttribute('href', canonical) })
    .on('meta[property="og:url"]', set(canonical))
    .on('meta[property="og:title"]', set(page.title))
    .on('meta[property="og:description"]', set(page.description))
    .on('meta[name="twitter:title"]', set(page.title))
    .on('meta[name="twitter:description"]', set(page.description))
    .on('#root', { element: (el: Element) => el.setInnerContent(page.body, { html: true }) })
    .transform(shell);
  const headers = new Headers(res.headers);
  headers.set('cache-control', 'public, max-age=600');
  return new Response(res.body, { status: 200, headers });
}

export const todayUtc = () => isoDate(Date.now());

export function sitemap(today: string): string {
  const urls: [string, string, string][] = [
    ['/', 'daily', '1.0'],
    ['/daily', 'daily', '0.9'],
    ['/how-to-play', 'monthly', '0.8'],
    ...Object.keys(REGION_SLUGS).map((s): [string, string, string] => [`/continents/${s}`, 'monthly', '0.7']),
    ...archiveDates(today).map((d): [string, string, string] => [`/archive/${d}`, 'weekly', '0.5']),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map(([p, f, pr]) => `  <url><loc>https://kliminate.com${p}</loc><lastmod>${today}</lastmod><changefreq>${f}</changefreq><priority>${pr}</priority></url>`)
    .join('\n')}\n</urlset>\n`;
}
