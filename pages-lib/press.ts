/**
 * /press: one page for journalists, newsletter writers and creators: what Kliminate is, key facts,
 * screenshots, a gameplay GIF, the logo and how to get in touch. Assets live in public/press-kit/ (not public/press/: the _routes.json exclude "/press/*" also matched /press itself, so the page 404'd).
 */
import { doc, esc } from './quiz';
import { CONTINENT_STARTING_POINTS, WORLD_STARTING_POINTS } from '../src/lib/engine/scoring';

/** Press contact shown on the page. Empty = point people to Bluesky and the in-game Feedback form. */
export const PRESS_EMAIL = 'hello@kliminate.com';

const ASSETS: [string, string, string][] = [
  ['/press-kit/kliminate-gameplay.gif', 'Gameplay GIF (20 seconds, 720 px)', 'A round in Continents mode: tap the countries that match the clue, then see the round results.'],
  ['/press-kit/kliminate-screenshot-1.jpg', 'Screenshot: a round in progress', 'The clue at the top, the map in the middle and the remaining countries on the right.'],
  ['/press-kit/kliminate-screenshot-3.jpg', 'Screenshot: map after a round', 'Eliminated countries leave the map round by round.'],
  ['/press-kit/kliminate-screenshot-4.jpg', 'Screenshot: the final round', 'The last clue decides which country survives.'],
  ['/press-kit/kliminate-cover-1600.jpg', 'Cover image (1600 px)', 'Wide cover for articles and newsletters.'],
  ['/press-kit/kliminate-logo-1080.png', 'Logo (1080 × 1080 PNG)', 'Square logo for avatars and thumbnails.'],
];

export function pressPage(): string {
  const contact = PRESS_EMAIL
    ? `Email <a href="mailto:${esc(PRESS_EMAIL)}">${esc(PRESS_EMAIL)}</a>.`
    : 'Message <a href="https://bsky.app/profile/kliminate.bsky.social" rel="noopener">@kliminate.bsky.social</a> on Bluesky, or use Feedback in the game menu on <a href="/">kliminate.com</a>.';
  const facts: [string, string][] = [
    ['Name', 'Kliminate'],
    ['What it is', 'A free daily geography puzzle played on a world map'],
    ['Launched', 'November 2026'],
    ['Price', 'Free, in any browser, no download or sign-up'],
    ['Modes', `Daily puzzle (${WORLD_STARTING_POINTS} points on World days, ${CONTINENT_STARTING_POINTS} on continent days), unlimited Continents games, a 7-day archive`],
    ['Clues', 'Hundreds of hand-checked "which countries...?" lists, each with a source'],
    ['Languages', 'English, Spanish, French, German, Portuguese and Arabic menus'],
    ['Also on', 'itch.io, a Discord bot for servers and a Reddit app (r/playkliminate)'],
    ['Made by', 'Ahmad, an independent developer'],
  ];
  const body = `<h1>Kliminate press kit</h1>
<p><strong>Kliminate</strong> is a free daily geography game where you play the map backwards. Every round gives a clue, such as <em>"countries the Andes run through"</em>. You tap every country that matches and it is eliminated. Round by round the map empties until one country is left: the hidden country of the day. Miss a country or tap a wrong one and you lose a point; run out of points and the puzzle is over.</p>
<p>There is one new puzzle a day, the same for everyone, and results are shared as coloured squares so nothing is spoiled. Monday to Thursday each have a set continent, Friday and Saturday a mystery continent, and Sunday the whole world.</p>
<a class="cta" href="/?utm_source=press&amp;utm_medium=page">Play today's puzzle →</a>
<h2>Key facts</h2>
<table style="width:100%;border-collapse:collapse">${facts.map(([k, v]) => `<tr style="border-top:1px solid #0c172622"><th align="left" style="padding:6px 12px 6px 0;vertical-align:top;white-space:nowrap">${esc(k)}</th><td style="padding:6px 0">${esc(v)}</td></tr>`).join('')}</table>
<h2>Images and video</h2>
<p>Free to use in coverage of Kliminate. Click an image to open the full-size file.</p>
${ASSETS.map(([src, title, caption]) => `<figure style="margin:18px 0"><a href="${src}" download><img src="${src}" alt="${esc(title)}" loading="lazy" style="width:100%;height:auto;border-radius:10px;box-shadow:0 0 0 1px #0002"></a><figcaption><strong>${esc(title)}</strong>. ${esc(caption)} <a href="${src}" download>Download</a></figcaption></figure>`).join('')}
<h2>Story ideas</h2>
<ul><li><strong>A geography game played backwards.</strong> Instead of naming the answer, you remove everything that isn't it.</li><li><strong>For Krillion and Worldle fans.</strong> A daily puzzle built from real country lists, with sources for every clue at <a href="/quiz">kliminate.com/quiz</a>.</li><li><strong>In the classroom.</strong> A free <a href="/teachers">teacher pack</a> of printable warm-ups with answer keys.</li></ul>
<h2>Contact</h2>
<p>${contact} Happy to share numbers or answer questions.</p>`;
  return doc({
    path: '/press',
    title: 'Kliminate press kit: facts, screenshots, GIF and logo',
    description: 'Press kit for Kliminate, the free daily geography game where you eliminate countries from the map until one is left: key facts, screenshots, a gameplay GIF, the logo and contact details.',
    body,
  });
}
