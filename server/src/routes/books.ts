import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Context, Hono } from 'hono';
import {
  type Book,
  type BookCandidate,
  type BookPlacement,
  type Profile,
  type ProfileRole,
  type ReadingStatus,
  type ThemeId,
  normalizeAuthorKey,
  normalizeIsbn,
  normalizeText,
} from '@family-bookshelf/shared';
import { cacheRemoteCover } from '../services/covers.js';
import { annotateDuplicates } from '../services/duplicateGuard.js';

interface ProfileRow {
  id: string;
  name: string;
  avatar_id: string;
  role: ProfileRole;
  theme_id: ThemeId;
  reading_languages: string;
  created_at: string;
}

interface BookRow {
  id: string;
  profile_id: string;
  placement: BookPlacement;
  reading_status: ReadingStatus;
  title: string;
  normalized_title: string;
  authors_json: string;
  primary_author_key: string;
  isbn13: string | null;
  isbn10: string | null;
  work_key: string | null;
  language: string | null;
  series_name: string | null;
  series_number: number | null;
  cover_url: string | null;
  local_cover_filename: string | null;
  description: string | null;
  published_year: number | null;
  subjects_json: string;
  rating: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

const VALID_PLACEMENTS = new Set<BookPlacement>(['owned', 'wishlist']);
const VALID_READING_STATUSES = new Set<ReadingStatus>(['unread', 'reading', 'finished']);

const BOOK_SELECT_COLUMNS = `
  id, profile_id, placement, reading_status, title, normalized_title,
  authors_json, primary_author_key, isbn13, isbn10, work_key, language,
  series_name, series_number, cover_url, local_cover_filename, description,
  published_year, subjects_json, rating, notes, created_at, updated_at
`;

function parseStringArrayJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string');
    }
  } catch {
    // Ignore malformed JSON and return empty list
  }
  return [];
}

function mapProfileRow(row: ProfileRow): Profile {
  const parsedLanguages = parseStringArrayJson(row.reading_languages);
  return {
    id: row.id,
    name: row.name,
    avatarId: row.avatar_id,
    role: row.role,
    themeId: row.theme_id,
    readingLanguages: parsedLanguages.length > 0 ? parsedLanguages : ['en'],
    createdAt: row.created_at,
  };
}

function mapBookRow(row: BookRow): Book {
  return {
    id: row.id,
    profileId: row.profile_id,
    placement: row.placement,
    readingStatus: row.reading_status,
    title: row.title,
    authors: parseStringArrayJson(row.authors_json),
    isbn13: row.isbn13,
    isbn10: row.isbn10,
    workKey: row.work_key,
    language: row.language,
    seriesName: row.series_name,
    seriesNumber: row.series_number,
    coverUrl: row.local_cover_filename
      ? `/api/covers/${row.local_cover_filename}`
      : row.cover_url,
    localCoverFilename: row.local_cover_filename,
    description: row.description,
    publishedYear: row.published_year,
    subjects: parseStringArrayJson(row.subjects_json),
    rating: row.rating,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getProfileRow(db: DatabaseSync, profileId: string): ProfileRow | undefined {
  return db
    .prepare(
      'SELECT id, name, avatar_id, role, theme_id, reading_languages, created_at FROM profiles WHERE id = ?'
    )
    .get(profileId) as ProfileRow | undefined;
}

function getBookRow(db: DatabaseSync, profileId: string, bookId: string): BookRow | undefined {
  return db
    .prepare(`SELECT ${BOOK_SELECT_COLUMNS} FROM books WHERE id = ? AND profile_id = ?`)
    .get(bookId, profileId) as BookRow | undefined;
}

async function readJsonBody(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await c.req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parseOptionalString(
  value: unknown,
  fieldName: string
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: `${fieldName} must be a string or null` };
  }
  const trimmed = value.trim();
  return { ok: true, value: trimmed ? trimmed : null };
}

function parseStringList(
  value: unknown,
  fieldName: string
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (value === undefined) {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    return { ok: false, error: `${fieldName} must be an array of strings` };
  }
  return {
    ok: true,
    value: value.map((item) => item.trim()).filter(Boolean),
  };
}

function parseOptionalNumber(
  value: unknown,
  fieldName: string,
  opts: { integer?: boolean; min?: number; max?: number } = {}
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true, value: null };
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, error: `${fieldName} must be a valid number or null` };
  }
  if (opts.integer && !Number.isInteger(value)) {
    return { ok: false, error: `${fieldName} must be an integer` };
  }
  if (opts.min !== undefined && value < opts.min) {
    return { ok: false, error: `${fieldName} must be at least ${opts.min}` };
  }
  if (opts.max !== undefined && value > opts.max) {
    return { ok: false, error: `${fieldName} must be at most ${opts.max}` };
  }
  return { ok: true, value };
}

