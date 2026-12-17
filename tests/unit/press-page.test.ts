import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pressPage } from '../../pages-lib/press';

describe('press page', () => {
  it('links only press files that exist', () => {
    const html = pressPage();
    const files = [...html.matchAll(/src="(\/press-kit\/[^"]+)"/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const f of files) expect(existsSync(resolve(__dirname, '../../public', `.${f}`))).toBe(true);
    expect(html).toContain('<link rel="canonical" href="https://kliminate.com/press">');
  });
});

describe('routing', () => {
  it('never excludes a function page from Functions in _routes.json', async () => {
    const { readFileSync } = await import('node:fs');
    const routes = JSON.parse(readFileSync('public/_routes.json', 'utf8')) as { exclude: string[] };
    // "/x/*" also matches "/x", so a static folder must not share its name with a page.
    for (const page of ['press', 'teachers', 'list', 'answers', 'quiz']) expect(routes.exclude).not.toContain(`/${page}/*`);
  });
});
