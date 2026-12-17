import { describe, expect, it } from 'vitest';
import { answerPage, answersIndexPage, answerTitle, type AnswerDay } from '../../pages-lib/answers';

const day: AnswerDay = {
  date: '2026-12-14',
  puzzle_no: 11,
  mode: 'continent',
  continent: 'europe',
  hidden: { name: 'Belarus', iso2: 'by' },
  start_count: 44,
  rounds: [
    { no: 1, s: 'Eliminate all 8 countries that the Alps run through.', n: ['Austria', 'France'] },
    { no: 2, s: 'Eliminate all 9 countries in Europe with fewer than 1 million people.', n: [] },
  ],
};

describe('answer pages', () => {
  it('keeps the hidden country out of the title and inside a spoiler', () => {
    expect(answerTitle(day)).toBe('Kliminate #11 answer (December 14, 2026, Europe) | Kliminate');
    const html = answerPage(day, '2026-12-16', [['2026-12-14', 11], ['2026-12-13', 10]]);
    expect(html).not.toMatch(/<title>[^<]*Belarus/);
    expect(html).toMatch(/<details class="answer"><summary>[^<]*<strong>Show the hidden country<\/strong><\/summary>[\s\S]*Belarus/);
    expect(html).toContain('href="/archive/2026-12-14?utm_source=seo&amp;utm_medium=answers"');
    expect(html).toContain('href="/answers/2026-12-13"');
    expect(html).not.toContain('href="/answers/2026-12-14"');
  });

  it('drops the archive link once the day has left the archive', () => {
    expect(answerPage(day, '2026-12-30', [])).not.toContain('/archive/2026-12-14');
  });

  it('lists finished days on the index', () => {
    expect(answersIndexPage([['2026-12-14', 11]])).toContain('Kliminate #11 answer, December 14, 2026');
    expect(answersIndexPage([])).toContain('first answers appear');
  });
});
