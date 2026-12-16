import { type BookCandidate, normalizeIsbn } from '@family-bookshelf/shared';
import { extractUniqueStrings, normalizeLanguageCode } from './normalize.js';

const DEFAULT_TIMEOUT_MS = 6000;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 15 * 60 * 1000;
const MIN_RATE_LIMIT_COOLDOWN_MS = 60 * 1000;
const MAX_RATE_LIMIT_COOLDOWN_MS = 60 * 60 * 1000;

let rateLimitedUntil = 0;

export class GoogleBooksRateLimitError extends Error {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super('Google Books HTTP 429');
    this.name = 'GoogleBooksRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

export function resetGoogleBooksRateLimit(): void {
  rateLimitedUntil = 0;
}

export function isGoogleBooksRateLimited(now = Date.now()): boolean {
  return now < rateLimitedUntil;
}

function parseRetryAfterMs(headerValue: string | null): number {
  if (!headerValue) {
    return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  }
  const seconds = Number(headerValue.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    const ms = Math.round(seconds * 1000);
    return Math.min(MAX_RATE_LIMIT_COOLDOWN_MS, Math.max(MIN_RATE_LIMIT_COOLDOWN_MS, ms));
  }
  return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
}

interface GoogleVolumeIdentifier {
  type?: unknown;
  identifier?: unknown;
}

interface GoogleVolumeInfo {
  title?: unknown;
  authors?: unknown;
  industryIdentifiers?: unknown;
  description?: unknown;
  categories?: unknown;
  imageLinks?: {
    thumbnail?: unknown;
    smallThumbnail?: unknown;
  };
  language?: unknown;
  publishedDate?: unknown;
}

interface GoogleVolumeItem {
  volumeInfo?: GoogleVolumeInfo;
}

interface GoogleBooksResponse {
  items?: unknown;
}

function extractIsbns(rawIdentifiers: unknown): { isbn13: string | null; isbn10: string | null } {
  let isbn13: string | null = null;
  let isbn10: string | null = null;

  if (Array.isArray(rawIdentifiers)) {
    for (const entry of rawIdentifiers) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }
      const { type, identifier } = entry as GoogleVolumeIdentifier;
      if (typeof identifier !== 'string') {
        continue;
      }
      const cleaned = identifier.replace(/[\s-]/g, '').toUpperCase();
      if ((type === 'ISBN_13' || cleaned.length === 13) && !isbn13) {
        const normalized = normalizeIsbn(cleaned);
        if (normalized) {
          isbn13 = normalized;
        }
      } else if ((type === 'ISBN_10' || cleaned.length === 10) && /^\d{9}[\dX]$/.test(cleaned) && !isbn10) {
        isbn10 = cleaned;
      }
    }
  }

  if (!isbn13 && isbn10) {
    isbn13 = normalizeIsbn(isbn10);
  }

  return { isbn13, isbn10 };
}

function extractPublishedYear(rawDate: unknown): number | null {
  if (typeof rawDate !== 'string') {
    return null;
  }
  const match = rawDate.trim().match(/^(\d{4})/);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  return Number.isInteger(year) ? year : null;
}

