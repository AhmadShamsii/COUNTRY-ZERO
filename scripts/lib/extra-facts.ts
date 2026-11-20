/**
 * Additional country facts for the expanded question library (third batch).
 * Every value is read or computed mechanically from the raw datasets in data/raw:
 *   - mledoze/countries: land neighbours
 *   - UN M49 (datasets/country-codes): sub-region / intermediate region
 *   - Natural Earth 1:50m geometry: lines of latitude / longitude that cross a country
 *   - Our World in Data energy and CO₂ datasets: the latest year with broad coverage
 *
 * Geometry facts are only recorded when the answer is clear at this map resolution.
 * Borderline cases (a line passing within 0.25° of a country's edge, or crossing only a
 * small outlying island group) are left out, so the game treats them as "unknown" and
 * never uses the question while such a country is still in play.
 */

type Json = Record<string, any>;
type Fact = { v: number | boolean | string[]; src: string; year: number | null };
export interface ExtraAttribute {
  id: string;
  label: string;
  valueType: 'number' | 'boolean' | 'list';
  unit: string | null;
  referencePeriod: string;
  sourceId: string;
  description: string;
}

interface Ctx {
  PLAYABLE: string[];
  playableIds: Set<string>;
  set: (id: string, attr: string, f: Fact) => void;
  readCsv: (f: string) => Record<string, string>[];
  readJson: (f: string) => any;
  round: (x: number) => number;
  ringArea: (r: number[][]) => number;
  geometryOf: (id: string) => Json;
  m49: Map<string, Record<string, string>>;
  mByA3: Map<string, Json>;
}

/** Report of borderline / inconsistent values, printed by the build and kept in facts.json. */
export const EXTRA_REPORT: Record<string, string[]> = {};
const note = (k: string, msg: string) => (EXTRA_REPORT[k] ??= []).push(msg);

export const LINES = {
  equator: { axis: 'lat', value: 0, label: 'Equator' },
  tropic_cancer: { axis: 'lat', value: 23.4362, label: 'Tropic of Cancer' },
  tropic_capricorn: { axis: 'lat', value: -23.4362, label: 'Tropic of Capricorn' },
  arctic_circle: { axis: 'lat', value: 66.5636, label: 'Arctic Circle' },
  prime_meridian: { axis: 'lon', value: 0, label: 'Prime Meridian' },
} as const;

const MARGIN = 0.25; // degrees
const MIN_SHARE = 0.02; // a crossing part must hold at least 2% of the country's mapped area

interface Part {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  area: number;
}

function partsOf(geom: Json, ringArea: Ctx['ringArea']): Part[] {
  const polys: number[][][][] = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  return polys.map((p) => {
    const xs = p[0].map((c) => c[0]);
    const ys = p[0].map((c) => c[1]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys), area: ringArea(p[0]) };
  });
}

/** true / false when clear, null when borderline. */
export function crossesLine(parts: Part[], axis: 'lat' | 'lon', L: number): boolean | null {
  const lo = (p: Part) => (axis === 'lat' ? p.minY : p.minX);
  const hi = (p: Part) => (axis === 'lat' ? p.maxY : p.maxX);
  const total = parts.reduce((a, p) => a + p.area, 0) || 1;
  const clear = parts.filter((p) => lo(p) < L - MARGIN && hi(p) > L + MARGIN);
  if (clear.reduce((a, p) => a + p.area, 0) / total >= MIN_SHARE) return true;
  const touches = parts.some((p) => hi(p) >= L - MARGIN && lo(p) <= L + MARGIN);
  // Island groups on both sides of the line (e.g. Kiribati, Maldives): the line runs through the country's waters.
  const NEAR = 5;
  const spans = parts.some((p) => hi(p) < L && hi(p) > L - NEAR) && parts.some((p) => lo(p) > L && lo(p) < L + NEAR);
  return touches || spans ? null : false;
}

