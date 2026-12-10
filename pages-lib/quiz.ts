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

const SITE = 'https://kliminate.com';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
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

function doc(opts: { path: string; title: string; description: string; body: string; jsonLd?: unknown }): string {
  const url = `${SITE}${opts.path}`;
  const ld = opts.jsonLd ? `<script type="application/ld+json">${JSON.stringify(opts.jsonLd).replace(/</g, '\\u003c')}</script>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)}</title><meta name="description" content="${esc(opts.description)}"><link rel="canonical" href="${url}">
<meta name="robots" content="index, follow, max-image-preview:large"><meta name="theme-color" content="#0c1726"><link rel="icon" type="image/svg+xml" href="/favicon.svg">
<meta property="og:type" content="article"><meta property="og:site_name" content="Kliminate"><meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(opts.title)}"><meta property="og:description" content="${esc(opts.description)}">
<meta property="og:image" content="${SITE}/og-image.jpg"><meta name="twitter:card" content="summary_large_image">${ld}
<style>${STYLE}</style></head><body><header><a href="/">KLI<span>MINATE</span></a></header><main>${opts.body}</main>
<footer class="muted"><a href="/">Play Kliminate</a> · <a href="/quiz">All geography quizzes</a> · <a href="/country">Countries A-Z</a> · <a href="/how-to-play">How to play</a> · <a href="/daily">Daily puzzle</a></footer></body></html>`;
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
  return `${q.topic}: all ${q.n.length} (list + map game) | Kliminate`;
}

export function quizDescription(q: Quiz): string {
  const list = q.n.length <= 6 ? q.n.join(', ') : `${q.n.slice(0, 5).join(', ')} and ${q.n.length - 5} more`;
  return `${q.heading}: ${list}. ${q.x ? `${q.x} ` : ''}Then test yourself in Kliminate, the free daily geography game.`.slice(0, 300);
}

export function quizPage(q: Quiz, all: Quiz[]): string {
  const flags = q.n
    .map((name, i) => {
      const iso = /^[a-z]{2}$/.test(q.f[i] ?? '') ? q.f[i] : '';
      return `<li>${iso ? `<img src="/flags/${iso}.svg" alt="" loading="lazy" width="24" height="18">` : ''}<a href="/country/${slugify(name)}">${esc(name)}</a></li>`;
    })
    .join('');
  const source = q.su && /^https?:\/\//.test(q.su) ? `<p class="muted">Source: <a href="${esc(q.su)}" rel="nofollow noopener">${esc(q.sn || q.su)}</a></p>` : q.sn ? `<p class="muted">Source: ${esc(q.sn)}</p>` : '';
  const rel = related(q, all);
  const body = `<p class="muted"><a href="/quiz">Geography quizzes</a>${q.c ? ` › ${esc(q.c)}` : ''}</p>
<h1>${esc(q.heading)}</h1>
<div class="answer"><strong>Answer: ${q.n.length} countries.</strong><ul class="countries">${flags}</ul></div>
${q.x ? `<h2>Did you know?</h2><p>${esc(q.x)}</p>` : ''}
${q.d ? `<h2>What counts</h2><p>${esc(q.d)}</p>` : ''}
${source}
<h2>Could you find them all on a map?</h2>
<p>This list is one of the clues in <strong>Kliminate</strong>, a free daily geography game. Each round gives you a clue like this one; you tap every matching country on the world map to eliminate it, and the last country standing is the hidden one. A new puzzle every day, no sign-up.</p>
${cta(q)}
${rel.length ? `<h2>More geography quizzes</h2><ul class="related">${rel.map((o) => `<li><a href="/quiz/${o.slug}">${esc(o.topic)}</a></li>`).join('')}</ul>` : ''}`;
  return doc({
    path: `/quiz/${q.slug}`,
    title: quizTitle(q),
    description: quizDescription(q),
    body,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: `Which are the ${q.topic.charAt(0).toLowerCase()}${q.topic.slice(1)}?`,
          acceptedAnswer: { '@type': 'Answer', text: `${q.heading}: ${q.n.join(', ')}.${q.x ? ` ${q.x}` : ''}` },
        },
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
  const sections = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([c, qs]) =>
        `<h2>${esc(c)}</h2><ul class="related">${qs
          .sort((a, b) => a.topic.localeCompare(b.topic))
          .map((q) => `<li><a href="/quiz/${q.slug}">${esc(q.topic)}</a> <span class="muted">(${q.n.length})</span></li>`)
          .join('')}</ul>`,
    )
    .join('');
  return doc({
    path: '/quiz',
    title: `${all.length} geography quizzes with answers: which countries...? | Kliminate`,
    description: 'Which countries border Libya, use the dinar or have won the World Cup? Hundreds of geography lists with answers, fun facts and sources, from the clues in Kliminate, the free daily geography game.',
    body: `<h1>Geography quizzes with answers</h1><p>Every list below is a real clue from <strong>Kliminate</strong>, the free daily geography game where you eliminate countries on the world map round by round. Each page gives the full answer, a fun fact and the source.</p>${cta()}${sections}`,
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

export function countryTitle(c: CountryHub): string {
  return `${c.name} geography quiz: ${c.quizzes.length} facts and lists | Kliminate`;
}

export function countryPage(c: CountryHub): string {
  const flag = c.iso2 ? `<img src="/flags/${c.iso2}.svg" alt="Flag of ${esc(c.name)}" width="72" height="54" style="border-radius:6px;box-shadow:0 0 0 1px #0002">` : '';
  const items = [...c.quizzes]
    .sort((a, b) => a.n.length - b.n.length || a.topic.localeCompare(b.topic))
    .map((q) => `<li><a href="/quiz/${q.slug}">${esc(q.heading)}</a>${q.x ? `<br><span class="muted">${esc(q.x)}</span>` : ''}</li>`)
    .join('');
  const sample = c.quizzes.slice(0, 3).map((q) => q.topic.charAt(0).toLowerCase() + q.topic.slice(1));
  return doc({
    path: `/country/${c.slug}`,
    title: countryTitle(c),
    description: `How well do you know ${c.name}? It belongs to ${c.quizzes.length} geography lists in Kliminate, such as ${sample.join('; ')}. Answers, fun facts and a free daily map game.`.slice(0, 300),
    body: `<p class="muted"><a href="/country">Countries A-Z</a> › ${esc(c.name)}</p>${flag}
<h1>${esc(c.name)} geography quiz</h1>
<p>${esc(c.name)} is the answer to <strong>${c.quizzes.length}</strong> clue${c.quizzes.length === 1 ? '' : 's'} in Kliminate, the free daily geography game where you eliminate countries on the world map round by round. Here is every list it belongs to, with the full answers and a fun fact.</p>
${cta()}
<h2>Lists that include ${esc(c.name)}</h2><ul class="related">${items}</ul>`,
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
