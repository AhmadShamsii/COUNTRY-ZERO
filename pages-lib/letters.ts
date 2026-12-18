/**
 * /countries-that-start-with and /countries-that-start-with/<letter>: "countries that start with A"
 * answer pages, one per letter (including letters no country starts with, which people also search).
 * The 195 playable countries (193 UN members + 2 observers), English short names. Standalone HTML.
 */
/** The 195 countries with UN sub-region and population, cut from src/data/countries.json + data/generated/facts.json (kept small: Functions bundle). */
import basic from "./countries-basic.json";
import { crumbs, doc, esc, slugify } from "./quiz";

export interface LetterCountry {
  /** Name people search for ("Palestine", "Vatican City"). */
  name: string;
  /** Name the /country hub is keyed by ("State of Palestine", "Holy See"). */
  hub: string;
  iso2: string;
  continent: string;
  population: number | null;
}

/** Continent from the UN M49 sub-region (North America includes Central America and the Caribbean). */
const continentOf = (r: string): string => {
  if (/Africa/.test(r)) return "Africa";
  if (/Asia/.test(r)) return "Asia";
  if (/Europe/.test(r)) return "Europe";
  if (r === "South America") return "South America";
  if (/America|Caribbean/.test(r)) return "North America";
  if (/Australia|Melanesia|Micronesia|Polynesia/.test(r)) return "Oceania";
  return "";
};
const continentName = (c: string) => c;

const SEARCH_NAME: Record<string, string> = {
  "State of Palestine": "Palestine",
  "Holy See": "Vatican City",
};

