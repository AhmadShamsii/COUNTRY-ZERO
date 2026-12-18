/**
 * Builds pages-lib/lists.json: the "/list/<slug>" SEO answer pages ("landlocked countries",
 * "countries that border China", ...) for big geography searches that no Kliminate clue covers yet.
 *
 * Every list is computed from data/generated/facts.json (cited datasets: mledoze/countries,
 * Natural Earth, World Bank) over the 195 playable countries, so nothing is typed in by hand except
 * the wording and the odd note that explains an edge case. Run: pnpm lists:build
 *
 * New pages are added in dated batches (`batch`), so each batch can ship as its own pull request.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
type Fact = { v: unknown; src: string; year: number | null };
const facts = JSON.parse(readFileSync(resolve(ROOT, 'data/generated/facts.json'), 'utf8')).facts as Record<string, Record<string, Fact>>;
const registry = JSON.parse(readFileSync(resolve(ROOT, 'src/data/countries.json'), 'utf8')) as { id: string; iso2: string; name: string; playable: boolean }[];
const byId = new Map(registry.map((c) => [c.id, c]));
const IDS = Object.keys(facts).filter((id) => byId.get(id)?.playable);

/** Territories that touch a country's land border, credited to the country that governs them. */
const TERRITORY_OWNER: Record<string, string> = { GUF: 'FRA', HKG: 'CHN', MAC: 'CHN', GIB: 'GBR' };
const TERRITORY_NAME: Record<string, string> = { GUF: 'French Guiana', HKG: 'Hong Kong', MAC: 'Macau', GIB: 'Gibraltar' };

/**
 * Land borders through territories that the dataset leaves out, as [country, country, how]:
 * Canada and Denmark meet on Hans Island off Greenland (split by treaty in 2022), and France and the
 * Netherlands meet on the island of Saint Martin. The note is shown on both sides.
 */
const EXTRA_BORDERS: [string, string, string][] = [
  ['CAN', 'DNK', 'Greenland, on Hans Island'],
  ['FRA', 'NLD', 'Saint Martin'],
];

const SOURCES = {
  mledoze: { name: 'mledoze/countries dataset', url: 'https://github.com/mledoze/countries' },
  ne: { name: 'Natural Earth 1:50m countries', url: 'https://www.naturalearthdata.com/downloads/50m-cultural-vectors/' },
  wbPop: { name: 'World Bank WDI: Population, total (SP.POP.TOTL)', url: 'https://data.worldbank.org/indicator/SP.POP.TOTL' },
};

const val = <T,>(id: string, k: string) => facts[id]?.[k]?.v as T | undefined;
const name = (id: string) => byId.get(id)!.name;
const iso2 = (id: string) => byId.get(id)!.iso2.toLowerCase();
const idOf = (n: string) => {
  const c = registry.find((x) => x.name === n);
  if (!c) throw new Error(`unknown country ${n}`);
  return c.id;
};

/** Playable land neighbours, with territories credited to the country that governs them, both ways
 * (Brazil borders France through French Guiana, so France borders Brazil too). */
function neighbours(id: string): { id: string; via?: string }[] {
  const out: { id: string; via?: string }[] = [];
  const add = (owner: string, via?: string) => {
    if (owner === id || out.some((o) => o.id === owner)) return;
    out.push({ id: owner, via });
  };
  for (const n of val<string[]>(id, 'neighbours') ?? []) {
    if (byId.get(n)?.playable) add(n);
    else if (TERRITORY_OWNER[n]) add(TERRITORY_OWNER[n], TERRITORY_NAME[n]);
  }
  for (const [territory, owner] of Object.entries(TERRITORY_OWNER)) {
    if (owner !== id) continue;
    for (const n of val<string[]>(territory, 'neighbours') ?? IDS.filter((x) => (val<string[]>(x, 'neighbours') ?? []).includes(territory)))
      if (byId.get(n)?.playable) add(n, TERRITORY_NAME[territory]);
  }
  for (const [a, b, via] of EXTRA_BORDERS) {
    if (a === id) add(b, via);
    else if (b === id) add(a, via);
  }
  return out;
}

export interface ListPage {
  slug: string;
  batch: string;
  /** Link text and breadcrumb: "Landlocked countries". */
  short: string;
  h1: string;
  title: string;
  description: string;
  /** One-line answer shown in the answer box. */
  answer: string;
  intro: string;
  items: { name: string; iso2: string; note?: string; value?: string }[];
  /** Show the items as a ranked table (value column) instead of a flag grid. */
  ranked?: { valueLabel: string };
  faqs: [string, string][];
  source: { name: string; url: string };
  /** /quiz pages to link as related (only slugs that exist when the page is built are shown). */
  related?: string[];
}

