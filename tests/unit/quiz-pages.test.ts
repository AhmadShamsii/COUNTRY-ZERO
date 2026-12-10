import { describe, expect, it } from 'vitest';
import { buildCountries, buildQuizzes, clueBody, countryIndexPage, countryPage, countryTitle, quizDescription, quizIndexPage, quizPage, quizTitle, related, slugify, topicOf, type QuizRow } from '../../pages-lib/quiz';
import { sitemap } from '../../pages-lib/seo';

const row = (s: string, n: string[], extra: Partial<QuizRow> = {}): QuizRow => ({
  id: s,
  s,
  c: 'Borders',
  n,
  f: n.map((x) => x.slice(0, 2).toLowerCase()),
  x: 'A fun fact.',
  d: '',
  sn: 'Wikipedia',
  su: 'https://en.wikipedia.org/wiki/Libya',
  ...extra,
});

describe('quiz pages', () => {
  it('turns a clue into a topic, heading and slug', () => {
    const s = 'Eliminate all 6 countries that share a land border with Libya.';
    expect(clueBody(s)).toBe('all 6 countries that share a land border with Libya');
    expect(topicOf(s)).toBe('countries that share a land border with Libya');
    const [q] = buildQuizzes([row(s, ['Algeria', 'Chad', 'Egypt', 'Niger', 'Sudan', 'Tunisia'])]);
    expect(q.slug).toBe('countries-that-share-a-land-border-with-libya');
    expect(q.heading).toBe('All 6 countries that share a land border with Libya');
    expect(q.topic).toBe('Countries that share a land border with Libya');
    expect(quizTitle(q)).toContain('all 6');
    expect(quizDescription(q)).toContain('Algeria, Chad, Egypt, Niger, Sudan, Tunisia.');
  });

  it('handles "the N", missing counts, accents and clashes', () => {
    const qs = buildQuizzes([
      row('Eliminate the 2 countries that use the Swiss franc.', ['Liechtenstein', 'Switzerland']),
      row('Eliminate countries in the Visegrád Group.', ['Czechia', 'Hungary', 'Poland', 'Slovakia']),
      row('Eliminate the 3 countries that use the Swiss franc!', ['A', 'B', 'C']),
      row('Eliminate one.', ['Only']),
    ]);
    expect(qs.map((q) => q.slug)).toEqual(['countries-that-use-the-swiss-franc', 'countries-in-the-visegrad-group', 'countries-that-use-the-swiss-franc-2']);
    expect(qs[1].heading).toBe('All 4 countries in the Visegrád Group');
    expect(slugify('Trinidad & Tobago')).toBe('trinidad-and-tobago');
  });

  it('renders escaped, standalone HTML with the answer, schema and a play link', () => {
    const all = buildQuizzes([
      row('Eliminate all 2 countries with <b>tags</b>.', ['Chad', 'Niger']),
      row('Eliminate all 2 countries that border Mali.', ['Algeria', 'Niger'], { c: 'Other' }),
    ]);
    const page = quizPage(all[0], all);
    expect(page).toContain('&lt;b&gt;tags&lt;/b&gt;');
    expect(page).not.toContain('<b>tags</b>');
    expect(page).toContain('Answer: 2 countries.');
    expect(page).toContain('"@type":"FAQPage"');
    expect(page).toContain('href="/?utm_source=seo');
    expect(page).toContain('/quiz/countries-that-border-mali');
    expect(page).not.toContain('/src/main');
    expect(quizIndexPage(all)).toContain('2 geography quizzes');
  });

  it('related prefers the same category and never links itself', () => {
    const all = buildQuizzes([row('Eliminate all 2 countries a.', ['A', 'B']), row('Eliminate all 2 countries b.', ['A', 'B'], { c: 'X' }), row('Eliminate all 2 countries c.', ['A', 'B'])]);
    const r = related(all[0], all);
    expect(r.map((q) => q.slug)).not.toContain(all[0].slug);
    expect(r[0].c).toBe('Borders');
  });

  it('adds quiz URLs to the sitemap', () => {
    const xml = sitemap('2026-12-08', null, ['countries-that-border-mali']);
    expect(xml).toContain('https://kliminate.com/quiz</loc>');
    expect(xml).toContain('https://kliminate.com/quiz/countries-that-border-mali</loc>');
    expect(sitemap('2026-12-08', null)).not.toContain('/quiz');
  });

  it('builds country hubs from quiz answers and links them both ways', () => {
    const all = buildQuizzes([
      row('Eliminate all 2 countries that border Mali.', ['Algeria', 'Niger'], { f: ['dz', 'ne'] }),
      row('Eliminate all 2 countries that use the CFA franc.', ['Côte d’Ivoire', 'Niger'], { f: ['ci', 'ne'] }),
    ]);
    const hubs = buildCountries(all);
    expect(hubs.map((c) => c.slug)).toEqual(['algeria', 'cote-d-ivoire', 'niger']);
    const niger = hubs.find((c) => c.slug === 'niger')!;
    expect(niger.quizzes).toHaveLength(2);
    expect(niger.iso2).toBe('ne');
    expect(countryTitle(niger)).toBe('Niger geography quiz: 2 facts and lists | Kliminate');
    const page = countryPage(niger);
    expect(page).toContain('href="/quiz/countries-that-border-mali"');
    expect(page).toContain('<link rel="canonical" href="https://kliminate.com/country/niger">');
    expect(quizPage(all[0], all)).toContain('href="/country/niger"');
    expect(countryIndexPage(hubs)).toContain('href="/country/cote-d-ivoire"');
    const xml = sitemap('2026-12-10', null, ['countries-that-border-mali'], ['niger']);
    expect(xml).toContain('https://kliminate.com/country</loc>');
    expect(xml).toContain('https://kliminate.com/country/niger</loc>');
  });
});

describe('teachers page', () => {
  it('links the printable pack and the daily puzzle, and is in the sitemap', async () => {
    const { teachersPage, TEACHER_PACK } = await import('../../pages-lib/quiz');
    const { sitemap } = await import('../../pages-lib/seo');
    const page = teachersPage();
    expect(page).toContain(`href="${TEACHER_PACK}" download`);
    expect(page).toContain('<link rel="canonical" href="https://kliminate.com/teachers">');
    expect(page).toContain('/daily?utm_source=teachers');
    expect(sitemap('2026-12-10', null)).toContain('<loc>https://kliminate.com/teachers</loc>');
  });
});
