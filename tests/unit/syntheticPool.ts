/**
 * A synthetic, fully controlled question pool for engine tests (the repo's fixture questions are too few for the
 * 2026-12 tier caps in World). Countries are taken in id order and each question eliminates one contiguous window of
 * them, at every offset that is a multiple of 5, so a sequence can always tile the pool down to the 5-country block
 * that holds the hidden country. Every country also gets an extra-hard final question that eliminates the rest of its 5-country block.
 */
import { COUNTRY_AREA } from '../../src/lib/engine/areas';
import { ALLOWED_CATEGORIES } from '../../src/lib/engine/config';
import type { EngineQuestion, RegistryCountry } from '../../src/lib/engine/types';

export function windowPool(registry: readonly RegistryCountry[], opts: { continent?: string; sizes?: [number, number][] } = {}): EngineQuestion[] {
  const ids = registry
    .filter((c) => c.playable && (!opts.continent || c.continent === opts.continent))
    .map((c) => c.id)
    // By area, then id: the 5-country blocks stay inside one area, as the World final-round cluster rule needs.
    .sort((a, b) => (COUNTRY_AREA[a] ?? '').localeCompare(COUNTRY_AREA[b] ?? '') || a.localeCompare(b));
  // [window size, difficulty]
  const sizes = opts.sizes ?? [[5, 1], [10, 1], [15, 1], [10, 2], [15, 2], [20, 2], [15, 3], [20, 3], [25, 3]];
  const qs: EngineQuestion[] = [];
  let k = 0;
  for (const [size, difficulty] of sizes) {
    for (let off = 0; off < ids.length; off += 5) {
      const matching = ids.slice(off, off + size);
      if (matching.length < 3) continue;
      const id = `w${size}d${difficulty}o${off}`;
      qs.push({ versionId: id, questionId: id, statement: id, category: ALLOWED_CATEGORIES[k++ % ALLOWED_CATEGORIES.length], difficulty, family: id, leakageRisk: 'low', sourceQuality: 2, matching, unknown: [], finalWorld: false, finalContinents: [] });
    }
  }
  for (const [i, h] of ids.entries()) {
    // The final question eliminates the rest of the hidden country's 5-country block (a final question's full answer set
    // must fit the tier cap in World).
    const block = ids.slice(i - (i % 5), i - (i % 5) + 5);
    const id = `final-${h}`;
    qs.push({ versionId: id, questionId: id, statement: id, category: ALLOWED_CATEGORIES[k++ % ALLOWED_CATEGORIES.length], difficulty: 4, family: id, leakageRisk: 'low', sourceQuality: 2, matching: block.filter((x) => x !== h), unknown: [], finalWorld: true, finalContinents: ['asia', 'europe', 'africa', 'americas_oceania'] });
  }
  return qs;
}