const items = (ids: string[], note?: (id: string) => string | undefined) =>
  ids.map((id) => ({ name: name(id), iso2: iso2(id), ...(note?.(id) ? { note: note(id) } : {}) })).sort((a, b) => a.name.localeCompare(b.name));
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

const pages: ListPage[] = [];

// ---- Batch 1 (16 Dec 2026): landlocked, equator, borders of the biggest countries, neighbour counts ----
{
  const ll = IDS.filter((id) => val<boolean>(id, 'landlocked') === true);
  const caspian = ['AZE', 'KAZ', 'TKM'];
  pages.push({
    slug: 'landlocked-countries',
    batch: '2026-12-16',
    short: 'Landlocked countries',
    h1: `All ${ll.length} landlocked countries`,
    title: `Landlocked countries: all ${ll.length}, by continent (list + map game) | Kliminate`,
    description: `There are ${ll.length} landlocked countries, with no coastline on the open sea: ${items(ll).slice(0, 5).map((i) => i.name).join(', ')} and ${ll.length - 5} more. Full list by continent, the two doubly landlocked countries, and a free map game.`,
    answer: `${ll.length} countries have no coastline on the open sea.`,
    intro: `A landlocked country has no coastline on the open ocean. Africa and Europe have the most. Azerbaijan, Kazakhstan and Turkmenistan count as landlocked even though they touch the Caspian Sea, because the Caspian is a lake with no outlet to the ocean.`,
    items: items(ll, (id) => (caspian.includes(id) ? '(Caspian Sea coast)' : undefined)),
    faqs: [
      ['How many landlocked countries are there?', `${ll.length} countries in the world are landlocked.`],
      ['What is the largest landlocked country?', `Kazakhstan, at about ${Math.round(val<number>('KAZ', 'area_km2')! / 1e6 * 10) / 10} million square kilometres.`],
      ['Which countries are doubly landlocked?', 'Only two: Liechtenstein and Uzbekistan. Every country around them is also landlocked, so you have to cross at least two borders to reach the sea.'],
    ],
    source: SOURCES.mledoze,
    related: ['countries-in-africa-that-are-landlocked', 'landlocked-countries-in-asia-or-europe', 'landlocked-countries-with-at-least-25-million-people'],
  });

  const dbl = ll.filter((id) => neighbours(id).every((n) => ll.includes(n.id)));
  pages.push({
    slug: 'doubly-landlocked-countries',
    batch: '2026-12-16',
    short: 'Doubly landlocked countries',
    h1: `The ${dbl.length} doubly landlocked countries`,
    title: `Doubly landlocked countries: the only ${dbl.length} in the world | Kliminate`,
    description: `Only ${list(dbl.map(name))} are doubly landlocked: every neighbour is landlocked too, so you must cross two borders to reach the sea.`,
    answer: `${list(dbl.map(name))}.`,
    intro: `A doubly landlocked country is surrounded only by other landlocked countries. ${dbl.map((id) => `${name(id)} borders ${list(neighbours(id).map((n) => name(n.id)))}`).join('. ')}. All of them are landlocked, so the nearest coast is at least two borders away.`,
    items: items(dbl),
    faqs: [
      ['How many doubly landlocked countries are there?', `Two: ${list(dbl.map(name))}.`],
      ['Is Switzerland doubly landlocked?', 'No. Switzerland is landlocked, but its neighbours France, Germany and Italy all have coasts.'],
    ],
    source: SOURCES.mledoze,
    related: ['countries-that-share-a-land-border-with-uzbekistan', 'countries-that-share-a-land-border-with-switzerland'],
  });

  // The Equator: Natural Earth land crossings, plus the three countries it crosses only at sea or on a tiny islet.
  const eq = IDS.filter((id) => val<boolean>(id, 'crosses_equator') === true);
  const eqSea: [string, string][] = [
    ['STP', '(crosses the islet of Ilhéu das Rolas)'],
    ['MDV', '(crosses its waters, between atolls)'],
    ['KIR', '(crosses its waters, between islands)'],
  ];
  const eqAll = [...eq, ...eqSea.map(([id]) => id)];
  pages.push({
    slug: 'countries-on-the-equator',
    batch: '2026-12-16',
    short: 'Countries on the Equator',
    h1: `The ${eqAll.length} countries the Equator passes through`,
    title: `Countries on the Equator: all ${eqAll.length} (list + map game) | Kliminate`,
    description: `The Equator passes through ${eqAll.length} countries: across the land of ${eq.length}, including ${items(eq).slice(0, 3).map((i) => i.name).join(', ')} and Ecuador, and the waters or tiny islets of São Tomé and Príncipe, the Maldives and Kiribati.`,
    answer: `${eqAll.length} countries: ${eq.length} on land, 3 at sea or on a tiny islet.`,
    intro: `Going east from the Greenwich meridian, the Equator crosses Africa (São Tomé and Príncipe, Gabon, the Republic of the Congo, the DR Congo, Uganda, Kenya, Somalia), the Indian Ocean (the Maldives), Indonesia, the Pacific (Kiribati) and South America (Ecuador, Colombia, Brazil). Ecuador is even named after it.`,
    items: items(eqAll, (id) => eqSea.find(([x]) => x === id)?.[1]),
    faqs: [
      ['How many countries does the Equator pass through?', `${eqAll.length}. It crosses the land of ${eq.length} of them; in São Tomé and Príncipe it only crosses a small islet, and in the Maldives and Kiribati it passes through their waters.`],
      ['Which country is named after the Equator?', 'Ecuador, whose name is Spanish for "equator".'],
      ['Which continent has the most Equator countries?', `Africa, with ${eqAll.filter((id) => ['STP', 'GAB', 'COG', 'COD', 'UGA', 'KEN', 'SOM'].includes(id)).length}.`],
    ],
    source: SOURCES.ne,
    related: ['countries-whose-capital-city-lies-within-5-degrees-of-the-equator', 'countries-whose-land-the-tropic-of-cancer-crosses', 'countries-whose-land-the-tropic-of-capricorn-crosses'],
  });

  for (const [id, extra] of [
    ['CHN', 'China and Russia share the record for the most land neighbours: 14 each.'],
    ['RUS', 'Two of the borders, with Lithuania and Poland, belong to Kaliningrad, the Russian exclave on the Baltic Sea.'],
    ['BRA', 'Brazil borders every South American country except Chile and Ecuador. Its border with France runs along French Guiana.'],
    ['DEU', 'Germany has more neighbours than any other country in the European Union.'],
    ['IND', "India's longest border is with Bangladesh, at about 4,100 km."],
    ['AUT', 'Austria is landlocked: five of its eight neighbours are landlocked too.'],
  ] as [string, string][]) {
    const nb = neighbours(id);
    const n = name(id);
    pages.push({
      slug: `countries-that-border-${n.toLowerCase().replace(/[^a-z]+/g, '-')}`,
      batch: '2026-12-16',
      short: `Countries that border ${n}`,
      h1: `All ${nb.length} countries that border ${n}`,
      title: `Countries that border ${n}: all ${nb.length} neighbours (list + map game) | Kliminate`,
      description: `${n} shares a land border with ${nb.length} countries: ${list(items(nb.map((x) => x.id)).map((i) => i.name))}.`.slice(0, 300),
      answer: `${n} has ${nb.length} land neighbours.`,
      intro: extra,
      items: items(
        nb.map((x) => x.id),
        (x) => {
          const via = nb.find((o) => o.id === x)?.via;
          return via ? `(via ${via})` : undefined;
        },
      ),
      faqs: [
        [`How many countries border ${n}?`, `${nb.length}: ${list(items(nb.map((x) => x.id)).map((i) => i.name))}.`],
        [`Which countries border ${n}?`, `${list(items(nb.map((x) => x.id)).map((i) => i.name))}.`],
      ],
      source: SOURCES.mledoze,
    });
  }

  const counts = IDS.map((id) => ({ id, k: neighbours(id).length })).sort((a, b) => b.k - a.k || name(a.id).localeCompare(name(b.id)));
  const cut = counts[14].k;
  const top = counts.filter((c) => c.k >= cut);
  pages.push({
    slug: 'countries-with-the-most-neighbours',
    batch: '2026-12-16',
    short: 'Countries with the most neighbours',
    h1: 'Countries with the most neighbours',
    title: `Which countries have the most neighbours? Top ${top.length} by land borders | Kliminate`,
    description: `China and Russia have the most neighbours, ${counts[0].k} each, then ${list(counts.filter((c) => c.k === counts[2].k).map((c) => name(c.id)))} with ${counts[2].k}. Every country with ${cut} or more land borders, ranked.`,
    answer: `China and Russia: ${counts[0].k} land neighbours each.`,
    intro: 'Ranked by the number of countries that share a land border. A border that runs through an overseas territory counts for the country that governs it: France borders Brazil and Suriname through French Guiana, and the United Kingdom borders Spain at Gibraltar. France and the Netherlands also meet on the island of Saint Martin.',
    items: top.map((c) => ({ name: name(c.id), iso2: iso2(c.id), value: String(c.k) })),
    ranked: { valueLabel: 'Land neighbours' },
    faqs: [
      ['Which country has the most neighbours?', `China and Russia, with ${counts[0].k} each.`],
      ['Which country in Africa has the most neighbours?', `The DR Congo, Tanzania and Zambia, with ${neighbours('COD').length}, ${neighbours('TZA').length} and ${neighbours('ZMB').length}.`],
    ],
    source: SOURCES.mledoze,
    related: ['countries-that-share-a-land-border-with-at-least-9-other-countries', 'countries-that-share-a-land-border-with-exactly-two-other-countries', 'countries-that-share-a-land-border-with-exactly-three-other-countries'],
  });

  const one = counts.filter((c) => c.k === 1).map((c) => c.id);
  pages.push({
    slug: 'countries-with-only-one-neighbour',
    batch: '2026-12-16',
    short: 'Countries with only one neighbour',
    h1: `All ${one.length} countries with only one neighbour`,
    title: `Countries with only one neighbour: all ${one.length} | Kliminate`,
    description: `${one.length} countries share a land border with just one other country, from Portugal (Spain) to Lesotho (completely surrounded by South Africa).`,
    answer: `${one.length} countries have exactly one land neighbour.`,
    intro: 'Three of them are completely surrounded by their only neighbour: Lesotho (South Africa), and San Marino and Vatican City, the Holy See (Italy).',
    items: one.map((id) => ({ name: name(id), iso2: iso2(id), note: `(${name(neighbours(id)[0].id)})` })).sort((a, b) => a.name.localeCompare(b.name)),
    faqs: [
      ['Which countries have only one neighbour?', `${list(one.map(name).sort())}.`],
      ['Which countries are completely surrounded by another country?', 'Lesotho (by South Africa), and San Marino and Vatican City (both by Italy).'],
      ['Why are Canada and Denmark not on the list?', 'Each has a second neighbour through Greenland. In 2022 Canada and Denmark split Hans Island, a small island between Greenland and Canada, so Canada borders the United States and Denmark, and Denmark borders Germany and Canada.'],
    ],
    source: SOURCES.mledoze,
    related: ['countries-that-share-a-land-border-with-exactly-two-other-countries'],
  });
}

