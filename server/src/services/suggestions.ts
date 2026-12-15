import type { DatabaseSync } from 'node:sqlite';
import {
  type BookCandidate,
  type SuggestionItem,
  normalizeAuthorKey,
  normalizeIsbn,
  normalizeText,
} from '@family-bookshelf/shared';
import { canonicalAuthorKey } from './authorMatch.js';
import { fetchSubjectBooks, normalizeWorkKey } from './providers/openLibrary.js';
import {
  type ProfileBookRecord,
  authorsCompatible,
  fetchAuthorWorksWithCache,
  getWatchedAuthors,
  isCandidateInProfileBooks,
  isLanguageAllowed,
  loadProfileBookRecords,
  parseProfileLanguages,
  readApiCache,
  writeApiCache,
} from './releaseChecker.js';

const MAX_AUTHOR_SEEDS = 3;
const MAX_SUBJECT_SEEDS = 3;
const MAX_RAIL_ITEMS = 12;

const IGNORED_SUBJECTS = new Set([
  'accessible book',
  'protected daisy',
  'in library',
  'internet archive wishlist',
  'large type books',
  'lending library',
  'overdrive',
]);

interface ProfileLanguageRow {
  reading_languages: string;
}

interface DismissedSuggestionRow {
  suggestion_key: string;
}

function buildWorkSuggestionKey(candidate: BookCandidate): string {
  const workKey = normalizeWorkKey(candidate.workKey);
  if (workKey) {
    return `work:${workKey}`;
  }
  const isbn13 = candidate.isbn13 ? normalizeIsbn(candidate.isbn13) ?? candidate.isbn13 : null;
  if (isbn13) {
    return `isbn:${isbn13}`;
  }
  const primaryAuthorKey = candidate.authors[0] ? normalizeAuthorKey(candidate.authors[0]) : '';
  return `title:${normalizeText(candidate.title)}:${primaryAuthorKey}`;
}

function toSuggestionItem(
  candidate: BookCandidate,
  suggestionKey: string,
  reason: string
): SuggestionItem {
  return {
    suggestionKey,
    reason,
    title: candidate.title,
    authors: candidate.authors,
    isbn13: candidate.isbn13 ? normalizeIsbn(candidate.isbn13) ?? candidate.isbn13 : null,
    workKey: normalizeWorkKey(candidate.workKey),
    language: candidate.language,
    seriesName: candidate.seriesName,
    seriesNumber: candidate.seriesNumber,
    coverUrl: candidate.coverUrl,
    publishedYear: candidate.publishedYear,
    subjects: candidate.subjects,
  };
}

function buildNextInSeries(
  books: ProfileBookRecord[],
  dismissedKeys: Set<string>
): SuggestionItem[] {
  interface SeriesGroup {
    seriesKey: string;
    seriesName: string;
    ownedNumbers: Set<number>;
    takenNumbers: Set<number>;
    authors: string[];
    language: string | null;
    subjects: string[];
  }

  const groups = new Map<string, SeriesGroup>();

  for (const book of books) {
    if (!book.seriesName || book.seriesNumber === null || !Number.isFinite(book.seriesNumber)) {
      continue;
    }
    const seriesKey = normalizeText(book.seriesName);
    if (!seriesKey) {
      continue;
    }

    let group = groups.get(seriesKey);
    if (!group) {
      group = {
        seriesKey,
        seriesName: book.seriesName.trim(),
        ownedNumbers: new Set<number>(),
        takenNumbers: new Set<number>(),
        authors: book.authors,
        language: book.language,
        subjects: book.subjects,
      };
      groups.set(seriesKey, group);
    }

    const volNum = book.seriesNumber;
    if (Number.isInteger(volNum) && volNum > 0) {
      group.takenNumbers.add(volNum);
      if (book.placement === 'owned') {
        group.ownedNumbers.add(volNum);
      }
    }
    if (group.authors.length === 0 && book.authors.length > 0) {
      group.authors = book.authors;
    }
    if (!group.language && book.language) {
      group.language = book.language;
    }
  }

  const suggestions: SuggestionItem[] = [];

  for (const group of groups.values()) {
    if (group.ownedNumbers.size === 0) {
      continue;
    }
    const maxOwned = Math.max(...group.ownedNumbers);
    const candidates: Array<{ num: number; isGap: boolean }> = [];

    for (let num = 1; num < maxOwned; num += 1) {
      if (!group.takenNumbers.has(num)) {
        candidates.push({ num, isGap: true });
      }
    }
    const nextNum = maxOwned + 1;
    if (!group.takenNumbers.has(nextNum)) {
      candidates.push({ num: nextNum, isGap: false });
    }

    for (const { num, isGap } of candidates) {
      const suggestionKey = `series:${group.seriesKey}:${num}`;
      if (dismissedKeys.has(suggestionKey)) {
        continue;
      }

      suggestions.push({
        suggestionKey,
        reason: isGap
          ? `Missing volume #${num} in the ${group.seriesName} series`
          : `Next in the ${group.seriesName} series after #${maxOwned}`,
        title: `${group.seriesName} #${num}`,
        authors: group.authors,
        isbn13: null,
        workKey: null,
        language: group.language,
        seriesName: group.seriesName,
        seriesNumber: num,
        coverUrl: null,
        publishedYear: null,
        subjects: group.subjects,
      });
    }
  }

  return suggestions.slice(0, MAX_RAIL_ITEMS);
}