function extractCoverUrl(imageLinks: GoogleVolumeInfo['imageLinks']): string | null {
  if (!imageLinks || typeof imageLinks !== 'object') {
    return null;
  }
  const rawUrl =
    typeof imageLinks.thumbnail === 'string' && imageLinks.thumbnail.trim()
      ? imageLinks.thumbnail.trim()
      : typeof imageLinks.smallThumbnail === 'string' && imageLinks.smallThumbnail.trim()
        ? imageLinks.smallThumbnail.trim()
        : null;

  return rawUrl ? rawUrl.replace(/^http:\/\//i, 'https://') : null;
}

export interface GoogleRecentWorkCandidate extends BookCandidate {
  publishedDate?: string | null;
}

function mapVolumeToCandidate(item: GoogleVolumeItem): GoogleRecentWorkCandidate | null {
  const info = item.volumeInfo;
  if (!info || typeof info.title !== 'string' || !info.title.trim()) {
    return null;
  }

  const { isbn13, isbn10 } = extractIsbns(info.industryIdentifiers);
  const description =
    typeof info.description === 'string' && info.description.trim()
      ? info.description.trim()
      : null;
  const publishedDate =
    typeof info.publishedDate === 'string' && info.publishedDate.trim()
      ? info.publishedDate.trim()
      : null;

  return {
    source: 'google_books',
    title: info.title.trim(),
    authors: extractUniqueStrings(info.authors),
    isbn13,
    isbn10,
    workKey: null,
    language: normalizeLanguageCode(info.language),
    seriesName: null,
    seriesNumber: null,
    coverUrl: extractCoverUrl(info.imageLinks),
    description,
    publishedYear: extractPublishedYear(info.publishedDate),
    publishedDate,
    subjects: extractUniqueStrings(info.categories, 10),
  };
}

async function fetchGoogleVolumes(
  params: URLSearchParams,
  apiKey?: string,
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<GoogleRecentWorkCandidate[]> {
  const now = Date.now();
  if (now < rateLimitedUntil) {
    throw new GoogleBooksRateLimitError(rateLimitedUntil - now);
  }

  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (apiKey?.trim()) {
    params.set('key', apiKey.trim());
  }

  const url = `https://www.googleapis.com/books/v1/volumes?${params.toString()}`;
  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (response.status === 429) {
    await response.body?.cancel().catch(() => {});
    const cooldownMs = parseRetryAfterMs(response.headers.get('retry-after'));
    rateLimitedUntil = Date.now() + cooldownMs;
    console.warn(
      `[googleBooks] Rate limited (HTTP 429); backing off for ${Math.round(cooldownMs / 1000)}s`
    );
    throw new GoogleBooksRateLimitError(cooldownMs);
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Google Books HTTP ${response.status}`);
  }

  const data = (await response.json()) as GoogleBooksResponse;
  if (!Array.isArray(data.items)) {
    return [];
  }

  const candidates: GoogleRecentWorkCandidate[] = [];
  for (const rawItem of data.items) {
    if (!rawItem || typeof rawItem !== 'object') {
      continue;
    }
    const mapped = mapVolumeToCandidate(rawItem as GoogleVolumeItem);
    if (mapped) {
      candidates.push(mapped);
    }
  }

  return candidates;
}

/**
 * Searches Google Books Volumes API and normalizes results to BookCandidate items.
 */
export async function searchGoogleBooks(
  query: string,
  apiKey?: string,
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<BookCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const params = new URLSearchParams({
    q: trimmed,
    maxResults: '20',
  });
  return fetchGoogleVolumes(params, apiKey, opts);
}

/**
 * Fetches recent works by an author from Google Books sorted newest-first.
 */
export async function fetchAuthorRecentWorks(
  authorName: string,
  apiKey?: string,
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<GoogleRecentWorkCandidate[]> {
  const trimmed = authorName.trim();
  if (!trimmed) {
    return [];
  }

  const sanitized = trimmed.replace(/"/g, '');
  const params = new URLSearchParams({
    q: `inauthor:"${sanitized}"`,
    orderBy: 'newest',
    maxResults: '20',
  });
  return fetchGoogleVolumes(params, apiKey, opts);
}

/**
 * Fetches books matching a subject from Google Books, optionally restricted by language
 * and kid-friendly audience terms.
 */
export async function fetchGoogleBooksBySubject(
  subject: string,
  opts?: {
    langRestrict?: string;
    kidFriendly?: boolean;
    apiKey?: string;
    fetchFn?: typeof fetch;
    timeoutMs?: number;
  }
): Promise<BookCandidate[]> {
  const trimmed = subject.trim().replace(/"/g, '');
  if (!trimmed) {
    return [];
  }

  const alreadyJuvenile = /juvenile|children|kids|middle grade|young reader/i.test(trimmed);
  const query =
    opts?.kidFriendly && !alreadyJuvenile
      ? `subject:"${trimmed}" juvenile`
      : `subject:"${trimmed}"`;

  const params = new URLSearchParams({
    q: query,
    printType: 'books',
    maxResults: '20',
  });
  if (opts?.langRestrict) {
    params.set('langRestrict', opts.langRestrict);
  }
  return fetchGoogleVolumes(params, opts?.apiKey, opts);
}