/** Entirely on one side of a line: true / false when clear, null when borderline. */
export function entirelyBelow(parts: Part[], axis: 'lat' | 'lon', L: number): boolean | null {
  const hi = (p: Part) => (axis === 'lat' ? p.maxY : p.maxX);
  const total = parts.reduce((a, p) => a + p.area, 0) || 1;
  if (parts.every((p) => hi(p) < L - MARGIN)) return true;
  const above = parts.filter((p) => hi(p) > L + MARGIN);
  if (above.reduce((a, p) => a + p.area, 0) / total >= MIN_SHARE) return false;
  return null;
}

const OWID_COLUMNS = {
  energy: {
    renewables_share_elec: ['renewables_share_elec_pct', 'Renewables share of electricity', '%'],
    coal_share_elec: ['coal_share_elec_pct', 'Coal share of electricity', '%'],
    fossil_share_elec: ['fossil_share_elec_pct', 'Fossil share of electricity', '%'],
    hydro_share_elec: ['hydro_share_elec_pct', 'Hydropower share of electricity', '%'],
    solar_share_elec: ['solar_share_elec_pct', 'Solar share of electricity', '%'],
    wind_share_elec: ['wind_share_elec_pct', 'Wind share of electricity', '%'],
    gas_share_elec: ['gas_share_elec_pct', 'Gas share of electricity', '%'],
    oil_share_elec: ['oil_share_elec_pct', 'Oil share of electricity', '%'],
    nuclear_share_elec: ['nuclear_share_elec_pct', 'Nuclear share of electricity', '%'],
    low_carbon_share_elec: ['low_carbon_share_elec_pct', 'Low-carbon share of electricity', '%'],
    per_capita_electricity: ['electricity_per_capita_kwh', 'Electricity generation per person', 'kWh'],
    energy_per_capita: ['energy_per_capita_kwh', 'Primary energy consumption per person', 'kWh'],
  },
  co2: {
    co2_per_capita: ['co2_per_capita_t', 'CO₂ emissions per person', 'tonnes'],
    co2: ['co2_mt', 'Total CO₂ emissions', 'million tonnes'],
  },
} as const;

