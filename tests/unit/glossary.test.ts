import { describe, expect, it } from 'vitest';
import { splitGlossary } from '@/features/game/GlossaryText';
import { splitByWeights } from '@/features/admin/LibraryPages';

describe('splitGlossary', () => {
  it('marks the first occurrence of each term, case-insensitively', () => {
    const parts = splitGlossary('Eliminate countries in the Sahel and the sahel belt.', [{ term: 'Sahel', meaning: 'A dry belt south of the Sahara.' }]);
    expect(parts.map((p) => p.text).join('')).toBe('Eliminate countries in the Sahel and the sahel belt.');
    expect(parts.filter((p) => p.entry).map((p) => p.text)).toEqual(['Sahel']);
  });
  it('prefers longer terms and never overlaps', () => {
    const parts = splitGlossary('Members of the European Free Trade Association.', [
      { term: 'Free Trade', meaning: 'Trade without tariffs.' },
      { term: 'European Free Trade Association', meaning: 'A trade group of four countries.' },
    ]);
    expect(parts.filter((p) => p.entry).map((p) => p.text)).toEqual(['European Free Trade Association']);
  });
  it('returns the text unchanged without a glossary', () => {
    expect(splitGlossary('Plain text.', undefined)).toEqual([{ text: 'Plain text.' }]);
  });
});

describe('splitByWeights', () => {
  it('always adds up to the requested count', () => {
    const t = splitByWeights(311, { a: 56, b: 46, c: 36, d: 1 });
    expect(Object.values(t).reduce((n, v) => n + v, 0)).toBe(311);
    expect(t).toEqual({ a: 125, b: 103, c: 81, d: 2 });
  });
  it('treats weights as relative shares', () => {
    expect(splitByWeights(10, { a: 1, b: 1 })).toEqual({ a: 5, b: 5 });
  });
});
