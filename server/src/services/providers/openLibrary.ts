import { type BookCandidate, normalizeIsbn, normalizeText } from '@family-bookshelf/shared';
import { extractUniqueStrings, normalizeLanguageCode } from './normalize.js';

const DEFAULT_TIMEOUT_MS = 6000;
const SEARCH_FIELDS =
  'key,title,subtitle,author_name,isbn,language,cover_i,cover_edition_key,first_publish_year,subject';

export interface RecentWorkCandidate extends BookCandidate {
  publishedDate?: string | null;
}

interface OpenLibraryDoc {
  key?: unknown;
  title?: unknown;
  subtitle?: unknown;
  author_name?: unknown;
  isbn?: unknown;
  language?: unknown;
  cover_i?: unknown;
  cover_edition_key?: unknown;
  first_publish_year?: unknown;
  first_publish_date?: unknown;
  publish_date?: unknown;
  subject?: unknown;
}

interface OpenLibrarySearchResponse {
  docs?: unknown;
}

interface OpenLibrarySubjectWork {
  key?: unknown;
  title?: unknown;
  authors?: unknown;
  author_name?: unknown;
  isbn?: unknown;
  availability?: { isbn?: unknown };
  language?: unknown;
  cover_id?: unknown;
  cover_i?: unknown;
  cover_edition_key?: unknown;
  first_publish_year?: unknown;
  subject?: unknown;
}

interface OpenLibrarySubjectResponse {
  works?: unknown;
}

interface OpenLibraryEditionRecord {
  title?: unknown;
  languages?: unknown;
  works?: unknown;
}

export function normalizeWorkKey(rawKey: unknown): string | null {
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
  pinnedIsbn13?: string
): { isbn13: string | null; isbn10: string | null } {
  let isbn13: string | null = pinnedIsbn13 ?? null;
  let isbn10: string | null = null;

  if (Array.isArray(rawIsbns)) {
    for (const entry of rawIsbns) {
      if (typeof entry !== 'string') {
        continue;
      }
      const cleaned = entry.replace(/[\s-]/g, '').toUpperCase();
      if (cleaned.length === 13 && !pinnedIsbn13 && !isbn13) {
        const normalized = normalizeIsbn(cleaned);
        if (normalized) {
          isbn13 = normalized;
        }
      } else if (cleaned.length === 10 && /^\d{9}[\dX]$/.test(cleaned) && !isbn10) {
        if (!pinnedIsbn13 || normalizeIsbn(cleaned) === pinnedIsbn13) {
          isbn10 = cleaned;
        }
      }
    }
  }

  if (!isbn13 && isbn10) {
    isbn13 = normalizeIsbn(isbn10);
  }

  return { isbn13, isbn10 };
}

function extractLanguage(rawLanguage: unknown, strictSingle = false): string | null {
  if (typeof rawLanguage === 'string') {
    return normalizeLanguageCode(rawLanguage);
  }
  if (Array.isArray(rawLanguage)) {
    const distinct = new Set<string>();
    for (const item of rawLanguage) {
      const normalized = normalizeLanguageCode(item);
      if (normalized) {
        distinct.add(normalized);
      }
    }
    if (strictSingle && distinct.size > 1) {
      return null;
    }
    return distinct.values().next().value ?? null;
  }
  return null;
}

function extractEditionLanguage(rawLanguages: unknown): string | null {
  if (!Array.isArray(rawLanguages)) {
    return null;
  }
  const normalizedValues: string[] = [];
  for (const entry of rawLanguages) {
    if (typeof entry === 'string') {
      normalizedValues.push(entry);
    } else if (entry && typeof entry === 'object' && 'key' in entry) {
      const key = (entry as { key?: unknown }).key;
      if (typeof key === 'string') {
        normalizedValues.push(key);
      }
    }
  }
  return extractLanguage(normalizedValues, true);
}

function extractCoverUrl(
  coverId: unknown,
  coverEditionKey: unknown
): string | null {
  if (typeof coverId === 'number' && Number.isInteger(coverId) && coverId > 0) {
    return `https://covers.openlibrary.org/b/id/${coverId}-M.jpg?default=false`;
  }
  if (typeof coverEditionKey === 'string' && coverEditionKey.trim()) {
    return `https://covers.openlibrary.org/b/olid/${coverEditionKey.trim()}-M.jpg?default=false`;
  }
  return null;
}

function extractYearFromDateString(rawDate: string): number | null {
  const match = rawDate.match(/\b(\d{4})\b/);
  if (match) {
    const year = Number(match[1]);
    return Number.isInteger(year) ? year : null;
  }
  const parsed = Date.parse(rawDate);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).getUTCFullYear();
  }
  return null;
}

