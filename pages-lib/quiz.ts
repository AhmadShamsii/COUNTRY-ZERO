/**
 * Crawlable answer pages for published Kliminate clues: /quiz (index) and /quiz/<slug>.
 *
 * People search for the facts behind the clues ("countries that border Libya", "countries that use
 * the dinar"). Each page answers that question in plain HTML, then invites the reader to play.
 * Unlike the other SEO pages these are standalone documents: the SPA is not loaded, so the answer
 * the visitor came for stays on screen. Data comes from the public_quiz_pages() RPC, which leaves
 * out clues used in a still-playable daily puzzle.
 */

export interface QuizRow {
  id: string;
  /** Statement, e.g. "Eliminate all 6 countries that share a land border with Libya." */
  s: string;
  /** Category name. */
  c: string;
  /** Matching country names, sorted. */
  n: string[];
  /** iso2 codes (lowercase), in the same order as n. */
  f: string[];
  /** Fun fact. */
  x: string;
  /** Definition (what counts). */
  d: string;
  sn: string;
  su: string;
}

export interface Quiz extends QuizRow {
  slug: string;
  /** "All 6 countries that share a land border with Libya" */
  heading: string;
  /** "Countries that share a land border with Libya" */
  topic: string;
}

import regions from './regions.json';

const SITE = 'https://kliminate.com';
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Eliminate all 6 countries that ..." -> "all 6 countries that ..." (no trailing full stop). */
export function clueBody(statement: string): string {
  return statement
    .trim()
    .replace(/^eliminate\s+/i, '')
    .replace(/[.!]+$/, '')
    .trim();
}

/** The clue without its count: "countries that share a land border with Libya". */
export function topicOf(statement: string): string {
  return clueBody(statement)
    .replace(/^(all|the|every)\s+/i, '')
    .replace(/^\d[\d,]*\s+/, '')
    .trim();
}

export function slugify(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90)
    .replace(/-+$/g, '');
}

/** Adds slug, heading and topic; the first row with a slug keeps it, later clashes get -2, -3, ... */
export function buildQuizzes(rows: QuizRow[]): Quiz[] {
  const seen = new Map<string, number>();
  const out: Quiz[] = [];
  for (const r of rows) {
    if (!r?.s || !Array.isArray(r.n) || r.n.length < 2) continue;
    const topic = topicOf(r.s);
    const base = slugify(topic);
    if (!base) continue;
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    const body = clueBody(r.s);
    const heading = /^(all|the|every)\s/i.test(body) || /^\d/.test(body) ? cap(body) : `All ${r.n.length} ${body}`;
    out.push({ ...r, slug: k === 1 ? base : `${base}-${k}`, heading, topic: cap(topic) });
  }
  return out;
}

const STYLE = `:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f5ecd9;color:#0c1726;font:17px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
a{color:#0c1726}header{background:#0c1726;padding:12px 16px}header a{color:#f5ecd9;text-decoration:none;font-weight:800;letter-spacing:.06em}header span{color:#ff6a3d}
main{max-width:760px;margin:0 auto;padding:24px 16px 48px}h1{font-size:1.7rem;line-height:1.25;margin:.2em 0 .4em}h2{font-size:1.2rem;margin:1.6em 0 .5em}
.answer{background:#fff8ea;border:2px solid #0c1726;border-radius:14px;padding:14px 16px}.answer strong{font-size:1.05rem}
ul.countries{list-style:none;padding:0;margin:10px 0 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:6px 12px}
ul.countries li{display:flex;align-items:center;gap:8px}ul.countries img{width:24px;height:18px;object-fit:cover;border-radius:3px;box-shadow:0 0 0 1px #0002}
.cta{display:block;text-align:center;background:#ff6a3d;color:#fff;font-weight:800;text-decoration:none;border-radius:999px;padding:14px 18px;margin:22px 0;font-size:1.1rem;box-shadow:0 4px 0 #0c1726}
.muted{color:#4b5565;font-size:.92rem}ul.related{padding-left:1.1em}ul.related li{margin:.25em 0}footer{max-width:760px;margin:0 auto;padding:0 16px 40px}`;

