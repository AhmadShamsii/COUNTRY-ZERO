import { describe, expect, it } from 'vitest';
import { archiveDates, archivePage, continentPage, dailyPage, howToPlayPage, puzzleNo, sitemap } from '../../../pages-lib/seo';

describe('crawlable SEO pages', () => {
  it('numbers puzzles from 2026-11-22 = #1', () => {
    expect(puzzleNo('2026-11-22')).toBe(1);
    expect(puzzleNo('2026-11-27')).toBe(6);
  });
  const pub = new Set(['2026-11-26', '2026-11-25', '2026-11-22']);
  it('builds the daily, archive, continent and how-to pages', () => {
    expect(dailyPage('2026-11-27', pub).title).not.toContain('#');
    expect(dailyPage('2026-11-27', pub).body).toContain('/archive/2026-11-25');
    expect(archiveDates('2026-11-27', pub)).toEqual(['2026-11-26', '2026-11-25', '2026-11-22']);
    expect(archiveDates('2026-11-27', null)).toEqual([]);
    expect(archivePage('2026-11-25', '2026-11-27', pub)?.body).toContain('Play Kliminate #4');
    expect(archivePage('2026-11-24', '2026-11-27', pub)).toBeNull();
    expect(archivePage('2026-12-30', '2026-11-27', pub)).toBeNull();
    expect(archivePage('<script>', '2026-11-27', pub)).toBeNull();
    expect(continentPage('europe')?.body).toContain('France');
    expect(continentPage('mars')).toBeNull();
    expect(howToPlayPage().body).toContain('last country standing');
  });
  it('lists the pages and recent archive days in the sitemap', () => {
    const xml = sitemap('2026-11-27', pub);
    expect(xml).toContain('<loc>https://kliminate.com/how-to-play</loc>');
    expect(xml).toContain('<loc>https://kliminate.com/continents/americas-oceania</loc>');
    expect(xml).toContain('<loc>https://kliminate.com/archive/2026-11-22</loc>');
    expect(xml).not.toContain('/archive/2026-11-24');
  });
});
