import { describe, expect, it } from 'vitest';
import { archiveDates, archivePage, continentPage, dailyPage, howToPlayPage, puzzleNo, sitemap } from '../../../pages-lib/seo';

describe('crawlable SEO pages', () => {
  it('numbers puzzles from 2026-11-22 = #1', () => {
    expect(puzzleNo('2026-11-22')).toBe(1);
    expect(puzzleNo('2026-11-27')).toBe(6);
  });
  it('builds the daily, archive, continent and how-to pages', () => {
    expect(dailyPage('2026-11-27').title).toContain('#6');
    expect(archiveDates('2026-11-27')).toEqual(['2026-11-26', '2026-11-25', '2026-11-24', '2026-11-23', '2026-11-22']);
    expect(archivePage('2026-11-25', '2026-11-27')?.body).toContain('Play Kliminate #4');
    expect(archivePage('2026-12-30', '2026-11-27')).toBeNull();
    expect(archivePage('<script>', '2026-11-27')).toBeNull();
    expect(continentPage('europe')?.body).toContain('France');
    expect(continentPage('mars')).toBeNull();
    expect(howToPlayPage().body).toContain('last country standing');
  });
  it('lists the pages and recent archive days in the sitemap', () => {
    const xml = sitemap('2026-11-27');
    expect(xml).toContain('<loc>https://kliminate.com/how-to-play</loc>');
    expect(xml).toContain('<loc>https://kliminate.com/continents/americas-oceania</loc>');
    expect(xml).toContain('<loc>https://kliminate.com/archive/2026-11-22</loc>');
  });
});