export function buildExtraFacts(ctx: Ctx): ExtraAttribute[] {
  const { PLAYABLE, set, round } = ctx;
  const attrs: ExtraAttribute[] = [];

  // ---- land neighbours (mledoze borders), with a symmetry check between playable countries
  for (const id of PLAYABLE) {
    const b: string[] = ctx.mByA3.get(id)?.borders ?? [];
    if (!Array.isArray(ctx.mByA3.get(id)?.borders)) continue;
    // A border between two playable countries is kept only when both list it (catches one-sided entries).
    const mutual = b.filter((n) => {
      if (!ctx.playableIds.has(n) || (ctx.mByA3.get(n)?.borders ?? []).includes(id)) return true;
      note('neighbours_asymmetric', `${id} lists ${n}, but ${n} does not list ${id}: dropped`);
      return false;
    });
    set(id, 'neighbours', { v: [...mutual].sort(), src: 'mledoze', year: null });
  }
  attrs.push({ id: 'neighbours', label: 'Land neighbours', valueType: 'list', unit: 'ISO 3166-1 alpha-3 codes', referencePeriod: 'current', sourceId: 'mledoze', description: 'Countries and territories that share a land border, as listed in mledoze/countries.' });

  // ---- UN M49 region (intermediate region where defined, else sub-region)
  for (const id of PLAYABLE) {
    const r = ctx.m49.get(id);
    const name = r?.['Intermediate Region Name'] || r?.['Sub-region Name'];
    if (name) set(id, 'un_m49_region', { v: [name], src: 'un_m49', year: null });
  }
  attrs.push({ id: 'un_m49_region', label: 'UN M49 region', valueType: 'list', unit: null, referencePeriod: 'M49 snapshot', sourceId: 'un_m49', description: 'UN M49 geographic region: the intermediate region where one is defined (e.g. Caribbean, Western Africa), otherwise the sub-region (e.g. Western Europe).' });

  // ---- lines of latitude / longitude (Natural Earth 1:50m)
  for (const [key, line] of Object.entries(LINES)) {
    const attr = `crosses_${key}`;
    for (const id of PLAYABLE) {
      const v = crossesLine(partsOf(ctx.geometryOf(id), ctx.ringArea), line.axis, line.value);
      if (v === null) note(attr, `${id}: borderline at 1:50m, left as unknown`);
      else set(id, attr, { v, src: 'ne_admin0', year: null });
    }
    attrs.push({ id: attr, label: `Crossed by the ${line.label}`, valueType: 'boolean', unit: null, referencePeriod: 'current', sourceId: 'ne_admin0', description: `The ${line.label} (${line.axis === 'lat' ? 'latitude' : 'longitude'} ${line.value}°) passes through the country's land area in Natural Earth 1:50m. Borderline cases (within ${MARGIN}° or only through outlying islands under ${MIN_SHARE * 100}% of the area) are left unknown.` });
  }
  for (const [attr, axis, label] of [
    ['entirely_southern_hemisphere', 'lat', 'Southern Hemisphere'],
    ['entirely_western_hemisphere', 'lon', 'Western Hemisphere'],
  ] as const) {
    for (const id of PLAYABLE) {
      const v = entirelyBelow(partsOf(ctx.geometryOf(id), ctx.ringArea), axis, 0);
      if (v === null) note(attr, `${id}: borderline at 1:50m, left as unknown`);
      else set(id, attr, { v, src: 'ne_admin0', year: null });
    }
    attrs.push({ id: attr, label: `Entirely in the ${label}`, valueType: 'boolean', unit: null, referencePeriod: 'current', sourceId: 'ne_admin0', description: `All of the country's land area in Natural Earth 1:50m lies in the ${label}. Borderline cases are left unknown.` });
  }

  // ---- OWID: the latest year with broad coverage (computed, not hard-coded)
  const latest = (rows: Record<string, string>[], col: string, min: number) => {
    const n = new Map<number, number>();
    for (const r of rows) if (ctx.playableIds.has(r.iso_code) && r[col] !== '' && r[col] != null) n.set(Number(r.year), (n.get(Number(r.year)) ?? 0) + 1);
    return Math.max(...[...n].filter(([, c]) => c >= min).map(([y]) => y));
  };
  const owid = (file: string, cols: Record<string, readonly [string, string, string]>, probe: string, src: string, org: string) => {
    const rows = ctx.readCsv(file);
    const year = latest(rows, probe, 150);
    for (const r of rows) {
      if (Number(r.year) !== year || !ctx.playableIds.has(r.iso_code)) continue;
      for (const [col, [base]] of Object.entries(cols)) {
        if (r[col] === '' || r[col] == null) continue;
        set(r.iso_code, `${base}_${year}`, { v: round(Number(r[col])), src, year });
      }
    }
    for (const [col, [base, label, unit]] of Object.entries(cols)) {
      attrs.push({ id: `${base}_${year}`, label: `${label} (${year})`, valueType: 'number', unit, referencePeriod: String(year), sourceId: src, description: `${label} in ${year} (${org}, column ${col}).` });
    }
    return year;
  };
  owid('owid-energy-data.csv', OWID_COLUMNS.energy, 'renewables_share_elec', 'owid_energy', 'Our World in Data energy dataset, based on Ember and the Energy Institute');
  // CO₂: the latest year that also has energy coverage is used, so recent projections are not mistaken for measurements.
  const co2Rows = ctx.readCsv('owid-co2-data.csv');
  const energyYear = latest(ctx.readCsv('owid-energy-data.csv'), 'renewables_share_elec', 150);
  const co2Year = Math.min(latest(co2Rows, 'co2_per_capita', 150), energyYear);
  for (const r of co2Rows) {
    if (Number(r.year) !== co2Year || !ctx.playableIds.has(r.iso_code)) continue;
    for (const [col, [base]] of Object.entries(OWID_COLUMNS.co2)) if (r[col] !== '' && r[col] != null) set(r.iso_code, `${base}_${co2Year}`, { v: round(Number(r[col])), src: 'owid_co2', year: co2Year });
  }
  for (const [col, [base, label, unit]] of Object.entries(OWID_COLUMNS.co2)) {
    attrs.push({ id: `${base}_${co2Year}`, label: `${label} (${co2Year})`, valueType: 'number', unit, referencePeriod: String(co2Year), sourceId: 'owid_co2', description: `${label} in ${co2Year} (Our World in Data / Global Carbon Project, column ${col}).` });
  }
  return attrs;
}