export function doc(opts: { path: string; title: string; description: string; body: string; jsonLd?: unknown; lang?: string; footer?: string; noindex?: boolean }): string {
  const url = `${SITE}${opts.path}`;
  const ld = opts.jsonLd ? `<script type="application/ld+json">${JSON.stringify(opts.jsonLd).replace(/</g, '\\u003c')}</script>` : '';
  return `<!doctype html><html lang="${opts.lang ?? 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)}</title><meta name="description" content="${esc(opts.description)}"><link rel="canonical" href="${url}">
<meta name="robots" content="${opts.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'}"><meta name="theme-color" content="#0c1726"><link rel="icon" type="image/svg+xml" href="/favicon.svg">
<meta property="og:type" content="article"><meta property="og:site_name" content="Kliminate"><meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(opts.title)}"><meta property="og:description" content="${esc(opts.description)}">
<meta property="og:image" content="${SITE}/og-image.jpg"><meta name="twitter:card" content="summary_large_image">${ld}
<style>${STYLE}</style></head><body><header><a href="/">KLI<span>MINATE</span></a></header><main>${opts.body}</main>
${opts.footer ?? `<footer class="muted"><a href="/">Play Kliminate</a> · <a href="/quiz">All geography quizzes</a> · <a href="/country">Countries A-Z</a> · <a href="/countries-that-start-with">Countries by letter</a> · <a href="/list">Country lists</a> · <a href="/how-to-play">How to play</a> · <a href="/daily">Daily puzzle</a> · <a href="/answers">Answers</a> · <a href="/elimination-geography-game">Erase countries game</a> · <a href="/games-like-krillion">Similar games</a> · <a href="/press">Press</a></footer>`}</body></html>`;
}

const cta = (q?: Quiz) =>
  `<a class="cta" href="/?utm_source=seo&amp;utm_medium=quiz${q ? `&amp;utm_campaign=${encodeURIComponent(q.slug)}` : ''}">Play today's Kliminate puzzle, free →</a>`;

/** Up to `max` other quizzes, same category first, picked stably from the slug. */
export function related(q: Quiz, all: Quiz[], max = 8): Quiz[] {
  const others = all.filter((o) => o.slug !== q.slug);
  const same = others.filter((o) => o.c && o.c === q.c);
  const rest = others.filter((o) => o.c !== q.c);
  let h = 0;
  for (const ch of q.slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const rot = <T,>(a: T[]) => (a.length ? [...a.slice(h % a.length), ...a.slice(0, h % a.length)] : a);
  return [...rot(same), ...rot(rest)].slice(0, max);
}

export function quizTitle(q: Quiz): string {
  // Short, query-first and brandless: Google rewrites most long titles and usually drops the brand.
  const base = `${q.topic}: all ${q.n.length}`;
  return base.length <= 44 ? `${base}, with map quiz` : base;
}

/** One-sentence direct answer for snippets: "There are 9 countries with a coastline on the South China Sea: A, B and C." */
export function answerSentence(q: Quiz): string {
  const names = q.n.length <= 12 ? q.n : [...q.n.slice(0, 10), `${q.n.length - 10} more`];
  const list = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  if (q.n.length === 1) return `${q.topic}: only ${list}.`;
  return /^countries\s/i.test(q.topic) ? `There are ${q.n.length} ${lowerFirst(q.topic)}: ${list}.` : `${q.topic}: ${list} (${q.n.length} countries).`;
}

export function quizDescription(q: Quiz): string {
  const list = q.n.length <= 6 ? q.n.join(', ') : `${q.n.slice(0, 5).join(', ')} and ${q.n.length - 5} more`;
  return `${q.heading}: ${list}. ${q.x ? `${q.x} ` : ''}Then test yourself in Kliminate, the free daily geography game.`.slice(0, 300);
}

export type RegionKey = keyof typeof regions;

/** The four Continents-mode regions, with the /continents/<slug> page each one has. */
export const REGION_INFO: Record<RegionKey, { name: string; short: string; slug: string }> = {
  europe: { name: 'Europe', short: 'Europe', slug: 'europe' },
  africa: { name: 'Africa', short: 'Africa', slug: 'africa' },
  asia: { name: 'Asia', short: 'Asia', slug: 'asia' },
  americas_oceania: { name: 'the Americas & Oceania', short: 'Americas & Oceania', slug: 'americas-oceania' },
};
const REGION_ORDER: RegionKey[] = ['europe', 'africa', 'asia', 'americas_oceania'];
const REGION_BY_SLUG = new Map<string, RegionKey>();
for (const k of REGION_ORDER) for (const n of regions[k]) REGION_BY_SLUG.set(slugify(n), k);

/** The Continents-mode region a country belongs to (matched by slug, so curly apostrophes and accents don't matter). */
export const regionOf = (name: string): RegionKey | null => REGION_BY_SLUG.get(slugify(name)) ?? null;

/** Answer countries grouped by region, biggest group first; countries with no region last under null. */
export function byRegion(names: string[]): [RegionKey | null, string[]][] {
  const m = new Map<RegionKey | null, string[]>();
  for (const n of names) {
    const r = regionOf(n);
    if (!m.has(r)) m.set(r, []);
    m.get(r)!.push(n);
  }
  return [...m.entries()].sort(([ra, a], [rb, b]) => (ra === null ? 1 : rb === null ? -1 : b.length - a.length || REGION_ORDER.indexOf(ra) - REGION_ORDER.indexOf(rb)));
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const stableHash = (s: string) => {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
};
export const crumbs = (items: [string, string][]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })),
});