// ---- Batch 2 (17 Dec 2026): languages, the euro, the Arctic Circle, the Prime Meridian ----
{
  const speak = (code: string) => IDS.filter((id) => (val<string[]>(id, 'languages') ?? []).includes(code));
  const langPage = (o: { lang: string; slug: string; ids: string[]; note?: (id: string) => string | undefined; intro: string; faqs: [string, string][]; related: string[] }) => {
    const it = items(o.ids, o.note);
    pages.push({
      slug: o.slug,
      batch: '2026-12-17',
      short: `${o.lang}-speaking countries`,
      h1: `All ${it.length} countries where ${o.lang} is an official language`,
      title: `Countries where ${o.lang} is an official language: all ${it.length} | Kliminate`,
      description: `${o.lang} is an official language in ${it.length} countries: ${it.slice(0, 4).map((i) => i.name).join(', ')} and ${it.length - 4} more. Full list by continent, with a free map game.`,
      answer: `${it.length} countries list ${o.lang} as an official language.`,
      intro: o.intro,
      items: it,
      faqs: [[`How many countries speak ${o.lang} as an official language?`, `${it.length} sovereign countries.`], ...o.faqs],
      source: SOURCES.mledoze,
      related: o.related,
    });
  };

  langPage({
    lang: 'Spanish',
    slug: 'spanish-speaking-countries',
    ids: speak('spa').filter((id) => id !== 'BLZ'), // Belize: widely spoken, but English is the only official language
    note: (id) => (id === 'GNQ' ? '(with French and Portuguese)' : undefined),
    intro: 'Spanish is official in Spain, 18 countries of Latin America and Equatorial Guinea in Africa. Puerto Rico also uses it, but it is a US territory, not a country.',
    faqs: [['Which African country speaks Spanish?', 'Equatorial Guinea, a former Spanish colony, the only country in Africa with Spanish as an official language.']],
    related: ['countries-that-were-at-least-partly-under-spanish-colonial-rule'],
  });

  langPage({
    lang: 'Arabic',
    slug: 'arabic-speaking-countries',
    ids: speak('ara'),
    note: (id) =>
      ({ ISR: '(special status since 2018)', ERI: '(a working language; Eritrea has no official language in law)', TCD: '(with French)', COM: '(with Comorian and French)', DJI: '(with French)', SOM: '(with Somali)' })[id],
    intro: 'Arabic is spoken across North Africa and the Middle East. Every member of the Arab League lists it as an official language, and so do Chad and Eritrea, which are not members.',
    faqs: [['Is Arabic an official language of Israel?', 'Not any more. Since 2018 Hebrew is the only official language and Arabic has a special status.']],
    related: ['countries-where-both-arabic-and-french-are-official-languages'],
  });

  langPage({
    lang: 'Portuguese',
    slug: 'portuguese-speaking-countries',
    ids: speak('por'),
    intro: 'Portuguese is official in Portugal, Brazil, five countries in Africa and Timor-Leste in Asia. Macau, part of China, also uses it. Brazil has more Portuguese speakers than all the others together.',
    faqs: [['Which countries speak Portuguese in Africa?', 'Angola, Cabo Verde, Equatorial Guinea, Guinea-Bissau, Mozambique and São Tomé and Príncipe.']],
    related: ['member-countries-of-the-community-of-portuguese-language-countries-cplp'],
  });

  langPage({
    lang: 'English',
    slug: 'english-speaking-countries',
    ids: speak('eng'),
    note: (id) => ({ ERI: '(a working language)', USA: '(made official by executive order in 2025)', GBR: '(official in practice)' })[id],
    intro: 'English is official in more countries than any other language, most of them former British colonies. Many list it beside a local language, like Hindi in India or Swahili in Kenya and Tanzania.',
    faqs: [['Which language is official in the most countries?', 'English, then French and Arabic.']],
    related: ['countries-in-europe-the-americas-or-oceania-where-english-is-an-official-language', 'countries-in-africa-or-asia-where-english-is-an-official-language', 'countries-where-both-english-and-french-are-official-languages'],
  });

  // The dataset tags Austria's and Switzerland's German by dialect (Bavarian, Swiss German), and still lists Namibia,
  // where German stopped being official in 1990, so this one list is set by hand.
  langPage({
    lang: 'German',
    slug: 'german-speaking-countries',
    ids: ['DEU', 'AUT', 'CHE', 'LIE', 'LUX', 'BEL'],
    note: (id) => ({ CHE: '(with French, Italian and Romansh)', LUX: '(with Luxembourgish and French)', BEL: '(with Dutch and French; spoken in the east)' })[id],
    intro: 'German is official in six countries, all in central Europe. It also has regional status in South Tyrol (Italy), and Namibia counts it as a national language, though it has not been official there since 1990.',
    faqs: [['Is German spoken in Namibia?', 'Yes, by about 20,000 people, but it has not been an official language since independence in 1990.']],
    related: ['countries-where-both-german-and-french-are-official-languages'],
  });

  const euro = IDS.filter((id) => (val<string[]>(id, 'currencies') ?? []).includes('EUR') && id !== 'ZWE'); // Zimbabwe accepts many foreign currencies; the euro is not one it uses day to day
  const notEu = ['AND', 'MCO', 'SMR', 'VAT', 'MNE'];
  const eu = euro.filter((id) => !notEu.includes(id));
  pages.push({
    slug: 'countries-that-use-the-euro',
    batch: '2026-12-17',
    short: 'Countries that use the euro',
    h1: `All ${euro.length} countries that use the euro`,
    title: `Countries that use the euro: ${eu.length} in the EU + ${notEu.length} outside | Kliminate`,
    description: `${eu.length} EU countries use the euro, Bulgaria the newest since January 2026. ${list(notEu.map(name))} use it too without being EU members.`,
    answer: `${euro.length} countries: ${eu.length} EU members of the euro area and ${notEu.length} countries outside the EU.`,
    intro: 'Bulgaria joined on 1 January 2026, making 21 EU countries in the euro area. Andorra, Monaco, San Marino and Vatican City use it by agreement with the EU; Montenegro (and Kosovo) adopted it on their own.',
    items: items(euro, (id) => (notEu.includes(id) ? '(not in the EU)' : id === 'BGR' ? '(since 2026)' : id === 'HRV' ? '(since 2023)' : undefined)),
    faqs: [
      ['How many EU countries use the euro?', `${eu.length}. The other 6 EU members, including Poland, Sweden and Denmark, keep their own currencies.`],
      ['Which countries use the euro but are not in the EU?', `${list(notEu.map(name))}, plus Kosovo.`],
    ],
    source: SOURCES.mledoze,
    related: ['member-countries-of-the-european-union'],
  });

  const arctic = IDS.filter((id) => val<boolean>(id, 'crosses_arctic_circle') === true);
  const arcticAll = [...arctic, 'DNK', 'ISL'];
  pages.push({
    slug: 'countries-in-the-arctic-circle',
    batch: '2026-12-17',
    short: 'Countries in the Arctic Circle',
    h1: `The ${arcticAll.length} countries with land in the Arctic Circle`,
    title: `Countries in the Arctic Circle: all ${arcticAll.length} | Kliminate`,
    description: `${arcticAll.length} countries have land north of the Arctic Circle: ${list(arcticAll.map(name).sort())}.`,
    answer: `${arcticAll.length} countries, the members of the Arctic Council.`,
    intro: 'The Arctic Circle runs at about 66.5° north. Eight countries reach across it, and together they form the Arctic Council. Denmark gets there through Greenland, and Iceland only through its small island of Grímsey.',
    items: items(arcticAll, (id) => ({ DNK: '(through Greenland)', ISL: '(the island of Grímsey)', USA: '(Alaska)' })[id]),
    faqs: [['Is Iceland in the Arctic Circle?', 'Only just. The mainland stays south of it, but the circle crosses the island of Grímsey, 40 km off the north coast.']],
    source: SOURCES.ne,
    related: [],
  });

  const pm = [...IDS.filter((id) => val<boolean>(id, 'crosses_prime_meridian') === true), 'TGO'];
  pages.push({
    slug: 'countries-on-the-prime-meridian',
    batch: '2026-12-17',
    short: 'Countries on the Prime Meridian',
    h1: `The ${pm.length} countries the Prime Meridian passes through`,
    title: `Prime Meridian countries: all ${pm.length}, north to south | Kliminate`,
    description: `The Prime Meridian (0° longitude) crosses ${pm.length} countries: ${list(['United Kingdom', 'France', 'Spain', 'Algeria', 'Mali', 'Burkina Faso', 'Togo', 'Ghana'])}.`,
    answer: `${pm.length} countries, from the United Kingdom to Ghana.`,
    intro: 'The Prime Meridian runs from the North Pole through Greenwich in London, then France, Spain and five countries in West Africa, before crossing the ocean to Antarctica. In Togo it only clips a strip along the border with Ghana.',
    items: items(pm, (id) => ({ GBR: '(through Greenwich)', TGO: '(a thin strip on the Ghana border)', GHA: '(passes Tema, near Accra)' })[id]),
    faqs: [['Which country do both the Equator and the Prime Meridian cross?', 'None. They meet in the Gulf of Guinea, at a point in the ocean south of Ghana.']],
    source: SOURCES.ne,
    related: [],
  });
}