/** Sort key: "The Bahamas" files under B, accents fold (Côte d'Ivoire under C). */
const key = (name: string) =>
  name
    .replace(/^the\s+/i, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();

export const COUNTRIES: LetterCountry[] = (
  basic as {
    name: string;
    iso2: string;
    region: string;
    population: number | null;
  }[]
)
  .map((c) => ({
    name: SEARCH_NAME[c.name] ?? c.name,
    hub: c.name,
    iso2: c.iso2,
    continent: continentOf(c.region),
    population: c.population,
  }))
  .sort((a, b) => key(a.name).localeCompare(key(b.name)));

export const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");
export const byLetter = (l: string) =>
  COUNTRIES.filter((c) => key(c.name).startsWith(l.toUpperCase()));
export const LETTER_PATHS = [
  "/countries-that-start-with",
  ...LETTERS.map((l) => `/countries-that-start-with/${l}`),
];

const fmt = (n: number) =>
  n >= 1e6
    ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)} million`
    : n.toLocaleString("en-US");
const list = (a: string[]) =>
  a.length <= 1
    ? a.join("")
    : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
const cta = (l: string) =>
  `<a class="cta" href="/?utm_source=seo&amp;utm_medium=letters&amp;utm_campaign=${l}">Can you find them on a map? Play Kliminate, free →</a>`;
const nav = (cur?: string) =>
  `<p style="display:flex;flex-wrap:wrap;gap:6px 10px;font-weight:700">${LETTERS.map(
    (l) =>
      l === cur
        ? `<span>${l.toUpperCase()}</span>`
        : `<a href="/countries-that-start-with/${l}">${l.toUpperCase()}</a>`,
  ).join("")}</p>`;

const ranked = () =>
  LETTERS.map((x) => [x.toUpperCase(), byLetter(x).length] as const).sort(
    (a, b) => b[1] - a[1],
  );
const RANK_TEXT = () => {
  const r = ranked();
  return `${r[0][0]}, with ${r[0][1]} countries, followed by ${r[1][0]} (${r[1][1]}) and ${r[2][0]} (${r[2][1]}).`;
};

export function letterTitle(l: string): string {
  const n = byLetter(l).length;
  const L = l.toUpperCase();
  return n
    ? `Countries that start with ${L}: all ${n}, with map and flags`
    : `Countries that start with ${L}: there are none`;
}

export function letterPage(l: string): string {
  const L = l.toUpperCase();
  const cs = byLetter(l);
  const n = cs.length;
  const names = cs.map((c) => c.name);
  const answer = n
    ? `There ${n === 1 ? "is 1 country" : `are ${n} countries`} whose name starts with ${L}: ${list(names)}.`
    : `No country in the world starts with ${L}. None of the 193 UN member states or the 2 observer states (Palestine and Vatican City) has a short English name beginning with ${L}.`;
  const conts = new Map<string, number>();
  cs.forEach((c) => conts.set(c.continent, (conts.get(c.continent) ?? 0) + 1));
  const withPop = cs
    .filter((c) => c.population != null)
    .sort((a, b) => b.population! - a.population!);
  const longest = [...cs].sort((a, b) => b.name.length - a.name.length)[0];
  const facts: string[] = [];
  if (n > 1 && withPop.length > 1)
    facts.push(
      `The most populous is ${withPop[0].name} (${fmt(withPop[0].population!)} people); the least populous is ${withPop[withPop.length - 1].name} (${fmt(withPop[withPop.length - 1].population!)}).`,
    );
  if (conts.size)
    facts.push(
      `By continent: ${[...conts]
        .sort((a, b) => b[1] - a[1])
        .map(([c, k]) => `${k} in ${continentName(c)}`)
        .join(", ")}.`,
    );
  if (n > 2 && longest)
    facts.push(
      `The longest name is ${longest.name} (${longest.name.replace(/[^A-Za-z]/g, "").length} letters).`,
    );
  const the = cs.filter((c) => /^the\s/i.test(c.name));
  if (the.length)
    facts.push(
      `${list(the.map((c) => c.name))} ${the.length > 1 ? "are" : "is"} listed under ${L} because the "The" is usually ignored.`,
    );
  const table = n
    ? `<table style="width:100%;border-collapse:collapse;margin-top:8px"><thead><tr><th align="left">Country</th><th align="left">Continent</th><th align="right">Population</th></tr></thead><tbody>${cs
        .map(
          (c) =>
            `<tr style="border-top:1px solid #0c172622"><td style="padding:6px 0;display:flex;gap:8px;align-items:center"><img src="/flags/${c.iso2}.svg" alt="" loading="lazy" width="24" height="18"><a href="/country/${slugify(c.hub)}">${esc(c.name)}</a></td><td>${esc(continentName(c.continent))}</td><td align="right">${c.population != null ? esc(fmt(c.population)) : ""}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : "";
  const RANK = RANK_TEXT();
  const qa: [string, string][] = [
    [
      `How many countries start with ${L}?`,
      n ? `${n}: ${list(names)}.` : `None. No country starts with ${L}.`,
    ],
    ...(n
      ? ([
          [
            `What is the biggest country that starts with ${L}?`,
            withPop.length ? `By population, ${withPop[0].name}.` : names[0],
          ],
        ] as [string, string][])
      : []),
    [`Which letter do the most countries start with?`, RANK],
  ];
  const body = `<p class="muted"><a href="/countries-that-start-with">Countries A-Z</a> › ${L}</p>
<h1>${n ? `All ${n} countries that start with ${L}` : `Countries that start with ${L}`}</h1>
<div class="answer"><strong>${esc(answer)}</strong></div>
${table}
${facts.length ? `<h2>Quick facts</h2><ul>${facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
${cta(l)}
<p>In <strong>Kliminate</strong>, a free daily geography game, each round gives a clue and you tap every matching country on the world map to eliminate it. The last country standing is the hidden one. New puzzle every day, no sign-up.</p>
<h2>Countries by first letter</h2>${nav(l)}
<h2>Frequently asked questions</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}
<p class="muted">Counts the 193 UN member states plus the 2 UN observer states, by common English short name.</p>`;
  return doc({
    path: `/countries-that-start-with/${l}`,
    title: letterTitle(l),
    description: answer.slice(0, 300),
    body,
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        crumbs([
          ["Countries A-Z", "/countries-that-start-with"],
          [L, `/countries-that-start-with/${l}`],
        ]),
        {
          "@type": "FAQPage",
          mainEntity: qa.map(([q, a]) => ({
            "@type": "Question",
            name: q,
            acceptedAnswer: { "@type": "Answer", text: a },
          })),
        },
      ],
    },
  });
}

export function lettersIndexPage(): string {
  const counts = LETTERS.map((l) => [l, byLetter(l).length] as const);
  const empty = counts.filter(([, k]) => !k).map(([l]) => l.toUpperCase());
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  const body = `<h1>Countries by first letter, A to Z</h1>
<div class="answer"><strong>All ${COUNTRIES.length} countries sorted by the letter they start with. ${top[0].toUpperCase()} has the most (${top[1]}); no country starts with ${empty.join(" or ")}.</strong></div>
<ul class="related">${counts.map(([l, k]) => `<li><a href="/countries-that-start-with/${l}">Countries that start with ${l.toUpperCase()}</a> <span class="muted">(${k})</span></li>`).join("")}</ul>
${cta("index")}`;
  return doc({
    path: "/countries-that-start-with",
    title: "Countries that start with each letter, A to Z (all 195)",
    description: `Every country in the world by first letter, A to Z, with flags, continents and population. ${top[0].toUpperCase()} has the most countries; none start with ${empty.join(" or ")}.`,
    body,
  });
}
