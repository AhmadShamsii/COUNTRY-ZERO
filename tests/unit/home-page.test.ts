import { describe, expect, it } from 'vitest';
import { homePage } from '../../pages-lib/seo';

describe('home page crawlable content', () => {
  it('names the brand in the H1 and links the quizzes', () => {
    const p = homePage();
    expect(p.path).toBe('/');
    expect(p.title).toMatch(/^Kliminate/);
    expect(p.body).toContain('<h1>Kliminate: the free daily geography game</h1>');
    expect(p.body).toContain('href="/quiz"');
    expect(p.body).not.toMatch(/<script/i);
  });
});
