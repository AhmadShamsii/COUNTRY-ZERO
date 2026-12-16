/**
 * /list/<slug> answer pages for big geography searches ("landlocked countries", "countries that
 * border China") built from cited datasets by scripts/build-lists.ts, plus the /list index.
 * Standalone HTML like the /quiz pages.
 */
import data from './lists.json';
import { crumbs, doc, esc, regionSentence, slugify, type Quiz } from './quiz';

export interface ListItem {
  name: string;
  iso2: string;
  note?: string;
  value?: string;
}
export interface ListPage {
  slug: string;
  batch: string;
  short: string;
  h1: string;
  title: string;
  description: string;
  answer: string;
  intro: string;
  items: ListItem[];
  ranked?: { valueLabel: string };
  faqs: [string, string][];
  source: { name: string; url: string };
  related?: string[];
}

export const LISTS = data as ListPage[];
export const listBySlug = (slug: string) => LISTS.find((l) => l.slug === slug) ?? null;

const cta = (l?: ListPage) =>
  `<a class="cta" href="/?utm_source=seo&amp;utm_medium=list${l ? `&amp;utm_campaign=${encodeURIComponent(l.slug)}` : ''}">Play today's Kliminate puzzle, free →</a>`;
const flag = (i: ListItem) => `<img src="/flags/${i.iso2}.svg" alt="" loading="lazy" width="24" height="18">`;
const countryLink = (i: ListItem) => `<a href="/country/${slugify(i.name)}">${esc(i.name)}</a>`;

function itemsHtml(l: ListPage): string {
  if (l.ranked)
    return `<table style="width:100%;border-collapse:collapse;margin-top:8px"><thead><tr><th align="left">#</th><th align="left">Country</th><th align="right">${esc(l.ranked.valueLabel)}</th></tr></thead><tbody>${l.items
      .map((i, k) => `<tr style="border-top:1px solid #0c172622"><td style="padding:6px 8px 6px 0">${k + 1}</td><td style="padding:6px 0;display:flex;gap:8px;align-items:center">${flag(i)}${countryLink(i)}</td><td align="right" style="padding:6px 0">${esc(i.value ?? '')}</td></tr>`)
      .join('')}</tbody></table>`;
  return `<ul class="countries">${l.items.map((i) => `<li>${flag(i)}<span>${countryLink(i)}${i.note ? ` <span class="muted">${esc(i.note)}</span>` : ''}</span></li>`).join('')}</ul>`;
}

/** Other list pages, stable order, skipping this one. */
function moreLists(l: ListPage, max = 8): ListPage[] {
  const others = LISTS.filter((o) => o.slug !== l.slug);
  const start = others.findIndex((o) => o.slug > l.slug);
  const rot = start > 0 ? [...others.slice(start), ...others.slice(0, start)] : others;
  return rot.slice(0, max);
}

export function listPage(l: ListPage, quizzes: Quiz[] | null): string {
  const known = new Map((quizzes ?? []).map((q) => [q.slug, q]));
  const rel = (l.related ?? []).map((s) => known.get(s)).filter((q): q is Quiz => !!q);
  const more = moreLists(l);
  const body = `<p class="muted"><a href="/list">Country lists</a> › ${esc(l.short)}</p>
<h1>${esc(l.h1)}</h1>
<div class="answer"><strong>${esc(l.answer)}</strong>${itemsHtml(l)}</div>
<p>${esc(l.intro)}</p>
<h2>Where they are</h2>
${regionSentence(l.items.map((i) => i.name))}
<p class="muted">Source: <a href="${esc(l.source.url)}" rel="nofollow noopener">${esc(l.source.name)}</a>.</p>
<h2>Could you find them all on a map?</h2>
<p>Lists like this are the clues in <strong>Kliminate</strong>, a free daily geography game. Each round gives a clue; you tap every matching country on the world map to eliminate it, and the last country standing is the hidden one. Miss one or tap a wrong one and you lose a point. A new puzzle every day, no sign-up.</p>
${cta(l)}
<h2>Questions</h2>${l.faqs.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
${rel.length ? `<h2>Related quizzes</h2><ul class="related">${rel.map((q) => `<li><a href="/quiz/${q.slug}">${esc(q.topic)}</a> <span class="muted">(${q.n.length})</span></li>`).join('')}</ul>` : ''}
<h2>More country lists</h2><ul class="related">${more.map((o) => `<li><a href="/list/${o.slug}">${esc(o.short)}</a></li>`).join('')}</ul>`;
  return doc({
    path: `/list/${l.slug}`,
    title: l.title,
    description: l.description,
    body,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'FAQPage', mainEntity: l.faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
        { '@type': 'ItemList', name: l.short, numberOfItems: l.items.length, itemListElement: l.items.map((i, k) => ({ '@type': 'ListItem', position: k + 1, name: i.name })) },
        crumbs([
          ['Country lists', '/list'],
          [l.short, `/list/${l.slug}`],
        ]),
      ],
    },
  });
}

export function listIndexPage(): string {
  return doc({
    path: '/list',
    title: `Country lists: landlocked, Equator, neighbours and more (${LISTS.length} lists) | Kliminate`,
    description: 'Lists of countries with answers: landlocked countries, countries on the Equator, every country that borders China, Russia, Brazil and more, ranked and grouped by continent.',
    body: `<h1>Country lists</h1><p>Quick answers to the big "which countries...?" questions, each with flags, where the countries are and the source. For hundreds more, see the <a href="/quiz">geography quizzes</a> from <strong>Kliminate</strong>, the free daily map game.</p>${cta()}<ul class="related">${[...LISTS]
      .sort((a, b) => a.short.localeCompare(b.short))
      .map((l) => `<li><a href="/list/${l.slug}">${esc(l.short)}</a> <span class="muted">(${l.items.length})</span></li>`)
      .join('')}</ul>`,
  });
}
