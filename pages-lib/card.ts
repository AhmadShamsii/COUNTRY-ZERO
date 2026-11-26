/**
 * Share-card PNG (1200×630) for link previews, drawn with a built-in pixel font into an indexed
 * image and compressed with the runtime's native zlib. No WASM, no font files, ~1 ms of CPU, so it
 * fits the Workers free plan.
 */

const W = 1200;
const H = 630;

// Palette indexes.
const BG = 0;
const ORANGE = 1;
const CREAM = 2;
const MUTED = 3;
const GREEN = 4;
const YELLOW = 5;
const RED = 6;
const SLATE = 7;
const BG2 = 8;
const PALETTE = [
  [0x12, 0x22, 0x38],
  [0xff, 0x6a, 0x3d],
  [0xf3, 0xea, 0xd6],
  [0x9a, 0xa7, 0xbd],
  [0x3f, 0xbf, 0x7f],
  [0xf2, 0xc9, 0x4c],
  [0xe5, 0x53, 0x3d],
  [0x2b, 0x3a, 0x52],
  [0x1a, 0x2d, 0x47],
];

// 5×7 pixel font. Each glyph: 7 rows of 5 bits.
const FONT: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10011', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '?': ['01110', '10001', '00001', '00010', '00100', '00000', '00100'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '.': ['00000', '00000', '00000', '00000', '00000', '00000', '00100'],
  ':': ['00000', '00100', '00000', '00000', '00000', '00100', '00000'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  "'": ['00100', '00100', '00000', '00000', '00000', '00000', '00000'],
  '·': ['00000', '00000', '00000', '00100', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

class Canvas {
  px = new Uint8Array(W * H);
  rect(x: number, y: number, w: number, h: number, c: number) {
    const x0 = Math.max(0, Math.floor(x));
    const x1 = Math.min(W, Math.floor(x + w));
    for (let yy = Math.max(0, Math.floor(y)); yy < Math.min(H, Math.floor(y + h)); yy++) this.px.fill(c, yy * W + x0, yy * W + x1);
  }
  /** Rounded rectangle (corner radius r). */
  rrect(x: number, y: number, w: number, h: number, r: number, c: number) {
    for (let yy = 0; yy < h; yy++) {
      const dy = yy < r ? r - yy - 0.5 : yy >= h - r ? yy - (h - r) + 0.5 : 0;
      const inset = dy > 0 ? r - Math.sqrt(Math.max(0, r * r - dy * dy)) : 0;
      this.rect(x + inset, y + yy, w - 2 * inset, 1, c);
    }
  }
  static textWidth(s: string, scale: number) {
    return s.length ? (s.length * 6 - 1) * scale : 0;
  }
  text(s: string, x: number, y: number, scale: number, c: number) {
    let cx = x;
    for (const ch of s.toUpperCase()) {
      const g = FONT[ch] ?? FONT['?'];
      g.forEach((row, ry) => {
        for (let rx = 0; rx < 5; rx++) if (row[rx] === '1') this.rect(cx + rx * scale, y + ry * scale, scale, scale, c);
      });
      cx += 6 * scale;
    }
    return cx;
  }
}

/** Keeps only characters the pixel font can draw. */
export function fontSafe(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .split('')
    .filter((ch) => ch in FONT)
    .join('');
}

export interface CardData {
  head: string; // "#5 · WORLD 1/3"
  big: string; // "87/100" or "ROUND 3/10"
  squares: ('g' | 'y' | 'r' | 'n')[];
  footer: string; // "CAN YOU BEAT THEM?"
}

export async function renderCard(d: CardData): Promise<Uint8Array> {
  const cv = new Canvas();
  // Background with a soft circle in the corner.
  cv.rrect(820, -160, 520, 520, 260, BG2);
  // Logo: K badge + wordmark.
  cv.rrect(70, 56, 96, 96, 22, ORANGE);
  cv.text('K', 70 + (96 - Canvas.textWidth('K', 10)) / 2, 56 + (96 - 70) / 2, 10, BG);
  cv.text('KLI', 196, 76, 8, CREAM);
  cv.text('MINATE', 196 + 3 * 48, 76, 8, ORANGE);
  // Puzzle line.
  const head = fontSafe(d.head).slice(0, 34);
  cv.text(head, 72, 196, 5, MUTED);
  // Big score.
  const big = fontSafe(d.big).slice(0, 12);
  const scale = Canvas.textWidth(big, 18) <= 1060 ? 18 : Math.floor(1060 / Math.max(1, big.length * 6 - 1));
  cv.text(big, 70, 262, scale, ORANGE);
  // Round squares.
  const n = Math.min(12, d.squares.length);
  const size = n > 10 ? 72 : 80;
  const gap = 16;
  d.squares.slice(0, n).forEach((s, i) => {
    const c = s === 'g' ? GREEN : s === 'y' ? YELLOW : s === 'r' ? RED : SLATE;
    cv.rrect(72 + i * (size + gap), 412, size, size, 14, c);
  });
  // Footer.
  cv.text(fontSafe(d.footer).slice(0, 26), 72, 552, 5, CREAM);
  const site = 'KLIMINATE.COM';
  cv.text(site, W - 72 - Canvas.textWidth(site, 4), 556, 4, MUTED);
  return encodePng(cv.px);
}

// ---- PNG encoding (8-bit indexed) ----

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
async function zlib(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const stream = new Blob([data]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function encodePng(px: Uint8Array): Promise<Uint8Array> {
  const raw = new Uint8Array((W + 1) * H);
  for (let y = 0; y < H; y++) raw.set(px.subarray(y * W, (y + 1) * W), y * (W + 1) + 1); // filter byte 0
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 3; // indexed colour
  const plte = new Uint8Array(PALETTE.length * 3);
  PALETTE.forEach((c, i) => plte.set(c, i * 3));
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('PLTE', plte),
    chunk('IDAT', await zlib(raw)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
