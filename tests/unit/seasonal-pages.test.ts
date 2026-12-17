import { describe, expect, it } from 'vitest';
import { christmasJan7Page, JAN7, newYearPage, SEASONAL_PATHS } from '../../pages-lib/seasonal';
import { sitemap } from '../../pages-lib/seo';

describe('seasonal pages', () => {
  it('lists every 7 January country with a flag and links only playable ones', () => {
    const html = christmasJan7Page();
    expect(html).toContain('<link rel="canonical" href="https://kliminate.com/christmas-on-january-7">');
    for (const [name, iso] of JAN7) {
      expect(html).toContain(`/flags/${iso}.svg`);
      expect(html).toContain(name);
    }
    expect(html).not.toContain('href="/country/kosovo"');
    expect(html).toContain('"@type":"FAQPage"');
  });

  it('puts Kiribati first and Niue / American Samoa last', () => {
    const html = newYearPage();
    expect(html).toContain('<strong>First: Kiribati</strong>');
    expect(html).toContain('Niue and American Samoa');
    expect(html).toContain('href="/quiz/countries-that-use-more-than-one-time-zone"');
  });

  it('can go in the sitemap', () => {
    const xml = sitemap('2026-12-16', null, [], [], SEASONAL_PATHS);
    for (const p of SEASONAL_PATHS) expect(xml).toContain(`https://kliminate.com${p}</loc>`);
  });
});
