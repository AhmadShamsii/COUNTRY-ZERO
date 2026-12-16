/**
 * Seasonal answer pages (December/January searches): which countries keep Christmas on 7 January,
 * and which countries reach the New Year first and last. Hand-written facts with their sources,
 * standalone HTML like the /quiz pages. They stay up all year (the searches come back every winter).
 */
import { doc, esc, slugify } from './quiz';

export const SEASONAL_PATHS = ['/christmas-on-january-7', '/new-year-first-and-last-countries'];

const cta = (campaign: string, label = "Play today's Kliminate puzzle, free →") =>
  `<a class="cta" href="/?utm_source=seo&amp;utm_medium=seasonal&amp;utm_campaign=${campaign}">${label}</a>`;
/** Not playable in Kliminate, so there is no /country page to link to. */
const NO_HUB = new Set(['Kosovo']);
const flagList = (rows: [string, string, string?][]) =>
  `<ul class="countries">${rows
    .map(
      ([name, iso, note]) =>
        `<li><img src="/flags/${iso}.svg" alt="" loading="lazy" width="24" height="18"><span>${NO_HUB.has(name) ? esc(name) : `<a href="/country/${slugify(name)}">${esc(name)}</a>`}${note ? ` <span class="muted">${esc(note)}</span>` : ''}</span></li>`,
    )
    .join('')}</ul>`;