function extractPublishedDate(doc: OpenLibraryDoc, publishedYear: number | null): string | null {
  if (typeof doc.first_publish_date === 'string' && doc.first_publish_date.trim()) {
    return doc.first_publish_date.trim();
  }
  if (Array.isArray(doc.publish_date)) {
    for (const entry of doc.publish_date) {
      if (typeof entry !== 'string') {
        continue;
      }
      const trimmed = entry.trim();
      if (!trimmed) {
        continue;
      }
      if (publishedYear === null) {
        return trimmed;
      }
      if (extractYearFromDateString(trimmed) === publishedYear) {
        return trimmed;
      }
    }
  }
  return publishedYear !== null ? String(publishedYear) : null;
}

function buildTitleAndSeries(
  rawTitle: string,
  rawSubtitle: unknown
): { title: string; seriesName: string | null } {
  const baseTitle = rawTitle.trim();
  const subtitle = typeof rawSubtitle === 'string' ? rawSubtitle.trim() : '';
  if (!subtitle) {
    return { title: baseTitle, seriesName: null };
  }

  const baseNorm = normalizeText(baseTitle);
  const subNorm = normalizeText(subtitle);
  const fullTitle = subNorm && !baseNorm.includes(subNorm) ? `${baseTitle}: ${subtitle}` : baseTitle;
  const wordCount = baseTitle.split(/\s+/).filter(Boolean).length;
  const seriesName = baseTitle.length <= 40 && wordCount <= 5 ? baseTitle : null;

  return { title: fullTitle, seriesName };
}

function mapDocToCandidate(
  doc: OpenLibraryDoc,
  opts?: { pinnedIsbn13?: string; strictSingleLanguage?: boolean }
): RecentWorkCandidate | null {
  if (typeof doc.title !== 'string' || !doc.title.trim()) {
    return null;
  }

  const { title, seriesName } = buildTitleAndSeries(doc.title, doc.subtitle);
  const { isbn13, isbn10 } = extractIsbns(doc.isbn, opts?.pinnedIsbn13);
  const publishedYear =
    typeof doc.first_publish_year === 'number' && Number.isInteger(doc.first_publish_year)
      ? doc.first_publish_year
      : null;

  return {
    source: 'open_library',
    title,
    authors: extractUniqueStrings(doc.author_name),
    isbn13,
    isbn10,
    workKey: normalizeWorkKey(doc.key),
    language: extractLanguage(doc.language, Boolean(opts?.strictSingleLanguage)),
    seriesName,
    seriesNumber: null,
    coverUrl: extractCoverUrl(doc.cover_i, doc.cover_edition_key),
    description: null,
    publishedYear,
    publishedDate: extractPublishedDate(doc, publishedYear),
    subjects: extractUniqueStrings(doc.subject, 10),
  };
}

function extractSubjectAuthors(work: OpenLibrarySubjectWork): string[] {
  if (Array.isArray(work.authors)) {
    const names = work.authors
      .map((entry) => {
        if (typeof entry === 'string') return entry;
        if (entry && typeof entry === 'object' && 'name' in entry) {
          const name = (entry as { name?: unknown }).name;
          return typeof name === 'string' ? name : '';
        }
        return '';
      })
      .filter(Boolean);
    return extractUniqueStrings(names);
  }
  return extractUniqueStrings(work.author_name);
}

function mapSubjectWorkToCandidate(work: OpenLibrarySubjectWork): BookCandidate | null {
  if (typeof work.title !== 'string' || !work.title.trim()) {
    return null;
  }

  const rawIsbns = Array.isArray(work.isbn)
    ? work.isbn
    : typeof work.availability?.isbn === 'string'
      ? [work.availability.isbn]
      : undefined;
  const { isbn13, isbn10 } = extractIsbns(rawIsbns);
  const publishedYear =
    typeof work.first_publish_year === 'number' && Number.isInteger(work.first_publish_year)
      ? work.first_publish_year
      : null;

  return {
    source: 'open_library',
    title: work.title.trim(),
    authors: extractSubjectAuthors(work),
    isbn13,
    isbn10,
    workKey: normalizeWorkKey(work.key),
    language: extractLanguage(work.language),
    seriesName: null,
    seriesNumber: null,
    coverUrl: extractCoverUrl(work.cover_id ?? work.cover_i, work.cover_edition_key),
    description: null,
    publishedYear,
    subjects: extractUniqueStrings(work.subject, 10),
  };
}

async function fetchOpenLibraryJson<T>(
  url: string,
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<T> {
  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(`Open Library HTTP ${response.status}`);
  }

  return (await response.json()) as T;
}

