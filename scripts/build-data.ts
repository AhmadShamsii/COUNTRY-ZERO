/**
 * Builds the canonical country registry and the country fact table from the
 * raw source datasets in data/raw (see scripts/fetch-data.sh).
 *
 * Outputs:
 *   src/data/countries.json        public registry used by the app (no answers)
 *   data/generated/facts.json      attribute values with per-value sources (server only)
 *
 * No value in these files is typed in by hand: every fact comes from a cited dataset.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  UN_MEMBER_STATES,
  UN_OBSERVER_STATES,
  GEOMETRY_ID_OVERRIDES,
  NAME_OVERRIDES,
  CONTESTED_STATES,
  SPECIAL_AREAS,
  ANTARCTICA,
  DISPUTED_OVERLAYS,
  CONTINENT_FROM_M49,
} from '../data/registry/source';
import { buildExtraFacts, EXTRA_REPORT } from './lib/extra-facts';

const ROOT = resolve(import.meta.dirname, '..');
const RAW = resolve(ROOT, 'data/raw');
const RETRIEVED = readFileSync(resolve(RAW, 'RETRIEVED_AT'), 'utf8').trim();

type Json = Record<string, any>;
const readJson = (f: string): any => JSON.parse(readFileSync(resolve(RAW, f), 'utf8'));

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [head, ...rest] = rows;
  return rest.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const readCsv = (f: string) => parseCsv(readFileSync(resolve(RAW, f), 'utf8'));

const PLAYABLE = [...UN_MEMBER_STATES, ...UN_OBSERVER_STATES];
if (UN_MEMBER_STATES.length !== 193) throw new Error(`Expected 193 UN members, got ${UN_MEMBER_STATES.length}`);
if (new Set(PLAYABLE).size !== 195) throw new Error('Duplicate ids in playable list');

const mledoze: Json[] = readJson('mledoze-countries.json');
const mByA3 = new Map(mledoze.map((c) => [c.cca3, c]));
const m49 = new Map(readCsv('country-codes.csv').map((r) => [r['ISO3166-1-Alpha-3'], r]));
const ne = readJson('ne_50m_admin_0_countries.geojson').features as Json[];
const neByA3 = new Map(ne.map((f) => [f.properties.ADM0_A3, f.properties]));

const LANGS = { es: 'spa', fr: 'fra', de: 'deu', pt: 'por', ar: 'ara' } as const;

function normalize(s: string) {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// ---------------------------------------------------------------- registry
interface RegistryEntry {
  id: string;
  iso2: string | null;
  isoNumeric: string | null;
  name: string;
  names: Record<string, string>;
  aliases: string[];
  continent: string | null;
  entityType: 'un_member_state' | 'un_observer_state' | 'contested_state' | 'territory' | 'antarctica' | 'special_area' | 'disputed_area';
  playable: boolean;
  exclusion: null | { code: string; sovereign?: string; note?: string };
  geometryId: string;
  featureId: number;
  label: [number, number];
}

const entries: RegistryEntry[] = [];
const usedGeometry = new Set<string>();
let fid = 1;

for (const id of PLAYABLE) {
  const m = mByA3.get(id);
  const r = m49.get(id);
  if (!m || !r) throw new Error(`Missing source rows for ${id}`);
  const geometryId = GEOMETRY_ID_OVERRIDES[id] ?? id;
  const n = neByA3.get(geometryId);
  if (!n) throw new Error(`Missing Natural Earth geometry for ${id} (${geometryId})`);
  usedGeometry.add(geometryId);
  const ov = NAME_OVERRIDES[id];
  const name = ov?.en ?? m.name.common;
  const names: Record<string, string> = { en: name };
  for (const [lang, key] of Object.entries(LANGS)) {
    names[lang] = ov?.i18n?.[lang] ?? m.translations?.[key]?.common ?? name;
  }
  const aliasSet = new Set<string>([m.name.common, m.name.official, ...(m.altSpellings ?? []).filter((a: string) => a.length > 2), ...(ov?.extraAliases ?? [])]);
  aliasSet.delete(name);
  const continent = CONTINENT_FROM_M49[r['Region Name']];
  if (!continent) throw new Error(`No continent for ${id}`);
  entries.push({
    id,
    iso2: m.cca2,
    isoNumeric: m.ccn3 ?? null,
    name,
    names,
    aliases: [...aliasSet].slice(0, 8),
    continent,
    entityType: UN_OBSERVER_STATES.includes(id) ? 'un_observer_state' : 'un_member_state',
    playable: true,
    exclusion: null,
    geometryId,
    featureId: fid++,
    label: [round(n.LABEL_X), round(n.LABEL_Y)],
  });
}

function round(x: number) {
  return Math.round(x * 1000) / 1000;
}

// Non-playable admin-0 entities drawn on the map
for (const f of ne) {
  const p = f.properties;
  const g = p.ADM0_A3 as string;
  if (usedGeometry.has(g)) continue;
  let entityType: RegistryEntry['entityType'] = 'territory';
  let code = 'territory';
  if (CONTESTED_STATES.has(g)) {
    entityType = 'contested_state';
    code = 'contested_state';
  } else if (ANTARCTICA.has(g)) {
    entityType = 'antarctica';
    code = 'antarctica';
  } else if (SPECIAL_AREAS.has(g)) {
    entityType = 'special_area';
    code = 'special_area';
  }
  const names: Record<string, string> = { en: p.NAME_EN };
  for (const lang of Object.keys(LANGS)) names[lang] = p[`NAME_${lang.toUpperCase()}`] || p.NAME_EN;
  entries.push({
    id: `X_${g}`,
    iso2: p.ISO_A2_EH && p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : null,
    isoNumeric: null,
    name: p.NAME_EN,
    names,
    aliases: [],
    continent: null,
    entityType,
    playable: false,
    exclusion: {
      code,
      sovereign: entityType === 'territory' ? p.SOVEREIGNT : undefined,
      note: p.NOTE_BRK && p.NOTE_BRK !== 'None' ? p.NOTE_BRK : undefined,
    },
    geometryId: g,
    featureId: fid++,
    label: [round(p.LABEL_X), round(p.LABEL_Y)],
  });
}

// Disputed overlays
const disputed = readJson('ne_10m_admin_0_disputed_areas.geojson').features as Json[];
for (const code of DISPUTED_OVERLAYS) {
  const f = disputed.find((d) => d.properties.BRK_A3 === code);
  if (!f) throw new Error(`Missing disputed area ${code}`);
  const p = f.properties;
  const names: Record<string, string> = { en: p.NAME_EN ?? p.NAME };
  for (const lang of Object.keys(LANGS)) names[lang] = p[`NAME_${lang.toUpperCase()}`] || names.en;
  entries.push({
    id: `D_${code}`,
    iso2: null,
    isoNumeric: null,
    name: names.en,
    names,
    aliases: [],
    continent: null,
    entityType: 'disputed_area',
    playable: false,
    exclusion: { code: 'disputed_area', note: p.NOTE_BRK && p.NOTE_BRK !== 'None' ? p.NOTE_BRK : undefined },
    geometryId: `D_${code}`,
    featureId: fid++,
    label: [round(p.LABEL_X ?? 0), round(p.LABEL_Y ?? 0)],
  });
}

const playable = entries.filter((e) => e.playable);
if (playable.length !== 195) throw new Error(`Expected 195 playable, got ${playable.length}`);
if (entries.some((e) => e.id === 'XKX' || (e.geometryId === 'KOS' && e.playable))) throw new Error('Kosovo must not be playable');

// Focus box (largest polygon part) and "small" flag for clickable point markers.
function ringArea(r: number[][]) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
}
function mainBox(geom: Json): { box: [number, number, number, number]; area: number } {
  const polys: number[][][][] = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  let best = polys[0];
  let bestA = -1;
  let total = 0;
  for (const p of polys) {
    const a = ringArea(p[0]);
    total += a;
    if (a > bestA) {
      bestA = a;
      best = p;
    }
  }
  const xs = best[0].map((c) => c[0]);
  const ys = best[0].map((c) => c[1]);
  return { box: [round(Math.min(...xs)), round(Math.min(...ys)), round(Math.max(...xs)), round(Math.max(...ys))], area: total };
}
const geomByCode = new Map<string, Json>([
  ...ne.map((f) => [f.properties.ADM0_A3, f.geometry] as [string, Json]),
  ...disputed.map((f) => [`D_${f.properties.BRK_A3}`, f.geometry] as [string, Json]),
]);
const extra = new Map<string, { box: [number, number, number, number]; small: boolean }>();
for (const e of entries) {
  const g = geomByCode.get(e.geometryId);
  if (!g) throw new Error(`no geometry for ${e.geometryId}`);
  const { box, area } = mainBox(g);
  // area is in square degrees; < 0.25 deg² is hard to click at world zoom
  extra.set(e.id, { box, small: area < 0.25 });
}

// Search keys (normalized) are computed at build time so the client does not.
const out = entries.map((e) => ({
  ...e,
  box: extra.get(e.id)!.box,
  small: extra.get(e.id)!.small,
  search: [...new Set([e.name, ...Object.values(e.names), ...e.aliases].map(normalize))].join('|'),
}));
mkdirSync(resolve(ROOT, 'src/data'), { recursive: true });
writeFileSync(resolve(ROOT, 'src/data/countries.json'), JSON.stringify(out));
console.log(`registry: ${entries.length} entities (${playable.length} playable)`);

// ---------------------------------------------------------------- facts
interface Fact {
  v: number | boolean | string[];
  src: string;
  year: number | null;
}
const facts: Record<string, Record<string, Fact>> = Object.fromEntries(PLAYABLE.map((id) => [id, {}]));
const set = (id: string, attr: string, f: Fact) => {
  facts[id][attr] = f;
};

const sources = [
  {
    id: 'wb_population',
    name: 'World Bank – Population, total (SP.POP.TOTL)',
    organization: 'World Bank',
    url: 'https://data.worldbank.org/indicator/SP.POP.TOTL',
    dataset: 'datasets/population (mirror of World Bank WDI) https://github.com/datasets/population',
    license: 'CC BY 4.0',
  },
  {
    id: 'wb_gdp',
    name: 'World Bank – GDP (current US$) (NY.GDP.MKTP.CD)',
    organization: 'World Bank',
    url: 'https://data.worldbank.org/indicator/NY.GDP.MKTP.CD',
    dataset: 'datasets/gdp (mirror of World Bank WDI) https://github.com/datasets/gdp',
    license: 'CC BY 4.0',
  },
  {
    id: 'ne_admin0',
    name: 'Natural Earth 1:50m Admin 0 – Countries (v5.x)',
    organization: 'Natural Earth',
    url: 'https://www.naturalearthdata.com/downloads/50m-cultural-vectors/',
    dataset: 'nvkelso/natural-earth-vector geojson/ne_50m_admin_0_countries.geojson',
    license: 'Public domain',
  },
  {
    id: 'mledoze',
    name: 'mledoze/countries (world countries in JSON)',
    organization: 'mledoze/countries contributors',
    url: null, // code repository: kept as internal provenance only, never shown to players
    repository: 'https://github.com/mledoze/countries',
    dataset: 'countries.json',
    license: 'ODbL 1.0',
  },
  {
    id: 'un_m49',
    name: 'UN Statistics Division – Standard country or area codes (M49)',
    organization: 'United Nations Statistics Division',
    url: 'https://unstats.un.org/unsd/methodology/m49/overview/',
    dataset: 'datasets/country-codes https://github.com/datasets/country-codes',
    license: 'ODC-PDDL',
  },
  {
    id: 'owid_energy',
    name: 'Our World in Data – Energy dataset',
    organization: 'Our World in Data (based on Ember and the Energy Institute)',
    url: 'https://ourworldindata.org/energy',
    dataset: 'owid-energy-data.csv',
    license: 'CC BY 4.0',
  },
  {
    id: 'owid_co2',
    name: 'Our World in Data – CO₂ and greenhouse gas emissions dataset',
    organization: 'Our World in Data (based on the Global Carbon Project)',
    url: 'https://ourworldindata.org/co2-and-greenhouse-gas-emissions',
    dataset: 'owid-co2-data.csv',
    license: 'CC BY 4.0',
  },
  {
    id: 'derived',
    name: 'Derived in Country Zero from the cited datasets',
    organization: 'Country Zero',
    url: null, // code repository: internal provenance only, never shown to players
    repository: 'https://github.com/AhmadShamsii/country-zero/blob/main/scripts/build-data.ts',
    dataset: 'scripts/build-data.ts',
    license: 'n/a',
  },
].map((s) => ({ ...s, retrievedAt: RETRIEVED }));

// World Bank population & GDP
function wbSeries(file: string) {
  const byCountry = new Map<string, Map<number, number>>();
  for (const r of readCsv(file)) {
    if (!r.Value) continue;
    const m = byCountry.get(r['Country Code']) ?? new Map();
    m.set(Number(r.Year), Number(r.Value));
    byCountry.set(r['Country Code'], m);
  }
  return byCountry;
}
const pop = wbSeries('population.csv');
// Latest year that the World Bank series covers for (almost) every country; the 2013–2023 change attribute is kept for history.
const latestFullYear = (s: Map<string, Map<number, number>>, min: number) => {
  const n = new Map<number, number>();
  for (const id of PLAYABLE) for (const y of s.get(WB_CODE_ANY[id] ?? id)?.keys() ?? []) n.set(y, (n.get(y) ?? 0) + 1);
  return Math.max(...[...n].filter(([, c]) => c >= min).map(([y]) => y));
};
const WB_CODE_ANY: Record<string, string> = {};
const POP_YEAR = latestFullYear(pop, 190);
const POP_HIST_YEAR = 2023;
const POP_BASE_YEAR = 2013;
const POP_CHANGE_FROM = POP_YEAR - 10;
const gdp = wbSeries('gdp.csv');
const GDP_YEAR = 2023;
const WB_CODE: Record<string, string> = { PSE: 'PSE' };

for (const id of PLAYABLE) {
  const code = WB_CODE[id] ?? id;
  const p = pop.get(code)?.get(POP_YEAR);
  const n = neByA3.get(GEOMETRY_ID_OVERRIDES[id] ?? id)!;
  if (p != null) set(id, 'population', { v: p, src: 'wb_population', year: POP_YEAR });
  else if (n.POP_EST > 0) set(id, 'population', { v: n.POP_EST, src: 'ne_admin0', year: n.POP_YEAR });
  const pH = pop.get(code)?.get(POP_HIST_YEAR);
  const p0 = pop.get(code)?.get(POP_BASE_YEAR);
  if (pH != null && p0 != null) set(id, 'population_change_pct_2013_2023', { v: round(((pH - p0) / p0) * 100), src: 'derived', year: POP_HIST_YEAR });
  const pFrom = pop.get(code)?.get(POP_CHANGE_FROM);
  if (p != null && pFrom != null) set(id, 'population_change_pct_10y', { v: round(((p - pFrom) / pFrom) * 100), src: 'derived', year: POP_YEAR });
  // GDP: World Bank 2023, else the most recent World Bank year since 2018, else Natural Earth.
  let gYear: number | null = null;
  let g: number | undefined;
  for (let y = GDP_YEAR; y >= 2018 && g == null; y--) {
    g = gdp.get(code)?.get(y);
    if (g != null) gYear = y;
  }
  if (g != null) set(id, 'gdp_usd', { v: g, src: 'wb_gdp', year: gYear });
  else if (n.GDP_MD > 0) {
    g = n.GDP_MD * 1e6;
    gYear = n.GDP_YEAR;
    set(id, 'gdp_usd', { v: g, src: 'ne_admin0', year: gYear });
  }
  const pAtG = gYear != null ? (pop.get(code)?.get(gYear) ?? p) : p;
  if (g != null && pAtG != null) set(id, 'gdp_per_capita_usd', { v: Math.round(g / pAtG), src: 'derived', year: gYear });

  const m = mByA3.get(id)!;
  if (typeof m.area === 'number' && m.area > 0) set(id, 'area_km2', { v: m.area, src: 'mledoze', year: null });
  const popFact = facts[id].population;
  if (popFact && typeof m.area === 'number' && m.area > 0)
    set(id, 'population_density', { v: round((popFact.v as number) / m.area), src: 'derived', year: POP_YEAR });
  if (typeof m.landlocked === 'boolean') set(id, 'landlocked', { v: m.landlocked, src: 'mledoze', year: null });
  if (Array.isArray(m.borders)) set(id, 'land_border_count', { v: m.borders.length, src: 'mledoze', year: null });
  const langs = Object.keys(m.languages ?? {});
  if (langs.length) set(id, 'languages', { v: langs, src: 'mledoze', year: null });
  const cur = Object.keys(m.currencies ?? {});
  if (cur.length) set(id, 'currencies', { v: cur, src: 'mledoze', year: null });
  if (m.idd?.root) set(id, 'calling_code_root', { v: [m.idd.root], src: 'mledoze', year: null });

  const r = m49.get(id)!;
  set(id, 'un_ldc', { v: r['Least Developed Countries (LDC)'] === 'x', src: 'un_m49', year: null });
  set(id, 'un_lldc', { v: r['Land Locked Developing Countries (LLDC)'] === 'x', src: 'un_m49', year: null });
  set(id, 'un_sids', { v: r['Small Island Developing States (SIDS)'] === 'x', src: 'un_m49', year: null });

  if (n.ECONOMY) set(id, 'ne_economy_group', { v: [n.ECONOMY], src: 'ne_admin0', year: null });
}

// OWID energy + CO2 (latest common year with good coverage)
function owid(file: string, cols: Record<string, string>, year: number, src: string) {
  for (const r of readCsv(file)) {
    if (Number(r.year) !== year) continue;
    const id = r.iso_code;
    if (!facts[id]) continue;
    for (const [col, attr] of Object.entries(cols)) {
      if (r[col] === '' || r[col] == null) continue;
      set(id, attr, { v: round(Number(r[col])), src, year });
    }
  }
}
const ENERGY_YEAR = 2023;
owid(
  'owid-energy-data.csv',
  {
    nuclear_electricity: 'nuclear_electricity_twh',
    nuclear_share_elec: 'nuclear_share_elec_pct',
    renewables_share_elec: 'renewables_share_elec_pct',
    coal_share_elec: 'coal_share_elec_pct',
    fossil_share_elec: 'fossil_share_elec_pct',
    hydro_share_elec: 'hydro_share_elec_pct',
  },
  ENERGY_YEAR,
  'owid_energy',
);
owid('owid-co2-data.csv', { co2_per_capita: 'co2_per_capita_t' }, ENERGY_YEAR, 'owid_co2');

const extraAttributes = buildExtraFacts({ PLAYABLE, set, readCsv, readJson, round, ringArea, geometryOf: (id: string) => geomByCode.get(entries.find((e) => e.id === id)!.geometryId)!, m49, mByA3, playableIds: new Set(PLAYABLE) });

const attributes = [
  { id: 'population', label: 'Population', valueType: 'number', unit: 'people', referencePeriod: `${POP_YEAR}`, sourceId: 'wb_population', description: `Total population (World Bank SP.POP.TOTL, ${POP_YEAR}). Entities without World Bank data use the Natural Earth POP_EST estimate and its own year.` },
  { id: 'population_change_pct_2013_2023', label: 'Population change 2013–2023', valueType: 'number', unit: '%', referencePeriod: '2013–2023', sourceId: 'derived', description: 'Percentage change in World Bank total population between 2013 and 2023 (historical; superseded by the latest ten-year change).' },
  { id: 'population_change_pct_10y', label: `Population change ${POP_CHANGE_FROM}–${POP_YEAR}`, valueType: 'number', unit: '%', referencePeriod: `${POP_CHANGE_FROM}–${POP_YEAR}`, sourceId: 'derived', description: `Percentage change in World Bank total population between ${POP_CHANGE_FROM} and ${POP_YEAR}.` },
  { id: 'gdp_usd', label: 'GDP (current US$)', valueType: 'number', unit: 'USD', referencePeriod: `${GDP_YEAR}`, sourceId: 'wb_gdp', description: `Gross domestic product in current US dollars (World Bank NY.GDP.MKTP.CD, ${GDP_YEAR}; most recent World Bank year since 2018 where ${GDP_YEAR} is missing; Natural Earth GDP_MD otherwise).` },
  { id: 'gdp_per_capita_usd', label: 'GDP per person (current US$)', valueType: 'number', unit: 'USD', referencePeriod: `${GDP_YEAR}`, sourceId: 'derived', description: `GDP (current US$) divided by population for the same year (${GDP_YEAR} where available).` },
  { id: 'area_km2', label: 'Total area', valueType: 'number', unit: 'km²', referencePeriod: 'dataset snapshot', sourceId: 'mledoze', description: 'Total area in square kilometres as listed in mledoze/countries.' },
  { id: 'population_density', label: 'Population density', valueType: 'number', unit: 'people/km²', referencePeriod: `${POP_YEAR}`, sourceId: 'derived', description: `World Bank population (${POP_YEAR}) divided by total area (mledoze/countries).` },
  { id: 'landlocked', label: 'Landlocked', valueType: 'boolean', unit: null, referencePeriod: 'current', sourceId: 'mledoze', description: 'Has no coastline on the open sea, as listed in mledoze/countries.' },
  { id: 'land_border_count', label: 'Number of land borders', valueType: 'number', unit: 'neighbours', referencePeriod: 'current', sourceId: 'mledoze', description: 'Number of neighbouring countries or territories sharing a land border, as listed in mledoze/countries (includes non-playable neighbours).' },
  { id: 'languages', label: 'Official or national languages', valueType: 'list', unit: 'ISO 639-3 codes', referencePeriod: 'current', sourceId: 'mledoze', description: 'Official or national languages as listed in mledoze/countries.' },
  { id: 'currencies', label: 'Currencies in use', valueType: 'list', unit: 'ISO 4217 codes', referencePeriod: 'current', sourceId: 'mledoze', description: 'Currencies in official use as listed in mledoze/countries.' },
  { id: 'calling_code_root', label: 'International calling code root', valueType: 'list', unit: 'ITU-T E.164 prefix', referencePeriod: 'current', sourceId: 'mledoze', description: 'Root of the international dialling code as listed in mledoze/countries.' },
  { id: 'un_ldc', label: 'UN Least Developed Country', valueType: 'boolean', unit: null, referencePeriod: 'M49 snapshot', sourceId: 'un_m49', description: 'Listed as a Least Developed Country in UN M49.' },
  { id: 'un_lldc', label: 'UN Landlocked Developing Country', valueType: 'boolean', unit: null, referencePeriod: 'M49 snapshot', sourceId: 'un_m49', description: 'Listed as a Landlocked Developing Country in UN M49.' },
  { id: 'un_sids', label: 'UN Small Island Developing State', valueType: 'boolean', unit: null, referencePeriod: 'M49 snapshot', sourceId: 'un_m49', description: 'Listed as a Small Island Developing State in UN M49.' },
  { id: 'ne_economy_group', label: 'Natural Earth economy group', valueType: 'list', unit: null, referencePeriod: 'Natural Earth v5', sourceId: 'ne_admin0', description: 'ECONOMY classification field in Natural Earth Admin 0.' },
  { id: 'nuclear_electricity_twh', label: 'Electricity from nuclear power', valueType: 'number', unit: 'TWh', referencePeriod: `${ENERGY_YEAR}`, sourceId: 'owid_energy', description: `Electricity generation from nuclear power (OWID energy dataset, ${ENERGY_YEAR}).` },
  { id: 'nuclear_share_elec_pct', label: 'Nuclear share of electricity', valueType: 'number', unit: '%', referencePeriod: `${ENERGY_YEAR}`, sourceId: 'owid_energy', description: `Share of electricity generated by nuclear power (OWID, ${ENERGY_YEAR}).` },
  { id: 'renewables_share_elec_pct', label: 'Renewables share of electricity', valueType: 'number', unit: '%', referencePeriod: `${ENERGY_YEAR}`, sourceId: 'owid_energy', description: `Share of electricity from renewables (OWID, ${ENERGY_YEAR}).` },
  { id: 'coal_share_elec_pct', label: 'Coal share of electricity', valueType: 'number', unit: '%', referencePeriod: `${ENERGY_YEAR}`, sourceId: 'owid_energy', description: `Share of electricity generated from coal (OWID, ${ENERGY_YEAR}).` },
  { id: 'fossil_share_elec_pct', label: 'Fossil share of electricity', valueType: 'number', unit: '%', referencePeriod: `${ENERGY_YEAR}`, sourceId: 'owid_energy', description: `Share of electricity from fossil fuels (OWID, ${ENERGY_YEAR}).` },
  { id: 'hydro_share_elec_pct', label: 'Hydropower share of electricity', valueType: 'number', unit: '%', referencePeriod: `${ENERGY_YEAR}`, sourceId: 'owid_energy', description: `Share of electricity from hydropower (OWID, ${ENERGY_YEAR}).` },
  { id: 'co2_per_capita_t', label: 'CO₂ emissions per person', valueType: 'number', unit: 'tonnes', referencePeriod: `${ENERGY_YEAR}`, sourceId: 'owid_co2', description: `Annual territorial CO₂ emissions per person (OWID / Global Carbon Project, ${ENERGY_YEAR}).` },
  ...extraAttributes,
];

mkdirSync(resolve(ROOT, 'data/generated'), { recursive: true });
writeFileSync(resolve(ROOT, 'data/generated/facts.json'), JSON.stringify({ retrievedAt: RETRIEVED, sources, attributes, facts, report: EXTRA_REPORT }, null, 1));
const coverage = attributes.map((a) => `${a.id}:${PLAYABLE.filter((id) => facts[id][a.id]).length}`);
console.log('fact coverage', coverage.join(' '));