/** Other quizzes whose answers share at least two countries with this one, most shared first. */
export function overlapping(q: Quiz, all: Quiz[], max = 6): { quiz: Quiz; shared: number }[] {
  const mine = new Set(q.n.map(slugify));
  const h = stableHash(q.slug);
  return all
    .filter((o) => o.slug !== q.slug)
    .map((o) => ({ quiz: o, shared: o.n.reduce((k, n) => k + (mine.has(slugify(n)) ? 1 : 0), 0) }))
    .filter((x) => x.shared >= 2)
    .sort((a, b) => b.shared - a.shared || ((stableHash(a.quiz.slug) ^ h) >>> 0) - ((stableHash(b.quiz.slug) ^ h) >>> 0))
    .slice(0, max);
}

/** "4 in Africa (Algeria, Chad, Egypt and Niger) and 2 in Asia (...)" as HTML, with links to the continent games. */
export function regionSentence(names: string[]): string {
  const groups = byRegion(names);
  const list = (ns: string[]) => (ns.length === 1 ? esc(ns[0]) : `${ns.slice(0, -1).map(esc).join(', ')} and ${esc(ns[ns.length - 1])}`);
  if (groups.length === 1 && groups[0][0]) {
    const r = REGION_INFO[groups[0][0]];
    return `<p>All ${names.length} are in ${esc(r.name)}. Think you could find them on a blank map? <a href="/continents/${r.slug}">Try the ${esc(r.short)} geography game</a>.</p>`;
  }
  const parts = groups.map(([r, ns]) => `${ns.length} ${r ? `in ${esc(REGION_INFO[r].name)}` : 'elsewhere'} (${list(ns)})`);
  const top = groups[0][0];
  return `<p>${parts.length > 1 ? `${parts.slice(0, -1).join('; ')}; and ${parts[parts.length - 1]}` : parts[0]}.${
    top ? ` The biggest group is in ${esc(REGION_INFO[top].name)}: <a href="/continents/${REGION_INFO[top].slug}">play the ${esc(REGION_INFO[top].short)} game</a>.` : ''
  }</p>`;
}