function mapSearchDocs(
  docs: unknown,
  opts?: { strictSingleLanguage?: boolean }
): RecentWorkCandidate[] {
  if (!Array.isArray(docs)) {
    return [];
  }
  const candidates: RecentWorkCandidate[] = [];
  for (const rawDoc of docs) {
    if (!rawDoc || typeof rawDoc !== 'object') {
      continue;
    }
    const mapped = mapDocToCandidate(rawDoc as OpenLibraryDoc, {
      strictSingleLanguage: opts?.strictSingleLanguage,
    });
    if (mapped) {
      candidates.push(mapped);
    }
  }
  return candidates;
}

function findSpacedSeriesQuery(trimmed: string, candidates: BookCandidate[]): string | null {
  if (/\s/.test(trimmed) || trimmed.length < 4) {
    return null;
  }
  const compactQuery = normalizeText(trimmed).replace(/\s+/g, '');
  if (!compactQuery) {
    return null;
  }

  for (const candidate of candidates) {
    const probes = [candidate.seriesName, candidate.title].filter(
      (value): value is string => Boolean(value && /\s/.test(value))
    );
    for (const rawProbe of probes) {
      const colonIdx = rawProbe.indexOf(':');
      const head = colonIdx > 0 ? rawProbe.slice(0, colonIdx).trim() : rawProbe.trim();
      const headCompact = normalizeText(head).replace(/\s+/g, '');
      if (headCompact && headCompact === compactQuery && /\s/.test(head)) {
        return head;
      }
    }
  }

  return null;
}

/**
 * Searches Open Library by query text and normalizes results to BookCandidate items.
 * Expands compound single-word queries (e.g. "Dogman" -> "Dog Man") when results reveal
 * a spaced series name so full series volumes are surfaced together.
 */
export async function searchOpenLibrary(
  query: string,
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<BookCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }

  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(trimmed)}&limit=20&fields=${SEARCH_FIELDS}`;
  const data = await fetchOpenLibraryJson<OpenLibrarySearchResponse>(url, opts);
  const primary = mapSearchDocs(data.docs, { strictSingleLanguage: true });

  const spacedQuery = findSpacedSeriesQuery(trimmed, primary);
  if (!spacedQuery) {
    return primary;
  }

  try {
    const expandedUrl = `https://openlibrary.org/search.json?q=${encodeURIComponent(spacedQuery)}&limit=20&fields=${SEARCH_FIELDS}`;
    const expandedData = await fetchOpenLibraryJson<OpenLibrarySearchResponse>(expandedUrl, opts);
    const expanded = mapSearchDocs(expandedData.docs, { strictSingleLanguage: true });
    if (expanded.length === 0) {
      return primary;
    }

    const seenKeys = new Set<string>();
    const combined: BookCandidate[] = [];
    for (const item of [...expanded, ...primary]) {
      const dedupeKey = item.workKey ?? `${normalizeText(item.title)}|${item.isbn13 ?? ''}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      combined.push(item);
    }
    return combined;
  } catch {
    return primary;
  }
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

  const url = `https://openlibrary.org/search.json?isbn=${encodeURIComponent(normalized)}&limit=1&fields=${SEARCH_FIELDS}`;
  const data = await fetchOpenLibraryJson<OpenLibrarySearchResponse>(url, opts);
  if (!Array.isArray(data.docs) || data.docs.length === 0) {
    return null;
  }

  const first = data.docs[0];
  if (!first || typeof first !== 'object') {
    return null;
  }

  const candidate = mapDocToCandidate(first as OpenLibraryDoc, {
    pinnedIsbn13: normalized,
    strictSingleLanguage: true,
  });
  if (!candidate) {
    return null;
  }

  if (candidate.language === null) {
    try {
      const edition = await fetchOpenLibraryJson<OpenLibraryEditionRecord>(
        `https://openlibrary.org/isbn/${encodeURIComponent(normalized)}.json`,
        opts
      );
      const editionLanguage = extractEditionLanguage(edition.languages);
      if (editionLanguage) {
        candidate.language = editionLanguage;
      }
      if (typeof edition.title === 'string' && edition.title.trim()) {
        candidate.title = edition.title.trim();
      }
      if (!candidate.workKey && Array.isArray(edition.works)) {
        for (const entry of edition.works) {
          if (entry && typeof entry === 'object' && 'key' in entry) {
            const workKey = normalizeWorkKey((entry as { key?: unknown }).key);
            if (workKey) {
              candidate.workKey = workKey;
              break;
            }
          }
        }
      }
    } catch {
      // Best-effort edition enrichment; keep search result with pinned ISBN and language: null
    }
  }

  return candidate;
}

/**
 * Fetches recent works by an author from Open Library sorted newest-first.
 */
