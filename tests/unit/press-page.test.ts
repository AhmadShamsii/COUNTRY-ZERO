import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pressPage } from '../../pages-lib/press';

describe('press page', () => {
  it('links only press files that exist', () => {
    const html = pressPage();
    const files = [...new Set([...html.matchAll(/(?:src|poster|href)="(\/press-kit\/[^"]+)"/g)].map((m) => m[1]))];
    expect(files.length).toBeGreaterThanOrEqual(13);
    expect(files).toContain('/press-kit/kliminate-game-tour.mp4');
    for (const f of files) expect(existsSync(resolve(__dirname, '../../public', `.${f}`))).toBe(true);
    expect(html).toContain('<link rel="canonical" href="https://kliminate.com/press">');
    // The journey runs home -> archive, in order.
    const order = ['1-home', '2-round1', '3-round1-result', '4-round2', '5-final-result', '6-detailed-results', '7-learn', '8-archive'];
    const pos = order.map((k) => html.indexOf(`kliminate-journey-${k}.jpg`));
    expect(pos.every((p, i) => p > 0 && (i === 0 || p > pos[i - 1]))).toBe(true);
    expect(html).not.toContain('unlimited Continents');
    expect(html).toContain('Learn about countries');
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
