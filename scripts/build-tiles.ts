/**
 * Builds public/map/world.pmtiles: a static vector-tile archive with
 *   - layer "countries": Natural Earth 1:50m admin-0 polygons (feature id = registry featureId)
 *   - layer "disputed":  selected Natural Earth 1:10m disputed-area polygons
 *   - layer "points":    label points for every entity (used to make microstates clickable)
 * No external tile service is needed at runtime.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import geojsonvt from 'geojson-vt';
import vtpbf from 'vt-pbf';
import { zxyToTileId } from 'pmtiles';

const ROOT = resolve(import.meta.dirname, '..');
const MAX_ZOOM = 6;
const registry: any[] = JSON.parse(readFileSync(resolve(ROOT, 'src/data/countries.json'), 'utf8'));
const byGeom = new Map(registry.map((e) => [e.geometryId, e]));

const ne = JSON.parse(readFileSync(resolve(ROOT, 'data/raw/ne_50m_admin_0_countries.geojson'), 'utf8'));
const disputedRaw = JSON.parse(readFileSync(resolve(ROOT, 'data/raw/ne_10m_admin_0_disputed_areas.geojson'), 'utf8'));

const countries = {
  type: 'FeatureCollection',
  features: ne.features.map((f: any) => {
    const e = byGeom.get(f.properties.ADM0_A3);
    if (!e) throw new Error(`No registry entry for geometry ${f.properties.ADM0_A3}`);
    return { type: 'Feature', id: e.featureId, geometry: f.geometry, properties: { fid: e.featureId, np: e.playable ? 0 : 1 } };
  }),
};
const disputed = {
  type: 'FeatureCollection',
  features: disputedRaw.features
    .map((f: any) => ({ f, e: byGeom.get(`D_${f.properties.BRK_A3}`) }))
    .filter(({ e }: any) => e)
    .map(({ f, e }: any) => ({ type: 'Feature', id: e.featureId, geometry: f.geometry, properties: { fid: e.featureId } })),
};
// Points: small entities get a clickable circle, all get a label anchor.
const areaOf = (e: any) => e.areaKm2 ?? null;
const points = {
  type: 'FeatureCollection',
  features: registry
    .filter((e) => e.entityType !== 'disputed_area')
    .map((e) => ({
      type: 'Feature',
      id: e.featureId,
      geometry: { type: 'Point', coordinates: e.label },
      properties: { fid: e.featureId, np: e.playable ? 0 : 1, small: e.small ? 1 : 0 },
    })),
};
void areaOf;

const opts = { maxZoom: MAX_ZOOM, indexMaxZoom: MAX_ZOOM, indexMaxPoints: 0, tolerance: 3, extent: 4096, buffer: 64 };
const idx = {
  countries: new geojsonvt(countries as any, opts),
  disputed: new geojsonvt(disputed as any, opts),
  points: new geojsonvt(points as any, { ...opts, tolerance: 0 }),
};

type Entry = { tileId: number; offset: number; length: number; runLength: number };
const entries: Entry[] = [];
const chunks: Buffer[] = [];
const seen = new Map<string, { offset: number; length: number }>();
let offset = 0;
let addressed = 0;

const tiles: { id: number; z: number; x: number; y: number }[] = [];
for (let z = 0; z <= MAX_ZOOM; z++) {
  const n = 1 << z;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) tiles.push({ id: zxyToTileId(z, x, y), z, x, y });
}
tiles.sort((a, b) => a.id - b.id);

for (const t of tiles) {
  const layers: Record<string, any> = {};
  for (const [name, index] of Object.entries(idx)) {
    const tile = index.getTile(t.z, t.x, t.y);
    if (tile && tile.features.length) layers[name] = tile;
  }
  if (!Object.keys(layers).length) continue;
  const pbf = Buffer.from(vtpbf.fromGeojsonVt(layers, { version: 2 }));
  const gz = gzipSync(pbf, { level: 9 });
  const hash = createHash('sha1').update(gz).digest('hex');
  addressed++;
  let loc = seen.get(hash);
  if (!loc) {
    loc = { offset, length: gz.length };
    seen.set(hash, loc);
    chunks.push(gz);
    offset += gz.length;
  }
  const last = entries[entries.length - 1];
  if (last && last.offset === loc.offset && last.tileId + last.runLength === t.id) last.runLength++;
  else entries.push({ tileId: t.id, offset: loc.offset, length: loc.length, runLength: 1 });
}

function varint(out: number[], v: number) {
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80);
    v = Math.floor(v / 0x80);
  }
  out.push(v);
}
function serializeDir(es: Entry[]) {
  const out: number[] = [];
  varint(out, es.length);
  let last = 0;
  for (const e of es) {
    varint(out, e.tileId - last);
    last = e.tileId;
  }
  for (const e of es) varint(out, e.runLength);
  for (const e of es) varint(out, e.length);
  es.forEach((e, i) => {
    if (i > 0 && e.offset === es[i - 1].offset + es[i - 1].length) varint(out, 0);
    else varint(out, e.offset + 1);
  });
  return gzipSync(Buffer.from(out), { level: 9 });
}

const rootDir = serializeDir(entries);
if (127 + rootDir.length > 16384) throw new Error(`Root directory too large (${rootDir.length} bytes); add leaf directories`);
const metadata = gzipSync(
  Buffer.from(
    JSON.stringify({
      name: 'Country Zero world',
      attribution: 'Natural Earth (public domain)',
      vector_layers: [
        { id: 'countries', fields: { fid: 'Number', np: 'Number' } },
        { id: 'disputed', fields: { fid: 'Number' } },
        { id: 'points', fields: { fid: 'Number', np: 'Number', small: 'Number' } },
      ],
    }),
  ),
);
const tileData = Buffer.concat(chunks);

const header = Buffer.alloc(127);
header.write('PMTiles', 0, 'ascii');
header.writeUInt8(3, 7);
const rootOff = 127;
const metaOff = rootOff + rootDir.length;
const leafOff = metaOff + metadata.length;
const dataOff = leafOff;
const u64 = (pos: number, v: number) => header.writeBigUInt64LE(BigInt(v), pos);
u64(8, rootOff);
u64(16, rootDir.length);
u64(24, metaOff);
u64(32, metadata.length);
u64(40, leafOff);
u64(48, 0);
u64(56, dataOff);
u64(64, tileData.length);
u64(72, addressed);
u64(80, entries.length);
u64(88, seen.size);
header.writeUInt8(1, 96); // clustered
header.writeUInt8(2, 97); // internal compression gzip
header.writeUInt8(2, 98); // tile compression gzip
header.writeUInt8(1, 99); // mvt
header.writeUInt8(0, 100);
header.writeUInt8(MAX_ZOOM, 101);
header.writeInt32LE(-180e7, 102);
header.writeInt32LE(-85e7, 106);
header.writeInt32LE(180e7, 110);
header.writeInt32LE(85e7, 114);
header.writeUInt8(1, 118);
header.writeInt32LE(0, 119);
header.writeInt32LE(20e7, 123);

mkdirSync(resolve(ROOT, 'public/map'), { recursive: true });
const file = Buffer.concat([header, rootDir, metadata, tileData]);
writeFileSync(resolve(ROOT, 'public/map/world.pmtiles'), file);
console.log(`world.pmtiles: ${(file.length / 1024).toFixed(0)} KiB, ${addressed} tiles, ${seen.size} unique, root dir ${rootDir.length} B`);
