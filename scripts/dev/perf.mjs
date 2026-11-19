// Measures lobby load on a local production build (vite preview on :4173). Prints medians of N cold runs.
// Usage: node scripts/dev/perf.mjs [runs]
import { chromium } from '@playwright/test';
const runs = Number(process.argv[2] ?? 5);
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const rows = [];
for (let i = 0; i < runs; i++) {
  const ctx = await b.newContext({ viewport: { width: 1360, height: 860 } });
  const p = await ctx.newPage();
  const t0 = Date.now();
  await p.goto('http://127.0.0.1:4173/');
  await p.getByTestId('play-daily').waitFor({ timeout: 30000 });
  const actions = Date.now() - t0;
  await p.waitForSelector('[data-testid=lobby-map][data-map-status=ready]', { timeout: 60000 });
  const map = Date.now() - t0;
  const m = await p.evaluate(() => {
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
    const res = performance.getEntriesByType('resource');
    const bytes = res.reduce((s, r) => s + (r.decodedBodySize || 0), 0);
    return { fcp, bytes, count: res.length };
  });
  rows.push({ actions, map, ...m });
  await ctx.close();
}
await b.close();
const med = (k) => { const v = rows.map((r) => r[k]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
console.log(JSON.stringify(rows));
console.log(`runs=${runs} fcp_ms=${Math.round(med('fcp'))} actions_visible_ms=${med('actions')} lobby_map_ready_ms=${med('map')} decoded_MB=${(med('bytes') / 1048576).toFixed(2)} requests=${med('count')}`);
