// Deep-merges scripts/i18n-patches/<lang>.json into src/i18n/locales/<lang>.json (patch wins).
import { readFileSync, writeFileSync } from 'node:fs';
const merge = (a, b) => {
  for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' ? merge(a[k], v) : v;
  return a;
};
for (const lang of ['en', 'es', 'fr', 'de', 'pt', 'ar']) {
  const file = `src/i18n/locales/${lang}.json`;
  const out = merge(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(readFileSync(`scripts/i18n-patches/${lang}.json`, 'utf8')));
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
}
console.log('merged');
