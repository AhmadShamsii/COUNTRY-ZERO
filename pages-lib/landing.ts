/**
 * Landing pages for the searches that already show Kliminate in Google (Search Console, Dec 2026):
 * "erase africa", "europe krillion", "krillion geography", "america juego". Standalone HTML like the
 * /quiz pages. The Krillion page is a fair "similar games" list: it says plainly that Kliminate is a
 * different game by a different maker, and it never uses Krillion's name as if it were ours.
 */
import regions from './regions.json';
import { CONTINENT_STARTING_POINTS as CP } from '../src/lib/engine/scoring';
import { doc, esc, REGION_INFO, slugify, type Quiz, type RegionKey } from './quiz';

const ORDER: RegionKey[] = ['europe', 'africa', 'asia', 'americas_oceania'];
const play = (campaign: string, lang?: string) => `/?${lang ? `lng=${lang}&amp;` : ''}utm_source=seo&amp;utm_medium=landing&amp;utm_campaign=${campaign}`;
const cta = (campaign: string, label = "Play today's Kliminate puzzle, free →", lang?: string) => `<a class="cta" href="${play(campaign, lang)}">${label}</a>`;
const faq = (qa: [string, string][]) => ({ '@type': 'FAQPage', mainEntity: qa.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
const game = (lang = 'en') => ({
  '@type': 'VideoGame',
  name: 'Kliminate',
  url: 'https://kliminate.com/',
  genre: ['Geography', 'Puzzle', 'Trivia'],
  gamePlatform: 'Web browser',
  applicationCategory: 'Game',
  inLanguage: ['en', 'es', 'fr', 'de', 'pt', 'ar'],
  isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  ...(lang === 'en' ? {} : { description: 'Juego de geografía diario y gratis: elimina países del mapa.' }),
});

/** Up to `max` clue pages, short answers first (they read best as examples), stable order. */
function examples(all: Quiz[] | null, max: number, pick?: (q: Quiz) => boolean): Quiz[] {
  if (!all) return [];
  return all
    .filter((q) => q.n.length >= 3 && q.n.length <= 15 && (!pick || pick(q)))
    .sort((a, b) => a.n.length - b.n.length || a.slug.localeCompare(b.slug))
    .filter((q, i, arr) => arr.findIndex((o) => o.c === q.c) === i || i % 3 === 0)
    .slice(0, max);
}
const exampleList = (qs: Quiz[]) =>
  qs.length ? `<ul class="related">${qs.map((q) => `<li><a href="/quiz/${q.slug}">${esc(q.heading)}</a></li>`).join('')}</ul>` : '';

const inRegion = (k: RegionKey) => {
  const set = new Set(regions[k].map(slugify));
  return (q: Quiz) => q.n.every((n) => set.has(slugify(n)));
};

const regionLinks = () =>
  `<ul class="related">${ORDER.map((k) => `<li><a href="/continents/${REGION_INFO[k].slug}"><strong>Erase ${esc(REGION_INFO[k].short)}</strong></a>: ${regions[k].length} countries, unlimited games</li>`).join('')}</ul>`;

export const LANDING_PATHS = ['/elimination-geography-game', '/games-like-krillion', '/es/juego-de-geografia', '/es/juego-paises-america'];

export function eliminationGamePage(all: Quiz[] | null): string {
  const ex = examples(all, 8);
  const qa: [string, string][] = [
    ['What is an elimination geography game?', 'Instead of naming one country, you remove countries from the map. Each round gives a clue, such as "countries that use the euro", and you erase every country that matches. The last country left on the map is the answer.'],
    ['Is Kliminate free?', 'Yes. Kliminate is free in any browser, with no download and no sign-up needed.'],
    ['Can I erase only one continent?', 'Yes. Continents mode lets you play Europe, Africa, Asia or the Americas & Oceania as often as you like.'],
    ['How often is there a new puzzle?', 'Every day at midnight your time, the same puzzle for everyone.'],
  ];
  return doc({
    path: '/elimination-geography-game',
    title: 'Erase countries from the map: elimination geography game | Kliminate',
    description: 'A free geography game where you erase countries from the world map. Each clue removes a group of countries; keep the hidden one until it is the last country standing. Daily puzzle plus Europe, Africa, Asia and Americas modes.',
    body: `<h1>Erase countries from the map</h1>
<p><strong>Kliminate</strong> is a geography game played backwards. You start with a full world map and a clue, such as <em>"Eliminate all 6 countries that border Libya"</em>. Tap every country that matches and it disappears. Round by round the map empties, until one country is left: the hidden country of the day.</p>
${cta('elimination')}
<h2>How a round works</h2>
<ol><li><strong>Read the clue.</strong> It only applies to countries still on the map.</li><li><strong>Tap the countries that match.</strong> Use the map or the country list.</li><li><strong>Eliminate.</strong> Every matching country is erased, including the ones you missed, and each miss or wrong tap costs a point.</li><li><strong>Keep the hidden country.</strong> In the last round, leave exactly one country standing.</li></ol>
<h2>Erase one continent at a time</h2>
<p>Want a shorter game? Continents mode puts a single region on the map, with ${CP} points to protect and as many games as you like.</p>
${regionLinks()}
${ex.length ? `<h2>Clues you might get</h2><p>Every clue in Kliminate is a real geography list. Here are a few, each with the full answer:</p>${exampleList(ex)}<p><a href="/quiz">See all geography quizzes with answers</a>.</p>` : ''}
<h2>Questions</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
${cta('elimination', 'Start erasing countries →')}`,
    jsonLd: { '@context': 'https://schema.org', '@graph': [game(), faq(qa)] },
  });
}

export function gamesLikeKrillionPage(all: Quiz[] | null): string {
  const ex = examples(all, 6);
  const europe = examples(all, 4, (q) => inRegion('europe')(q) && !ex.includes(q));
  const others: [string, string, string][] = [
    ['Globle', 'https://globle-game.com/', 'Guess the mystery country on a 3D globe. Each guess is coloured by how close it is, so you home in like a game of hot and cold.'],
    ['Worldle', 'https://worldle.teuteuf.fr/', 'Guess a country from its outline. Wrong guesses tell you the distance and direction to the answer.'],
    ['Travle', 'https://travle.earth/', 'Get from one country to another by naming the countries in between, using as few guesses as you can.'],
    ['Sporcle', 'https://www.sporcle.com/games/category/geography', 'A huge library of timed quizzes like "name every country in Europe" or "countries by flag", made by its community.'],
    ['GeoGuessr', 'https://www.geoguessr.com/', 'You are dropped somewhere in Street View and pin where you think you are on the map. Free and paid modes.'],
  ];
  const qa: [string, string][] = [
    ['Is Kliminate made by the makers of Krillion?', 'No. Kliminate is an independent game by a different maker and is not affiliated with Krillion.'],
    ['How is Kliminate different from Krillion?', 'In Krillion you name answers to a category and rarer answers score higher. In Kliminate you get a category clue about countries and erase every matching country from the world map, keeping one hidden country to the end.'],
    ['Is Kliminate free?', 'Yes, it is free in the browser, with no download and no sign-up needed.'],
  ];
  return doc({
    path: '/games-like-krillion',
    title: 'Games like Krillion: 6 daily geography and trivia games to try | Kliminate',
    description: 'Enjoy Krillion and want more? Six free daily geography and trivia games, including Kliminate, where you erase every country that fits a clue, plus Globle, Worldle, Travle, Sporcle and GeoGuessr.',
    body: `<h1>Games like Krillion</h1>
<p>Krillion is a daily trivia game where you name answers in a category, and the rarer your answers, the deeper you dive. If your favourite rounds are the ones about countries, these games give you more of the same kind of thinking. <span class="muted">This page is written by the team behind Kliminate, so it lists our game first; Kliminate is not affiliated with Krillion.</span></p>
<h2>1. Kliminate: erase the countries that fit the clue</h2>
<p>Kliminate turns country categories into a map game. Each round gives a clue, such as <em>"countries that use the euro"</em> or <em>"countries that border Libya"</em>. You tap every matching country to erase it, and every miss costs a point. The last country standing is the hidden country. There is one new daily puzzle for everyone, plus unlimited Europe, Africa, Asia and Americas games.</p>
${cta('krillion-alternative', 'Play Kliminate free →')}
${ex.length ? `<p>Some real Kliminate clues, with answers:</p>${exampleList(ex)}` : ''}
<h3>Like the Europe categories?</h3>
<p>Play a whole game on one continent: ${ORDER.map((k) => `<a href="/continents/${REGION_INFO[k].slug}">${esc(REGION_INFO[k].short)}</a>`).join(', ')}.${europe.length ? ' A few Europe-only clues:' : ''}</p>${exampleList(europe)}
${others.map(([name, url, text], i) => `<h2>${i + 2}. ${esc(name)}</h2><p>${esc(text)} <a href="${url}" rel="noopener">Play ${esc(name)}</a>.</p>`).join('')}
<h2>Questions</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}`,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'ItemList', name: 'Games like Krillion', itemListElement: [['Kliminate', 'https://kliminate.com/'], ...others.map(([n, u]) => [n, u])].map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, url })) },
        faq(qa),
      ],
    },
  });
}

