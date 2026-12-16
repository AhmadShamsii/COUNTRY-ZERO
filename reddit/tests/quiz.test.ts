/** Quiz of the day post for r/playkliminate (run: npm test). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quizFor } from '../src/server/quiz';

test('same quiz for the same date, a different one the next day', () => {
  const a = quizFor('2026-12-17')!;
  assert.deepEqual(quizFor('2026-12-17'), a);
  assert.notEqual(quizFor('2026-12-18')!.questionId, a.questionId);
});

test('hides the answer behind a spoiler and never links off Reddit', () => {
  const q = quizFor('2026-12-17', new Set(), 'https://www.reddit.com/r/playkliminate/comments/abc')!;
  assert.match(q.title, /^Quiz of the day: can you name .+\?$/);
  assert.match(q.text, /Answer: >!.+!</);
  assert.ok(!/kliminate\.com/.test(q.text));
  assert.ok(q.text.includes('reddit.com/r/playkliminate/comments/abc'));
});

test('skips clues used in recent puzzles', () => {
  const first = quizFor('2026-12-17')!;
  const next = quizFor('2026-12-17', new Set([first.questionId]))!;
  assert.notEqual(next.questionId, first.questionId);
});
