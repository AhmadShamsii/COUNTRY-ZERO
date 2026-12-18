/**
 * Tournament map pages: "which countries are in the 2027 AFC Asian Cup", published before kick-off.
 * Hand-checked facts with a source, standalone HTML like the /quiz pages.
 */
import { COUNTRIES } from "./letters";
import { doc, esc, slugify } from "./quiz";

export const EVENT_PATHS = ["/asian-cup-2027-countries"];

const find = (name: string) => {
  const c = COUNTRIES.find((x) => x.name === name);
  if (!c) throw new Error(`unknown country ${name}`);
  return c;
};

/** Source: 2027 AFC Asian Cup (Wikipedia, checked 18 Dec 2026). Draw held 9 May 2026. */
export const ASIAN_CUP_2027: [string, string[]][] = [
  ["A", ["Saudi Arabia", "Kuwait", "Oman", "Palestine"]],
  ["B", ["Uzbekistan", "Bahrain", "North Korea", "Jordan"]],
  ["C", ["Iran", "Syria", "Kyrgyzstan", "China"]],
  ["D", ["Australia", "Tajikistan", "Iraq", "Singapore"]],
  ["E", ["South Korea", "United Arab Emirates", "Vietnam", "Yemen"]],
  ["F", ["Japan", "Qatar", "Thailand", "Indonesia"]],
];

export function asianCupPage(): string {
  const teams = ASIAN_CUP_2027.flatMap(([, t]) => t);
  const flag = (n: string) =>
    `<li><img src="/flags/${find(n).iso2}.svg" alt="" loading="lazy" width="24" height="18"><a href="/country/${slugify(find(n).hub)}">${esc(n)}</a></li>`;
  const qa: [string, string][] = [
    [
      "Which countries are in the 2027 AFC Asian Cup?",
      `24 teams: ${teams.join(", ")}.`,
    ],
    [
      "When and where is the 2027 Asian Cup?",
      "In Saudi Arabia, from 7 January to 5 February 2027, at 8 stadiums in Riyadh, Jeddah and Khobar.",
    ],
    [
      "Why is Australia in the Asian Cup?",
      "Australia moved from the Oceania Football Confederation to the Asian Football Confederation (AFC) in 2006, so it plays Asian competitions even though it is not in Asia.",
    ],
    [
      "Which Asian Cup teams share a land border?",
      "Several: Saudi Arabia borders Kuwait, Jordan, Iraq, Qatar, the UAE, Oman and Yemen; China borders North Korea, Vietnam, Kyrgyzstan and Tajikistan; Iraq borders Iran, Syria, Jordan, Kuwait and Saudi Arabia.",
    ],
  ];
  const body = `<p class="muted"><a href="/">Kliminate</a> › Asian Cup 2027</p>
<h1>2027 Asian Cup: all 24 countries, by group</h1>
<div class="answer"><strong>24 national teams play the 2027 AFC Asian Cup in Saudi Arabia, 7 January to 5 February 2027.</strong> The top two in each group and the four best third-placed teams reach the round of 16.</div>
${ASIAN_CUP_2027.map(([g, t]) => `<h2>Group ${g}</h2><ul class="countries">${t.map(flag).join("")}</ul>`).join("\n")}
<h2>Can you find all 24 on a map?</h2>
<p>They stretch from Jordan and Syria on the Mediterranean side to Japan and Australia in the Pacific. In <strong>Kliminate</strong>, a free daily geography game, each round gives a clue and you tap every matching country on the world map. New puzzle every day, no sign-up.</p>
<a class="cta" href="/?utm_source=seo&amp;utm_medium=event&amp;utm_campaign=asian-cup-2027">Play today's Kliminate puzzle, free →</a>
<h2>Frequently asked questions</h2>${qa.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}
<p class="muted">Source: <a href="https://en.wikipedia.org/wiki/2027_AFC_Asian_Cup" rel="nofollow noopener">2027 AFC Asian Cup, Wikipedia</a> (groups after the 9 May 2026 draw).</p>`;
  return doc({
    path: "/asian-cup-2027-countries",
    title: "Asian Cup 2027 countries: all 24 teams by group, on a map",
    description: `All 24 countries in the 2027 AFC Asian Cup (Saudi Arabia, 7 Jan-5 Feb 2027) by group: ${teams.slice(0, 8).join(", ")} and more.`,
    body,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: qa.map(([q, a]) => ({
        "@type": "Question",
        name: q,
        acceptedAnswer: { "@type": "Answer", text: a },
      })),
    },
  });
}