function bookAffinityScore(book: ProfileBookRecord): number {
  let score = 1;
  if (book.rating !== null) {
    score += book.rating >= 4 ? book.rating : 1;
  }
  if (book.readingStatus === 'finished') {
    score += 2;
  } else if (book.readingStatus === 'reading') {
    score += 1;
  }
  return score;
}

function selectSeedAuthors(
  db: DatabaseSync,
  profileId: string,
  ownedBooks: ProfileBookRecord[]
): Array<{ authorKey: string; authorName: string; seedTitle: string }> {
  const mutedKeys = new Set(
    getWatchedAuthors(db, profileId)
      .filter((w) => w.mode === 'mute')
      .map((w) => canonicalAuthorKey(w.authorName || w.authorKey) || w.authorKey)
  );

  const ranked = new Map<
    string,
    { authorKey: string; authorName: string; seedTitle: string; score: number }
  >();

  for (const book of ownedBooks) {
    const score = bookAffinityScore(book);
    for (const rawAuthor of book.authors) {
      const authorName = rawAuthor.trim();
      const authorKey = canonicalAuthorKey(authorName);
      if (!authorKey || mutedKeys.has(authorKey)) {
        continue;
      }
      const existing = ranked.get(authorKey);
      if (!existing) {
        ranked.set(authorKey, { authorKey, authorName, seedTitle: book.title, score });
      } else {
        existing.score += score;
      }
    }
  }

  return Array.from(ranked.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_AUTHOR_SEEDS);
}

function selectSeedSubjects(
  ownedBooks: ProfileBookRecord[]
): Array<{ subjectKey: string; subject: string; seedTitle: string }> {
  const ranked = new Map<
    string,
    { subjectKey: string; subject: string; seedTitle: string; score: number }
  >();

  for (const book of ownedBooks) {
    const score = bookAffinityScore(book);
    for (const rawSubject of book.subjects) {
      const subject = rawSubject.trim();
      const subjectKey = subject.toLowerCase();
      if (!subjectKey || IGNORED_SUBJECTS.has(subjectKey)) {
        continue;
      }
      const existing = ranked.get(subjectKey);
      if (!existing) {
        ranked.set(subjectKey, { subjectKey, subject, seedTitle: book.title, score });
      } else {
        existing.score += score;
      }
    }
  }

  return Array.from(ranked.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SUBJECT_SEEDS);
}

async function fetchSubjectBooksWithCache(
  db: DatabaseSync,
  subject: string,
  opts?: { fetchFn?: typeof fetch }
): Promise<BookCandidate[]> {
  const cacheKey = `subject:${subject.trim().toLowerCase()}`;
  const cached = readApiCache<BookCandidate[]>(db, cacheKey);
  if (Array.isArray(cached)) {
    return cached;
  }

  try {
    const works = await fetchSubjectBooks(subject, { fetchFn: opts?.fetchFn });
    writeApiCache(db, cacheKey, works);
    return works;
  } catch {
    return [];
  }
}

/**
 * Generates metadata-based book suggestions (nextInSeries, moreByAuthors, becauseYouRead)
 * filtered by the profile's reading languages and excluding owned, wishlisted, and dismissed items.
 */