const ES_FOOTER = `<footer class="muted"><a href="/?lng=es">Jugar a Kliminate</a> · <a href="/es/juego-de-geografia">Juego de geografía</a> · <a href="/es/juego-paises-america">Países de América</a> · <a href="/quiz">Quizzes (inglés)</a></footer>`;

export function spanishGamePage(): string {
  const qa: [string, string][] = [
    ['¿Kliminate es gratis?', 'Sí. Se juega gratis en el navegador, sin descargar nada y sin registrarse.'],
    ['¿Está en español?', 'Los menús, las instrucciones y los resultados están en español. Las pistas de cada ronda, por ahora, están en inglés, con frases cortas y fáciles como «countries that use the euro».'],
    ['¿Cada cuánto hay un reto nuevo?', 'Cada día a medianoche en tu hora llega un reto nuevo, el mismo para todos.'],
  ];
  return doc({
    lang: 'es',
    path: '/es/juego-de-geografia',
    title: 'Juego de geografía diario gratis: elimina países del mapa | Kliminate',
    description: 'Kliminate es un juego de geografía gratis, con menús en español. Cada ronda da una pista: elimina del mapa todos los países que la cumplen y encuentra el último país en pie. Reto diario y modos de Europa, África, Asia y América.',
    footer: ES_FOOTER,
    body: `<h1>Juego de geografía: elimina países del mapa</h1>
<p><strong>Kliminate</strong> es un juego de geografía al revés. Empiezas con el mapa del mundo completo y una pista, por ejemplo <em>«Elimina los 6 países que tienen frontera con Libia»</em>. Toca cada país que la cumpla y desaparece del mapa. Ronda tras ronda quedan menos países, hasta que solo queda uno: el país oculto del día.</p>
${cta('es-juego', 'Jugar gratis en español →', 'es')}
<h2>Cómo se juega</h2>
<ol><li><strong>Lee la pista.</strong> Solo se aplica a los países que siguen en el mapa.</li><li><strong>Toca los países que la cumplen</strong>, en el mapa o en la lista.</li><li><strong>Elimina.</strong> Todos los países que cumplen la pista desaparecen, también los que no tocaste, y cada fallo cuesta un punto.</li><li><strong>Protege el país oculto.</strong> En la última ronda, deja un solo país en pie.</li></ol>
<h2>Juega por continentes</h2>
<p>El modo Continentes pone una sola región en el mapa, con ${CP} puntos y partidas ilimitadas: Europa (${regions.europe.length} países), África (${regions.africa.length}), Asia (${regions.asia.length}) y <a href="/es/juego-paises-america">América y Oceanía (${regions.americas_oceania.length})</a>.</p>
<h2>Preguntas frecuentes</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
${cta('es-juego', 'Jugar el reto de hoy →', 'es')}`,
    jsonLd: { '@context': 'https://schema.org', '@graph': [game('es'), faq(qa)] },
  });
}

