// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compose, composeAnswer, slugIn } from '../../scripts/social-post';
import { answerList, dayBefore, pick } from '../../pages-lib/daily-quiz';
import { buildQuizzes } from '../../pages-lib/quiz';
import { cardHtml } from '../../scripts/quiz-cards';

const names = (k: number) => Array.from({ length: k }, (_, i) => `Country number ${i + 1}`);
const quiz = (k: number, x = 'A fun fact.') =>
  buildQuizzes([{ id: 'q', s: `Eliminate all ${k} countries that test things.`, c: 'Test', n: names(k), f: names(k).map(() => 'fr'), x, d: '', sn: '', su: '' }])[0];
const graphemes = (s: string) => [...new Intl.Segmenter().segment(s)].length;

describe('quiz of the day posts', () => {
  it('asks the question with a link to the quiz page', () => {
    const p = compose(quiz(4), 'bluesky');
    expect(p.text).toContain('Can you name all 4 countries that test things? 🌍');
    expect(p.text).toContain('Answer tomorrow');
    expect(p.url).toContain('utm_campaign=daily-teaser');
    expect(graphemes(p.text)).toBeLessThanOrEqual(300);
  });
  it('answers in under 300 characters, dropping the fact and then the names when needed', () => {
    expect(composeAnswer(quiz(3), 'bluesky').text).toContain('Answer: Country number 1, Country number 2 and Country number 3.\n\n💡 A fun fact.');
    const big = composeAnswer(quiz(15, 'x'.repeat(200)), 'bluesky').text;
    expect(graphemes(big)).toBeLessThanOrEqual(300);
    expect(big).not.toContain('xxx');
  });
  it('finds the quiz slug in a post', () => {
    expect(slugIn('<p>See <a href="https://kliminate.com/quiz/benelux-countries?utm_source=mastodon">x</a></p>')).toBe('benelux-countries');
    expect(slugIn('no link')).toBeNull();
  });
  it('helpers', () => {
    expect(answerList(['A', 'B', 'C'])).toBe('A, B and C');
    expect(dayBefore('2026-01-01')).toBe('2025-12-31');
    const all = [quiz(4), quiz(5)];
    expect(pick(all, '2026-12-17')).toBe(pick(all, '2026-12-17'));
  });
  it('renders both cards with the count and the flags', () => {
    const h = cardHtml(quiz(4));
    expect(h.question).toContain('class="n">4<');
    expect(h.answer).toContain('public/flags/fr.svg');
  });
});
