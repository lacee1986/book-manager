const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  eng: 'English',
  hu: 'Hungarian',
  hun: 'Hungarian',
  de: 'German',
  deu: 'German',
  ger: 'German',
  fr: 'French',
  fra: 'French',
  fre: 'French',
  es: 'Spanish',
  spa: 'Spanish',
  it: 'Italian',
  ita: 'Italian',
  ro: 'Romanian',
  ron: 'Romanian',
  rum: 'Romanian',
  sk: 'Slovak',
  slk: 'Slovak',
  slo: 'Slovak',
  pl: 'Polish',
  pol: 'Polish',
  ja: 'Japanese',
  jpn: 'Japanese',
};

const displayNames =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'language' })
    : null;

/**
 * Folds Hungarian and Latin diacritics, lowercases, and collapses
 * non-alphanumeric characters to single spaces for diacritic-insensitive matching.
 */
export function normalizeText(input: string): string {
  return input
    .replace(/[őŐ]/g, 'o')
    .replace(/[űŰ]/g, 'u')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Produces a canonical comparison key for an author name.
 */
export function normalizeAuthorKey(author: string): string {
  return normalizeText(author);
}

function computeIsbn13CheckDigit(twelveDigits: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(twelveDigits[i]);
    sum += digit * (i % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10;
}

function isValidIsbn10(isbn10: string): boolean {
  if (!/^\d{9}[\dX]$/.test(isbn10)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const ch = isbn10[i];
    const value = ch === 'X' ? 10 : Number(ch);
    sum += (10 - i) * value;
  }
  return sum % 11 === 0;
}

/**
 * Converts a valid ISBN-10 (with or without hyphens/spaces) to canonical 13-digit ISBN.
 */
export function isbn10To13(isbn10: string): string | null {
  const cleaned = isbn10.replace(/[\s-]/g, '').toUpperCase();
  if (!isValidIsbn10(cleaned)) {
    return null;
  }
  const prefix = `978${cleaned.slice(0, 9)}`;
  const checkDigit = computeIsbn13CheckDigit(prefix);
  return `${prefix}${checkDigit}`;
}

/**
 * Normalizes ISBN-10 or ISBN-13 input to a canonical 13-digit ISBN string, or null if invalid.
 */
export function normalizeIsbn(raw: string): string | null {
  const cleaned = raw.replace(/[\s-]/g, '').toUpperCase();
  if (cleaned.length === 10) {
    return isbn10To13(cleaned);
  }
  if (/^(978|979)\d{10}$/.test(cleaned)) {
    const expectedCheck = computeIsbn13CheckDigit(cleaned.slice(0, 12));
    if (Number(cleaned[12]) === expectedCheck) {
      return cleaned;
    }
  }
  return null;
}

/**
 * Maps ISO 639-1/2 language codes (e.g. 'en', 'hu') to readable English names.
 */
export function languageDisplayName(code: string): string {
  const normalized = code.trim().toLowerCase();
  if (!normalized) {
    return 'Unknown';
  }
  if (LANGUAGE_NAMES[normalized]) {
    return LANGUAGE_NAMES[normalized];
  }
  if (displayNames) {
    try {
      const resolved = displayNames.of(normalized);
      if (resolved && resolved.toLowerCase() !== normalized) {
        return resolved;
      }
    } catch {
      // Fallback below for unsupported codes
    }
  }
  return normalized.toUpperCase();
}
