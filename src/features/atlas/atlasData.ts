import { create } from 'zustand';
import { z } from 'zod';
import { BY_ID, COUNTRIES, normalizeSearch, type Country } from '@/features/countries/registry';
import { rpc } from '@/services/api';

/** One place in the atlas: see scripts/atlas/README.md for where each field comes from. */
export interface Place {
  /** country, observer (UN observer state), territory, contested (partly recognised state), disputed, antarctica */
  k: 'country' | 'observer' | 'territory' | 'contested' | 'disputed' | 'antarctica';
  /** Sovereign country of a territory (English name). */
  sv?: string;
  cap?: string;
  pop?: number;
  area?: number;
  /** ISO 639 codes (playable countries) or English names (other places). */
  lang?: string[];
  lt?: string[];
  /** ISO 4217 codes. */
  cur?: string[];
  /** Neighbour ids (playable countries) or English names (other places). */
  nb?: string[];
  nt?: string[];
  ll?: boolean;
  loc?: string;
  hi?: string;
  sym?: string;
  ind?: string;
  /** Neutral note for disputed and partly recognised places. */
  note?: string;
  src?: 'fb' | 'hand' | 'game';
}
export type Atlas = Record<string, Place>;

let cache: Promise<Atlas> | null = null;
/** The atlas data (about 90 KB) loads only on the atlas page. */
export function loadAtlas(): Promise<Atlas> {
  cache ??= import('@/data/atlas.json').then((m) => m.default as unknown as Atlas);
  return cache;
}

export const ATLAS_TOTAL = COUNTRIES.length;

// ------------------------------------------------------------------ slugs (/atlas/<slug>)
const baseSlug = (c: Pick<Country, 'name'>) => normalizeSearch(c.name).replace(/\s+/g, '-');
// Two map features share a name (Siachen Glacier): the later one gets its id appended.
const SLUG = new Map<string, string>();
const BY_SLUG = new Map<string, Country>();
for (const c of COUNTRIES) {
  let s = baseSlug(c);
  if (BY_SLUG.has(s)) s = `${s}-${c.id.toLowerCase().replace(/_/g, '-')}`;
  SLUG.set(c.id, s);
  BY_SLUG.set(s, c);
}
export function slugOf(c: Pick<Country, 'id' | 'name'>): string {
  return SLUG.get(c.id) ?? baseSlug(c);
}
export function placeBySlug(slug: string | undefined): Country | null {
  if (!slug) return null;
  return BY_SLUG.get(slug.toLowerCase()) ?? BY_ID.get(slug.toUpperCase()) ?? null;
}
export const atlasPath = (id: string) => {
  const c = BY_ID.get(id);
  return c ? `/atlas/${slugOf(c)}` : '/atlas';
};

// ------------------------------------------------------------------ filters
export type AtlasFilter = 'all' | 'europe' | 'asia' | 'africa' | 'americas_oceania' | 'territory' | 'disputed';
export const FILTERS: AtlasFilter[] = ['all', 'europe', 'asia', 'africa', 'americas_oceania', 'territory', 'disputed'];
export function matchesFilter(c: Country, f: AtlasFilter): boolean {
  if (f === 'all') return true;
  if (f === 'territory') return c.entityType === 'territory';
  if (f === 'disputed') return ['disputed_area', 'special_area', 'contested_state'].includes(c.entityType);
  return c.continent === f && (c.playable || c.entityType === 'contested_state' || c.entityType === 'territory');
}

// ------------------------------------------------------------------ formatting
const LANG_FALLBACK: Record<string, string> = {
  ber: 'Berber', bjz: 'Belize Kriol', bwg: 'Barwe', hgm: 'Haiǁom', kck: 'Kalanga', khi: 'Khoisan', kwn: 'Kwangali', ndc: 'Ndau',
  nzs: 'New Zealand Sign Language', pov: 'Guinea-Bissau Creole', smi: 'Sami', toi: 'Tonga', zdj: 'Comorian', zib: 'Zimbabwean Sign Language',
  bar: 'Bavarian', hif: 'Fiji Hindi', jam: 'Jamaican Patois',
};
const CUR_FALLBACK: Record<string, string> = { TVD: 'Tuvaluan dollar', KID: 'Kiribati dollar', XCG: 'Caribbean guilder' };

function displayName(lang: string, type: 'language' | 'currency', code: string, fallback: Record<string, string>): string {
  try {
    const name = new Intl.DisplayNames([lang, 'en'], { type, fallback: 'none' }).of(code);
    if (name && name !== code) return name[0].toLocaleUpperCase(lang) + name.slice(1);
  } catch {
    /* old browsers */
  }
  return fallback[code] ?? code;
}
export const languageName = (code: string, lang: string) => displayName(lang, 'language', code, LANG_FALLBACK);
export const currencyName = (code: string, lang: string) => displayName(lang, 'currency', code, CUR_FALLBACK);

export function fmtNumber(n: number, lang: string): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: n < 10 ? 2 : 0 }).format(n);
}
/** 257 million / 7.3 million / 72,800 */
export function fmtPeople(n: number, lang: string): string {
  return new Intl.NumberFormat(lang, n >= 1e6 ? { notation: 'compact', maximumFractionDigits: 1 } : {}).format(n);
}

/** Place's rank by a number among the 195 playable countries, e.g. "5th largest". */
export function rankOf(atlas: Atlas, id: string, key: 'pop' | 'area'): number | null {
  const me = atlas[id]?.[key];
  if (me == null || !BY_ID.get(id)?.playable) return null;
  let r = 1;
  for (const c of COUNTRIES) if (c.playable && (atlas[c.id]?.[key] ?? 0) > me) r++;
  return r;
}

// ------------------------------------------------------------------ explored places
const KEY = 'cz.atlas.explored';
function readLocal(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && BY_ID.has(x)) : [];
  } catch {
    return [];
  }
}
function writeLocal(ids: Iterable<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids]));
  } catch {
    /* private mode */
  }
}

interface ExploredState {
  ids: Set<string>;
  add: (id: string) => boolean;
  merge: (ids: string[]) => void;
}
export const useExplored = create<ExploredState>((set, get) => ({
  ids: new Set(readLocal()),
  add: (id) => {
    if (get().ids.has(id) || !BY_ID.has(id)) return false;
    const next = new Set(get().ids).add(id);
    writeLocal(next);
    set({ ids: next });
    return true;
  },
  merge: (ids) => {
    const next = new Set(get().ids);
    for (const id of ids) if (BY_ID.has(id)) next.add(id);
    if (next.size === get().ids.size) return;
    writeLocal(next);
    set({ ids: next });
  },
}));

export const atlasApi = {
  explore: (ids: string[]) => rpc('atlas_explore', { p_ids: ids }, z.number()),
  mine: () => rpc('atlas_my_explored', {}, z.array(z.string()).catch([])),
};
