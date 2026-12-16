import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  type BookCandidate,
  type WatchedAuthor,
  type WatchedAuthorMode,
  normalizeAuthorKey,
  normalizeIsbn,
  normalizeText,
} from '@family-bookshelf/shared';
import {
  authorMatchKeys,
  authorsCompatible,
  canonicalAuthorKey,
} from './authorMatch.js';
import { fetchAuthorRecentWorks as fetchGoogleAuthorRecentWorks } from './providers/googleBooks.js';
import { formatProviderErrorMessage } from './providers/normalize.js';
import {
  type RecentWorkCandidate,
  fetchAuthorRecentWorks as fetchOpenLibraryAuthorRecentWorks,
  normalizeWorkKey,
} from './providers/openLibrary.js';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface ProfileRow {
  id: string;
  reading_languages: string;
}

interface OwnedBookAuthorRow {
  authors_json: string;
}

interface WatchedAuthorRow {
  profile_id: string;
  author_key: string;
  author_name: string;
  mode: WatchedAuthorMode;
}

export interface ProfileBookRecord {
  id: string;
  placement: 'owned' | 'wishlist';
  title: string;
  normalizedTitle: string;
  authors: string[];
  authorKeys: string[];
  isbn13: string | null;
  workKey: string | null;
  language: string | null;
  seriesName: string | null;
  seriesNumber: number | null;
  subjects: string[];
  rating: number | null;
  readingStatus: string;
  coverUrl: string | null;
}

interface NotificationIdentityRow {
  work_key: string | null;
  isbn13: string | null;
  title: string;
}

interface CacheRow {
  payload_json: string;
  expires_at: number;
}

export function parseStringArrayJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string');
    }
  } catch {
    // Ignore malformed JSON
  }
  return [];
}

export function parseProfileLanguages(raw: string): string[] {
  const parsed = parseStringArrayJson(raw)
    .map((code) => code.trim().toLowerCase())
    .filter(Boolean);
  return parsed.length > 0 ? Array.from(new Set(parsed)) : ['en'];
}

export { authorMatchKeys, authorsCompatible, canonicalAuthorKey };

export function isLanguageAllowed(
  candidateLanguage: string | null | undefined,
  readingLanguages: string[]
): boolean {
  if (!candidateLanguage) {
    return true;
  }
  const normalized = candidateLanguage.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return readingLanguages.includes(normalized);
}

export function readApiCache<T>(db: DatabaseSync, cacheKey: string): T | null {
  const row = db
    .prepare('SELECT payload_json, expires_at FROM api_cache WHERE cache_key = ?')
    .get(cacheKey) as CacheRow | undefined;

  if (!row || row.expires_at <= Date.now()) {
    return null;
  }

  try {
    return JSON.parse(row.payload_json) as T;
  } catch {
    return null;
  }
}

export function writeApiCache(db: DatabaseSync, cacheKey: string, payload: unknown): void {
  const expiresAt = Date.now() + CACHE_TTL_MS;
  db.prepare(
    `INSERT INTO api_cache (cache_key, payload_json, expires_at)
     VALUES (?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       payload_json = excluded.payload_json,
       expires_at = excluded.expires_at`
  ).run(cacheKey, JSON.stringify(payload), expiresAt);
}

function hasDiacriticsOrUppercase(value: string): number {
  let score = 0;
  if (/[^\x00-\x7F]/.test(value)) score += 2;
  if (/[A-ZÁÉÍÓÖŐÚÜŰ]/.test(value)) score += 1;
  return score;
}

