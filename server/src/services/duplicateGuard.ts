import type { DatabaseSync } from 'node:sqlite';
import {
  type AnnotatedBookCandidate,
  type BookCandidate,
  type BookPlacement,
  type DuplicateInfo,
  languageDisplayName,
  normalizeIsbn,
  normalizeText,
} from '@family-bookshelf/shared';
import { authorsCompatible } from './authorMatch.js';

interface HouseholdBookRow {
  id: string;
  profile_id: string;
  profile_name: string;
  placement: BookPlacement;
  title: string;
  authors_json: string;
  primary_author_key: string;
  isbn13: string | null;
  isbn10: string | null;
  work_key: string | null;
  language: string | null;
}

interface NormalizedBookRecord {
  id: string;
  profileId: string;
  profileName: string;
  placement: BookPlacement;
  isbns: Set<string>;
  normalizedTitle: string;
  authors: string[];
  workKey: string | null;
  language: string | null;
  canonicalLang: string | null;
}

interface NormalizedCandidate {
  isbns: Set<string>;
  normalizedTitle: string;
  authors: string[];
  workKey: string | null;
  canonicalLang: string | null;
}

function normalizeWorkKey(workKey: string | null | undefined): string | null {
  if (!workKey) {
    return null;
  }
  const trimmed = workKey.trim();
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
  return trimmed;
}

function extractIsbns(isbn13: string | null | undefined, isbn10: string | null | undefined): Set<string> {
  const isbns = new Set<string>();
  if (isbn13) {
    const normalized = normalizeIsbn(isbn13);
    if (normalized) {
      isbns.add(normalized);
    }
  }
  if (isbn10) {
    const normalized = normalizeIsbn(isbn10);
    if (normalized) {
      isbns.add(normalized);
    }
  }
  return isbns;
}

function parseAuthors(authorsJson: string, fallbackKey: string): string[] {
  try {
    const parsed = JSON.parse(authorsJson);
    if (Array.isArray(parsed)) {
      const names = parsed
        .filter((item): item is string => typeof item === 'string')
        .map((name) => name.trim())
        .filter(Boolean);
      if (names.length > 0) {
        return names;
      }
    }
  } catch {
    // Fall through to fallbackKey
  }
  const trimmedFallback = fallbackKey.trim();
  return trimmedFallback ? [trimmedFallback] : [];
}

function canonicalLanguage(language: string | null | undefined): string | null {
  if (!language) {
    return null;
  }
  const trimmed = language.trim();
  if (!trimmed) {
    return null;
  }
  const display = languageDisplayName(trimmed);
  return display === 'Unknown' ? null : display.toLowerCase();
}

function isExactMatch(book: NormalizedBookRecord, cand: NormalizedCandidate): boolean {
  if (isbnsOverlap(book.isbns, cand.isbns)) {
    return true;
  }

  if (book.workKey && cand.workKey && book.workKey === cand.workKey) {
    if (book.canonicalLang && cand.canonicalLang && book.canonicalLang !== cand.canonicalLang) {
      return false;
    }
    return true;
  }

  if (
    book.normalizedTitle &&
    cand.normalizedTitle &&
    book.normalizedTitle === cand.normalizedTitle &&
    authorsCompatible(book.authors, cand.authors, { allowEmptyWildcard: false })
  ) {
    if (book.canonicalLang && cand.canonicalLang && book.canonicalLang !== cand.canonicalLang) {
      return false;
    }
    return true;
  }

  return false;
}

function isbnsOverlap(a: Set<string>, b: Set<string>): boolean {
  for (const isbn of a) {
    if (b.has(isbn)) {
      return true;
    }
  }
  return false;
}

function isTranslationMatch(book: NormalizedBookRecord, cand: NormalizedCandidate): boolean {
  if (!book.workKey || !cand.workKey || book.workKey !== cand.workKey) {
    return false;
  }
  if (!book.language || !book.canonicalLang || !cand.canonicalLang) {
    return false;
  }
  return book.canonicalLang !== cand.canonicalLang;
}