export function quizPage(q: Quiz, all: Quiz[]): string {
  const flags = q.n
    .map((name, i) => {
      const iso = /^[a-z]{2}$/.test(q.f[i] ?? '') ? q.f[i] : '';
      return `<li>${iso ? `<img src="/flags/${iso}.svg" alt="" loading="lazy" width="24" height="18">` : ''}<a href="/country/${slugify(name)}">${esc(name)}</a></li>`;
    })
    .join('');
  const source = q.su && /^https?:\/\//.test(q.su) ? `<p class="muted">Source: <a href="${esc(q.su)}" rel="nofollow noopener">${esc(q.sn || q.su)}</a></p>` : q.sn ? `<p class="muted">Source: ${esc(q.sn)}</p>` : '';
  const sim = overlapping(q, all);
  const simSlugs = new Set(sim.map((x) => x.quiz.slug));
  const rel = related(q, all).filter((o) => !simSlugs.has(o.slug));
  const topic = lowerFirst(q.topic);
  const body = `<p class="muted"><a href="/quiz">Geography quizzes</a>${q.c ? ` › ${esc(q.c)}` : ''}</p>
<h1>${esc(q.heading)}</h1>
<div class="answer"><strong>Answer: ${q.n.length} countries.</strong> ${esc(answerSentence(q))}<ul class="countries">${flags}</ul></div>\n${cta(q)}
${q.x ? `<h2>Did you know?</h2><p>${esc(q.x)}</p>` : ''}
${q.d ? `<h2>What counts</h2><p>${esc(q.d)}</p>` : ''}
${source}
<h2>Where they are</h2>
${regionSentence(q.n)}
<h2>Could you find them all on a map?</h2>
<p>This list is one of the clues in <strong>Kliminate</strong>, a free daily geography game. Each round gives you a clue like this one; you tap every matching country on the world map to eliminate it, and the last country standing is the hidden one. Miss a country or tap a wrong one and you lose a point. A new puzzle every day, no sign-up.</p>
${cta(q)}
${sim.length ? `<h2>Lists with the same countries</h2><ul class="related">${sim.map(({ quiz: o, shared }) => `<li><a href="/quiz/${o.slug}">${esc(o.topic)}</a> <span class="muted">(${shared} of the same countries)</span></li>`).join('')}</ul>` : ''}
${rel.length ? `<h2>More geography quizzes</h2><ul class="related">${rel.map((o) => `<li><a href="/quiz/${o.slug}">${esc(o.topic)}</a></li>`).join('')}</ul>` : ''}`;
  return doc({
    path: `/quiz/${q.slug}`,
    title: quizTitle(q),
    description: quizDescription(q),
    body,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: `Which are the ${topic}?`,
              acceptedAnswer: { '@type': 'Answer', text: `${q.heading}: ${q.n.join(', ')}.${q.x ? ` ${q.x}` : ''}` },
            },
            {
              '@type': 'Question',
              name: /^countries that /i.test(topic) ? `How many countries ${topic.replace(/^countries that /i, '')}?` : `How many ${topic} are there?`,
              acceptedAnswer: { '@type': 'Answer', text: `There are ${q.n.length}. ${byRegion(q.n).map(([r, ns]) => `${ns.length} ${r ? `in ${REGION_INFO[r].name}` : 'elsewhere'}`).join(', ')}.` },
            },
          ],
        },
        crumbs([
          ['Geography quizzes', '/quiz'],
          [q.topic, `/quiz/${q.slug}`],
        ]),
      ],
    },
  });
}

export function quizIndexPage(all: Quiz[]): string {
  const groups = new Map<string, Quiz[]>();
  for (const q of all) {
    const k = q.c || 'More';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(q);
  }
  const sorted = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  const toc = `<p class="muted">${sorted.map(([c, qs]) => `<a href="#${slugify(c)}">${esc(c)}</a> (${qs.length})`).join(' · ')}</p>`;
  const sections = sorted
    .map(
      ([c, qs]) =>
        `<h2 id="${slugify(c)}">${esc(c)}</h2><ul class="related">${qs
          .sort((a, b) => a.topic.localeCompare(b.topic))
          .map((q) => `<li><a href="/quiz/${q.slug}">${esc(q.topic)}</a> <span class="muted">(${q.n.length})</span></li>`)
          .join('')}</ul>`,
    )
    .join('');
  return doc({
    path: '/quiz',
    title: `${all.length} geography quizzes with answers: which countries...? | Kliminate`,
    description: 'Which countries border Libya, use the dinar or have won the World Cup? Hundreds of geography lists with answers, fun facts and sources, from the clues in Kliminate, the free daily geography game.',
    body: `<h1>Geography quizzes with answers</h1><p>Every list below is a real clue from <strong>Kliminate</strong>, the free daily geography game where you eliminate countries on the world map round by round. Each page gives the full answer, a fun fact, the source and where the countries are. Prefer to start from a country? Browse <a href="/country">countries A-Z</a>.</p><p>Big lists: <a href="/list/landlocked-countries">landlocked countries</a> · <a href="/list/countries-on-the-equator">countries on the Equator</a> · <a href="/list">all country lists</a>. This season: <a href="/christmas-on-january-7">countries with Christmas on 7 January</a> · <a href="/new-year-first-and-last-countries">the first and last countries to reach the New Year</a>.</p>${cta()}${toc}${sections}`,
  });
}

export interface CountryHub {
  slug: string;
  name: string;
  iso2: string;
  quizzes: Quiz[];
}

