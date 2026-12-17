/**
 * /press: one page for journalists, newsletter writers and creators: what Kliminate is, key facts,
 * the player journey in screenshots, a game tour video, a gameplay GIF, the logo and how to get in touch. Assets live in public/press-kit/ (not public/press/: the _routes.json exclude "/press/*" also matched /press itself, so the page 404'd).
 */
import { doc, esc } from './quiz';
import { CONTINENT_STARTING_POINTS, WORLD_STARTING_POINTS } from '../src/lib/engine/scoring';

/** Press contact shown on the page. Empty = point people to Bluesky and the in-game Feedback form. */
export const PRESS_EMAIL = 'hello@kliminate.com';

/** The player journey, in the order a player sees it (captured 17 Dec 2026, phone size, 1080 × 1920). */
const JOURNEY: [string, string, string][] = [
  ['/press-kit/kliminate-journey-1-home.jpg', 'Home', 'One hidden country, one new puzzle a day. Tap Play Today\'s Challenge.'],
  ['/press-kit/kliminate-journey-2-round1.jpg', 'Daily challenge, round 1', 'The clue sits at the top. Tap every country that matches it.'],
  ['/press-kit/kliminate-journey-3-round1-result.jpg', 'Round 1 result', 'Correct, missed and wrong taps, the points lost and the source of the clue.'],
  ['/press-kit/kliminate-journey-4-round2.jpg', 'Round 2 challenge', 'The map empties round by round. Eliminated countries turn grey.'],
  ['/press-kit/kliminate-journey-5-final-result.jpg', 'Final result', 'Protect the hidden country to the end to win. Results share as coloured squares.'],
  ['/press-kit/kliminate-journey-6-detailed-results.jpg', 'Detailed results', 'Every round with every country, the explanation and how many players got it.'],
  ['/press-kit/kliminate-journey-7-learn.jpg', 'Learn about countries', 'An atlas with the capital, population, languages, currency and borders of each country.'],
  ['/press-kit/kliminate-journey-8-archive.jpg', 'Archive', 'Missed a day? The last seven puzzles can still be played.'],
];

const VIDEO = '/press-kit/kliminate-game-tour.mp4';
const POSTER = '/press-kit/kliminate-game-tour-poster.jpg';

const ASSETS: [string, string, string][] = [
  ['/press-kit/kliminate-gameplay-short.gif', 'Gameplay GIF (42 seconds, 360 px)', 'Play today\'s challenge, round 1, rounds 2 to 5 fast-forwarded, the final round and the win.'],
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
    ['Modes', `Daily puzzle (${WORLD_STARTING_POINTS} points on World days, ${CONTINENT_STARTING_POINTS} on continent days), Learn about countries (an atlas with facts on every country), a 7-day archive`],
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
<h2>Video: a full game in about a minute</h2>
<p>A complete daily puzzle with the game's own music and sounds, and a marker on every tap: round 1 at normal speed, rounds 2 to 5 fast-forwarded, then the final round, the result, detailed results, the atlas and the archive. Vertical, 1080 × 1920, ready for Reels, Shorts and TikTok.</p>
<figure style="margin:18px 0"><video src="${VIDEO}" poster="${POSTER}" controls playsinline preload="metadata" style="display:block;width:100%;max-width:360px;height:auto;margin:0 auto;border-radius:14px;box-shadow:0 0 0 1px #0002;background:#0c1726"></video><figcaption style="text-align:center"><strong>Game tour (61 seconds, MP4 with sound)</strong>. <a href="${VIDEO}" download>Download</a></figcaption></figure>
<h2>The player journey</h2>
<p>Eight phone screenshots, in the order a player sees them. Free to use in coverage of Kliminate. Click a screenshot to open the full-size file.</p>
<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px">${JOURNEY.map(([src, title, caption], i) => `<figure style="margin:0"><a href="${src}" download><img src="${src}" alt="${esc(`${i + 1}. ${title}`)}" loading="lazy" width="1080" height="1920" style="width:100%;height:auto;border-radius:10px;box-shadow:0 0 0 1px #0002"></a><figcaption style="font-size:.9em"><strong>${i + 1}. ${esc(title)}</strong>. ${esc(caption)}</figcaption></figure>`).join('')}</div>
<h2>GIF, cover and logo</h2>
${ASSETS.map(([src, title, caption]) => `<figure style="margin:18px 0"><a href="${src}" download><img src="${src}" alt="${esc(title)}" loading="lazy" style="display:block;max-width:100%;height:auto;margin:0 auto;border-radius:10px;box-shadow:0 0 0 1px #0002"></a><figcaption><strong>${esc(title)}</strong>. ${esc(caption)} <a href="${src}" download>Download</a></figcaption></figure>`).join('')}
<h2>Story ideas</h2>
<ul><li><strong>A geography game played backwards.</strong> Instead of naming the answer, you remove everything that isn't it.</li><li><strong>For Krillion and Worldle fans.</strong> A daily puzzle built from real country lists, with sources for every clue at <a href="/quiz">kliminate.com/quiz</a>.</li><li><strong>In the classroom.</strong> A free <a href="/teachers">teacher pack</a> of printable warm-ups with answer keys.</li></ul>
<h2>Contact</h2>
<p>${contact} Happy to share numbers or answer questions.</p>`;
  return doc({
    path: '/press',
    title: 'Kliminate press kit: facts, screenshots, video and logo',
    description: 'Press kit for Kliminate, the free daily geography game where you eliminate countries from the map until one is left: key facts, the player journey in screenshots, a game tour video, a gameplay GIF, the logo and contact details.',
    body,
  });
}
