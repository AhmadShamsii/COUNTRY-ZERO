/**
 * Owns the single MapLibre instance used during gameplay. React never re-renders
 * the map: game state changes are pushed here and applied with feature-state on
 * individual features, so selecting one country touches exactly one feature.
 */
import { Map as MaplibreMap, addProtocol, setWorkerUrl, type AllPaintProperties, type MapGeoJSONFeature, type StyleSpecification } from 'maplibre-gl';
type MLMap = MaplibreMap;
import { PMTiles, Protocol, type RangeResponse, type Source } from 'pmtiles';
// Bundle MapLibre's worker as a same-origin asset (keeps the CSP strict: no blob or CDN workers).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { BY_FEATURE, BY_ID, type Country } from '@/features/countries/registry';

export type ReviewMark = 'c' | 'm' | 'i' | '';
export interface FeatureFlags {
  sel?: boolean;
  elim?: boolean;
  out?: boolean;
  rev?: ReviewMark;
  win?: boolean;
  hov?: boolean;
}

export type MapTheme = 'light' | 'dark';

/** Map palettes. Land uses four close tones (by feature id) so neighbours read apart without a political-map look. */
interface Palette {
  ocean: string;
  land: [string, string, string, string];
  landHover: string;
  border: string;
  selected: string;
  selectedLine: string;
  eliminated: string;
  out: string;
  disabled: string;
  hatch: [string, string];
  dispute: [string, string];
  disputeLine: string;
  correct: string;
  missed: string;
  incorrect: string;
  win: string;
}
export const PALETTES: Record<MapTheme, Palette> = {
  light: {
    ocean: '#cfe2e6',
    land: ['#f1e3c2', '#ecdcb6', '#f4e8cc', '#e8d7ae'],
    landHover: '#fff3d6',
    border: '#8c9aa3',
    selected: '#ff7a3d',
    selectedLine: '#7a2e0c',
    eliminated: '#c9cdd1',
    out: '#e2ddd2',
    disabled: '#d6cfc0',
    hatch: ['#a9a08c', '#ddd5c4'],
    dispute: ['#9b7fd1', '#e6dcf4'],
    disputeLine: '#7d5fc0',
    correct: '#0e9a78',
    missed: '#e0a419',
    incorrect: '#d23f5c',
    win: '#f2b233',
  },
  dark: {
    ocean: '#0a1520',
    land: ['#2c4c55', '#2f525b', '#284650', '#335760'],
    landHover: '#3f6c74',
    border: '#0a1520',
    selected: '#ff8a4c',
    selectedLine: '#fff1e2',
    eliminated: '#1a2833',
    out: '#13202b',
    disabled: '#3b4654',
    hatch: ['#6d7a8c', '#2f3846'],
    dispute: ['#c9a3ff', '#2a2440'],
    disputeLine: '#c9a3ff',
    correct: '#2fd1a6',
    missed: '#f6c445',
    incorrect: '#ff5c7c',
    win: '#ffd166',
  },
};

/**
 * Loads the whole (≈1 MB) tileset with one plain GET and serves byte ranges from memory.
 * This avoids depending on HTTP Range support, 206 responses and stable ETags from the
 * host or CDN, which vary between static hosts.
 */
class WholeFileSource implements Source {
  private buf: Promise<ArrayBuffer> | null = null;
  constructor(private url: string) {}
  getKey() {
    return this.url;
  }
  private load() {
    this.buf ??= fetch(this.url, { cache: 'force-cache' })
      .then((r) => {
        if (!r.ok) throw new Error(`pmtiles_http_${r.status}`);
        return r.arrayBuffer();
      })
      .catch((e: unknown) => {
        this.buf = null; // allow a retry
        throw e;
      });
    return this.buf;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const b = await this.load();
    return { data: b.slice(offset, offset + length) };
  }
}

let protocol: Protocol | null = null;
function ensureProtocol(tilesUrl: string, fresh: boolean) {
  if (!protocol) {
    setWorkerUrl(workerUrl);
    protocol = new Protocol();
    addProtocol('pmtiles', protocol.tile);
  }
  if (fresh) protocol.tiles.delete(tilesUrl);
  if (!protocol.get(tilesUrl)) protocol.add(new PMTiles(new WholeFileSource(tilesUrl)));
}