/** One hub per country that appears in at least one quiz, sorted by name. */
export function buildCountries(all: Quiz[]): CountryHub[] {
  const map = new Map<string, CountryHub>();
  for (const q of all) {
    q.n.forEach((name, i) => {
      const slug = slugify(name);
      if (!slug) return;
      if (!map.has(slug)) map.set(slug, { slug, name, iso2: /^[a-z]{2}$/.test(q.f[i] ?? '') ? q.f[i] : '', quizzes: [] });
      map.get(slug)!.quizzes.push(q);
    });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * A hub with a single list is a thin page (one link and a sentence), which is what Google leaves
 * "crawled, not indexed". Those stay reachable but ask not to be indexed and stay out of the sitemap.
 */
export const MIN_HUB_QUIZZES = 2;
export const indexableHub = (c: CountryHub) => c.quizzes.length >= MIN_HUB_QUIZZES;

/** Countries that share the most lists with this one, most first. */
export function companions(c: CountryHub, max = 8): { name: string; slug: string; shared: number }[] {
  const m = new Map<string, { name: string; slug: string; shared: number }>();
  for (const q of c.quizzes)
    for (const n of q.n) {
      const s = slugify(n);
      if (!s || s === c.slug) continue;
      if (!m.has(s)) m.set(s, { name: n, slug: s, shared: 0 });
      m.get(s)!.shared++;
    }
  return [...m.values()].filter((x) => x.shared >= 2).sort((a, b) => b.shared - a.shared || a.name.localeCompare(b.name)).slice(0, max);
}

export function countryTitle(c: CountryHub): string {
  return `${c.name} geography quiz: ${c.quizzes.length} facts and lists | Kliminate`;
}

export function countryPage(c: CountryHub): string {
  const flag = c.iso2 ? `<img src="/flags/${c.iso2}.svg" alt="Flag of ${esc(c.name)}" width="72" height="54" style="border-radius:6px;box-shadow:0 0 0 1px #0002">` : '';
  const cats = new Map<string, Quiz[]>();
  for (const q of c.quizzes) {
    const k = q.c || 'More';
    if (!cats.has(k)) cats.set(k, []);
    cats.get(k)!.push(q);
  }
  const catList = [...cats.entries()].sort(([a, qa], [b, qb]) => qb.length - qa.length || a.localeCompare(b));
  const sections = catList
    .map(
      ([cat, qs]) =>
        `<h3>${esc(cat)}</h3><ul class="related">${qs
          .sort((a, b) => a.n.length - b.n.length || a.topic.localeCompare(b.topic))
          .map((q) => `<li><a href="/quiz/${q.slug}">${esc(q.heading)}</a>${q.x ? `<br><span class="muted">${esc(q.x)}</span>` : ''}</li>`)
          .join('')}</ul>`,
    )
    .join('');
  const region = regionOf(c.name);
  const r = region ? REGION_INFO[region] : null;
  const smallest = [...c.quizzes].sort((a, b) => a.n.length - b.n.length)[0];
  const pals = companions(c);
  const sample = c.quizzes.slice(0, 3).map((q) => lowerFirst(q.topic));
  const n = c.quizzes.length;
  const intro = `<p>${esc(c.name)}${r ? `, in ${esc(r.name)},` : ''} is the answer to <strong>${n}</strong> clue${n === 1 ? '' : 's'} in Kliminate, the free daily geography game where you eliminate countries on the world map round by round. ${
    catList.length > 1 ? `They cover ${catList.length} topics: ${catList.map(([cat, qs]) => `${esc(lowerFirst(cat))} (${qs.length})`).join(', ')}.` : ''
  }${smallest && smallest.n.length <= 6 ? ` Its most exclusive list is <a href="/quiz/${smallest.slug}">${esc(lowerFirst(smallest.topic))}</a>, with only ${smallest.n.length} countries.` : ''}</p>`;
  return doc({
    path: `/country/${c.slug}`,
    title: countryTitle(c),
    description: `How well do you know ${c.name}? It belongs to ${n} geography lists in Kliminate, such as ${sample.join('; ')}. Answers, fun facts and a free daily map game.`.slice(0, 300),
    noindex: !indexableHub(c),
    body: `<p class="muted"><a href="/country">Countries A-Z</a>${r ? ` › <a href="/continents/${r.slug}">${esc(r.short)}</a>` : ''} › ${esc(c.name)}</p>${flag}
<h1>${esc(c.name)} geography quiz</h1>
${intro}
${cta()}
<h2>Lists that include ${esc(c.name)}</h2>${sections}
${pals.length ? `<h2>Countries that share the most lists with ${esc(c.name)}</h2><ul class="related">${pals.map((p) => `<li><a href="/country/${p.slug}">${esc(p.name)}</a> <span class="muted">(${p.shared} lists)</span></li>`).join('')}</ul>` : ''}
${r ? `<p>Want to test yourself on ${esc(c.name)}'s neighbourhood? <a href="/continents/${r.slug}">Play the ${esc(r.short)} geography game</a>, free and unlimited.</p>` : ''}`,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'FAQPage',
          mainEntity: [
            {
              '@type': 'Question',
              name: `Which geography lists include ${c.name}?`,
              acceptedAnswer: { '@type': 'Answer', text: `${c.name} is in ${n} Kliminate list${n === 1 ? '' : 's'}: ${c.quizzes.map((q) => lowerFirst(q.topic)).join('; ')}.` },
            },
          ],
        },
        crumbs([
          ['Countries A-Z', '/country'],
          [c.name, `/country/${c.slug}`],
        ]),
      ],
    },
  });
}