function resolveIsbnFields(
  rawIsbn13: string | null,
  rawIsbn10: string | null
): { isbn13: string | null; isbn10: string | null } {
  const cleanIsbn10 = rawIsbn10 ? rawIsbn10.replace(/[\s-]/g, '').toUpperCase() : null;
  let isbn13: string | null = null;
  if (rawIsbn13) {
    isbn13 = normalizeIsbn(rawIsbn13) ?? rawIsbn13.replace(/[\s-]/g, '').toUpperCase();
  } else if (cleanIsbn10) {
    isbn13 = normalizeIsbn(cleanIsbn10);
  }
  return { isbn13, isbn10: cleanIsbn10 };
}

function matchesSearchQuery(book: Book, row: BookRow, query: string): boolean {
  const normalizedQuery = normalizeText(query);
  const rawDigits = query.replace(/[\s-]/g, '').toUpperCase();

  if (normalizedQuery) {
    const titleMatches =
      normalizeText(row.title).includes(normalizedQuery) ||
      row.normalized_title.includes(normalizedQuery);
    if (titleMatches) {
      return true;
    }

    const authorMatches =
      row.primary_author_key.includes(normalizedQuery) ||
      book.authors.some((author) => normalizeAuthorKey(author).includes(normalizedQuery));
    if (authorMatches) {
      return true;
    }

    if (book.seriesName && normalizeText(book.seriesName).includes(normalizedQuery)) {
      return true;
    }
  }

  if (rawDigits) {
    if (
      book.isbn13?.toUpperCase().includes(rawDigits) ||
      book.isbn10?.toUpperCase().includes(rawDigits)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Registers bookshelf, wishlist, got-it, and parent peek routes.
 */
export function registerBookRoutes(
  app: Hono,
  db: DatabaseSync,
  opts?: { coversDir?: string; fetchFn?: typeof fetch }
): void {
  app.get('/api/profiles/:profileId/books', (c) => {
    const profileId = c.req.param('profileId');
    if (!getProfileRow(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const placement = c.req.query('placement')?.trim() || '';
    if (placement && !VALID_PLACEMENTS.has(placement as BookPlacement)) {
      return c.json({ error: 'Invalid placement filter' }, 400);
    }

    const status = c.req.query('status')?.trim() || '';
    if (status && !VALID_READING_STATUSES.has(status as ReadingStatus)) {
      return c.json({ error: 'Invalid status filter' }, 400);
    }

    const series = c.req.query('series')?.trim() || '';
    const q = c.req.query('q')?.trim() || '';

    const conditions = ['profile_id = ?'];
    const params: string[] = [profileId];
    if (placement) {
      conditions.push('placement = ?');
      params.push(placement);
    }
    if (status) {
      conditions.push('reading_status = ?');
      params.push(status);
    }

    const rows = db
      .prepare(
        `SELECT ${BOOK_SELECT_COLUMNS}
         FROM books
         WHERE ${conditions.join(' AND ')}
         ORDER BY created_at DESC`
      )
      .all(...params) as unknown as BookRow[];

    const normalizedSeriesFilter = series ? normalizeText(series) : '';
    const books: Book[] = [];

    for (const row of rows) {
      const book = mapBookRow(row);
      if (normalizedSeriesFilter) {
        if (!book.seriesName || normalizeText(book.seriesName) !== normalizedSeriesFilter) {
          continue;
        }
      }
      if (q && !matchesSearchQuery(book, row, q)) {
        continue;
      }
      books.push(book);
    }

    return c.json({ books });
  });

  app.post('/api/profiles/:profileId/books', async (c) => {
    const profileId = c.req.param('profileId');
    if (!getProfileRow(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const body = await readJsonBody(c);
    if (!body) {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) {
      return c.json({ error: 'Book title is required' }, 400);
    }

    const placement = body.placement === undefined ? 'owned' : body.placement;
    if (typeof placement !== 'string' || !VALID_PLACEMENTS.has(placement as BookPlacement)) {
      return c.json({ error: 'Invalid placement' }, 400);
    }

    const readingStatus = body.readingStatus === undefined ? 'unread' : body.readingStatus;
    if (
      typeof readingStatus !== 'string' ||
      !VALID_READING_STATUSES.has(readingStatus as ReadingStatus)
    ) {
      return c.json({ error: 'Invalid readingStatus' }, 400);
    }

    const authorsRes = parseStringList(body.authors, 'authors');
    if (!authorsRes.ok) {
      return c.json({ error: authorsRes.error }, 400);
    }

    const subjectsRes = parseStringList(body.subjects, 'subjects');
    if (!subjectsRes.ok) {
      return c.json({ error: subjectsRes.error }, 400);
    }

    const isbn13Res = parseOptionalString(body.isbn13, 'isbn13');
    if (!isbn13Res.ok) return c.json({ error: isbn13Res.error }, 400);

    const isbn10Res = parseOptionalString(body.isbn10, 'isbn10');
    if (!isbn10Res.ok) return c.json({ error: isbn10Res.error }, 400);

    const workKeyRes = parseOptionalString(body.workKey, 'workKey');
    if (!workKeyRes.ok) return c.json({ error: workKeyRes.error }, 400);

    const languageRes = parseOptionalString(body.language, 'language');
    if (!languageRes.ok) return c.json({ error: languageRes.error }, 400);

    const seriesNameRes = parseOptionalString(body.seriesName, 'seriesName');
    if (!seriesNameRes.ok) return c.json({ error: seriesNameRes.error }, 400);

    const seriesNumberRes = parseOptionalNumber(body.seriesNumber, 'seriesNumber');
    if (!seriesNumberRes.ok) return c.json({ error: seriesNumberRes.error }, 400);

    const coverUrlRes = parseOptionalString(body.coverUrl, 'coverUrl');
    if (!coverUrlRes.ok) return c.json({ error: coverUrlRes.error }, 400);

    const localCoverRes = parseOptionalString(body.localCoverFilename, 'localCoverFilename');
    if (!localCoverRes.ok) return c.json({ error: localCoverRes.error }, 400);

    const descriptionRes = parseOptionalString(body.description, 'description');
    if (!descriptionRes.ok) return c.json({ error: descriptionRes.error }, 400);

    const publishedYearRes = parseOptionalNumber(body.publishedYear, 'publishedYear', {
      integer: true,
    });
    if (!publishedYearRes.ok) return c.json({ error: publishedYearRes.error }, 400);

    const ratingRes = parseOptionalNumber(body.rating, 'rating', {
      integer: true,
      min: 1,
      max: 5,
    });
    if (!ratingRes.ok) return c.json({ error: ratingRes.error }, 400);

    const notesRes = parseOptionalString(body.notes, 'notes');
    if (!notesRes.ok) return c.json({ error: notesRes.error }, 400);

    const { isbn13, isbn10 } = resolveIsbnFields(isbn13Res.value, isbn10Res.value);
    const language = languageRes.value ? languageRes.value.toLowerCase() : null;
    const allowDuplicate = body.allowDuplicate === true;

    const candidate: BookCandidate = {
      source: 'merged',
      title,
      authors: authorsRes.value,
      isbn13,
      isbn10,
      workKey: workKeyRes.value,
      language,
      seriesName: seriesNameRes.value,
      seriesNumber: seriesNumberRes.value,
      coverUrl: coverUrlRes.value,
      description: descriptionRes.value,
      publishedYear: publishedYearRes.value,
      subjects: subjectsRes.value,
    };

    const [annotated] = annotateDuplicates(db, profileId, [candidate]);
    if (placement === 'owned' && annotated.duplicate.status === 'owned' && !allowDuplicate) {
      return c.json(
        {
          error: 'Book is already on your shelf',
          duplicate: annotated.duplicate,
        },
        409
      );
    }
    if (
      placement === 'wishlist' &&
      (annotated.duplicate.status === 'wishlist' || annotated.duplicate.status === 'owned') &&
      !allowDuplicate
    ) {
      return c.json(
        {
          error:
            annotated.duplicate.status === 'owned'
              ? 'Book is already on your shelf'
              : 'Book is already on your wishlist',
          duplicate: annotated.duplicate,
        },
        409
      );
    }

    let localCoverFilename = localCoverRes.value;
    if (
      !localCoverFilename &&
      coverUrlRes.value &&
      /^https?:\/\//i.test(coverUrlRes.value) &&
      opts?.coversDir &&
      opts?.fetchFn
    ) {
      const cachedPath = await cacheRemoteCover(
        opts.coversDir,
        coverUrlRes.value,
        opts.fetchFn
      );
      if (cachedPath?.startsWith('/api/covers/')) {
        localCoverFilename = cachedPath.slice('/api/covers/'.length);
      }
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const normalizedTitle = normalizeText(title);
    const primaryAuthorKey =
      authorsRes.value.length > 0 ? normalizeAuthorKey(authorsRes.value[0]) : '';

    db.prepare(
      `INSERT INTO books (
         id, profile_id, placement, reading_status, title, normalized_title,
         authors_json, primary_author_key, isbn13, isbn10, work_key, language,
         series_name, series_number, cover_url, local_cover_filename, description,
         published_year, subjects_json, rating, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      profileId,
      placement,
      readingStatus,
      title,
      normalizedTitle,
      JSON.stringify(authorsRes.value),
      primaryAuthorKey,
      isbn13,
      isbn10,
      workKeyRes.value,
      language,
      seriesNameRes.value,
      seriesNumberRes.value,
      coverUrlRes.value,
      localCoverFilename,
      descriptionRes.value,
      publishedYearRes.value,
      JSON.stringify(subjectsRes.value),
      ratingRes.value,
      notesRes.value,
      now,
      now
    );

    const inserted = getBookRow(db, profileId, id)!;
    return c.json({ book: mapBookRow(inserted) }, 201);
  });

  app.patch('/api/profiles/:profileId/books/:bookId', async (c) => {
    const profileId = c.req.param('profileId');
    const bookId = c.req.param('bookId');
    if (!getProfileRow(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const existing = getBookRow(db, profileId, bookId);
    if (!existing) {
      return c.json({ error: 'Book not found' }, 404);
    }

    const body = await readJsonBody(c);
    if (!body) {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const current = mapBookRow(existing);
    let nextPlacement = current.placement;
    let nextStatus = current.readingStatus;
    let nextTitle = current.title;
    let nextAuthors = current.authors;
    let nextIsbn13 = current.isbn13;
    let nextIsbn10 = current.isbn10;
    let nextWorkKey = current.workKey;
    let nextLanguage = current.language;
    let nextSeriesName = current.seriesName;
    let nextSeriesNumber = current.seriesNumber;
    let nextCoverUrl = existing.cover_url;
    let nextLocalCover = existing.local_cover_filename;
    let nextDescription = current.description;
    let nextPublishedYear = current.publishedYear;
    let nextSubjects = current.subjects;
    let nextRating = current.rating;
    let nextNotes = current.notes;

    if (body.placement !== undefined) {
      if (
        typeof body.placement !== 'string' ||
        !VALID_PLACEMENTS.has(body.placement as BookPlacement)
      ) {
        return c.json({ error: 'Invalid placement' }, 400);
      }
      nextPlacement = body.placement as BookPlacement;
    }

    if (body.readingStatus !== undefined) {
      if (
        typeof body.readingStatus !== 'string' ||
        !VALID_READING_STATUSES.has(body.readingStatus as ReadingStatus)
      ) {
        return c.json({ error: 'Invalid readingStatus' }, 400);
      }
      nextStatus = body.readingStatus as ReadingStatus;
    }

    if (body.title !== undefined) {
      const trimmed = typeof body.title === 'string' ? body.title.trim() : '';
      if (!trimmed) {
        return c.json({ error: 'Book title cannot be empty' }, 400);
      }
      nextTitle = trimmed;
    }

    if (body.authors !== undefined) {
      const authorsRes = parseStringList(body.authors, 'authors');
      if (!authorsRes.ok) return c.json({ error: authorsRes.error }, 400);
      nextAuthors = authorsRes.value;
    }

    if (body.subjects !== undefined) {
      const subjectsRes = parseStringList(body.subjects, 'subjects');
      if (!subjectsRes.ok) return c.json({ error: subjectsRes.error }, 400);
      nextSubjects = subjectsRes.value;
    }

    if (body.isbn13 !== undefined || body.isbn10 !== undefined) {
      const isbn13Res =
        body.isbn13 !== undefined
          ? parseOptionalString(body.isbn13, 'isbn13')
          : { ok: true as const, value: current.isbn13 };
      if (!isbn13Res.ok) return c.json({ error: isbn13Res.error }, 400);

      const isbn10Res =
        body.isbn10 !== undefined
          ? parseOptionalString(body.isbn10, 'isbn10')
          : { ok: true as const, value: current.isbn10 };
      if (!isbn10Res.ok) return c.json({ error: isbn10Res.error }, 400);

      const resolved = resolveIsbnFields(isbn13Res.value, isbn10Res.value);
      nextIsbn13 = resolved.isbn13;
      nextIsbn10 = resolved.isbn10;
    }

    if (body.workKey !== undefined) {
      const res = parseOptionalString(body.workKey, 'workKey');
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextWorkKey = res.value;
    }

    if (body.language !== undefined) {
      const res = parseOptionalString(body.language, 'language');
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextLanguage = res.value ? res.value.toLowerCase() : null;
    }

    if (body.seriesName !== undefined) {
      const res = parseOptionalString(body.seriesName, 'seriesName');
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextSeriesName = res.value;
    }

    if (body.seriesNumber !== undefined) {
      const res = parseOptionalNumber(body.seriesNumber, 'seriesNumber');
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextSeriesNumber = res.value;
    }

    if (body.coverUrl !== undefined) {
      const res = parseOptionalString(body.coverUrl, 'coverUrl');
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextCoverUrl = res.value;
    }

    if (body.localCoverFilename !== undefined) {
      const res = parseOptionalString(body.localCoverFilename, 'localCoverFilename');
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextLocalCover = res.value;
    }

    if (body.description !== undefined) {
      const res = parseOptionalString(body.description, 'description');
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextDescription = res.value;
    }

    if (body.publishedYear !== undefined) {
      const res = parseOptionalNumber(body.publishedYear, 'publishedYear', { integer: true });
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextPublishedYear = res.value;
    }

    if (body.rating !== undefined) {
      const res = parseOptionalNumber(body.rating, 'rating', {
        integer: true,
        min: 1,
        max: 5,
      });
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextRating = res.value;
    }

    if (body.notes !== undefined) {
      const res = parseOptionalString(body.notes, 'notes');
      if (!res.ok) return c.json({ error: res.error }, 400);
      nextNotes = res.value;
    }

    const updatedAt = new Date().toISOString();
    const normalizedTitle = normalizeText(nextTitle);
    const primaryAuthorKey = nextAuthors.length > 0 ? normalizeAuthorKey(nextAuthors[0]) : '';

    db.prepare(
      `UPDATE books
       SET placement = ?, reading_status = ?, title = ?, normalized_title = ?,
           authors_json = ?, primary_author_key = ?, isbn13 = ?, isbn10 = ?,
           work_key = ?, language = ?, series_name = ?, series_number = ?,
           cover_url = ?, local_cover_filename = ?, description = ?,
           published_year = ?, subjects_json = ?, rating = ?, notes = ?, updated_at = ?
       WHERE id = ? AND profile_id = ?`
    ).run(
      nextPlacement,
      nextStatus,
      nextTitle,
      normalizedTitle,
      JSON.stringify(nextAuthors),
      primaryAuthorKey,
      nextIsbn13,
      nextIsbn10,
      nextWorkKey,
      nextLanguage,
      nextSeriesName,
      nextSeriesNumber,
      nextCoverUrl,
      nextLocalCover,
      nextDescription,
      nextPublishedYear,
      JSON.stringify(nextSubjects),
      nextRating,
      nextNotes,
      updatedAt,
      bookId,
      profileId
    );

    const updated = getBookRow(db, profileId, bookId)!;
    return c.json({ book: mapBookRow(updated) });
  });

  app.delete('/api/profiles/:profileId/books/:bookId', (c) => {
    const profileId = c.req.param('profileId');
    const bookId = c.req.param('bookId');
    if (!getProfileRow(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const result = db
      .prepare('DELETE FROM books WHERE id = ? AND profile_id = ?')
      .run(bookId, profileId);
    if (result.changes === 0) {
      return c.json({ error: 'Book not found' }, 404);
    }

    return c.json({ deleted: true });
  });

  app.post('/api/profiles/:profileId/books/:bookId/got-it', (c) => {
    const profileId = c.req.param('profileId');
    const bookId = c.req.param('bookId');
    if (!getProfileRow(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const existing = getBookRow(db, profileId, bookId);
    if (!existing) {
      return c.json({ error: 'Book not found' }, 404);
    }

    const updatedAt = new Date().toISOString();
    db.prepare(
      `UPDATE books SET placement = 'owned', updated_at = ? WHERE id = ? AND profile_id = ?`
    ).run(updatedAt, bookId, profileId);

    const updated = getBookRow(db, profileId, bookId)!;
    return c.json({ book: mapBookRow(updated) });
  });

  app.get('/api/profiles/:profileId/family-wishlists', (c) => {
    const profileId = c.req.param('profileId');
    const profile = getProfileRow(db, profileId);
    if (!profile) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    if (profile.role !== 'parent') {
      return c.json({ error: 'Only parent profiles can view family wishlists' }, 403);
    }

    const kidRows = db
      .prepare(
        `SELECT id, name, avatar_id, role, theme_id, reading_languages, created_at
         FROM profiles
         WHERE role = 'kid'
         ORDER BY created_at ASC`
      )
      .all() as unknown as ProfileRow[];

    const kidWishRows = db
      .prepare(
        `SELECT ${BOOK_SELECT_COLUMNS.split(',')
          .map((col) => `b.${col.trim()}`)
          .join(', ')}
         FROM books b
         JOIN profiles p ON p.id = b.profile_id
         WHERE p.role = 'kid' AND b.placement = 'wishlist'
         ORDER BY b.created_at DESC`
      )
      .all() as unknown as BookRow[];

    const booksByProfile = new Map<string, Book[]>();
    for (const row of kidWishRows) {
      const list = booksByProfile.get(row.profile_id) ?? [];
      list.push(mapBookRow(row));
      booksByProfile.set(row.profile_id, list);
    }

    const wishlists = kidRows.map((kid) => ({
      profile: mapProfileRow(kid),
      books: booksByProfile.get(kid.id) ?? [],
    }));

    return c.json({ wishlists });
  });
}
