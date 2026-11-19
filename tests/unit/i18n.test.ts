import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en.json';
import es from '@/i18n/locales/es.json';
import fr from '@/i18n/locales/fr.json';
import de from '@/i18n/locales/de.json';
import pt from '@/i18n/locales/pt.json';
import ar from '@/i18n/locales/ar.json';

type Tree = { [k: string]: string | Tree };
/** Flattened keys with plural suffixes folded, so "x_one"/"x_other" count as "x". */
function keys(t: Tree, prefix = ''): Set<string> {
  const out = new Set<string>();
  for (const [k, v] of Object.entries(t)) {
    const base = k.replace(/_(zero|one|two|few|many|other)$/, '');
    if (typeof v === 'string') out.add(prefix + base);
    else for (const x of keys(v, `${prefix}${k}.`)) out.add(x);
  }
  return out;
}
const placeholders = (s: string) => [...s.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]).sort();
function strings(t: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(t)) {
    if (typeof v === 'string') out.set(prefix + k, v);
    else for (const [a, b] of strings(v, `${prefix}${k}.`)) out.set(a, b);
  }
  return out;
}

describe('UNIT-I18N translations', () => {
  const base = keys(en as Tree);
  for (const [lang, data] of Object.entries({ es, fr, de, pt, ar })) {
    it(`UNIT-I18N-01 ${lang} has every English key`, () => {
      const have = keys(data as Tree);
      expect([...base].filter((k) => !have.has(k))).toEqual([]);
    });
    it(`UNIT-I18N-02 ${lang} keeps the placeholders of each English string`, () => {
      const ours = strings(data as Tree);
      const bad: string[] = [];
      for (const [k, v] of strings(en as Tree)) {
        const other = ours.get(k);
        // Plural forms may legitimately drop {{count}} ("one country" in Arabic), so only check non-plural keys.
        if (other === undefined || /_(zero|one|two|few|many|other)$/.test(k)) continue;
        if (placeholders(v).join() !== placeholders(other).join()) bad.push(k);
      }
      expect(bad).toEqual([]);
    });
  }
});
