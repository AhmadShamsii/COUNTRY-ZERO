// Manual check of Pacific wrapping on a local production build (vite preview :4173, VITE_E2E_HOOKS=1, local stack up).
// Lobby: hover New Zealand and Kiribati, drag the map west across the date line, and hover New Zealand again.
// Also collects console errors.
import { chromium } from '@playwright/test';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1360, height: 860 } });
const errors = [];
p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
const out = {};
await p.goto('http://127.0.0.1:4173/');
await p.waitForSelector('[data-testid=lobby-map][data-map-status=ready]', { timeout: 60000 });
await p.evaluate(() => window.__czLobby.ready());
const shell = await p.getByTestId('lobby-map').boundingBox();
// Label points of island countries can fall in the sea, so try a small ring around the point.
async function hoverAt(x, y) {
  const tip = p.getByTestId('lobby-map-tooltip');
  for (const [dx, dy] of [[0, 0], [6, -6], [-6, 6], [10, 0], [-10, 0], [0, 10], [0, -10], [14, -14], [-14, 14]]) {
    await p.mouse.move(x + dx, y + dy);
    await p.waitForTimeout(120);
    if (!(await tip.evaluate((e) => e.hidden))) return (await tip.textContent())?.trim();
  }
  return '(no country under pointer)';
}
for (const id of ['NZL', 'KIR']) {
  const pt = await p.evaluate((i) => window.__czLobby.project(i), id);
  out[`lobby_${id}_point`] = pt;
  if (pt) out[`lobby_${id}_tooltip`] = await hoverAt(shell.x + pt.x, shell.y + pt.y);
}
// Drag the map west so the Pacific crosses the centre, then hover New Zealand again.
await p.mouse.move(shell.x + shell.width / 2, shell.y + shell.height / 2);
await p.mouse.down();
await p.mouse.move(shell.x + shell.width / 2 - 500, shell.y + shell.height / 2, { steps: 10 });
await p.mouse.up();
await p.waitForTimeout(2500); // let drag inertia finish
for (const id of ['NZL', 'AUS', 'FJI', 'KIR', 'JPN', 'USA', 'PNG']) {
  const pt = await p.evaluate((i) => window.__czLobby.project(i), id);
  const inside = pt && pt.x > 0 && pt.y > 0 && pt.x < shell.width && pt.y < shell.height;
  out[`after_drag_${id}`] = inside ? await hoverAt(shell.x + pt.x, shell.y + pt.y) : `offscreen ${JSON.stringify(pt)}`;
}
await p.screenshot({ path: process.argv[2] ? `${process.argv[2]}/pacific-lobby.png` : '/dev/null' }).catch(() => undefined);
console.log(JSON.stringify({ ...out, errors }, null, 1));
await b.close();