function worksMatch(a: RecentWorkCandidate, b: RecentWorkCandidate): boolean {
  if (a.isbn13 && b.isbn13 && a.isbn13 === b.isbn13) {
    return true;
  }
  if (a.isbn10 && b.isbn10 && a.isbn10 === b.isbn10) {
    return true;
  }
  if (a.workKey && b.workKey && a.workKey === b.workKey) {
    if (a.language && b.language && a.language !== b.language) {
      return false;
    }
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

function mergeRecentWorks(
  existing: RecentWorkCandidate,
  incoming: RecentWorkCandidate
): RecentWorkCandidate {
  const title =
    hasDiacriticsOrUppercase(incoming.title) > hasDiacriticsOrUppercase(existing.title)
      ? incoming.title
      : existing.title;
  const authors =
    existing.authors.length === 0
      ? incoming.authors
      : incoming.authors.length > existing.authors.length
        ? incoming.authors
        : existing.authors;
  const publishedDate =
    existing.publishedDate && existing.publishedDate.length >= (incoming.publishedDate?.length ?? 0)
      ? existing.publishedDate
      : (incoming.publishedDate ?? existing.publishedDate ?? null);

  return {
    source: existing.source === incoming.source ? existing.source : 'merged',
    title,
    authors,
    isbn13: existing.isbn13 ?? incoming.isbn13,
    isbn10: existing.isbn10 ?? incoming.isbn10,
    workKey: existing.workKey ?? incoming.workKey,
    language: existing.language ?? incoming.language,
    seriesName: existing.seriesName ?? incoming.seriesName,
    seriesNumber: existing.seriesNumber ?? incoming.seriesNumber,
    coverUrl: existing.coverUrl ?? incoming.coverUrl,
    description: existing.description ?? incoming.description,
    publishedYear: existing.publishedYear ?? incoming.publishedYear,
    publishedDate,
    subjects: Array.from(new Set([...existing.subjects, ...incoming.subjects])).slice(0, 10),
  };
}

function deduplicateRecentWorks(works: RecentWorkCandidate[]): RecentWorkCandidate[] {
  const merged: RecentWorkCandidate[] = [];
  for (const work of works) {
    const idx = merged.findIndex((existing) => worksMatch(existing, work));
    if (idx === -1) {
      merged.push(work);
    } else {
      merged[idx] = mergeRecentWorks(merged[idx], work);
    }
  }
  return merged;
}

/**
 * Fetches recent works by an author across Open Library and Google Books with 6h api_cache reuse.
 */
export async function fetchAuthorWorksWithCache(
  db: DatabaseSync,
  authorName: string,
  opts?: { apiKey?: string; fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<{ works: RecentWorkCandidate[]; warnings: string[] }> {
  const authorKey = normalizeAuthorKey(authorName);
  if (!authorKey) {
    return { works: [], warnings: [] };
  }

  const cacheKey = `author_releases_v2:${authorKey}`;
  const cached = readApiCache<RecentWorkCandidate[]>(db, cacheKey);
  if (Array.isArray(cached)) {
    return { works: cached, warnings: [] };
  }

  const [olSettled, gbSettled] = await Promise.allSettled([
    fetchOpenLibraryAuthorRecentWorks(authorName, {
      fetchFn: opts?.fetchFn,
      timeoutMs: opts?.timeoutMs,
    }),
    fetchGoogleAuthorRecentWorks(authorName, opts?.apiKey, {
      fetchFn: opts?.fetchFn,
      timeoutMs: opts?.timeoutMs,
    }),
  ]);

  const warnings: string[] = [];
  const combined: RecentWorkCandidate[] = [];

  if (olSettled.status === 'fulfilled') {
    combined.push(...olSettled.value);
  } else {
    warnings.push(
      `Open Library author lookup unavailable for "${authorName}": ${formatProviderErrorMessage(olSettled.reason)}`
    );
  }

  if (gbSettled.status === 'fulfilled') {
    combined.push(...gbSettled.value);
  } else {
    warnings.push(
      `Google Books author lookup unavailable for "${authorName}": ${formatProviderErrorMessage(gbSettled.reason)}`
    );
  }

  const merged = deduplicateRecentWorks(combined);
  if (warnings.length === 0) {
    writeApiCache(db, cacheKey, merged);
  }

  return { works: merged, warnings };
}

export function loadProfileBookRecords(db: DatabaseSync, profileId: string): ProfileBookRecord[] {
  const rows = db
    .prepare(
      `SELECT id, placement, reading_status, title, normalized_title, authors_json,
              primary_author_key, isbn13, work_key, language, series_name, series_number,
              cover_url, local_cover_filename, subjects_json, rating
       FROM books
       WHERE profile_id = ?`
    )
    .all(profileId) as Array<{
    id: string;
    placement: 'owned' | 'wishlist';
    reading_status: string;
    title: string;
    normalized_title: string;
    authors_json: string;
    primary_author_key: string;
    isbn13: string | null;
    work_key: string | null;
    language: string | null;
    series_name: string | null;
    series_number: number | null;
    cover_url: string | null;
    local_cover_filename: string | null;
    subjects_json: string;
    rating: number | null;
  }>;

  return rows.map((row) => {
    const authors = parseStringArrayJson(row.authors_json);
    const authorKeys =
      authors.length > 0
        ? authors.map((a) => normalizeAuthorKey(a)).filter(Boolean)
        : row.primary_author_key
          ? [normalizeAuthorKey(row.primary_author_key)]
          : [];
    const coverUrl = row.local_cover_filename
      ? `/api/covers/${encodeURIComponent(row.local_cover_filename)}`
      : row.cover_url;
    return {
      id: row.id,
      placement: row.placement,
      readingStatus: row.reading_status,
      title: row.title,
      normalizedTitle: row.normalized_title || normalizeText(row.title),
      authors,
      authorKeys,
      isbn13: row.isbn13 ? normalizeIsbn(row.isbn13) ?? row.isbn13 : null,
      workKey: normalizeWorkKey(row.work_key),
      language: row.language ? row.language.trim().toLowerCase() : null,
      seriesName: row.series_name,
      seriesNumber: row.series_number,
      subjects: parseStringArrayJson(row.subjects_json),
      rating: row.rating,
      coverUrl,
    };
  });
}

export function isCandidateInProfileBooks(
  candidate: BookCandidate,
  books: ProfileBookRecord[]
): boolean {
  const candIsbn13 = candidate.isbn13 ? normalizeIsbn(candidate.isbn13) : null;
  const candWorkKey = normalizeWorkKey(candidate.workKey);
  const candTitle = normalizeText(candidate.title);
  const candAuthors = candidate.authors;

  return books.some((book) => {
    if (candIsbn13 && book.isbn13 && candIsbn13 === book.isbn13) {
      return true;
    }
    if (candWorkKey && book.workKey && candWorkKey === book.workKey) {
      return true;
    }
    if (
      candTitle &&
      book.normalizedTitle &&
      candTitle === book.normalizedTitle &&
      authorsCompatible(candAuthors, book.authors)
    ) {
      return true;
    }
    return false;
  });
}

function isRecentOrUpcomingRelease(
  publishedDate: string | null | undefined,
  publishedYear: number | null,
  cutoffMs: number
): boolean {
  const raw = publishedDate?.trim();
  if (raw) {
    const fullMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (fullMatch) {
      const timestamp = Date.UTC(
        Number(fullMatch[1]),
        Number(fullMatch[2]) - 1,
        Number(fullMatch[3])
      );
      return timestamp >= cutoffMs;
    }

    const monthMatch = raw.match(/^(\d{4})-(\d{1,2})$/);
    if (monthMatch) {
      const timestamp = Date.UTC(Number(monthMatch[1]), Number(monthMatch[2]), 0);
      return timestamp >= cutoffMs;
    }

    const yearMatch = raw.match(/^(\d{4})$/);
    if (yearMatch) {
      const timestamp = Date.UTC(Number(yearMatch[1]), 11, 31);
      return timestamp >= cutoffMs;
    }

    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) {
      return parsed >= cutoffMs;
    }
  }

  if (publishedYear !== null && Number.isInteger(publishedYear)) {
    return Date.UTC(publishedYear, 11, 31) >= cutoffMs;
  }

  return false;
}

/**
 * Derives watched authors from owned books and merges explicit follow/mute overrides.
 * Token-equivalent author orders (e.g. "Molnár Ferenc" vs "Ferenc Molnár") coalesce into one entry.
 */
export function getWatchedAuthors(db: DatabaseSync, profileId: string): WatchedAuthor[] {
  const ownedRows = db
    .prepare(`SELECT authors_json FROM books WHERE profile_id = ? AND placement = 'owned'`)
    .all(profileId) as unknown as OwnedBookAuthorRow[];

  const autoAuthors = new Map<string, { authorKey: string; authorName: string }>();
  for (const row of ownedRows) {
    for (const rawName of parseStringArrayJson(row.authors_json)) {
      const trimmed = rawName.trim();
      const authorKey = normalizeAuthorKey(trimmed);
      const groupKey = canonicalAuthorKey(trimmed);
      if (authorKey && groupKey && !autoAuthors.has(groupKey)) {
        autoAuthors.set(groupKey, { authorKey, authorName: trimmed });
      }
    }
  }

  const overrideRows = db
    .prepare(
      `SELECT profile_id, author_key, author_name, mode
       FROM watched_authors
       WHERE profile_id = ?`
    )
    .all(profileId) as unknown as WatchedAuthorRow[];

  const merged = new Map<string, WatchedAuthor>();
  for (const [groupKey, entry] of autoAuthors.entries()) {
    merged.set(groupKey, {
      profileId,
      authorKey: entry.authorKey,
      authorName: entry.authorName,
      mode: 'follow',
      isAuto: true,
    });
  }

  for (const row of overrideRows) {
    const groupKey = canonicalAuthorKey(row.author_name || row.author_key) || row.author_key;
    const autoEntry = autoAuthors.get(groupKey);
    const isAuto = Boolean(autoEntry);
    merged.set(groupKey, {
      profileId: row.profile_id,
      authorKey: autoEntry?.authorKey ?? row.author_key,
      authorName: row.author_name,
      mode: row.mode,
      isAuto: row.mode === 'mute' ? isAuto : false,
    });
  }

  return Array.from(merged.values()).sort((a, b) => a.authorName.localeCompare(b.authorName));
}

/**
 * Checks followed authors sequentially across profiles for recent/upcoming releases matching
 * each profile's reading languages, skipping owned, wishlisted, and already-notified/dismissed works.
 */
export async function runReleaseCheck(
  db: DatabaseSync,
  opts?: { profileId?: string; apiKey?: string; fetchFn?: typeof fetch; now?: Date }
): Promise<{ createdCount: number; warnings: string[] }> {
  const profiles = (
    opts?.profileId
      ? db
          .prepare('SELECT id, reading_languages FROM profiles WHERE id = ?')
          .all(opts.profileId)
      : db.prepare('SELECT id, reading_languages FROM profiles ORDER BY created_at ASC').all()
  ) as unknown as ProfileRow[];

  if (profiles.length === 0) {
    return { createdCount: 0, warnings: [] };
  }

  const profilePlans = profiles.map((row) => ({
    profileId: row.id,
    readingLanguages: parseProfileLanguages(row.reading_languages),
    followedAuthors: getWatchedAuthors(db, row.id).filter((w) => w.mode === 'follow'),
  }));

  const uniqueAuthors = new Map<string, string>();
  for (const plan of profilePlans) {
    for (const author of plan.followedAuthors) {
      const groupKey = canonicalAuthorKey(author.authorName) || author.authorKey;
      if (!uniqueAuthors.has(groupKey)) {
        uniqueAuthors.set(groupKey, author.authorName);
      }
    }
  }

  const worksByAuthor = new Map<string, RecentWorkCandidate[]>();
  const warnings: string[] = [];

  for (const [groupKey, authorName] of uniqueAuthors.entries()) {
    const res = await fetchAuthorWorksWithCache(db, authorName, {
      apiKey: opts?.apiKey,
      fetchFn: opts?.fetchFn,
    });
    worksByAuthor.set(groupKey, res.works);
    warnings.push(...res.warnings);
  }

  const now = opts?.now ?? new Date();
  const cutoffMs = Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate());
  const createdAt = now.toISOString();
  let createdCount = 0;

  const insertStmt = db.prepare(
    `INSERT INTO notifications (
       id, profile_id, work_key, isbn13, title, author_name,
       cover_url, language, published_date, is_read, is_dismissed, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
  );

  for (const plan of profilePlans) {
    if (plan.followedAuthors.length === 0) {
      continue;
    }

    const profileBooks = loadProfileBookRecords(db, plan.profileId);
    const existingNotifs = db
      .prepare('SELECT work_key, isbn13, title FROM notifications WHERE profile_id = ?')
      .all(plan.profileId) as unknown as NotificationIdentityRow[];

    const seenWorkKeys = new Set<string>();
    const seenIsbns = new Set<string>();
    const seenTitles = new Set<string>();

    for (const row of existingNotifs) {
      const wk = normalizeWorkKey(row.work_key);
      if (wk) seenWorkKeys.add(wk);
      const isbn = row.isbn13 ? normalizeIsbn(row.isbn13) ?? row.isbn13 : null;
      if (isbn) seenIsbns.add(isbn);
      const nt = normalizeText(row.title);
      if (nt) seenTitles.add(nt);
    }

    for (const author of plan.followedAuthors) {
      const groupKey = canonicalAuthorKey(author.authorName) || author.authorKey;
      const works = worksByAuthor.get(groupKey) ?? [];
      for (const work of works) {
        if (work.authors.length > 0 && !authorsCompatible([author.authorName], work.authors)) {
          continue;
        }
        if (!isLanguageAllowed(work.language, plan.readingLanguages)) {
          continue;
        }
        if (!isRecentOrUpcomingRelease(work.publishedDate, work.publishedYear, cutoffMs)) {
          continue;
        }
        if (isCandidateInProfileBooks(work, profileBooks)) {
          continue;
        }

        const workKey = normalizeWorkKey(work.workKey);
        const isbn13 = work.isbn13 ? normalizeIsbn(work.isbn13) ?? work.isbn13 : null;
        const normTitle = normalizeText(work.title);

        if (
          (workKey && seenWorkKeys.has(workKey)) ||
          (isbn13 && seenIsbns.has(isbn13)) ||
          (normTitle && seenTitles.has(normTitle))
        ) {
          continue;
        }

        const id = crypto.randomUUID();
        const authorDisplay = work.authors[0] ?? author.authorName;
        const publishedDate =
          work.publishedDate ?? (work.publishedYear !== null ? String(work.publishedYear) : null);

        insertStmt.run(
          id,
          plan.profileId,
          workKey,
          isbn13,
          work.title,
          authorDisplay,
          work.coverUrl,
          work.language,
          publishedDate,
          createdAt
        );

        if (workKey) seenWorkKeys.add(workKey);
        if (isbn13) seenIsbns.add(isbn13);
        if (normTitle) seenTitles.add(normTitle);
        createdCount += 1;
      }
    }
  }

  return { createdCount, warnings };
}