export function spanishAmericasPage(): string {
  const am = regions.americas_oceania;
  const qa: [string, string][] = [
    ['¿Cuántos países hay en el modo América y Oceanía?', `${am.length} países: toda América del Norte, Central y del Sur, el Caribe y Oceanía.`],
    ['¿Se puede jugar gratis y sin registrarse?', 'Sí. Kliminate es gratis en el navegador y no hace falta crear una cuenta.'],
  ];
  return doc({
    lang: 'es',
    path: '/es/juego-paises-america',
    title: `Juego de países de América: elimina los ${am.length} países del mapa | Kliminate`,
    description: `Juego de geografía de América gratis y en español. Elimina del mapa los países de América y Oceanía que cumplen cada pista hasta encontrar el último país en pie. ${am.length} países, partidas ilimitadas.`,
    footer: ES_FOOTER,
    body: `<h1>Juego de países de América</h1>
<p>¿Sabes qué países de América usan el dólar, cuáles no tienen salida al mar o cuáles tienen frontera con Brasil? En el modo <strong>América y Oceanía</strong> de Kliminate, cada ronda te da una pista y tú eliminas del mapa todos los países que la cumplen. El último país en pie es el país oculto. Cada partida empieza con ${CP} puntos y cada fallo cuesta uno.</p>
${cta('es-america', 'Jugar América gratis →', 'es')}
<h2>Los ${am.length} países en juego</h2>
<p>${am.map(esc).join(', ')}.</p>
<h2>Consejos para ganar</h2>
<ul><li>Empieza por las pistas que conoces seguro: fronteras, idiomas y monedas.</li><li>Ten en cuenta las islas pequeñas del Caribe y del Pacífico: son fáciles de olvidar.</li><li>Si dudas, no toques: un país de más cuesta lo mismo que uno de menos.</li></ul>
<h2>Preguntas frecuentes</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
<p>¿Prefieres el mundo entero? <a href="/es/juego-de-geografia">Así funciona el reto diario</a>.</p>`,
    jsonLd: { '@context': 'https://schema.org', '@graph': [game('es'), faq(qa)] },
  });
}
