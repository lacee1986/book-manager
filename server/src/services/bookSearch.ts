import type { DatabaseSync } from 'node:sqlite';
import {
  type AnnotatedBookCandidate,
  type BookCandidate,
  normalizeIsbn,
  normalizeText,
} from '@family-bookshelf/shared';
import { authorsCompatible } from './authorMatch.js';
import { annotateDuplicates } from './duplicateGuard.js';
import { formatProviderErrorMessage } from './providers/normalize.js';
import { lookupOpenLibraryIsbn, searchOpenLibrary } from './providers/openLibrary.js';
import { GoogleBooksRateLimitError, searchGoogleBooks } from './providers/googleBooks.js';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export class InvalidIsbnError extends Error {
  constructor(message = 'Invalid ISBN') {
    super(message);
    this.name = 'InvalidIsbnError';
  }
}

interface CacheRow {
  payload_json: string;
  expires_at: number;
}

function hasDiacriticsOrUppercase(value: string): number {
  let score = 0;
  if (/[^\x00-\x7F]/.test(value)) {
    score += 2;
  }
  if (/[A-ZÁÉÍÓÖŐÚÜŰ]/.test(value)) {
    score += 1;
  }
  return score;
}

function pickPreferredTitle(a: string, b: string): string {
  return hasDiacriticsOrUppercase(b) > hasDiacriticsOrUppercase(a) ? b : a;
}

function pickPreferredAuthors(a: string[], b: string[]): string[] {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  if (b.length > a.length) return b;
  if (a.length === b.length) {
    const scoreA = a.reduce((sum, item) => sum + hasDiacriticsOrUppercase(item), 0);
    const scoreB = b.reduce((sum, item) => sum + hasDiacriticsOrUppercase(item), 0);
    if (scoreB > scoreA) return b;
  }
  return a;
}

function mergeSubjects(a: string[], b: string[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const subject of [...a, ...b]) {
    const trimmed = subject.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(trimmed);
    if (merged.length >= 10) break;
  }
  return merged;
}

function candidatesMatch(a: BookCandidate, b: BookCandidate): boolean {
  if (a.workKey && b.workKey && a.workKey !== b.workKey) {
    return false;
  }
  if (a.isbn13 && b.isbn13 && a.isbn13 === b.isbn13) {
    return true;
  }
  if (a.isbn10 && b.isbn10 && a.isbn10 === b.isbn10) {
    return true;
  }

  const normA = normalizeText(a.title);
  const normB = normalizeText(b.title);
  if (!normA || normA !== normB) {
    return false;
  }

  if (!authorsCompatible(a.authors, b.authors)) {
    return false;
  }

  if (a.language && b.language && a.language !== b.language) {
    return false;
  }

  return true;
}

function pickEditionAwareTitle(
  existing: BookCandidate,
  incoming: BookCandidate,
  isIsbnLookup?: boolean
): string {
  if (
    isIsbnLookup &&
    existing.source === 'open_library' &&
    incoming.source === 'google_books' &&
    incoming.title.trim() &&
    normalizeText(existing.title) !== normalizeText(incoming.title)
  ) {
    return incoming.title;
  }
  if (
    isIsbnLookup &&
    existing.source === 'google_books' &&
    incoming.source === 'open_library' &&
    existing.title.trim() &&
    normalizeText(existing.title) !== normalizeText(incoming.title)
  ) {
    return existing.title;
  }
  return pickPreferredTitle(existing.title, incoming.title);
}

function pickEditionAwareLanguage(existing: BookCandidate, incoming: BookCandidate): string | null {
  if (existing.source === 'open_library' && incoming.source === 'google_books') {
    return incoming.language ?? existing.language;
  }
  if (existing.source === 'google_books' && incoming.source === 'open_library') {
    return existing.language ?? incoming.language;
  }
  return existing.language ?? incoming.language;
}

function mergeCandidates(
  existing: BookCandidate,
  incoming: BookCandidate,
  opts?: { isIsbnLookup?: boolean }
): BookCandidate {
  const source = existing.source === incoming.source ? existing.source : 'merged';
  return {
    source,
    title: pickEditionAwareTitle(existing, incoming, opts?.isIsbnLookup),
    authors: pickPreferredAuthors(existing.authors, incoming.authors),
    isbn13: existing.isbn13 ?? incoming.isbn13,
    isbn10: existing.isbn10 ?? incoming.isbn10,
    workKey: existing.workKey ?? incoming.workKey,
    language: pickEditionAwareLanguage(existing, incoming),
    seriesName: existing.seriesName ?? incoming.seriesName,
    seriesNumber: existing.seriesNumber ?? incoming.seriesNumber,
    coverUrl: existing.coverUrl ?? incoming.coverUrl,
    description: existing.description ?? incoming.description,
    publishedYear: existing.publishedYear ?? incoming.publishedYear,
    subjects: mergeSubjects(existing.subjects, incoming.subjects),
  };
}

function deduplicateAndMerge(
  candidates: BookCandidate[],
  opts?: { isIsbnLookup?: boolean }
): BookCandidate[] {
  const merged: BookCandidate[] = [];

  for (const candidate of candidates) {
    const matchIndex = merged.findIndex((existing) => candidatesMatch(existing, candidate));
    if (matchIndex === -1) {
      merged.push(candidate);
    } else {
      merged[matchIndex] = mergeCandidates(merged[matchIndex], candidate, opts);
    }
  }

  return merged;
}

