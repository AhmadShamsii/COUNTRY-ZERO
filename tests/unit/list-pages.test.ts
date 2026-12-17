import { describe, expect, it } from 'vitest';
import { listBySlug, listIndexPage, listPage, LISTS } from '../../pages-lib/lists';
import { buildQuizzes } from '../../pages-lib/quiz';

describe('country list pages', () => {
  it('has unique slugs, flags and non-empty answers', () => {
    expect(new Set(LISTS.map((l) => l.slug)).size).toBe(LISTS.length);
    for (const l of LISTS) {
      expect(l.items.length).toBeGreaterThan(0);
      for (const i of l.items) expect(i.iso2).toMatch(/^[a-z]{2}$/);
      expect(l.description.length).toBeLessThanOrEqual(300);
    }
  });

  it('keeps the well-known answers', () => {
    expect(listBySlug('landlocked-countries')!.items).toHaveLength(44);
    expect(listBySlug('doubly-landlocked-countries')!.items.map((i) => i.name)).toEqual(['Liechtenstein', 'Uzbekistan']);
    expect(listBySlug('countries-that-border-china')!.items).toHaveLength(14);
    expect(listBySlug('countries-that-border-russia')!.items).toHaveLength(14);
    expect(listBySlug('countries-that-border-brazil')!.items.find((i) => i.name === 'France')?.note).toBe('(via French Guiana)');
  });

  it('renders a page with canonical, FAQ schema and only existing related quizzes', () => {
    const l = listBySlug('landlocked-countries')!;
    const qs = buildQuizzes([{ id: '1', s: 'Eliminate all 16 countries in Africa that are landlocked.', c: 'Geography', n: ['Chad', 'Mali'], f: ['td', 'ml'], x: '', d: '', sn: '', su: '' }]);
    const html = listPage(l, qs);
    expect(html).toContain('<link rel="canonical" href="https://kliminate.com/list/landlocked-countries">');
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('href="/quiz/countries-in-africa-that-are-landlocked"');
    expect(html).not.toContain('href="/quiz/landlocked-countries-in-asia-or-europe"');
    expect(listIndexPage()).toContain('href="/list/countries-on-the-equator"');
  });
});