/** How long to wait for the first render before reporting an error. */
const LOAD_TIMEOUT_MS = 25_000;

export function webglSupported(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function hatchImage(color: string, bg: string) {
  const size = 8;
  const data = new Uint8Array(size * size * 4);
  const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [r1, g1, b1] = parse(color);
  const [r2, g2, b2] = parse(bg);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const on = (x + y) % size < 2;
      const o = (y * size + x) * 4;
      data[o] = on ? r1 : r2;
      data[o + 1] = on ? g1 : g2;
      data[o + 2] = on ? b1 : b2;
      data[o + 3] = 255;
    }
  return { width: size, height: size, data };
}

 
function fillColor(C: Palette): any {
  return [
    'case',
    ['boolean', ['feature-state', 'win'], false], C.win,
    ['==', ['coalesce', ['feature-state', 'rev'], ''], 'c'], C.correct,
    ['==', ['coalesce', ['feature-state', 'rev'], ''], 'm'], C.missed,
    ['==', ['coalesce', ['feature-state', 'rev'], ''], 'i'], C.incorrect,
    ['boolean', ['feature-state', 'sel'], false], C.selected,
    ['==', ['get', 'np'], 1], C.disabled,
    ['boolean', ['feature-state', 'out'], false], C.out,
    ['boolean', ['feature-state', 'elim'], false], C.eliminated,
    ['boolean', ['feature-state', 'hov'], false], C.landHover,
    ['match', ['%', ['to-number', ['id'], 0], 4], 0, C.land[0], 1, C.land[1], 2, C.land[2], C.land[3]],
  ];
}

/**
 * Disputed areas are drawn as a hatch over the land. When one is explored in the atlas (rev 'c') or picked
 * (sel), it gets the same colour as a country underneath the hatch (Ahmad 2026-12-16); otherwise transparent.
 */
function disputedColor(C: Palette): any {
  return [
    'case',
    ['boolean', ['feature-state', 'sel'], false], C.selected,
    ['==', ['coalesce', ['feature-state', 'rev'], ''], 'c'], C.correct,
    'rgba(0,0,0,0)',
  ];
}
const DISPUTED_HATCH_OPACITY: any = ['case', ['any', ['boolean', ['feature-state', 'sel'], false], ['==', ['coalesce', ['feature-state', 'rev'], ''], 'c']], 0.35, 0.75];

/** Paint properties that depend on the theme (applied at creation and on theme change, without reloading tiles). */
 
function themedPaint(C: Palette): [string, keyof AllPaintProperties, any][] {
  return [
    ['ocean', 'background-color', C.ocean],
    ['countries-fill', 'fill-color', fillColor(C)],
    ['countries-line', 'line-color', C.border],
    ['disputed-line', 'line-color', C.disputeLine],
    ['disputed-state', 'fill-color', disputedColor(C)],
    ['countries-selected-line', 'line-color', C.selectedLine],
    ['points-circle', 'circle-color', fillColor(C)],
    ['points-circle', 'circle-stroke-color', ['case', ['boolean', ['feature-state', 'sel'], false], C.selectedLine, C.border]],
  ];
}