export async function getSuggestionsForProfile(
  db: DatabaseSync,
  profileId: string,
  opts?: { apiKey?: string; fetchFn?: typeof fetch }
): Promise<{
  nextInSeries: SuggestionItem[];
  moreByAuthors: SuggestionItem[];
  becauseYouRead: SuggestionItem[];
}> {
  const profileRow = db
    .prepare('SELECT reading_languages FROM profiles WHERE id = ?')
    .get(profileId) as ProfileLanguageRow | undefined;

  if (!profileRow) {
    return { nextInSeries: [], moreByAuthors: [], becauseYouRead: [] };
  }

  const readingLanguages = parseProfileLanguages(profileRow.reading_languages);
  const allBooks = loadProfileBookRecords(db, profileId);
  const ownedBooks = allBooks.filter((book) => book.placement === 'owned');

  const dismissedRows = db
    .prepare('SELECT suggestion_key FROM dismissed_suggestions WHERE profile_id = ?')
    .all(profileId) as unknown as DismissedSuggestionRow[];
  const dismissedKeys = new Set(dismissedRows.map((r) => r.suggestion_key));

  const nextInSeries = buildNextInSeries(allBooks, dismissedKeys);

  const seenSuggestionKeys = new Set<string>(nextInSeries.map((item) => item.suggestionKey));
  const seenNormalizedTitles = new Set<string>();

  const moreByAuthors: SuggestionItem[] = [];
  const seedAuthors = selectSeedAuthors(db, profileId, ownedBooks);

  for (const seed of seedAuthors) {
    const { works } = await fetchAuthorWorksWithCache(db, seed.authorName, {
      apiKey: opts?.apiKey,
      fetchFn: opts?.fetchFn,
    });

    for (const candidate of works) {
      if (candidate.authors.length > 0 && !authorsCompatible([seed.authorName], candidate.authors)) {
        continue;
      }
      if (!isLanguageAllowed(candidate.language, readingLanguages)) {
        continue;
      }
      if (isCandidateInProfileBooks(candidate, allBooks)) {
        continue;
      }

      const suggestionKey = buildWorkSuggestionKey(candidate);
      const normTitle = normalizeText(candidate.title);
      if (
        dismissedKeys.has(suggestionKey) ||
        seenSuggestionKeys.has(suggestionKey) ||
        (normTitle && seenNormalizedTitles.has(normTitle))
      ) {
        continue;
      }

      seenSuggestionKeys.add(suggestionKey);
      if (normTitle) seenNormalizedTitles.add(normTitle);
      moreByAuthors.push(
        toSuggestionItem(
          candidate,
          suggestionKey,
          `More by ${seed.authorName} (since you own ${seed.seedTitle})`
        )
      );

      if (moreByAuthors.length >= MAX_RAIL_ITEMS) {
        break;
      }
    }
    if (moreByAuthors.length >= MAX_RAIL_ITEMS) {
      break;
    }
  }

  const becauseYouRead: SuggestionItem[] = [];
  const seedSubjects = selectSeedSubjects(ownedBooks);

  for (const seed of seedSubjects) {
    const works = await fetchSubjectBooksWithCache(db, seed.subject, {
      fetchFn: opts?.fetchFn,
    });

    for (const candidate of works) {
      if (!isLanguageAllowed(candidate.language, readingLanguages)) {
        continue;
      }
      if (isCandidateInProfileBooks(candidate, allBooks)) {
        continue;
      }

      const suggestionKey = buildWorkSuggestionKey(candidate);
      const normTitle = normalizeText(candidate.title);
      if (
        dismissedKeys.has(suggestionKey) ||
        seenSuggestionKeys.has(suggestionKey) ||
        (normTitle && seenNormalizedTitles.has(normTitle))
      ) {
        continue;
      }

      seenSuggestionKeys.add(suggestionKey);
      if (normTitle) seenNormalizedTitles.add(normTitle);
      becauseYouRead.push(
        toSuggestionItem(
          candidate,
          suggestionKey,
          `Because you read ${seed.seedTitle} (${seed.subject})`
        )
      );

      if (becauseYouRead.length >= MAX_RAIL_ITEMS) {
        break;
      }
    }
    if (becauseYouRead.length >= MAX_RAIL_ITEMS) {
      break;
    }
  }

  return {
    nextInSeries,
    moreByAuthors,
    becauseYouRead,
  };
}