export async function fetchAuthorRecentWorks(
  authorName: string,
  opts?: { fetchFn?: typeof fetch; timeoutMs?: number }
): Promise<RecentWorkCandidate[]> {
  const trimmed = authorName.trim();
  if (!trimmed) {
    return [];
  }

  const url = `https://openlibrary.org/search.json?author=${encodeURIComponent(trimmed)}&sort=new&limit=20&fields=${SEARCH_FIELDS},first_publish_date,publish_date`;
  const data = await fetchOpenLibraryJson<OpenLibrarySearchResponse>(url, opts);
  return mapSearchDocs(data.docs);
}

const ISO1_TO_OPEN_LIBRARY_LANG: Record<string, string> = {
  en: 'eng',
  hu: 'hun',
  de: 'ger',
  fr: 'fre',
  es: 'spa',
  it: 'ita',
  ro: 'rum',
  sk: 'slo',
  pl: 'pol',
  ja: 'jpn',
};

function toOpenLibraryLangCode(code: string): string | null {
  const norm = normalizeLanguageCode(code);
  if (!norm) return null;
  return ISO1_TO_OPEN_LIBRARY_LANG[norm] ?? null;
}

/**
 * Fetches representative works for a subject from Open Library.
 * When `languages` is supplied, queries `/search.json` with explicit language and optional
 * kid-friendly subject filters so editions have cover and language metadata.
 */
export async function fetchSubjectBooks(
  subject: string,
  opts?: {
    languages?: string[];
    kidFriendly?: boolean;
    fetchFn?: typeof fetch;
    timeoutMs?: number;
    limit?: number;
  }
): Promise<BookCandidate[]> {
  const trimmed = subject.trim();
  if (!trimmed) {
    return [];
  }

  const limit = opts?.limit ?? 20;
  const requestedLangs = (opts?.languages ?? [])
    .map((l) => normalizeLanguageCode(l))
    .filter((l): l is string => Boolean(l));

  if (requestedLangs.length > 0) {
    const olLangs = requestedLangs
      .map(toOpenLibraryLangCode)
      .filter((l): l is string => Boolean(l));

    const cleanSubject = trimmed.replace(/"/g, '');
    const parts = [`subject:"${cleanSubject}"`];
    const alreadyJuvenile = /juvenile|children|kids|middle grade|young reader/i.test(cleanSubject);
    if (opts?.kidFriendly && !alreadyJuvenile) {
      parts.push('subject:"juvenile"');
    }
    if (olLangs.length === 1) {
      parts.push(`language:${olLangs[0]}`);
    } else if (olLangs.length > 1) {
      parts.push(`(${olLangs.map((l) => `language:${l}`).join(' OR ')})`);
    }

    const q = parts.join(' ');
    const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=${limit}&fields=${SEARCH_FIELDS}`;
    const data = await fetchOpenLibraryJson<OpenLibrarySearchResponse>(url, opts);
    if (!Array.isArray(data.docs)) {
      return [];
    }

    const results: BookCandidate[] = [];
    for (const rawDoc of data.docs) {
      if (!rawDoc || typeof rawDoc !== 'object') continue;
      const doc = rawDoc as OpenLibraryDoc;
      const mapped = mapDocToCandidate(doc, { strictSingleLanguage: false });
      if (!mapped || !mapped.coverUrl) continue;

      const docLangs = Array.isArray(doc.language)
        ? doc.language
            .map((entry) => normalizeLanguageCode(entry))
            .filter((entry): entry is string => Boolean(entry))
        : [];
      const matchedLang = requestedLangs.find((lang) => docLangs.includes(lang));
      if (!matchedLang) continue;

      // Only preserve language when the doc clearly matches one requested profile language
      // (avoid stamping multi-language works with the wrong single language if title is foreign)
      if (docLangs.length === 1 || requestedLangs.length === 1) {
        mapped.language = docLangs.length === 1 ? docLangs[0] : matchedLang;
      }
      results.push(mapped);
    }
    return results;
  }

  const slug = normalizeText(trimmed).replace(/\s+/g, '_') || trimmed.toLowerCase();
  const url = `https://openlibrary.org/subjects/${encodeURIComponent(slug)}.json?limit=${limit}`;
  const data = await fetchOpenLibraryJson<OpenLibrarySubjectResponse>(url, opts);
  if (!Array.isArray(data.works)) {
    return [];
  }

  const candidates: BookCandidate[] = [];
  for (const rawWork of data.works) {
    if (!rawWork || typeof rawWork !== 'object') {
      continue;
    }
    const mapped = mapSubjectWorkToCandidate(rawWork as OpenLibrarySubjectWork);
    if (mapped) {
      candidates.push(mapped);
    }
  }
  return candidates;
}
