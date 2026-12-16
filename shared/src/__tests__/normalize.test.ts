import { describe, expect, it } from 'vitest';
import {
  isbn10To13,
  languageDisplayName,
  normalizeAuthorKey,
  normalizeIsbn,
  normalizeText,
} from '../normalize.js';

describe('normalizeText & ISBN helpers', () => {
  it('folds Hungarian diacritics, punctuation, and whitespace', () => {
    expect(normalizeText('A Pál utcai fiúk!')).toBe('a pal utcai fiuk');
    expect(normalizeText('  Ötödik őrült űrhajó  ')).toBe('otodik orult urhajo');
    expect(normalizeAuthorKey('Molnár Ferenc')).toBe('molnar ferenc');
  });

  it('normalizes ISBN-10 and ISBN-13 to canonical 13-digit ISBN', () => {
    expect(isbn10To13('0-439-70818-4')).toBe('9780439708180');
    expect(normalizeIsbn('0-439-70818-4')).toBe('9780439708180');
    expect(normalizeIsbn('978-963-11-9786-0')).toBe('9789631197860');
    expect(normalizeIsbn('invalid')).toBeNull();
  });

  it('maps language codes to readable English names', () => {
    expect(languageDisplayName('en')).toBe('English');
    expect(languageDisplayName('hu')).toBe('Hungarian');
  });
});
