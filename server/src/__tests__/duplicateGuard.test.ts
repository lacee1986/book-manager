import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import type { BookCandidate } from '@family-bookshelf/shared';
import { openDatabase } from '../db/database.js';
import { annotateDuplicates } from '../services/duplicateGuard.js';

function makeCandidate(overrides: Partial<BookCandidate> = {}): BookCandidate {
  return {
    source: 'open_library',
    title: 'Sample Book',
    authors: ['Sample Author'],
    isbn13: null,
    isbn10: null,
    workKey: null,
    language: 'en',
    seriesName: null,
    seriesNumber: null,
    coverUrl: null,
    description: null,
    publishedYear: 2020,
    subjects: [],
    ...overrides,
  };
}

function seedProfile(db: DatabaseSync, id: string, name: string, role: 'parent' | 'kid' = 'kid') {
  db.prepare(
    `INSERT INTO profiles (id, name, avatar_id, role, theme_id, reading_languages, created_at)
     VALUES (?, ?, 'owl', ?, 'space', '["en","hu"]', ?)`
  ).run(id, name, role, '2026-01-01T00:00:00.000Z');
}

function seedBook(
  db: DatabaseSync,
  opts: {
    id: string;
    profileId: string;
    placement: 'owned' | 'wishlist';
    title: string;
    authors: string[];
    isbn13?: string | null;
    isbn10?: string | null;
    workKey?: string | null;
    language?: string | null;
  }
) {
  db.prepare(
    `INSERT INTO books (
       id, profile_id, placement, reading_status, title, normalized_title,
       authors_json, primary_author_key, isbn13, isbn10, work_key, language,
       created_at, updated_at
     ) VALUES (?, ?, ?, 'unread', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    opts.id,
    opts.profileId,
    opts.placement,
    opts.title,
    opts.title.toLowerCase(),
    JSON.stringify(opts.authors),
    (opts.authors[0] ?? '').toLowerCase(),
    opts.isbn13 ?? null,
    opts.isbn10 ?? null,
    opts.workKey ?? null,
    opts.language ?? null,
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T00:00:00.000Z'
  );
}

describe('duplicateGuard - annotateDuplicates', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = openDatabase(':memory:');
    seedProfile(db, 'mom', 'Mom', 'parent');
    seedProfile(db, 'leo', 'Leo', 'kid');
  });

  afterEach(() => {
    db.close();
  });

  it('matches Hungarian diacritic-insensitive title and author fallback', () => {
    seedBook(db, {
      id: 'b-pal',
      profileId: 'mom',
      placement: 'owned',
      title: 'A Pál utcai fiúk',
      authors: ['Molnár Ferenc'],
      language: 'hu',
    });

    const [result] = annotateDuplicates(db, 'mom', [
      makeCandidate({
        title: 'a pal utcai fiuk',
        authors: ['Molnar Ferenc'],
        language: 'hu',
      }),
    ]);

    expect(result.duplicate).toMatchObject({
      status: 'owned',
      badge: 'Already on your shelf!',
      existingBookId: 'b-pal',
    });
  });

  it('matches ISBN-10 and ISBN-13 variants across editions', () => {
    seedBook(db, {
      id: 'b-hp-en',
      profileId: 'mom',
      placement: 'owned',
      title: "Harry Potter and the Sorcerer's Stone",
      authors: ['J. K. Rowling'],
      isbn13: '9780439708180',
      language: 'en',
    });

    const [result] = annotateDuplicates(db, 'mom', [
      makeCandidate({
        title: 'Different Subtitle',
        authors: ['Rowling'],
        isbn10: '0-439-70818-4',
        language: 'en',
      }),
    ]);

    expect(result.duplicate.status).toBe('owned');
    expect(result.duplicate.badge).toBe('Already on your shelf!');
  });

  it('detects translation_owned via shared workKey in both directions', () => {
    seedBook(db, {
      id: 'b-work-en',
      profileId: 'mom',
      placement: 'owned',
      title: 'The Paul Street Boys',
      authors: ['Ferenc Molnar'],
      workKey: '/works/OL12345W',
      language: 'en',
    });
    seedBook(db, {
      id: 'b-work-hu',
      profileId: 'leo',
      placement: 'owned',
      title: 'Kis herceg',
      authors: ['Antoine de Saint-Exupéry'],
      workKey: '/works/OL99999W',
      language: 'hu',
    });

    const [huCandidate] = annotateDuplicates(db, 'mom', [
      makeCandidate({
        title: 'A Pál utcai fiúk',
        authors: ['Molnár Ferenc'],
        workKey: '/works/OL12345W',
        language: 'hu',
      }),
    ]);
    expect(huCandidate.duplicate).toMatchObject({
      status: 'translation_owned',
      badge: 'You own this in English',
      existingBookId: 'b-work-en',
    });

    const [enCandidate] = annotateDuplicates(db, 'leo', [
      makeCandidate({
        title: 'The Little Prince',
        authors: ['Antoine de Saint-Exupery'],
        workKey: '/works/OL99999W',
        language: 'en',
      }),
    ]);
    expect(enCandidate.duplicate).toMatchObject({
      status: 'translation_owned',
      badge: 'You own this in Hungarian',
      existingBookId: 'b-work-hu',
    });
  });

  it('treats same workKey and same language (en vs eng) as owned rather than translation_owned', () => {
    seedBook(db, {
      id: 'b-hobbit',
      profileId: 'mom',
      placement: 'owned',
      title: 'The Hobbit',
      authors: ['J. R. R. Tolkien'],
      workKey: '/works/OL27482W',
      language: 'en',
    });

    const [result] = annotateDuplicates(db, 'mom', [
      makeCandidate({
        title: 'The Hobbit, or There and Back Again',
        authors: ['J.R.R. Tolkien'],
        workKey: '/works/OL27482W',
        language: 'eng',
      }),
    ]);

    expect(result.duplicate.status).toBe('owned');
    expect(result.duplicate.badge).toBe('Already on your shelf!');
  });

  it('enforces strict precedence: owned > translation_owned > wishlist > family_owned > none', () => {
    // Shared work across mom (owned en + wishlist hu) and leo (owned hu)
    seedBook(db, {
      id: 'mom-owned-en',
      profileId: 'mom',
      placement: 'owned',
      title: 'Story English',
      authors: ['Author A'],
      isbn13: '9780140328721',
      workKey: '/works/OL100W',
      language: 'en',
    });
    seedBook(db, {
      id: 'mom-wish-hu',
      profileId: 'mom',
      placement: 'wishlist',
      title: 'Story Hungarian',
      authors: ['Author A'],
      isbn13: '9789631197860',
      workKey: '/works/OL100W',
      language: 'hu',
    });
    seedBook(db, {
      id: 'leo-owned-hu',
      profileId: 'leo',
      placement: 'owned',
      title: 'Story Hungarian',
      authors: ['Author A'],
      isbn13: '9789631197860',
      workKey: '/works/OL100W',
      language: 'hu',
    });

    // Separate book: on mom's wishlist AND leo owns it -> wishlist wins over family_owned
    seedBook(db, {
      id: 'mom-wish-only',
      profileId: 'mom',
      placement: 'wishlist',
      title: 'Dragon Quest',
      authors: ['Writer B'],
      language: 'en',
    });
    seedBook(db, {
      id: 'leo-owned-dragon',
      profileId: 'leo',
      placement: 'owned',
      title: 'Dragon Quest',
      authors: ['Writer B'],
      language: 'en',
    });

    // Separate book: only Leo owns it -> family_owned
    seedBook(db, {
      id: 'leo-only',
      profileId: 'leo',
      placement: 'owned',
      title: 'Space Rovers',
      authors: ['Writer C'],
      language: 'en',
    });

    // Separate book: Leo only wishlisted it -> must NOT show as family_owned
    seedBook(db, {
      id: 'leo-wish-only',
      profileId: 'leo',
      placement: 'wishlist',
      title: 'Secret Wish',
      authors: ['Writer D'],
      language: 'en',
    });

    const results = annotateDuplicates(db, 'mom', [
      makeCandidate({
        title: 'Story English',
        authors: ['Author A'],
        isbn13: '9780140328721',
        workKey: '/works/OL100W',
        language: 'en',
      }),
      makeCandidate({
        title: 'Story Hungarian',
        authors: ['Author A'],
        isbn13: '9789631197860',
        workKey: '/works/OL100W',
        language: 'hu',
      }),
      makeCandidate({
        title: 'Dragon Quest',
        authors: ['Writer B'],
        language: 'en',
      }),
      makeCandidate({
        title: 'Space Rovers',
        authors: ['Writer C'],
        language: 'en',
      }),
      makeCandidate({
        title: 'Secret Wish',
        authors: ['Writer D'],
        language: 'en',
      }),
    ]);

    expect(results[0].duplicate).toMatchObject({
      status: 'owned',
      badge: 'Already on your shelf!',
    });
    expect(results[1].duplicate).toMatchObject({
      status: 'translation_owned',
      badge: 'You own this in English',
    });
    expect(results[2].duplicate).toMatchObject({
      status: 'wishlist',
      badge: 'On your wishlist',
    });
    expect(results[3].duplicate).toMatchObject({
      status: 'family_owned',
      badge: 'Owned by Leo',
      ownerName: 'Leo',
    });
    expect(results[4].duplicate).toEqual({
      status: 'none',
      badge: null,
    });
  });

  it('matches Hungarian Family Given vs Given Family author name inversions without ISBN or workKey', () => {
    seedBook(db, {
      id: 'b-molnar-order',
      profileId: 'mom',
      placement: 'owned',
      title: 'A Pál utcai fiúk',
      authors: ['Molnár Ferenc'],
      language: 'hu',
    });

    const [result] = annotateDuplicates(db, 'mom', [
      makeCandidate({
        title: 'A Pál utcai fiúk',
        authors: ['Ferenc Molnár'],
        language: 'hu',
      }),
    ]);

    expect(result.duplicate).toMatchObject({
      status: 'owned',
      badge: 'Already on your shelf!',
      existingBookId: 'b-molnar-order',
    });
  });
});
