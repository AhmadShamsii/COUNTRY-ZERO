#!/usr/bin/env node
/**
 * Builds the portal zip: `pnpm build:portal` (default crazygames) or `pnpm build:portal -- crazygames`.
 * 1. vite build with VITE_PORTAL set (relative paths, hash routing, no share/sign-in/Discord links).
 * 2. Removes files only kliminate.com needs (Cloudflare config, SEO, teacher pack, push worker).
 * 3. Removes links back to kliminate.com from index.html (canonical, Open Graph, manifest).
 * 4. Zips dist-<portal>/ into kliminate-<portal>.zip, ready to upload.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const portal = (process.argv.slice(2).find((a) => !a.startsWith('-')) ?? 'crazygames').toLowerCase();
if (!/^[a-z0-9-]+$/.test(portal)) throw new Error(`bad portal name: ${portal}`);
const out = `dist-${portal}`;
const zip = `kliminate-${portal}.zip`;

execFileSync('npx', ['vite', 'build'], { stdio: 'inherit', env: { ...process.env, VITE_PORTAL: portal } });

const drop = ['_headers', '_redirects', '_routes.json', 'robots.txt', 'teachers', 'push-sw.js', 'manifest.webmanifest', 'og-image.jpg', 'apple-touch-icon.png', 'screenshots'];
for (const f of readdirSync(out)) if (drop.includes(f) || /^[0-9a-f]{32}\.txt$/.test(f)) rmSync(join(out, f), { recursive: true, force: true });

const indexPath = join(out, 'index.html');
let html = readFileSync(indexPath, 'utf8');
html = html
  .replace(/^\s*<link rel="(canonical|manifest|apple-touch-icon)"[^>]*>\s*$/gm, '')
  .replace(/^\s*<meta (property="og:[^"]*"|name="twitter:[^"]*")[^>]*>\s*$/gm, '')
  .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '');
if (/kliminate\.com/.test(html)) throw new Error('index.html still mentions kliminate.com');

// Playgama: ship Playgama Bridge next to index.html, load it before the game, and add its config file.
// The game calls bridge.initialize() and sends game_ready / gameplay_started / gameplay_stopped (src/lib/portal.ts).
if (portal === 'playgama') {
  const sdk = join('node_modules', '@playgama', 'bridge', 'dist', 'playgama-bridge.js');
  copyFileSync(sdk, join(out, 'playgama-bridge.js'));
  writeFileSync(join(out, 'playgama-bridge-config.json'), JSON.stringify({ sendAnalyticsEvents: true }, null, 2) + '\n');
  html = html.replace(/<head>/, '<head>\n    <script src="./playgama-bridge.js"></script>');
  if (!html.includes('playgama-bridge.js')) throw new Error('could not add playgama-bridge.js to index.html');
}
writeFileSync(indexPath, html);

// Portal rule check: no link back to the playable web version anywhere in the shipped code.
const offenders = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|html|css)$/.test(f) && /https:\/\/kliminate\.com\/(?!c\/)/.test(readFileSync(p, 'utf8'))) offenders.push(p);
  }
};
walk(out);
if (offenders.length) console.warn(`note: these files still contain a kliminate.com URL (code paths hidden in portal builds):\n  ${offenders.join('\n  ')}`);

if (existsSync(zip)) rmSync(zip);
execFileSync('zip', ['-qr', join('..', zip), '.'], { cwd: out, stdio: 'inherit' });
const mb = (statSync(zip).size / 1024 / 1024).toFixed(1);
console.log(`\n${zip}: ${mb} MB (CrazyGames limits: 50 MB initial download, 250 MB total, 1,500 files)`);