function classifyCandidate(
  activeOwned: NormalizedBookRecord[],
  activeWishlist: NormalizedBookRecord[],
  familyOwned: NormalizedBookRecord[],
  candidate: BookCandidate
): DuplicateInfo {
  const normalized: NormalizedCandidate = {
    isbns: extractIsbns(candidate.isbn13, candidate.isbn10),
    normalizedTitle: normalizeText(candidate.title),
    authors: candidate.authors.map((a) => a.trim()).filter(Boolean),
    workKey: normalizeWorkKey(candidate.workKey),
    canonicalLang: canonicalLanguage(candidate.language),
  };

  const ownedMatch = activeOwned.find((book) => isExactMatch(book, normalized));
  if (ownedMatch) {
    return {
      status: 'owned',
      badge: 'Already on your shelf!',
      existingBookId: ownedMatch.id,
      ownerName: ownedMatch.profileName,
      ownedLanguage: ownedMatch.language,
    };
  }

  const translationMatch = activeOwned.find((book) => isTranslationMatch(book, normalized));
  if (translationMatch && translationMatch.language) {
    return {
      status: 'translation_owned',
      badge: `You own this in ${languageDisplayName(translationMatch.language)}`,
      existingBookId: translationMatch.id,
      ownerName: translationMatch.profileName,
      ownedLanguage: translationMatch.language,
    };
  }

  const wishlistMatch = activeWishlist.find((book) => isExactMatch(book, normalized));
  if (wishlistMatch) {
    return {
      status: 'wishlist',
      badge: 'On your wishlist',
      existingBookId: wishlistMatch.id,
      ownerName: wishlistMatch.profileName,
    };
  }

  const familyMatch = familyOwned.find((book) => isExactMatch(book, normalized));
  if (familyMatch) {
    return {
      status: 'family_owned',
      badge: `Owned by ${familyMatch.profileName}`,
      existingBookId: familyMatch.id,
      ownerName: familyMatch.profileName,
      ownedLanguage: familyMatch.language,
    };
  }

  return {
    status: 'none',
    badge: null,
  };
}

/**
 * Annotates search/scan candidates with Duplicate Guard status and exact badges
 * in strict precedence: owned > translation_owned > wishlist > family_owned > none.
 */
export function annotateDuplicates(
  db: DatabaseSync,
  activeProfileId: string,
  candidates: BookCandidate[]
): AnnotatedBookCandidate[] {
  if (candidates.length === 0) {
    return [];
  }

  const rows = db
    .prepare(
      `SELECT
         b.id,
         b.profile_id,
         p.name AS profile_name,
         b.placement,
         b.title,
         b.authors_json,
         b.primary_author_key,
         b.isbn13,
         b.isbn10,
         b.work_key,
         b.language
       FROM books b
       JOIN profiles p ON p.id = b.profile_id
       ORDER BY b.created_at ASC`
    )
    .all() as unknown as HouseholdBookRow[];

  const activeOwned: NormalizedBookRecord[] = [];
  const activeWishlist: NormalizedBookRecord[] = [];
  const familyOwned: NormalizedBookRecord[] = [];

  for (const row of rows) {
    const record: NormalizedBookRecord = {
      id: row.id,
      profileId: row.profile_id,
      profileName: row.profile_name,
      placement: row.placement,
      isbns: extractIsbns(row.isbn13, row.isbn10),
      normalizedTitle: normalizeText(row.title),
      authors: parseAuthors(row.authors_json, row.primary_author_key),
      workKey: normalizeWorkKey(row.work_key),
      language: row.language,
      canonicalLang: canonicalLanguage(row.language),
    };

    if (record.profileId === activeProfileId) {
      if (record.placement === 'owned') {
        activeOwned.push(record);
      } else {
        activeWishlist.push(record);
      }
    } else if (record.placement === 'owned') {
      familyOwned.push(record);
    }
  }

  return candidates.map((candidate) => ({
    ...candidate,
    duplicate: classifyCandidate(activeOwned, activeWishlist, familyOwned, candidate),
  }));
}