function buildStyle(tilesUrl: string, C: Palette): StyleSpecification {
  return {
    version: 8,
    sources: {
      world: { type: 'vector', url: `pmtiles://${tilesUrl}`, attribution: 'Natural Earth (public domain)' },
    },
    layers: [
      { id: 'ocean', type: 'background', paint: { 'background-color': C.ocean } },
      { id: 'countries-fill', type: 'fill', source: 'world', 'source-layer': 'countries', paint: { 'fill-color': fillColor(C), 'fill-antialias': true } },
      { id: 'countries-hatch', type: 'fill', source: 'world', 'source-layer': 'countries', filter: ['==', ['get', 'np'], 1], paint: { 'fill-pattern': 'hatch', 'fill-opacity': 0.55 } },
      { id: 'disputed-state', type: 'fill', source: 'world', 'source-layer': 'disputed', paint: { 'fill-color': disputedColor(C) } },
      { id: 'disputed-fill', type: 'fill', source: 'world', 'source-layer': 'disputed', paint: { 'fill-pattern': 'hatch-dispute', 'fill-opacity': DISPUTED_HATCH_OPACITY } },
      { id: 'countries-line', type: 'line', source: 'world', 'source-layer': 'countries', paint: { 'line-color': C.border, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.4, 5, 1.2] } },
      { id: 'disputed-line', type: 'line', source: 'world', 'source-layer': 'disputed', paint: { 'line-color': C.disputeLine, 'line-width': 1, 'line-dasharray': [2, 2] } },
      {
        id: 'countries-selected-line', type: 'line', source: 'world', 'source-layer': 'countries',
        paint: { 'line-color': C.selectedLine, 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 2.2, ['boolean', ['feature-state', 'win'], false], 3, 0] },
      },
      {
        id: 'points-circle', type: 'circle', source: 'world', 'source-layer': 'points', filter: ['==', ['get', 'small'], 1],
        paint: {
          'circle-color': fillColor(C),
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3.5, 4, 6, 7, 9],
          'circle-stroke-color': ['case', ['boolean', ['feature-state', 'sel'], false], C.selectedLine, C.border],
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'sel'], false], 2, 1],
        },
      },
    ],
  };
}

function boundsOf(pts: [number, number][]): [[number, number], [number, number]] {
  let w = Infinity, s = 90, e = -Infinity, n = -90;
  for (const [x, y] of pts) {
    w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
  }
  return [[w, s], [e, n]];
}

export interface ControllerCallbacks {
  onCountryClick: (country: Country) => void;
  onDisabledClick: (country: Country, lngLat: [number, number]) => void;
  /** Hovered country and the pointer position inside the map container (for tooltips). */
  onHover?: (country: Country | null, point?: { x: number; y: number }) => void;
}

const LAYERS_FOR_STATE = ['countries', 'points'] as const;

export type MapProjection = 'globe' | 'mercator';

export class MapController {
  map: MLMap | null = null;
  private flags = new Map<number, FeatureFlags>();
  private hovered: number | null = null;
  private ready: Promise<void> | null = null;
  private cb: ControllerCallbacks | null = null;
  private failed = false;
  private theme: MapTheme = 'light';
  private projection: MapProjection = 'mercator';

  mount(container: HTMLElement, tilesUrl: string, cb: ControllerCallbacks, theme: MapTheme = 'light'): Promise<void> {
    this.theme = theme;
    ensureProtocol(tilesUrl, this.failed);
    this.failed = false;
    this.cb = cb;
    const map = new MaplibreMap({
      container,
      style: buildStyle(tilesUrl, PALETTES[theme]),
      center: [15, 20],
      zoom: 1.1,
      minZoom: 0.8,
      maxZoom: 8,
      // World copies let the Pacific be viewed as one ocean (e.g. New Zealand next to Kiribati and Samoa).
      renderWorldCopies: true,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: { compact: true },
      cooperativeGestures: false,
      fadeDuration: 0,
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.enable();
    this.map = map;
    // Pattern images are generated in code and supplied on demand (no sprite request needed).
    map.setMissingStyleImageResolver((id) => {
      const p = this.patterns()[id];
      if (p && !map.hasImage(id)) map.addImage(id, hatchImage(p[0], p[1]));
    });
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    this.ready = new Promise((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => fail(new Error('map_timeout')), LOAD_TIMEOUT_MS);
      function fail(err: Error) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        console.error('[CountryZero] map failed to load', err);
        self.failed = true;
        reject(err);
      }
      // Any error before the first full load means the map cannot be shown.
      map.on('error', (e) => fail(new Error(e.error?.message ?? 'map_error')));
      map.once('load', () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        // Re-apply any state set before load, and the theme if it changed while loading.
        for (const [fid, f] of this.flags) this.write(fid, f);
        for (const [layer, prop, value] of themedPaint(PALETTES[this.theme])) map.setPaintProperty(layer, prop, value);
        if (this.projection !== 'mercator') {
          map.setProjection({ type: this.projection });
          map.jumpTo({ zoom: this.globeZoom() });
        }
        resolve();
      });
    });