const faq = (qa: [string, string][]) => ({ '@type': 'FAQPage', mainEntity: qa.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
const crumbs = (name: string, path: string) => ({
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Kliminate', item: 'https://kliminate.com/' },
    { '@type': 'ListItem', position: 2, name, item: `https://kliminate.com${path}` },
  ],
});

/** Countries where 7 January (Orthodox or Coptic Christmas) is a national public holiday. */
export const JAN7: [string, string, string?][] = [
  ['Belarus', 'by', '(also 25 December)'],
  ['Egypt', 'eg', '(Coptic Christmas)'],
  ['Eritrea', 'er'],
  ['Ethiopia', 'et', '(Genna)'],
  ['Georgia', 'ge'],
  ['Kazakhstan', 'kz'],
  ['Kosovo', 'xk'],
  ['Kyrgyzstan', 'kg'],
  ['Moldova', 'md', '(also 25 December)'],
  ['Montenegro', 'me'],
  ['North Macedonia', 'mk'],
  ['Russia', 'ru'],
  ['Serbia', 'rs'],
];

export function christmasJan7Page(): string {
  const path = '/christmas-on-january-7';
  const names = JAN7.map(([n]) => n);
  const qa: [string, string][] = [
    ['Which countries celebrate Christmas on 7 January?', `${JAN7.length} countries have 7 January as a national public holiday for Christmas: ${names.join(', ')}. In Bosnia and Herzegovina it is a holiday in Republika Srpska only.`],
    ['Why is Christmas on 7 January in some countries?', 'Many Orthodox churches, and the Coptic and Ethiopian churches, still use the Julian calendar for religious feasts. That calendar is now 13 days behind the Gregorian one, so their 25 December falls on 7 January.'],
    ['Does Ukraine celebrate Christmas on 7 January?', 'Not any more as a public holiday. In 2023 Ukraine moved its Christmas public holiday to 25 December.'],
    ['When is Armenian Christmas?', 'The Armenian Apostolic Church celebrates Christmas together with Epiphany on 6 January, a public holiday in Armenia.'],
  ];
  return doc({
    path,
    title: `Which countries celebrate Christmas on 7 January? All ${JAN7.length} (map + list) | Kliminate`,
    description: `${JAN7.length} countries keep Christmas on 7 January as a public holiday: ${names.slice(0, 6).join(', ')} and ${names.length - 6} more. Why the date differs, plus a free daily map game.`,
    body: `<p class="muted"><a href="/quiz">Geography quizzes</a> › Holidays</p>
<h1>Countries that celebrate Christmas on 7 January</h1>
<div class="answer"><strong>Answer: ${JAN7.length} countries have a Christmas public holiday on 7 January.</strong>${flagList(JAN7)}</div>
<p>In <strong>Bosnia and Herzegovina</strong>, 7 January is a public holiday only in Republika Srpska. <strong>Armenia</strong> celebrates a day earlier, on 6 January. <strong>Ukraine</strong> moved its Christmas holiday to 25 December in 2023.</p>
<h2>Why 7 January?</h2>
<p>These churches still date their feasts by the old <strong>Julian calendar</strong>, which runs 13 days behind the Gregorian calendar most of the world uses. Their 25 December therefore lands on our 7 January. Not every Orthodox country does this: Greece, Romania, Bulgaria and Cyprus moved to 25 December last century.</p>
<h2>Where they are</h2>
<p>Seven are in Europe or on its edge (Belarus, Russia, Moldova, Serbia, Montenegro, North Macedonia, Kosovo), three are in the Caucasus and Central Asia (Georgia, Kazakhstan, Kyrgyzstan) and three are in northeast Africa (Egypt, Ethiopia, Eritrea).</p>
<p class="muted">Source: <a href="https://www.officeholidays.com/byday/orthodox-christmas" rel="nofollow noopener">Office Holidays, Orthodox Christmas around the world</a> (checked December 2026).</p>
<h2>Could you find them on a map?</h2>
<p>Lists like this are the clues in <strong>Kliminate</strong>, a free daily geography game. Each round gives a clue; you tap every matching country on the world map to eliminate it, and the last country standing is the hidden one. A new puzzle every day, no sign-up.</p>
${cta('christmas-jan-7')}
<h2>Questions</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
<p>Also this season: <a href="/new-year-first-and-last-countries">which countries reach the New Year first and last</a>.</p>`,
    jsonLd: { '@context': 'https://schema.org', '@graph': [faq(qa), crumbs('Countries that celebrate Christmas on 7 January', path)] },
  });
}

/** [UTC offset, midnight in UTC, places]; from timeanddate's "When the year starts around the world". */
export const NEW_YEAR_FIRST: [string, string, string][] = [
  ['UTC+14', '10:00 on 31 Dec', 'Kiribati (Line Islands, Kiritimati)'],
  ['UTC+13:45', '10:15 on 31 Dec', 'New Zealand (Chatham Islands)'],
  ['UTC+13', '11:00 on 31 Dec', 'New Zealand (Auckland, Wellington), Tonga, Samoa'],
  ['UTC+12', '12:00 on 31 Dec', 'Fiji, Tuvalu, Nauru, Marshall Islands, Kiribati (Tarawa), Russia (Kamchatka, Chukotka)'],
  ['UTC+11', '13:00 on 31 Dec', 'Australia (Sydney, Melbourne, Canberra), Solomon Islands'],
  ['UTC+10:30', '13:30 on 31 Dec', 'Australia (Adelaide)'],
  ['UTC+10', '14:00 on 31 Dec', 'Papua New Guinea, Australia (Brisbane)'],
];
export const NEW_YEAR_LAST: [string, string, string][] = [
  ['UTC−10', '10:00 on 1 Jan', 'United States (Hawaii), Cook Islands, French Polynesia (Tahiti)'],
  ['UTC−11', '11:00 on 1 Jan', 'Niue, American Samoa (US)'],
  ['UTC−12', '12:00 on 1 Jan', 'Baker and Howland Islands (US, uninhabited)'],
];

export function newYearPage(): string {
  const path = '/new-year-first-and-last-countries';
  const table = (rows: [string, string, string][]) =>
    `<table style="width:100%;border-collapse:collapse"><thead><tr><th align="left">Time zone</th><th align="left">Midnight (UTC)</th><th align="left">Where</th></tr></thead><tbody>${rows
      .map(([o, t, p]) => `<tr style="border-top:1px solid #0c172622"><td style="padding:6px 8px 6px 0;white-space:nowrap">${esc(o)}</td><td style="padding:6px 8px 6px 0;white-space:nowrap">${esc(t)}</td><td style="padding:6px 0">${esc(p)}</td></tr>`)
      .join('')}</tbody></table>`;
  const qa: [string, string][] = [
    ['Which country celebrates New Year first?', 'Kiribati. Its Line Islands, including Kiritimati (Christmas Island), are on UTC+14, so they reach midnight at 10:00 UTC on 31 December, before anywhere else.'],
    ['Which country celebrates New Year last?', 'Among inhabited places, Niue and American Samoa (UTC−11) are last, at 11:00 UTC on 1 January. The uninhabited US Baker and Howland Islands (UTC−12) come an hour later.'],
    ['How long does New Year take to go around the world?', 'About 26 hours, from Kiribati at 10:00 UTC on 31 December to Baker Island at 12:00 UTC on 1 January.'],
    ['Why is Samoa so early when American Samoa is so late?', 'The two are close neighbours but sit on opposite sides of the International Date Line. Samoa moved to the west side at the end of 2011, skipping 30 December entirely, so it is now almost a full day ahead of its neighbour.'],
  ];
  return doc({
    path,
    title: 'Which countries celebrate New Year first and last? (2027 times) | Kliminate',
    description: 'Kiribati reaches the New Year first, at 10:00 UTC on 31 December; Niue and American Samoa are last, 25 hours later. The full order of the first and last countries, with times.',
    body: `<p class="muted"><a href="/quiz">Geography quizzes</a> › Holidays</p>
<h1>Which countries celebrate New Year first and last?</h1>
<div class="answer"><strong>First: Kiribati</strong> (Line Islands, UTC+14), at 10:00 UTC on 31 December.<br><strong>Last: Niue and American Samoa</strong> (UTC−11), at 11:00 UTC on 1 January. Only the uninhabited Baker and Howland Islands are later.</div>
<h2>The first places to reach 2027</h2>
${table(NEW_YEAR_FIRST)}
<p>Times are for the 2026–27 changeover and include summer time in New Zealand and southeast Australia. Pakistan reaches midnight at 19:00 UTC, India at 18:30 UTC, the UK at 00:00 UTC and New York at 05:00 UTC (both on 1 January).</p>
<h2>The last places to reach 2027</h2>
${table(NEW_YEAR_LAST)}
<h2>Why Kiribati is first</h2>
<p>Kiribati is spread across the Pacific on both sides of the 180° meridian. Until 1995 the International Date Line ran through the country, so its islands were a day apart. Kiribati moved the line around its eastern islands, which is why the Line Islands now sit on UTC+14, the earliest time zone on Earth.</p>
<p class="muted">Source: <a href="https://www.timeanddate.com/counters/firstnewyear.html" rel="nofollow noopener">timeanddate.com, When the year starts around the world</a> (checked December 2026).</p>
<h2>Test your time-zone geography</h2>
<p><strong>Kliminate</strong> is a free daily geography game. Each round gives a clue, like <em>"countries that use more than one time zone"</em>; you tap every matching country on the map to eliminate it, and the last country standing is the hidden one.</p>
${cta('new-year')}
<p>Related lists: <a href="/quiz/countries-that-use-more-than-one-time-zone">countries with more than one time zone</a> · <a href="/quiz/countries-that-use-a-time-zone-that-is-not-a-whole-number-of-hours-from-utc">time zones that aren't a whole hour</a> · <a href="/christmas-on-january-7">countries with Christmas on 7 January</a></p>
<h2>Questions</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}`,
    jsonLd: { '@context': 'https://schema.org', '@graph': [faq(qa), crumbs('Which countries celebrate New Year first and last?', path)] },
  });
}
