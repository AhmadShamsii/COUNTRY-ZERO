/**
 * Crawlable pages (Cloudflare Pages Functions): the normal SPA shell with real content rendered into
 * #root, so search engines and link previews see text without running JavaScript. React replaces it
 * on load. English only; no answers or hidden countries are ever included.
 */
import regions from './regions.json';
import { CONTINENT_STARTING_POINTS, WORLD_STARTING_POINTS } from '../src/lib/engine/scoring';

/** Published daily dates still in the archive window, with their puzzle number. Retired (pre-rework) days are never published. */
export type Published = Map<string, number>;
export const ARCHIVE_DAYS = 7;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const dayMs = 86_400_000;
export const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const prettyDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });

export const REGION_SLUGS: Record<string, { key: keyof typeof regions; name: string }> = {
  europe: { key: 'europe', name: 'Europe' },
  africa: { key: 'africa', name: 'Africa' },
  asia: { key: 'asia', name: 'Asia' },
  'americas-oceania': { key: 'americas_oceania', name: 'the Americas & Oceania' },
};

export interface Page {
  path: string;
  title: string;
  description: string;
  body: string;
}

const nav = `<nav style="margin:24px 0;display:flex;flex-wrap:wrap;gap:12px"><a href="/">Play today's puzzle</a><a href="/how-to-play">How to play</a><a href="/daily">Daily puzzle</a><a href="/quiz">Geography quizzes</a><a href="/country">Countries A-Z</a><a href="/elimination-geography-game">Erase countries game</a><a href="/games-like-krillion">Similar games</a><a href="/es/juego-de-geografia" hreflang="es">Español</a>${Object.entries(REGION_SLUGS)
  .map(([slug, r]) => `<a href="/continents/${slug}">${esc(r.name.replace(/^the /, ''))}</a>`)
  .join('')}</nav>`;

const wrap = (h1: string, inner: string) =>
  `<main style="max-width:720px;margin:0 auto;padding:32px 16px;font-family:system-ui,sans-serif;line-height:1.6"><h1>${esc(h1)}</h1>${inner}${nav}</main>`;

export function howToPlayPage(): Page {
  const steps: [string, string][] = [
    ['Read the clue', 'Each round gives a statement such as "Eliminate all 12 countries in South America". It applies only to countries still on the map.'],
    ['Select countries', 'Tap matching countries on the world map, or find them in the list. Tap again to deselect.'],
    ['Eliminate', 'Submit your selection. Every matching country is removed, including any you missed.'],
    ['Protect your points', `World games start with ${WORLD_STARTING_POINTS} points, Continents games with ${CONTINENT_STARTING_POINTS}. Each missed country and each wrong pick costs 1 point.`],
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
        .join('')}</ol><h2>Daily puzzles</h2><p>One new puzzle arrives every day at midnight your time, the same for everyone: Monday Europe, Tuesday Africa, Wednesday Asia, Thursday the Americas &amp; Oceania and a surprise at the weekend. Missed a day? Each puzzle stays playable for ${ARCHIVE_DAYS} days in the archive.</p><h2>Continents</h2><p>Play Europe, Africa, Asia or the Americas &amp; Oceania as often as you like, with ${CONTINENT_STARTING_POINTS} points per game.</p>`,
    ),
  };
}

/**
 * The home page. Without this, "/" is an empty SPA shell, so crawlers that don't run JavaScript (and
 * Google's first pass) see no text for the brand query "kliminate". React replaces it on load.
 */
export function homePage(): Page {
  const faq: [string, string][] = [
    ['What is Kliminate?', 'Kliminate is a free daily geography game and brain teaser at kliminate.com. Each puzzle hides one country; you eliminate the countries each clue describes, round by round, until only the hidden country is left.'],
    ['Is Kliminate free?', 'Yes. Kliminate is free to play in any browser on phone or computer, with no download and no sign-up needed.'],
    ['How often is there a new Kliminate puzzle?', 'There is a new daily puzzle every day at midnight your time, the same for everyone. Each one stays playable for ' + ARCHIVE_DAYS + ' days in the archive.'],
    ['Which countries are in Kliminate?', 'All 193 UN member states plus the two UN observer states, Palestine and Vatican City.'],
  ];
  return {
    path: '/',
    title: 'Kliminate: Daily Geography Game – Find the Last Country Standing',
    description: 'Kliminate is a free daily geography game and brain teaser: eliminate countries round by round on the world map and find the last country standing. New puzzle every day.',
    body: wrap(
      'Kliminate: the free daily geography game',
      `<p><strong>Can you find the last country standing?</strong> Kliminate is a free daily geography puzzle played on a world map. Every puzzle hides one country. Each round gives a clue, such as "Eliminate all 12 countries in South America", and you tap every country that matches it. Miss one or pick a wrong one and you lose a point. Keep the hidden country on the map until it is the only one left.</p><p><a href="/">Play today's Kliminate puzzle</a>, free, with no download and no sign-up.</p><h2>Ways to play</h2><ul><li><strong>Daily Challenge</strong>: a new puzzle every day at midnight your time. <a href="/daily">Today's puzzle</a> · <a href="/answers">Past answers</a></li><li><strong>Continents</strong>: practise Europe, Africa, Asia or the Americas &amp; Oceania as often as you like.</li><li><strong>Challenge a friend</strong>: send one link and compare scores.</li></ul><h2>Geography quizzes</h2><p>Every Kliminate clue is also a standalone quiz with the full answer list and a map: <a href="/quiz">browse all geography quizzes</a> or <a href="/country">look up any country A-Z</a>.</p><h2>Kliminate FAQ</h2>${faq
        .map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`)
        .join('')}`,
    ),
  };
}

/**
 * Today's date depends on the player's timezone, so this page never names a puzzle number or date
 * for "today"; it only links the recent archive days.
 */
