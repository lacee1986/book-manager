import type { DatabaseSync } from 'node:sqlite';
import {
  type BookCandidate,
  type ProfileRole,
  type SuggestionItem,
  normalizeAuthorKey,
  normalizeIsbn,
  normalizeText,
} from '@family-bookshelf/shared';
import { canonicalAuthorKey } from './authorMatch.js';
import { fetchGoogleBooksBySubject } from './providers/googleBooks.js';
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
  'animals',
  'books',
  'bestsellers',
  'cats',
  "children's fiction",
  "children's literature",
  'dogs',
  'english',
  'fiction',
  'general',
  'hungarian',
  'in library',
  'internet archive wishlist',
  'juvenile fiction',
  'juvenile literature',
  'juvenile nonfiction',
  'large type books',
  'lending library',
  'literature',
  'new york times bestseller',
  'novels',
  'open library staff picks',
  'overdrive',
  'pets',
  'police',
  'protected daisy',
  'stories',
  'translations',
]);

const NOISY_SUBJECT_PREFIX = /^(nyt:|reading level|award|series:|open library|large type)/i;
const GENRE_BOOST_PATTERN =
  /graphic novel|comic|humor|humour|fantasy|adventure|magic|mystery|superhero|sci-fi|science fiction|mythology|dragon|school|robot|space|time travel/i;
const KIDS_SIGNAL_PATTERN =
  /juvenile|children|kids|middle grade|graphic novel|comic|young reader|picture book/i;
const KIDS_CANDIDATE_SUBJECT_PATTERN =
  /juvenile|children|kids|middle grade|graphic novel|comic|young|humor|humour|adventure|fantasy|magic|mystery|superhero|school/i;
const KIDS_TITLE_CUE_PATTERN = /dog\s*man|captain underpants|wimpy kid|cat kid|percy jackson/i;

