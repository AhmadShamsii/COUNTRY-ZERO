# Data sources

Country facts and challenge answers come only from the published datasets below and from deterministic code. No language model is a source of facts or answers.

| Source | Used for | License |
|---|---|---|
| Natural Earth 1:50m Admin 0 countries, 1:10m disputed areas | Map geometry, economy group | Public domain |
| UN Statistics Division M49 (via datasets/country-codes) | Codes; least developed, landlocked developing and small island developing state groups | ODC-PDDL |
| mledoze/countries | Area, landlocked status, land border count, languages, currencies, calling codes | ODbL 1.0 |
| World Bank WDI population and GDP (via datasets/population, datasets/gdp) | Population, GDP, GDP per capita | CC BY 4.0 |
| Our World in Data energy and CO₂ datasets | Electricity mix (nuclear, renewables, coal, fossil, hydro) and CO₂ per capita | CC BY 4.0 |
| flag-icons (lipis/flag-icons) | Flag images in `public/flags`, copied by `scripts/copy-flags.mjs` | MIT |
| Derived in `scripts/build-data.ts` | Population density, GDP per capita, 10-year population change | n/a |

Each fact row records its source, reference period and retrieval date. The `data_sources` table lists the same sources, and each question cites its source and reference period. Players see these on the review screen. Player-facing links point at the publisher's own pages (for example https://ourworldindata.org/energy). Sources that are only available as code repositories (such as mledoze/countries) are shown by name and period without a link; the repository address is kept as internal provenance for admins.

## Pipeline

```
scripts/fetch-data.sh      → data/raw/*          (downloads, not committed)
pnpm data:build            → src/data/countries.json, data/generated/facts.json
pnpm tiles:build           → public/map/world.pmtiles
pnpm seed:sql              → supabase/seed.sql
pnpm challenges:generate   → supabase/seed-challenges.sql
```

## Country registry

- **Playable (195):** 193 UN member states, plus the Holy See (mapped to Vatican City geometry) and the State of Palestine (Natural Earth `PSX`). See `data/registry/source.ts`.
- **Visible but disabled:** territories, dependencies and partially recognised states (for example Greenland, Kosovo, Taiwan, Western Sahara). Clicking one explains why it is not playable.
- **Continents:** every playable country belongs to exactly one of four groups. The assignments are listed in `data/registry/source.ts` and checked by a database constraint.

## Questions

Seed questions live in `data/questions/seed-questions.ts`. A question is either an explicit country list or a rule over a fact attribute (for example `population > 100,000,000`). Rules are resolved identically in TypeScript and SQL; test DB-QST-02 checks this for every seed question. A country with no data for the attribute is "unknown", never a non-match. The generator never uses a question that has unknown values for countries still in play.