export function dailyPage(today: string, published: Published | null): Page {
  const recent = archiveDates(today, published);
  return {
    path: '/daily',
    title: "Kliminate daily puzzle: today's geography challenges",
    description: 'Play today’s Kliminate: one new geography puzzle every day at midnight your time. Eliminate countries round by round and find the last country standing.',
    body: wrap(
      "Today's Kliminate puzzle",
      `<p>Every day at midnight your time, Kliminate has one new puzzle. Eliminate the countries each clue describes and keep the hidden country on the map until the end.</p><p><a href="/">Play today's puzzle now</a>, free and with no sign-up. Missed one? See <a href="/answers">yesterday's answer</a>.</p>${
        recent.length
          ? `<h2>Recent puzzles</h2><ul>${recent.map((d) => `<li><a href="/archive/${d}">Kliminate #${published?.get(d)}, ${prettyDate(d)}</a></li>`).join('')}</ul>`
          : ''
      }`,
    ),
  };
}

/** Published dates still playable in the archive, newest first, excluding today (none if unknown). */
export function archiveDates(today: string, published: Published | null): string[] {
  if (!published) return [];
  const out: string[] = [];
  for (let i = 1; i < ARCHIVE_DAYS; i++) {
    const d = isoDate(Date.parse(today) - i * dayMs);
    if (published.has(d)) out.push(d);
  }
  return out;
}

/** Null for invalid or unpublished dates (the app shell handles those). */
export function archivePage(date: string, today: string, published: Published | null): Page | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || Number.isNaN(Date.parse(date))) return null;
  if (!published?.has(date)) return null;
  const n = published.get(date)!;
  const open = date >= isoDate(Date.parse(today) - (ARCHIVE_DAYS - 1) * dayMs);
  return {
    path: `/archive/${date}`,
    title: `Kliminate #${n} (${prettyDate(date)}): daily geography puzzle`,
    description: `Kliminate #${n} from ${prettyDate(date)}: the daily geography puzzle. ${open ? 'Still playable in the archive.' : 'Play today’s puzzle instead.'}`,
    body: wrap(
      `Kliminate #${n}, ${prettyDate(date)}`,
      `<p>Kliminate #${n} was the daily geography puzzle for ${prettyDate(date)}, where you eliminate countries round by round to find the hidden one.</p><p>${
        open ? `It is still in the ${ARCHIVE_DAYS}-day archive. <a href="/archive/${date}">Play Kliminate #${n}</a>.` : `It has left the ${ARCHIVE_DAYS}-day archive. <a href="/">Play today's puzzle</a>.`
      }</p>`,
    ),
  };
}

const slugOf = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export function continentPage(slug: string): Page | null {
  const r = REGION_SLUGS[slug];
  if (!r) return null;
  const names = regions[r.key];
  const title = r.name.replace(/^the /, '');
  const others = Object.entries(REGION_SLUGS).filter(([s]) => s !== slug);
  return {
    path: `/continents/${slug}`,
    title: `${title} geography game: erase all ${names.length} countries | Kliminate`,
    description: `Erase ${title} from the map, one clue at a time. Eliminate the countries of ${r.name} that match each clue and find the last one standing. ${names.length} countries, free, unlimited, no sign-up.`,
    body: wrap(
      `${title} geography game`,
      `<p>Kliminate Continents puts the ${names.length} countries of ${esc(r.name)} on the map. Each round gives a clue, such as which countries border one another, share a currency or are landlocked. Eliminate every matching country and keep the hidden one until it is the last country standing. Every game starts with ${CONTINENT_STARTING_POINTS} points, each miss or wrong tap costs one, and you can play as often as you like.</p><p><a href="/">Play ${esc(title)} now</a>: open Kliminate and choose Continents.</p><h2>The ${names.length} countries in play</h2><p>Tap a country to see every geography list it belongs to.</p><p>${names
        .map((n) => `<a href="/country/${slugOf(n)}">${esc(n)}</a>`)
        .join(', ')}</p><h2>Other continents</h2><p>${others.map(([s, o]) => `<a href="/continents/${s}">Erase ${esc(o.name.replace(/^the /, ''))}</a>`).join(' · ')}</p>`,
    ),
  };
}

export const todayUtc = () => isoDate(Date.now());

export function sitemap(today: string, published: Published | null, quizSlugs: string[] = [], countrySlugs: string[] = [], landingPaths: string[] = []): string {
  const urls: [string, string, string][] = [
    ['/', 'daily', '1.0'],
    ['/daily', 'daily', '0.9'],
    ['/how-to-play', 'monthly', '0.8'],
    ['/teachers', 'monthly', '0.7'],
    ...Object.keys(REGION_SLUGS).map((s): [string, string, string] => [`/continents/${s}`, 'monthly', '0.7']),
    ...landingPaths.map((p): [string, string, string] => [p, 'monthly', '0.7']),
    ...archiveDates(today, published).map((d): [string, string, string] => [`/archive/${d}`, 'weekly', '0.5']),
    ...(quizSlugs.length ? [['/quiz', 'weekly', '0.7'] as [string, string, string]] : []),
    ...quizSlugs.map((s): [string, string, string] => [`/quiz/${s}`, 'monthly', '0.6']),
    ...(countrySlugs.length ? [['/country', 'weekly', '0.6'] as [string, string, string]] : []),
    ...countrySlugs.map((s): [string, string, string] => [`/country/${s}`, 'monthly', '0.5']),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map(([p, f, pr]) => `  <url><loc>https://kliminate.com${p}</loc><lastmod>${today}</lastmod><changefreq>${f}</changefreq><priority>${pr}</priority></url>`)
    .join('\n')}\n</urlset>\n`;
}