function readCachedCandidates(db: DatabaseSync, cacheKey: string): BookCandidate[] | null {
  const row = db
    .prepare('SELECT payload_json, expires_at FROM api_cache WHERE cache_key = ?')
    .get(cacheKey) as CacheRow | undefined;

  if (!row || row.expires_at <= Date.now()) {
    return null;
  }

  try {
    const parsed = JSON.parse(row.payload_json);
    if (Array.isArray(parsed)) {
      return parsed as BookCandidate[];
    }
  } catch {
    // Ignore malformed cache payloads
  }

  return null;
}

function writeCachedCandidates(
  db: DatabaseSync,
  cacheKey: string,
  candidates: BookCandidate[]
): void {
  const expiresAt = Date.now() + CACHE_TTL_MS;
  db.prepare(
    `INSERT INTO api_cache (cache_key, payload_json, expires_at)
     VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       payload_json = excluded.payload_json,
       expires_at = excluded.expires_at`
  ).run(cacheKey, JSON.stringify(candidates), expiresAt);
}

async function resolveWithCacheAndProviders(
  db: DatabaseSync,
  profileId: string,
  cacheKey: string,
  openLibraryCall: () => Promise<BookCandidate[]>,
  googleBooksCall: () => Promise<BookCandidate[]>,
  opts?: { isIsbnLookup?: boolean }
): Promise<{ results: AnnotatedBookCandidate[]; warnings: string[] }> {
  const cached = readCachedCandidates(db, cacheKey);
  if (cached) {
    return {
      results: annotateDuplicates(db, profileId, cached),
      warnings: [],
    };
  }

  const [olSettled, gbSettled] = await Promise.allSettled([
    openLibraryCall(),
    googleBooksCall(),
  ]);

  const warnings: string[] = [];
  const combined: BookCandidate[] = [];
  let hasPartialFailure = false;

  if (olSettled.status === 'fulfilled') {
    combined.push(...olSettled.value);
  } else {
    hasPartialFailure = true;
    warnings.push(`Open Library search unavailable: ${formatProviderErrorMessage(olSettled.reason)}`);
  }

  if (gbSettled.status === 'fulfilled') {
    combined.push(...gbSettled.value);
  } else {
    hasPartialFailure = true;
    const isRateLimited = gbSettled.reason instanceof GoogleBooksRateLimitError;
    if (isRateLimited) {
      if (olSettled.status !== 'fulfilled') {
        warnings.push(
          'Google Books is temporarily rate-limited; try again in a few minutes or add the book manually.'
        );
      }
    } else {
      warnings.push(
        `Google Books search unavailable: ${formatProviderErrorMessage(gbSettled.reason)}`
      );
    }
  }

  const merged = deduplicateAndMerge(combined, { isIsbnLookup: opts?.isIsbnLookup });

  if (!hasPartialFailure) {
    writeCachedCandidates(db, cacheKey, merged);
  }

  return {
    results: annotateDuplicates(db, profileId, merged),
    warnings,
  };
}

/**
 * Searches Open Library and Google Books in parallel, caches complete merged results for 6h,
 * and annotates every candidate with fresh Duplicate Guard badges for the active profile.
 */
export async function searchBooksForProfile(
  db: DatabaseSync,
  profileId: string,
  query: string,
  opts?: { apiKey?: string; fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<{ results: AnnotatedBookCandidate[]; warnings: string[] }> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { results: [], warnings: [] };
  }

  const cacheKey = `search:${trimmed.toLowerCase().replace(/\s+/g, ' ')}`;
  return resolveWithCacheAndProviders(
    db,
    profileId,
    cacheKey,
    () => searchOpenLibrary(trimmed, { fetchFn: opts?.fetchFn, timeoutMs: opts?.timeoutMs }),
    () =>
      searchGoogleBooks(trimmed, opts?.apiKey, {
        fetchFn: opts?.fetchFn,
        timeoutMs: opts?.timeoutMs,
      })
  );
}

/**
 * Looks up a raw ISBN-10 or ISBN-13 across Open Library and Google Books in parallel,
 * caches complete merged results for 6h, and annotates Duplicate Guard badges for the profile.
 */
export async function lookupIsbnForProfile(
  db: DatabaseSync,
  profileId: string,
  rawIsbn: string,
  opts?: { apiKey?: string; fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<{ results: AnnotatedBookCandidate[]; warnings: string[] }> {
  const isbn13 = normalizeIsbn(rawIsbn);
  if (!isbn13) {
    throw new InvalidIsbnError('Invalid ISBN');
  }

  const cacheKey = `isbn:${isbn13}`;
  return resolveWithCacheAndProviders(
    db,
    profileId,
    cacheKey,
    async () => {
      const candidate = await lookupOpenLibraryIsbn(isbn13, {
        fetchFn: opts?.fetchFn,
        timeoutMs: opts?.timeoutMs,
      });
      return candidate ? [candidate] : [];
    },
    () =>
      searchGoogleBooks(`isbn:${isbn13}`, opts?.apiKey, {
        fetchFn: opts?.fetchFn,
        timeoutMs: opts?.timeoutMs,
      }),
    { isIsbnLookup: true }
  );
}