export function countryIndexPage(hubs: CountryHub[]): string {
  return doc({
    path: '/country',
    title: `Geography quizzes for ${hubs.length} countries, A-Z | Kliminate`,
    description: 'Pick a country and see every geography list it belongs to: borders, currencies, rivers, sports and more, with answers and fun facts. From Kliminate, the free daily geography game.',
    body: `<h1>Countries A-Z</h1><p>Every country below appears in at least one Kliminate clue. Open one to see all the lists it belongs to.</p>${cta()}<ul class="countries">${hubs
      .map((c) => `<li>${c.iso2 ? `<img src="/flags/${c.iso2}.svg" alt="" loading="lazy" width="24" height="18">` : ''}<a href="/country/${c.slug}">${esc(c.name)}</a> <span class="muted">(${c.quizzes.length})</span></li>`)
      .join('')}</ul>`,
  });
}

/** Published quizzes, or null when the lookup fails. GET so Cloudflare caches it for an hour. */
export async function fetchQuizzes(env: { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string }, url: string, key: string): Promise<Quiz[] | null> {
  const base = (env.VITE_SUPABASE_URL || url).replace(/\/$/, '');
  const apikey = env.VITE_SUPABASE_ANON_KEY || key;
  try {
    const r = await fetch(`${base}/rest/v1/rpc/public_quiz_pages`, {
      headers: { apikey },
      cf: { cacheTtl: 3600, cacheEverything: true },
    } as RequestInit);
    if (!r.ok) return null;
    const rows = (await r.json()) as QuizRow[];
    return Array.isArray(rows) ? buildQuizzes(rows) : null;
  } catch {
    return null;
  }
}

export const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600' } });

/** The free printable pack in public/teachers/ (built from published clues, 10 warm-ups + answer keys). */
export const TEACHER_PACK = '/teachers/kliminate-geography-warmups.pdf';

/** /teachers: how to use Kliminate in class, with the free printable warm-up pack (Ahmad 2026-12-10). */
export function teachersPage(): string {
  const utm = 'utm_source=teachers&amp;utm_medium=page';
  return doc({
    path: '/teachers',
    title: 'Free geography warm-ups for the classroom | Kliminate for teachers',
    description: 'A free printable pack of 10 five-minute geography warm-ups with answer keys, plus a daily world-map puzzle you can play with the whole class. No sign-up, works on the board.',
    body: `<h1>Kliminate for teachers</h1>
<p><strong>Kliminate</strong> is a free daily geography puzzle. Each round gives a clue, like "countries that border the Caspian Sea", and the class eliminates every country that fits. One hidden country survives to the end. It takes about five minutes, works on a projector, and needs no accounts.</p>
<p><a class="cta" href="${TEACHER_PACK}" download>Download the free warm-up pack (PDF, 13 pages) →</a></p>
<h2>What's in the pack</h2>
<ul><li>10 one-page warm-ups, three clues each, with a word bank to circle</li><li>Answer keys with a fun fact and the source for every answer</li><li>Topics: borders and coastlines, rivers and mountains, international organisations, money, languages and history</li></ul>
<h2>Three ways to use it in class</h2>
<ol><li><strong>Starter.</strong> Print or project one warm-up at the start of the lesson. Pairs argue for each pick, then reveal the key.</li>
<li><strong>Play together.</strong> Open <a href="/daily?${utm}">today's puzzle</a> on the board and let the class vote on each round. A wrong pick costs points, so students have to justify their answers.</li>
<li><strong>Homework or early finishers.</strong> Students play the daily puzzle at home and compare results the next day with the Share button, which shows only coloured squares, not the answers.</li></ol>
<h2>More lists with answers</h2>
<p>Every clue in the game has its own answer page: <a href="/quiz">all geography quizzes</a> and <a href="/country">quizzes by country</a>. Use them to set your own questions.</p>
<p class="muted">Spotted a disputed answer or want a pack on a topic you're teaching? Use Feedback on <a href="/?${utm}">kliminate.com</a>.</p>
<a class="cta" href="/daily?${utm}">Play today's Kliminate puzzle, free →</a>`,
  });
}