    const clickable = ['countries-fill', 'points-circle', 'disputed-fill'];
    map.on('click', (e) => {
      const feats = map.queryRenderedFeatures(e.point, { layers: clickable }) as MapGeoJSONFeature[];
      if (!feats.length) return;
      // Disputed overlays sit on top and are never selectable.
      const disputed = feats.find((f) => f.layer.id === 'disputed-fill');
      const point = feats.find((f) => f.layer.id === 'points-circle');
      const f = disputed ?? point ?? feats[0];
      const c = BY_FEATURE.get(Number(f.id));
      if (!c) return;
      if (!c.playable) this.cb?.onDisabledClick(c, [e.lngLat.lng, e.lngLat.lat]);
      else this.cb?.onCountryClick(c);
    });
    map.on('mousemove', (e) => {
      const feats = map.queryRenderedFeatures(e.point, { layers: clickable });
      const fid = feats.length ? Number((feats.find((f) => f.layer.id === 'points-circle') ?? feats[0]).id) : null;
      map.getCanvas().style.cursor = fid ? 'pointer' : '';
      if (fid !== this.hovered) {
        if (this.hovered !== null) this.set(this.hovered, { hov: false });
        this.hovered = fid;
        if (fid !== null) this.set(fid, { hov: true });
      }
      this.cb?.onHover?.(fid !== null ? (BY_FEATURE.get(fid) ?? null) : null, { x: e.point.x, y: e.point.y });
    });
    map.on('mouseout', () => {
      if (this.hovered !== null) this.set(this.hovered, { hov: false });
      this.hovered = null;
      this.cb?.onHover?.(null);
    });
    return this.ready;
  }

  private patterns(): Record<string, [string, string]> {
    const C = PALETTES[this.theme];
    return { hatch: C.hatch, 'hatch-dispute': C.dispute };
  }

  /**
   * Switches the map between the light and dark palettes in place: paint properties and pattern
   * images change, but the map, its tiles, camera and every feature state stay as they are.
   */
  setTheme(theme: MapTheme) {
    if (theme === this.theme) return;
    this.theme = theme;
    const map = this.map;
    if (!map || !map.isStyleLoaded()) return;
    for (const [layer, prop, value] of themedPaint(PALETTES[theme])) map.setPaintProperty(layer, prop, value);
    for (const [id, [a, b]] of Object.entries(this.patterns())) if (map.hasImage(id)) map.updateImage(id, hatchImage(a, b));
  }

  /** Globe or flat map (the atlas lets players switch; the game stays flat). Safe before load. */
  setProjection(p: MapProjection) {
    this.projection = p;
    const map = this.map;
    if (!map || !map.isStyleLoaded()) return;
    map.setProjection({ type: p });
    map.easeTo({ center: [15, 20], zoom: p === 'globe' ? this.globeZoom() : 1.1, duration: 600 });
  }

  /** Zoom at which the globe fills the map (it is about 320 px across at zoom 1.1). */
  private globeZoom() {
    const el = this.map?.getContainer();
    const w = el?.clientWidth ?? 800;
    const h = el?.clientHeight ?? 600;
    // Fill the screen: the globe spans the short side, and on tall phones reaches 70% of the height.
    const size = Math.max(Math.min(w, h) * 1.02, Math.max(w, h) * 0.7);
    return Math.max(0.8, 1.1 + Math.log2(size / 320));
  }

  getTheme(): MapTheme {
    return this.theme;
  }

  whenReady() {
    return this.ready ?? Promise.resolve();
  }

  private reapplyQueued = false;
  private write(fid: number, f: FeatureFlags) {
    const map = this.map;
    if (!map) return;
    if (!map.isStyleLoaded()) {
      // Mid style update (e.g. a projection switch): the flags are kept in this.flags, so push them all
      // once the map settles instead of dropping this change.
      if (this.ready && !this.reapplyQueued) {
        this.reapplyQueued = true;
        map.once('idle', () => {
          this.reapplyQueued = false;
          if (this.map !== map || !map.isStyleLoaded()) return;
          for (const [id, flags] of this.flags) this.write(id, flags);
        });
      }
      return;
    }
    for (const sourceLayer of LAYERS_FOR_STATE) map.setFeatureState({ source: 'world', sourceLayer, id: fid }, f);
    if (fid >= 0) map.setFeatureState({ source: 'world', sourceLayer: 'disputed', id: fid }, f);
  }

  /** Merge flags for one feature and push them to the map. */
  set(fid: number, patch: FeatureFlags) {
    const next = { ...(this.flags.get(fid) ?? {}), ...patch };
    this.flags.set(fid, next);
    this.write(fid, patch);
  }

  setById(id: string, patch: FeatureFlags) {
    const c = BY_ID.get(id);
    if (c) this.set(c.featureId, patch);
  }

  /** Full sync used once when a challenge loads (or after a reconnect). */
  syncAll(opts: { pool: ReadonlySet<string> | null; eliminated: ReadonlySet<string>; selected: ReadonlySet<string>; winner?: string | null }) {
    for (const c of BY_ID.values()) {
      if (!c.playable) continue;
      this.set(c.featureId, {
        out: !!opts.pool && !opts.pool.has(c.id),
        elim: opts.eliminated.has(c.id),
        sel: opts.selected.has(c.id),
        rev: '',
        win: opts.winner === c.id,
      });
    }
  }

  focusCountry(id: string) {
    const c = BY_ID.get(id);
    if (!c || !this.map) return;
    const [w, s, e0, n] = c.box;
    // Boxes that cross the date line (Fiji, Kiribati, Russia) are stored with west > east.
    const e = e0 < w ? e0 + 360 : e0;
    const pad = Math.min(80, Math.round(Math.min(this.map.getContainer().clientWidth, this.map.getContainer().clientHeight) / 6));
    this.map.fitBounds([[w, s], [e, n]], { padding: pad, maxZoom: c.small ? 6 : 5, duration: 600 });
  }

  /**
   * Frames a set of countries (continent mode). Uses label points so antimeridian-spanning boxes
   * don't blow up the view, and wraps across the date line when that gives a tighter frame
   * (Americas & Oceania: Australia and the Pacific sit west of the Americas, across the Pacific, not on the far side).
   */
  fitToIds(ids: Iterable<string>, animate = false) {
    if (!this.map) return;
    const pts: [number, number][] = [];
    for (const id of ids) {
      const c = BY_ID.get(id);
      if (c) pts.push(c.label);
    }
    if (!pts.length) return;
    const b = boundsOf(pts);
    const wrapped = boundsOf(pts.map(([x, y]) => [x < 0 ? x + 360 : x, y]));
    const best = wrapped[1][0] - wrapped[0][0] < b[1][0] - b[0][0] ? wrapped : b;
    this.home = { bounds: [[best[0][0] - 4, best[0][1] - 4], [best[1][0] + 4, best[1][1] + 4]] };
    const pad = Math.round(Math.min(this.map.getContainer().clientWidth, this.map.getContainer().clientHeight) / 12);
    this.map.fitBounds(this.home.bounds, { padding: pad, duration: animate ? 600 : 0, maxZoom: 4 });
  }

  private home: { bounds: [[number, number], [number, number]] } | null = null;

  resetView() {
    if (this.projection === 'globe' && this.map) {
      this.map.easeTo({ center: [15, 20], zoom: this.globeZoom(), duration: 500 });
      return;
    }
    if (this.home && this.map) {
      this.map.fitBounds(this.home.bounds, { padding: 30, duration: 500, maxZoom: 4 });
      return;
    }
    this.map?.easeTo({ center: [15, 20], zoom: 1.1, duration: 500 });
  }

  zoomBy(delta: number) {
    if (!this.map) return;
    this.map.easeTo({ zoom: this.map.getZoom() + delta, duration: 250 });
  }

  /** Screen position of a country's label point (used by end-to-end tests). */
  project(id: string): { x: number; y: number } | null {
    const c = BY_ID.get(id);
    if (!c || !this.map) return null;
    const p = this.map.project(c.label);
    return { x: p.x, y: p.y };
  }

  resize() {
    this.map?.resize();
  }

  destroy() {
    this.home = null;
    this.map?.remove();
    this.map = null;
    this.flags.clear();
  }
}
