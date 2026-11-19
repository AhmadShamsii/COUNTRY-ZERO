// Builds one small raster sprite of every flag (public/flags/sprite.webp + src/data/flag-sprite.json)
// so map tooltips can show a flag instantly from a single cached image instead of one request per country.
// Renders the SVGs in headless Chromium (Playwright). Run after copy-flags: node scripts/build-flag-sprite.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const W = 40; // cell size in px (displayed at 20x15, so 2x for sharp edges on high-DPI screens)
const H = 30;
const COLS = 16;
const codes = readdirSync('public/flags')
  .filter((f) => /^[a-z]{2}(-[a-z]+)?\.svg$/.test(f))
  .map((f) => f.slice(0, -4))
  .sort();
const rows = Math.ceil(codes.length / COLS);
const svgs = codes.map((c) => `data:image/svg+xml;base64,${readFileSync(`public/flags/${c}.svg`).toString('base64')}`);

const browser = await chromium.launch();
const page = await browser.newPage();
const dataUrl = await page.evaluate(
  async ({ svgs, W, H, COLS, rows }) => {
    const canvas = document.createElement('canvas');
    canvas.width = W * COLS;
    canvas.height = H * rows;
    const g = canvas.getContext('2d');
    await Promise.all(
      svgs.map(
        (src, i) =>
          new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              g.drawImage(img, (i % COLS) * W, Math.floor(i / COLS) * H, W, H);
              resolve();
            };
            img.onerror = reject;
            img.src = src;
          }),
      ),
    );
    return canvas.toDataURL('image/webp', 0.9);
  },
  { svgs, W, H, COLS, rows },
);
await browser.close();
writeFileSync('public/flags/sprite.webp', Buffer.from(dataUrl.split(',')[1], 'base64'));
const index = Object.fromEntries(codes.map((c, i) => [c, i]));
writeFileSync('src/data/flag-sprite.json', JSON.stringify({ cell: [W, H], cols: COLS, rows, index }) + '\n');
console.log(`sprite: ${codes.length} flags, ${COLS}x${rows} cells`);
