import { type BookCandidate, normalizeIsbn } from '@family-bookshelf/shared';
import { extractUniqueStrings, normalizeLanguageCode } from './normalize.js';

const DEFAULT_TIMEOUT_MS = 6000;
const SEARCH_FIELDS =
  'key,title,author_name,isbn,language,cover_i,cover_edition_key,first_publish_year,subject';

interface OpenLibraryDoc {
  key?: unknown;
  title?: unknown;
  author_name?: unknown;
  isbn?: unknown;
  language?: unknown;
  cover_i?: unknown;
  cover_edition_key?: unknown;
  first_publish_year?: unknown;
  subject?: unknown;
}

interface OpenLibrarySearchResponse {
  docs?: unknown;
}

function normalizeWorkKey(rawKey: unknown): string | null {
  if (typeof rawKey !== 'string') {
    return null;
  }
  const trimmed = rawKey.trim();
  if (!trimmed) {
    return null;
  }
  const match = trimmed.match(/\/works\/(OL\w+)/i);
  if (match) {
    return `/works/${match[1].toUpperCase()}`;
  }
  if (/^OL\w+$/i.test(trimmed)) {
    return `/works/${trimmed.toUpperCase()}`;
  }
  return null;
}

function extractIsbns(
  rawIsbns: unknown,
  fallbackIsbn13?: string
): { isbn13: string | null; isbn10: string | null } {
  let isbn13: string | null = null;
  let isbn10: string | null = null;

  if (Array.isArray(rawIsbns)) {
    for (const entry of rawIsbns) {
      if (typeof entry !== 'string') {
        continue;
      }
      const cleaned = entry.replace(/[\s-]/g, '').toUpperCase();
      if (cleaned.length === 13 && !isbn13) {
        const normalized = normalizeIsbn(cleaned);
        if (normalized) {
          isbn13 = normalized;
        }
      } else if (cleaned.length === 10 && /^\d{9}[\dX]$/.test(cleaned) && !isbn10) {
        isbn10 = cleaned;
      }
    }
  }

  if (!isbn13 && isbn10) {
    isbn13 = normalizeIsbn(isbn10);
  }
  if (!isbn13 && fallbackIsbn13) {
    isbn13 = fallbackIsbn13;
  }

  return { isbn13, isbn10 };
}

function extractLanguage(rawLanguage: unknown): string | null {
  if (typeof rawLanguage === 'string') {
    return normalizeLanguageCode(rawLanguage);
  }
  if (Array.isArray(rawLanguage)) {
    for (const item of rawLanguage) {
      const normalized = normalizeLanguageCode(item);
      if (normalized) {
        return normalized;
      }
    }
  }
  return null;
}

function extractCoverUrl(doc: OpenLibraryDoc): string | null {
  if (typeof doc.cover_i === 'number' && Number.isInteger(doc.cover_i) && doc.cover_i > 0) {
    return `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`;
  }
  if (typeof doc.cover_edition_key === 'string' && doc.cover_edition_key.trim()) {
    return `https://covers.openlibrary.org/b/olid/${doc.cover_edition_key.trim()}-L.jpg`;
  }
  return null;
}

function mapDocToCandidate(doc: OpenLibraryDoc, fallbackIsbn13?: string): BookCandidate | null {
  if (typeof doc.title !== 'string' || !doc.title.trim()) {
    return null;
  }

  const { isbn13, isbn10 } = extractIsbns(doc.isbn, fallbackIsbn13);
  const publishedYear =
    typeof doc.first_publish_year === 'number' && Number.isInteger(doc.first_publish_year)
      ? doc.first_publish_year
      : null;

  return {
    source: 'open_library',
    title: doc.title.trim(),
    authors: extractUniqueStrings(doc.author_name),
    isbn13,
    isbn10,
    workKey: normalizeWorkKey(doc.key),
    language: extractLanguage(doc.language),
    seriesName: null,
    seriesNumber: null,
    coverUrl: extractCoverUrl(doc),
    description: null,
    publishedYear,
    subjects: extractUniqueStrings(doc.subject, 10),
  };
}

/**
 * Searches Open Library by query text and normalizes results to BookCandidate items.
 */
export async function searchOpenLibrary(
  query: string,
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<BookCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(trimmed)}&limit=20&fields=${SEARCH_FIELDS}`;

  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Open Library HTTP ${response.status}`);
  }

  const data = (await response.json()) as OpenLibrarySearchResponse;
  if (!Array.isArray(data.docs)) {
    return [];
  }

  const candidates: BookCandidate[] = [];
  for (const rawDoc of data.docs) {
    if (!rawDoc || typeof rawDoc !== 'object') {
      continue;
    }
    const mapped = mapDocToCandidate(rawDoc as OpenLibraryDoc);
    if (mapped) {
      candidates.push(mapped);
    }
  }

  return candidates;
}

/**
 * Looks up a single canonical ISBN-13 on Open Library, preserving workKey when present.
 */
export async function lookupOpenLibraryIsbn(
  isbn13: string,
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<BookCandidate | null> {
  const normalized = normalizeIsbn(isbn13);
  if (!normalized) {
    return null;
  }

  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `https://openlibrary.org/search.json?isbn=${encodeURIComponent(normalized)}&limit=1&fields=${SEARCH_FIELDS}`;

  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Open Library HTTP ${response.status}`);
  }

  const data = (await response.json()) as OpenLibrarySearchResponse;
  if (!Array.isArray(data.docs) || data.docs.length === 0) {
    return null;
  }

  const first = data.docs[0];
  if (!first || typeof first !== 'object') {
    return null;
  }

  return mapDocToCandidate(first as OpenLibraryDoc, normalized);
}
