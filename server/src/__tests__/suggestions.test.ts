import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/database.js';
import { hashPin, setStoredPinHash } from '../services/pin.js';
import { fetchSubjectBooks } from '../services/providers/openLibrary.js';
import { getSuggestionsForProfile } from '../services/suggestions.js';

function seedProfile(
  db: DatabaseSync,
  id: string,
  name: string,
  readingLanguages: string[] = ['en', 'hu'],
  role: 'parent' | 'kid' = 'kid'
): void {
  db.prepare(
    `INSERT INTO profiles (id, name, avatar_id, role, theme_id, reading_languages, created_at)
     VALUES (?, ?, 'owl', ?, 'forest', ?, ?)`
  ).run(id, name, role, JSON.stringify(readingLanguages), '2026-01-01T00:00:00.000Z');
}

function seedBook(
  db: DatabaseSync,
  opts: {
    id: string;
    profileId: string;
    placement: 'owned' | 'wishlist';
    readingStatus?: 'unread' | 'reading' | 'finished';
    title: string;
    authors: string[];
    isbn13?: string | null;
    workKey?: string | null;
    language?: string | null;
    seriesName?: string | null;
    seriesNumber?: number | null;
    subjects?: string[];
    rating?: number | null;
  }
): void {
  db.prepare(
    `INSERT INTO books (
       id, profile_id, placement, reading_status, title, normalized_title,
       authors_json, primary_author_key, isbn13, work_key, language,
       series_name, series_number, subjects_json, rating,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    opts.id,
    opts.profileId,
    opts.placement,
    opts.readingStatus ?? 'finished',
    opts.title,
    opts.title.toLowerCase(),
    JSON.stringify(opts.authors),
    (opts.authors[0] ?? '').toLowerCase(),
    opts.isbn13 ?? null,
    opts.workKey ?? null,
    opts.language ?? null,
    opts.seriesName ?? null,
    opts.seriesNumber ?? null,
    JSON.stringify(opts.subjects ?? []),
    opts.rating ?? null,
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T00:00:00.000Z'
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Built-in Suggestions, Discover Routes & PIN-Gated Release Check', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = openDatabase(':memory:');
    seedProfile(db, 'leo', 'Leo', ['en', 'hu'], 'kid');
  });

  afterEach(() => {
    db.close();
  });

  it('suggests missing gap volume #2 and next volume #4 when profile owns #1 and #3 of a series', async () => {
    seedBook(db, {
      id: 's1',
      profileId: 'leo',
      placement: 'owned',
      title: 'Percy Jackson and the Lightning Thief',
      authors: ['Rick Riordan'],
      isbn13: '9780786838653',
      workKey: '/works/OL1W',
      language: 'en',
      seriesName: 'Percy Jackson',
      seriesNumber: 1,
      subjects: ['Greek mythology'],
      rating: 5,
    });
    seedBook(db, {
      id: 's3',
      profileId: 'leo',
      placement: 'owned',
      title: 'The Titan\'s Curse',
      authors: ['Rick Riordan'],
      isbn13: '9781423101451',
      workKey: '/works/OL3W',
      language: 'en',
      seriesName: 'Percy Jackson',
      seriesNumber: 3,
      subjects: ['Greek mythology'],
      rating: 5,
    });

    const emptyFetch = vi.fn(async () => jsonResponse({ docs: [], items: [], works: [] })) as unknown as typeof fetch;

    const suggestions = await getSuggestionsForProfile(db, 'leo', { fetchFn: emptyFetch });
    const numbers = suggestions.nextInSeries
      .filter((item) => item.seriesName === 'Percy Jackson')
      .map((item) => item.seriesNumber);

    expect(numbers).toEqual([2, 4]);
    expect(suggestions.nextInSeries[0].reason.length).toBeGreaterThan(0);
    expect(suggestions.nextInSeries[0].suggestionKey.length).toBeGreaterThan(0);
  });

  it('filters moreByAuthors & becauseYouRead by readingLanguages, attaches reasons, and permanently excludes dismissed keys', async () => {
    seedBook(db, {
      id: 'b1',
      profileId: 'leo',
      placement: 'owned',
      readingStatus: 'finished',
      title: 'A Pál utcai fiúk',
      authors: ['Ferenc Molnár'],
      isbn13: '9789631197129',
      workKey: '/works/OL10W',
      language: 'hu',
      subjects: ['Budapest', 'Friendship'],
      rating: 5,
    });
    seedBook(db, {
      id: 'b-wish',
      profileId: 'leo',
      placement: 'wishlist',
      title: 'Already Wishlisted By Author',
      authors: ['Ferenc Molnár'],
      isbn13: '9789631197999',
      workKey: '/works/OL11W',
      language: 'hu',
    });

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org/search.json') && url.includes('author=')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL10W',
              title: 'A Pál utcai fiúk',
              author_name: ['Ferenc Molnár'],
              isbn: ['9789631197129'],
              cover_i: 11111,
              language: ['hun'],
              first_publish_year: 1907,
            },
            {
              key: '/works/OL11W',
              title: 'Already Wishlisted By Author',
              author_name: ['Ferenc Molnár'],
              isbn: ['9789631197999'],
              cover_i: 11112,
              language: ['hun'],
              first_publish_year: 1910,
            },
            {
              key: '/works/OL12W',
              title: 'A kékszakállú',
              author_name: ['Ferenc Molnár'],
              isbn: ['9789631197222'],
              cover_i: 11113,
              language: ['hun'],
              first_publish_year: 1920,
            },
            {
              key: '/works/OL14W',
              title: 'Coverless Author Book',
              author_name: ['Ferenc Molnár'],
              isbn: ['9789631197229'],
              language: ['hun'],
              first_publish_year: 1922,
            },
            {
              key: '/works/OL13W',
              title: 'Liliom (German Edition)',
              author_name: ['Ferenc Molnár'],
              isbn: ['9783150000013'],
              cover_i: 11114,
              language: ['ger'],
              first_publish_year: 1921,
            },
          ],
        });
      }
      if (url.includes('openlibrary.org/search.json') && url.includes('subject')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL50W',
              title: 'Budapesti Kaland',
              author_name: ['Géza Gárdonyi'],
              cover_i: 778899,
              first_publish_year: 2015,
              language: ['hun'],
              subject: ['Juvenile adventure', 'Budapest'],
            },
            {
              key: '/works/OL51W',
              title: 'La vida según Joselito',
              author_name: ['Spanish Author'],
              cover_i: 778800,
              first_publish_year: 2016,
              language: ['spa'],
              subject: ['Juvenile'],
            },
            {
              key: '/works/OL52W',
              title: 'Coverless Budapest Book',
              author_name: ['No Cover Author'],
              first_publish_year: 2018,
              language: ['hun'],
              subject: ['Juvenile'],
            },
          ],
        });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        if (url.includes('inauthor')) {
          return jsonResponse({
            items: [
              {
                volumeInfo: {
                  title: 'The Guardsman',
                  authors: ['Ferenc Molnár'],
                  industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780140000099' }],
                  imageLinks: { thumbnail: 'https://books.google.com/guardsman.jpg' },
                  language: 'en',
                  publishedDate: '1924',
                },
              },
              {
                volumeInfo: {
                  title: 'Japanese Molnár Anthology',
                  authors: ['Ferenc Molnár'],
                  industryIdentifiers: [{ type: 'ISBN_13', identifier: '9784000000099' }],
                  imageLinks: { thumbnail: 'https://books.google.com/jp.jpg' },
                  language: 'ja',
                  publishedDate: '2020',
                },
              },
            ],
          });
        }
        return jsonResponse({ items: [] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const config = loadConfig({ DATA_DIR: '/tmp/fb-suggestions-test' });
    const app = createApp({ db, config, fetchFn: mockFetch });

    const discoverRes1 = await app.request('/api/profiles/leo/discover');
    expect(discoverRes1.status).toBe(200);
    const discover1 = await discoverRes1.json();

    expect(Array.isArray(discover1.newReleases)).toBe(true);
    expect(Array.isArray(discover1.nextInSeries)).toBe(true);
    expect(discover1.moreByAuthors.map((item: { title: string }) => item.title)).toEqual(
      expect.arrayContaining(['A kékszakállú', 'The Guardsman'])
    );
    expect(discover1.moreByAuthors.some((item: { title: string }) => item.title.includes('Coverless'))).toBe(false);
    expect(discover1.moreByAuthors.some((item: { title: string }) => item.title.includes('German'))).toBe(false);
    expect(discover1.moreByAuthors.some((item: { title: string }) => item.title.includes('Japanese'))).toBe(false);
    expect(discover1.moreByAuthors.some((item: { title: string }) => item.title === 'A Pál utcai fiúk')).toBe(false);
    expect(
      discover1.moreByAuthors.some((item: { title: string }) => item.title === 'Already Wishlisted By Author')
    ).toBe(false);
    expect(discover1.moreByAuthors[0].reason).toMatch(/Ferenc Molnár/i);

    expect(discover1.becauseYouRead.map((item: { title: string }) => item.title)).toEqual(['Budapesti Kaland']);
    expect(
      discover1.becauseYouRead.some((item: { title: string }) => item.title === 'La vida según Joselito')
    ).toBe(false);
    expect(
      discover1.becauseYouRead.some((item: { title: string }) => item.title === 'Coverless Budapest Book')
    ).toBe(false);
    expect(discover1.becauseYouRead[0].reason).toMatch(/A Pál utcai fiúk/i);

    // Dismiss one suggestion permanently
    const dismissedItem = discover1.moreByAuthors[0];
    const dismissRes = await app.request('/api/profiles/leo/suggestions/dismiss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ suggestionKey: dismissedItem.suggestionKey }),
    });
    expect(dismissRes.status).toBe(200);

    const discover2 = await (await app.request('/api/profiles/leo/discover')).json();
    expect(
      discover2.moreByAuthors.some(
        (item: { suggestionKey: string }) => item.suggestionKey === dismissedItem.suggestionKey
      )
    ).toBe(false);
  });

  it('gates POST /api/admin/check-releases behind X-Parent-Pin when PIN is configured', async () => {
    setStoredPinHash(db, hashPin('2468'));
    const config = loadConfig({ DATA_DIR: '/tmp/fb-admin-check-test' });
    const app = createApp({
      db,
      config,
      runReleaseCheck: async () => 3,
    });

    const unauth = await app.request('/api/admin/check-releases', { method: 'POST' });
    expect(unauth.status).toBe(401);

    const wrongPin = await app.request('/api/admin/check-releases', {
      method: 'POST',
      headers: { 'X-Parent-Pin': '9999' },
    });
    expect(wrongPin.status).toBe(401);

    const validPin = await app.request('/api/admin/check-releases', {
      method: 'POST',
      headers: { 'X-Parent-Pin': '2468' },
    });
    expect(validPin.status).toBe(200);
    expect(await validPin.json()).toMatchObject({ createdCount: 3 });
  });

  it('normalizes Hungarian subject diacritics into ASCII Open Library subject slugs', async () => {
    const calledUrls: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(url);
      return jsonResponse({
        works: [
          {
            key: '/works/OL77777W',
            title: 'A kőszívű ember fiai',
            authors: [{ name: 'Jókai Mór' }],
            cover_id: 555666,
            language: ['hun'],
            first_publish_year: 1869,
          },
        ],
      });
    }) as unknown as typeof fetch;

    const works = await fetchSubjectBooks('Történelem', { fetchFn: mockFetch });
    expect(calledUrls.some((url) => url.includes('/subjects/tortenelem.json'))).toBe(true);
    expect(calledUrls.some((url) => url.includes('t_rt_nelem'))).toBe(false);
    expect(works.map((item) => item.title)).toContain('A kőszívű ember fiai');
  });

  it('ignores noisy Dog Man subjects (Dogs/Fiction), filters out Call of the Wild, Spanish books, and coverless books', async () => {
    seedProfile(db, 'en-kid', 'Sam', ['en'], 'kid');
    seedBook(db, {
      id: 'dogman-1',
      profileId: 'en-kid',
      placement: 'owned',
      readingStatus: 'finished',
      title: 'Dog Man',
      authors: ['Dav Pilkey'],
      isbn13: '9780545581608',
      language: 'en',
      subjects: ['Dogs', 'Fiction', 'Juvenile Fiction', 'Comics & Graphic Novels'],
      rating: 5,
    });

    const requestedUrls: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);

      if (url.includes('openlibrary.org/search.json') && url.includes('subject')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL_CALL_WILD',
              title: 'The Call of the Wild',
              author_name: ['Jack London'],
              cover_i: 9001,
              language: ['eng'],
              first_publish_year: 1903,
              subject: ['Dogs', 'Adventure', 'Fiction'],
            },
            {
              key: '/works/OL_SPANISH',
              title: 'La vida según Joselito',
              author_name: ['Spanish Author'],
              cover_i: 9002,
              language: ['spa'],
              first_publish_year: 2015,
              subject: ['Comics & Graphic Novels', 'Juvenile'],
            },
            {
              key: '/works/OL_NO_COVER',
              title: 'Mystery Graphic Novel Without Cover',
              author_name: ['Someone'],
              language: ['eng'],
              first_publish_year: 2022,
              subject: ['Comics & Graphic Novels', 'Juvenile'],
            },
            {
              key: '/works/OL_KID_COMIC',
              title: 'InvestiGators',
              author_name: ['John Patrick Green'],
              cover_i: 9003,
              language: ['eng'],
              first_publish_year: 2020,
              subject: ['Comics & Graphic Novels', 'Juvenile', 'Humor'],
            },
          ],
        });
      }

      if (url.includes('googleapis.com/books/v1/volumes') && url.includes('subject')) {
        return jsonResponse({
          items: [
            {
              volumeInfo: {
                title: 'Bad Guys Episode 1',
                authors: ['Aaron Blabey'],
                industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780545912402' }],
                imageLinks: { thumbnail: 'https://books.google.com/bad-guys.jpg' },
                categories: ['Juvenile Fiction', 'Humor'],
                language: 'en',
                publishedDate: '2016',
              },
            },
            {
              volumeInfo: {
                title: 'La vida según Joselito',
                authors: ['Other'],
                imageLinks: { thumbnail: 'https://books.google.com/joselito.jpg' },
                categories: ['Juvenile Fiction'],
                language: 'es',
                publishedDate: '2018',
              },
            },
          ],
        });
      }

      return jsonResponse({ docs: [], items: [] });
    }) as unknown as typeof fetch;

    const suggestions = await getSuggestionsForProfile(db, 'en-kid', { fetchFn: mockFetch });
    const titles = suggestions.becauseYouRead.map((item) => item.title);

    expect(titles).toEqual(expect.arrayContaining(['InvestiGators', 'Bad Guys Episode 1']));
    expect(titles).not.toContain('The Call of the Wild');
    expect(titles).not.toContain('La vida según Joselito');
    expect(titles).not.toContain('Mystery Graphic Novel Without Cover');
    expect(requestedUrls.some((u) => /subject(?:%3A|:)%22Dogs%22/i.test(u))).toBe(false);
    expect(requestedUrls.some((u) => /subject(?:%3A|:)%22Fiction%22/i.test(u))).toBe(false);
  });
});
