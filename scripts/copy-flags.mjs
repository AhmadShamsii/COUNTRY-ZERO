// Copies the flag SVGs the game needs (one per registry entity with an ISO code) from the
// flag-icons package (MIT) into public/flags. Run after upgrading flag-icons: node scripts/copy-flags.mjs
import { copyFileSync, mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
const countries = JSON.parse(readFileSync('src/data/countries.json', 'utf8'));
const src = 'node_modules/flag-icons/flags/4x3';
mkdirSync('public/flags', { recursive: true });
let n = 0;
for (const c of countries) {
  if (!c.iso2) continue;
  const code = c.iso2.toLowerCase();
  const from = `${src}/${code}.svg`;
  if (!existsSync(from)) continue;
  copyFileSync(from, `public/flags/${code}.svg`);
  n++;
}
copyFileSync('node_modules/flag-icons/LICENSE', 'public/flags/LICENSE.txt');
writeFileSync('public/flags/README.txt', 'Flag images from the flag-icons package (https://flagicons.lipis.dev), MIT licence. Copied by scripts/copy-flags.mjs.\n');
console.log(`copied ${n} flags`);