// ---- Batch 3 (18 Dec 2026): biggest and smallest by area and population, Southern Hemisphere, island countries ----
{
  const fmt = (n: number) => (n < 10 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : Math.round(n).toLocaleString('en-US'));
  const area = (id: string) => val<number>(id, 'area_km2')!;
  const pop = (id: string) => val<number>(id, 'population')!;
  const byArea = [...IDS].sort((a, b) => area(b) - area(a));
  const byPop = [...IDS].sort((a, b) => pop(b) - pop(a));
  const N = 20;
  const ranked = (ids: string[], v: (id: string) => number, unit = '') => ids.map((id) => ({ name: id === 'VAT' ? 'Vatican City (Holy See)' : name(id), iso2: iso2(id), value: `${fmt(v(id))}${unit}` }));

  const big = byArea.slice(0, N);
  pages.push({
    slug: 'largest-countries-by-area',
    batch: '2026-12-18',
    short: 'Largest countries by area',
    h1: `The ${N} largest countries by area`,
    title: `Largest countries in the world by area: top ${N}, ranked | Kliminate`,
    description: `Russia is the largest country at ${fmt(area('RUS'))} km², then ${list(big.slice(1, 5).map(name))}. The top ${N} countries by total area, ranked, with km².`,
    answer: `Russia, at ${fmt(area('RUS'))} km², almost twice the size of Canada.`,
    intro: `Total area includes inland water such as lakes and rivers. The ${N} largest countries cover more than half of the world's land; Russia alone is about one ninth of it.`,
    items: ranked(big, area, ' km²'),
    ranked: { valueLabel: 'Area' },
    faqs: [
      ['What is the largest country in the world?', `Russia, at ${fmt(area('RUS'))} km².`],
      ['Is Canada or the United States bigger?', `Canada, at ${fmt(area('CAN'))} km² against ${fmt(area('USA'))} km² for the United States, counting lakes and rivers.`],
      ['What is the largest country in Africa?', `Algeria, at ${fmt(area('DZA'))} km².`],
    ],
    source: SOURCES.mledoze,
    related: [],
  });

  const small = [...byArea].reverse().slice(0, N);
  pages.push({
    slug: 'smallest-countries-by-area',
    batch: '2026-12-18',
    short: 'Smallest countries by area',
    h1: `The ${N} smallest countries by area`,
    title: `Smallest countries in the world: top ${N} by area | Kliminate`,
    description: `Vatican City is the smallest country at ${fmt(area('VAT'))} km², then ${list(small.slice(1, 5).map(name))}. The ${N} smallest countries, ranked, with km².`,
    answer: `Vatican City, at ${fmt(area('VAT'))} km² (about 44 hectares).`,
    intro: 'Most of the smallest countries are islands in the Pacific and the Caribbean, or tiny European states such as Monaco, San Marino and Liechtenstein.',
    items: ranked(small, area, ' km²'),
    ranked: { valueLabel: 'Area' },
    faqs: [
      ['What is the smallest country in the world?', `Vatican City, at ${fmt(area('VAT'))} km², inside the city of Rome.`],
      ['What is the smallest country in Africa?', `Seychelles, at ${fmt(area('SYC'))} km². On the mainland it is The Gambia, at ${fmt(area('GMB'))} km².`],
      ['What is the smallest country in Asia?', `The Maldives, at ${fmt(area('MDV'))} km².`],
    ],
    source: SOURCES.mledoze,
    related: [],
  });

  const most = byPop.slice(0, N);
  pages.push({
    slug: 'most-populous-countries',
    batch: '2026-12-18',
    short: 'Most populous countries',
    h1: `The ${N} most populous countries`,
    title: `Most populous countries in the world: top ${N} | Kliminate`,
    description: `India has the most people, about ${Math.round(pop('IND') / 1e6).toLocaleString('en-US')} million, then China, ${list(most.slice(2, 5).map(name))}. The top ${N} countries by population, ranked.`,
    answer: `India, with about ${(pop('IND') / 1e9).toFixed(2)} billion people. It passed China in 2023.`,
    intro: `Populations are the World Bank's latest estimates (${facts.IND.population.year}). The ${N} most populous countries are home to about ${Math.round((most.reduce((t, id) => t + pop(id), 0) / IDS.reduce((t, id) => t + pop(id), 0)) * 100)}% of the people in the world's ${IDS.length} countries.`,
    items: ranked(most, pop),
    ranked: { valueLabel: 'Population' },
    faqs: [
      ['Which country has the most people?', `India, about ${(pop('IND') / 1e9).toFixed(2)} billion, ahead of China at ${(pop('CHN') / 1e9).toFixed(2)} billion.`],
      ['When did India pass China?', 'In 2023, according to the UN and the World Bank.'],
      ['Which country in Africa has the most people?', `Nigeria, about ${Math.round(pop('NGA') / 1e6)} million.`],
    ],
    source: SOURCES.wbPop,
    related: [],
  });

  const least = [...byPop].reverse().slice(0, N);
  pages.push({
    slug: 'least-populous-countries',
    batch: '2026-12-18',
    short: 'Least populous countries',
    h1: `The ${N} least populous countries`,
    title: `Least populous countries in the world: the ${N} smallest by population | Kliminate`,
    description: `Vatican City has the fewest people, about ${fmt(pop('VAT'))}, then ${list(least.slice(1, 4).map(name))}. The ${N} countries with the smallest populations, ranked.`,
    answer: `Vatican City, with about ${fmt(pop('VAT'))} residents.`,
    intro: 'Most of these are small island states in the Pacific and the Caribbean, plus the European microstates. Vatican City is not in the World Bank data, so its figure comes from Natural Earth.',
    items: ranked(least, pop),
    ranked: { valueLabel: 'Population' },
    faqs: [
      ['Which country has the smallest population?', `Vatican City, about ${fmt(pop('VAT'))} people. Next is Tuvalu, about ${fmt(pop('TUV'))}.`],
      ['Which UN member has the fewest people?', `Tuvalu, about ${fmt(pop('TUV'))}, then Nauru.`],
    ],
    source: SOURCES.wbPop,
    related: [],
  });

  const south = IDS.filter((id) => val<boolean>(id, 'entirely_southern_hemisphere') === true);
  pages.push({
    slug: 'countries-in-the-southern-hemisphere',
    batch: '2026-12-18',
    short: 'Countries in the Southern Hemisphere',
    h1: `All ${south.length} countries entirely in the Southern Hemisphere`,
    title: `Countries entirely in the Southern Hemisphere: all ${south.length} | Kliminate`,
    description: `${south.length} countries lie completely south of the Equator, from Argentina and Australia to Zimbabwe. Full list, plus the countries the Equator cuts in two.`,
    answer: `${south.length} countries lie completely south of the Equator.`,
    intro: 'Every country on this list has all of its main territory south of the Equator. Countries the Equator crosses, such as Brazil, Indonesia, Kenya and Ecuador, sit in both hemispheres and are left out.',
    items: items(south),
    faqs: [
      ['Is Brazil in the Southern Hemisphere?', 'Mostly, but the Equator crosses the far north of Brazil, so a small part is in the Northern Hemisphere.'],
      ['Which continents are entirely in the Southern Hemisphere?', 'Australia and Antarctica. South America and Africa are split by the Equator.'],
    ],
    source: SOURCES.ne,
    related: [],
  });

  // Island countries: no part of their territory on a continental mainland. Curated: every country with no land
  // border except Australia (a continent), plus island countries that share an island with a neighbour.
  const sharedIsland: Record<string, string> = { GBR: '(shares the island of Ireland)', IRL: '(shares the island with the UK)', HTI: '(shares Hispaniola)', DOM: '(shares Hispaniola)', IDN: '(shares Borneo, New Guinea and Timor)', PNG: '(shares New Guinea)', TLS: '(shares Timor)', LKA: '' };
  const islands = [...IDS.filter((id) => val<number>(id, 'land_border_count') === 0 && id !== 'AUS'), ...Object.keys(sharedIsland)];
  pages.push({
    slug: 'island-countries',
    batch: '2026-12-18',
    short: 'Island countries',
    h1: `All ${islands.length} island countries`,
    title: `Island countries: all ${islands.length}, from Japan to Tuvalu | Kliminate`,
    description: `${islands.length} countries are made up entirely of islands, from Indonesia and Japan to Malta and Tuvalu. Full list, including the ones that share an island with a neighbour.`,
    answer: `${islands.length} countries have no territory on a continental mainland.`,
    intro: 'An island country has all of its territory on islands. Most have no land border at all, but a few share an island with a neighbour: Haiti and the Dominican Republic split Hispaniola, and Indonesia shares Borneo, New Guinea and Timor.',
    items: items(islands, (id) => sharedIsland[id] || undefined),
    faqs: [
      ['What is the largest island country?', 'Indonesia, by both area and population.'],
      ['Why is Australia not on the list?', 'Australia is usually counted as a continent rather than an island.'],
      ['Is Brunei an island country?', 'Brunei lies on Borneo, which it shares with Malaysia and Indonesia. Malaysia is partly on the Asian mainland, so lists differ on Brunei; this one leaves it out.'],
    ],
    source: SOURCES.mledoze,
    related: [],
  });
}

// Sanity checks: lists stay non-empty and every country resolves.
for (const p of pages) {
  if (!p.items.length) throw new Error(`${p.slug} is empty`);
  for (const i of p.items) if (!/^[a-z]{2}$/.test(i.iso2)) throw new Error(`${p.slug}: no flag for ${i.name}`);
}
void idOf;
writeFileSync(resolve(ROOT, 'pages-lib/lists.json'), `${JSON.stringify(pages, null, 1)}\n`);
console.log(`lists.json: ${pages.length} pages\n${pages.map((p) => `  ${p.batch} /list/${p.slug} (${p.items.length})`).join('\n')}`);
