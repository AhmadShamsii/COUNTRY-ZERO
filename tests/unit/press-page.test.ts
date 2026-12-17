import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pressPage } from '../../pages-lib/press';

describe('press page', () => {
  it('links only press files that exist', () => {
    const html = pressPage();
    const files = [...html.matchAll(/src="(\/press\/[^"]+)"/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const f of files) expect(existsSync(resolve(__dirname, '../../public', `.${f}`))).toBe(true);
    expect(html).toContain('<link rel="canonical" href="https://kliminate.com/press">');
  });
});