interface ProfileRow {
  role: ProfileRole;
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
    coverUrl: string | null;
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
        coverUrl: book.coverUrl,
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
    if (!group.coverUrl && book.coverUrl) {
      group.coverUrl = book.coverUrl;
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
          ? `Missing #${num} in ${group.seriesName}`
          : `Next in ${group.seriesName} (#${num})`,
        title: `${group.seriesName} #${num}`,
        authors: group.authors,
        isbn13: null,
        workKey: null,
        language: group.language,
        seriesName: group.seriesName,
        seriesNumber: num,
        coverUrl: group.coverUrl,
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

function hasKidsBookSignals(book: ProfileBookRecord): boolean {
  if (KIDS_TITLE_CUE_PATTERN.test(book.title)) {
    return true;
  }
  return book.subjects.some((subject) => KIDS_SIGNAL_PATTERN.test(subject));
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

function isUsableSeedSubject(subject: string): boolean {
  const trimmed = subject.trim();
  if (trimmed.length < 3) return false;
  const lower = trimmed.toLowerCase();
  if (IGNORED_SUBJECTS.has(lower)) return false;
  if (NOISY_SUBJECT_PREFIX.test(trimmed)) return false;
  return true;
}

function selectSeedSubjects(
  ownedBooks: ProfileBookRecord[],
  isKidContext: boolean
): Array<{ subjectKey: string; subject: string; seedTitle: string }> {
  const ranked = new Map<
    string,
    { subjectKey: string; subject: string; seedTitle: string; score: number }
  >();

  for (const book of ownedBooks) {
    const baseScore = bookAffinityScore(book);
    for (const rawSubject of book.subjects) {
      const subject = rawSubject.trim();
      if (!isUsableSeedSubject(subject)) {
        continue;
      }
      const subjectKey = subject.toLowerCase();
      const genreBonus = GENRE_BOOST_PATTERN.test(subject) ? 4 : 0;
      const delta = baseScore + genreBonus;

      const existing = ranked.get(subjectKey);
      if (!existing) {
        ranked.set(subjectKey, { subjectKey, subject, seedTitle: book.title, score: delta });
      } else {
        existing.score += delta;
      }
    }
  }

  const picked = Array.from(ranked.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SUBJECT_SEEDS);

  if (picked.length === 0 && isKidContext && ownedBooks.length > 0) {
    const hasComicBook = ownedBooks.some(
      (b) =>
        /dog\s*man|captain underpants|wimpy kid|comic|graphic/i.test(b.title) ||
        b.subjects.some((s) => /comic|graphic/i.test(s))
    );
    const fallbackSubject = hasComicBook ? "children's graphic novels" : "children's adventure";
    return [
      {
        subjectKey: fallbackSubject,
        subject: fallbackSubject,
        seedTitle: ownedBooks[0].title,
      },
    ];
  }

  return picked;
}

async function fetchSubjectBooksWithCache(
  db: DatabaseSync,
  subject: string,
  readingLanguages: string[],
  isKidContext: boolean,
  opts?: { apiKey?: string; fetchFn?: typeof fetch }
): Promise<BookCandidate[]> {
  const langKey = [...readingLanguages].sort().join(',');
  const audKey = isKidContext ? 'kid' : 'all';
  const olCacheKey = `subject_v2_ol:${subject.trim().toLowerCase()}:${langKey}:${audKey}`;
  const gbCacheKey = `subject_v2_gb:${subject.trim().toLowerCase()}:${langKey}:${audKey}`;

  const fetchOl = async (): Promise<BookCandidate[]> => {
    const cached = readApiCache<BookCandidate[]>(db, olCacheKey);
    if (Array.isArray(cached)) {
      return cached;
    }
    try {
      const works = await fetchSubjectBooks(subject, {
        languages: readingLanguages,
        kidFriendly: isKidContext,
        fetchFn: opts?.fetchFn,
      });
      writeApiCache(db, olCacheKey, works);
      return works;
    } catch {
      return [];
    }
  };

  const fetchGb = async (): Promise<BookCandidate[]> => {
    const cached = readApiCache<BookCandidate[]>(db, gbCacheKey);
    if (Array.isArray(cached)) {
      return cached;
    }
    try {
      const perLang = await Promise.all(
        readingLanguages.map((lang) =>
          fetchGoogleBooksBySubject(subject, {
            langRestrict: lang,
            kidFriendly: isKidContext,
            apiKey: opts?.apiKey,
            fetchFn: opts?.fetchFn,
          })
        )
      );
      const works = perLang.flat();
      writeApiCache(db, gbCacheKey, works);
      return works;
    } catch {
      return [];
    }
  };

  const [olWorks, gbWorks] = await Promise.all([fetchOl(), fetchGb()]);
  // Prefer Google Books edition-accurate language/covers alongside Open Library search results
  return [...gbWorks, ...olWorks];
}

function isAppropriateForContext(candidate: BookCandidate, isKidContext: boolean): boolean {
  if (!isKidContext) {
    return true;
  }
  if (candidate.publishedYear !== null && candidate.publishedYear < 1985) {
    return false;
  }
  if (candidate.subjects.length > 0) {
    const hasKidSignal = candidate.subjects.some((s) => KIDS_CANDIDATE_SUBJECT_PATTERN.test(s));
    if (!hasKidSignal) {
      return false;
    }
  }
  return true;
}

/**
 * Generates metadata-based book suggestions (nextInSeries, moreByAuthors, becauseYouRead)
 * filtered strictly by cover presence, profile reading languages, and kid-safe context.
 */
function truncateLabel(value: string, maxLen: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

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
    .prepare('SELECT role, reading_languages FROM profiles WHERE id = ?')
    .get(profileId) as ProfileRow | undefined;

  if (!profileRow) {
    return { nextInSeries: [], moreByAuthors: [], becauseYouRead: [] };
  }

  const readingLanguages = parseProfileLanguages(profileRow.reading_languages);
  const allBooks = loadProfileBookRecords(db, profileId);
  const ownedBooks = allBooks.filter((book) => book.placement === 'owned');
  const isKidContext = profileRow.role === 'kid' || ownedBooks.some(hasKidsBookSignals);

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
      if (!candidate.coverUrl) {
        continue;
      }
      if (!candidate.language || !isLanguageAllowed(candidate.language, readingLanguages)) {
        continue;
      }
      if (candidate.authors.length > 0 && !authorsCompatible([seed.authorName], candidate.authors)) {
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
          `More by ${seed.authorName}`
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
  const seedSubjects = selectSeedSubjects(ownedBooks, isKidContext);

  for (const seed of seedSubjects) {
    const works = await fetchSubjectBooksWithCache(
      db,
      seed.subject,
      readingLanguages,
      isKidContext,
      opts
    );

    for (const candidate of works) {
      if (!candidate.coverUrl) {
        continue;
      }
      if (!candidate.language || !isLanguageAllowed(candidate.language, readingLanguages)) {
        continue;
      }
      if (!isAppropriateForContext(candidate, isKidContext)) {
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
          `Because you read ${truncateLabel(seed.seedTitle, 32)}`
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
