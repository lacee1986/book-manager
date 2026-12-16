import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/database.js';
import { searchBooksForProfile, lookupIsbnForProfile } from '../services/bookSearch.js';
import { searchOpenLibrary, lookupOpenLibraryIsbn } from '../services/providers/openLibrary.js';
import {
  isGoogleBooksRateLimited,
  resetGoogleBooksRateLimit,
  searchGoogleBooks,
} from '../services/providers/googleBooks.js';

function seedProfile(
  db: DatabaseSync,
  id: string,
  name: string,
  role: 'parent' | 'kid' = 'kid'
): void {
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
    workKey?: string | null;
    language?: string | null;
  }
): void {
  db.prepare(
    `INSERT INTO books (
       id, profile_id, placement, reading_status, title, normalized_title,
       authors_json, primary_author_key, isbn13, work_key, language,
       created_at, updated_at
     ) VALUES (?, ?, ?, 'unread', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    opts.id,
    opts.profileId,
    opts.placement,
    opts.title,
    opts.title.toLowerCase(),
    JSON.stringify(opts.authors),
    (opts.authors[0] ?? '').toLowerCase(),
    opts.isbn13 ?? null,
    opts.workKey ?? null,
    opts.language ?? null,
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

describe('International Book Search Aggregation & Caching', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    resetGoogleBooksRateLimit();
    db = openDatabase(':memory:');
    seedProfile(db, 'leo', 'Leo', 'kid');
    seedProfile(db, 'mom', 'Mom', 'parent');
  });

  afterEach(() => {
    resetGoogleBooksRateLimit();
    db.close();
  });

  it('queries Open Library and Google Books in parallel, deduplicates ISBN-13 and Hungarian titles, and preserves workKey', async () => {
    const calledUrls: string[] = [];

    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calledUrls.push(url);
      expect(init?.signal).toBeInstanceOf(AbortSignal);

      if (url.includes('openlibrary.org/search.json')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL12345W',
              title: 'A Pál utcai fiúk',
              author_name: ['Ferenc Molnár'],
              isbn: ['9789631197129', '9631197123'],
              language: ['hun'],
              cover_i: 554433,
              first_publish_year: 1907,
              subject: ['Boys', 'Budapest'],
            },
            {
              key: '/works/OL99999W',
              title: 'Egri csillagok',
              author_name: ['Géza Gárdonyi'],
              isbn: ['9789631188882'],
              language: ['hun'],
              first_publish_year: 1901,
            },
          ],
        });
      }

      if (url.includes('googleapis.com/books/v1/volumes')) {
        expect(url).toContain('key=test-api-key');
        return jsonResponse({
          items: [
            {
              volumeInfo: {
                title: 'A Pál utcai fiúk',
                authors: ['Molnár Ferenc'],
                industryIdentifiers: [
                  { type: 'ISBN_13', identifier: '9789631197129' },
                ],
                description: 'Classic Hungarian youth novel set in Budapest.',
                categories: ['Juvenile Fiction'],
                imageLinks: {
                  thumbnail: 'http://books.google.com/books/content?id=abc&printsec=frontcover',
                },
                language: 'hu',
                publishedDate: '2015-05-01',
              },
            },
            {
              volumeInfo: {
                title: 'a pal utcai fiuk',
                authors: ['Ferenc Molnar'],
                description: 'Second listing without ISBN that should fold into the same work.',
                language: 'hu',
                publishedDate: '1907',
              },
            },
            {
              volumeInfo: {
                title: 'The Hobbit',
                authors: ['J. R. R. Tolkien'],
                industryIdentifiers: [
                  { type: 'ISBN_13', identifier: '9780547928227' },
                ],
                language: 'en',
                publishedDate: '1937',
              },
            },
          ],
        });
      }

      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const result = await searchBooksForProfile(db, 'leo', 'A Pál utcai fiúk', {
      apiKey: 'test-api-key',
      fetchFn: mockFetch,
    });

    expect(result.warnings).toEqual([]);
    expect(calledUrls.some((u) => u.includes('openlibrary.org/search.json'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('googleapis.com/books/v1/volumes'))).toBe(true);

    // 2 OL docs + 3 GB items, where all 3 "A Pál utcai fiúk" variants merge into 1
    expect(result.results).toHaveLength(3);

    const palUtcai = result.results.find((b) => b.workKey === '/works/OL12345W');
    expect(palUtcai).toBeDefined();
    expect(palUtcai).toMatchObject({
      source: 'merged',
      title: 'A Pál utcai fiúk',
      workKey: '/works/OL12345W',
      isbn13: '9789631197129',
      language: 'hu',
      description: 'Classic Hungarian youth novel set in Budapest.',
    });
    expect(result.results.some((b) => b.title === 'Egri csillagok')).toBe(true);
    expect(result.results.some((b) => b.title === 'The Hobbit')).toBe(true);
  });

  it('hits api_cache within 6h TTL without calling fetchFn again, while computing fresh duplicate badges', async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org/search.json')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL555W',
              title: 'Kincskereső kisködmön',
              author_name: ['Ferenc Móra'],
              isbn: ['9789631191233'],
              language: ['hun'],
              first_publish_year: 1918,
            },
          ],
        });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return jsonResponse({ items: [] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const first = await searchBooksForProfile(db, 'leo', 'Kincskereső kisködmön', {
      fetchFn: mockFetch,
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(first.results[0].duplicate.status).toBe('none');

    // Add book to Leo's shelf after caching
    seedBook(db, {
      id: 'b1',
      profileId: 'leo',
      placement: 'owned',
      title: 'Kincskereső kisködmön',
      authors: ['Ferenc Móra'],
      isbn13: '9789631191233',
      workKey: '/works/OL555W',
      language: 'hu',
    });

    mockFetch.mockClear();

    const second = await searchBooksForProfile(db, 'leo', 'Kincskereső kisködmön', {
      fetchFn: mockFetch,
    });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(second.warnings).toEqual([]);
    expect(second.results).toHaveLength(1);
    expect(second.results[0].duplicate).toMatchObject({
      status: 'owned',
      badge: 'Already on your shelf!',
      existingBookId: 'b1',
    });

    // Expired cache entry triggers fresh provider calls
    db.prepare('UPDATE api_cache SET expires_at = ?').run(Date.now() - 1000);
    await searchBooksForProfile(db, 'leo', 'Kincskereső kisködmön', {
      fetchFn: mockFetch,
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('returns 200 with Google Books results and non-fatal warning when Open Library returns 500 or times out, and skips caching partial failures', async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org')) {
        return new Response('Upstream Error', { status: 500 });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return jsonResponse({
          items: [
            {
              volumeInfo: {
                title: 'Percy Jackson and the Lightning Thief',
                authors: ['Rick Riordan'],
                industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780786838653' }],
                language: 'en',
                publishedDate: '2005',
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const config = loadConfig({ DATA_DIR: '/tmp/fb-search-test' });
    const app = createApp({ db, config, fetchFn: mockFetch });

    const res = await app.request('/api/search?q=Percy+Jackson&profileId=leo');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.results).toHaveLength(1);
    expect(body.results[0].title).toBe('Percy Jackson and the Lightning Thief');
    expect(body.warnings.length).toBeGreaterThanOrEqual(1);
    expect(body.warnings[0]).toMatch(/open library/i);

    // Partial failures must not poison api_cache
    const cacheCount = db
      .prepare('SELECT COUNT(*) AS count FROM api_cache')
      .get() as { count: number };
    expect(cacheCount.count).toBe(0);
  });

  it('attaches Duplicate Guard annotations for owned, translation_owned, wishlist, and family_owned', async () => {
    seedBook(db, {
      id: 'b-owned',
      profileId: 'leo',
      placement: 'owned',
      title: 'Dune',
      authors: ['Frank Herbert'],
      isbn13: '9780441172719',
      workKey: '/works/OL893415W',
      language: 'en',
    });
    seedBook(db, {
      id: 'b-trans',
      profileId: 'leo',
      placement: 'owned',
      title: 'Harry Potter and the Philosopher\'s Stone',
      authors: ['J. K. Rowling'],
      isbn13: '9780747532743',
      workKey: '/works/OL82563W',
      language: 'en',
    });
    seedBook(db, {
      id: 'b-wish',
      profileId: 'leo',
      placement: 'wishlist',
      title: 'The Little Prince',
      authors: ['Antoine de Saint-Exupéry'],
      isbn13: '9780156012195',
      workKey: '/works/OL1301982W',
      language: 'en',
    });
    seedBook(db, {
      id: 'b-family',
      profileId: 'mom',
      placement: 'owned',
      title: 'Project Hail Mary',
      authors: ['Andy Weir'],
      isbn13: '9780593135204',
      workKey: '/works/OL24383645W',
      language: 'en',
    });

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org/search.json')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL893415W',
              title: 'Dune',
              author_name: ['Frank Herbert'],
              isbn: ['9780441172719'],
              language: ['eng'],
            },
            {
              key: '/works/OL82563W',
              title: 'Harry Potter és a bölcsek köve',
              author_name: ['J. K. Rowling'],
              isbn: ['9789639307223'],
              language: ['hun'],
            },
            {
              key: '/works/OL1301982W',
              title: 'The Little Prince',
              author_name: ['Antoine de Saint-Exupéry'],
              isbn: ['9780156012195'],
              language: ['eng'],
            },
            {
              key: '/works/OL24383645W',
              title: 'Project Hail Mary',
              author_name: ['Andy Weir'],
              isbn: ['9780593135204'],
              language: ['eng'],
            },
          ],
        });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return jsonResponse({ items: [] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const res = await searchBooksForProfile(db, 'leo', 'favorites', { fetchFn: mockFetch });
    const byTitle = new Map(res.results.map((r) => [r.title, r.duplicate]));

    expect(byTitle.get('Dune')).toMatchObject({
      status: 'owned',
      badge: 'Already on your shelf!',
    });
    expect(byTitle.get('Harry Potter és a bölcsek köve')).toMatchObject({
      status: 'translation_owned',
      badge: 'You own this in English',
    });
    expect(byTitle.get('The Little Prince')).toMatchObject({
      status: 'wishlist',
      badge: 'On your wishlist',
    });
    expect(byTitle.get('Project Hail Mary')).toMatchObject({
      status: 'family_owned',
      badge: 'Owned by Mom',
    });
  });

  it('supports ISBN lookup route and validates query, profileId, and ISBN parameters', async () => {
    seedBook(db, {
      id: 'b-isbn',
      profileId: 'leo',
      placement: 'wishlist',
      title: 'Matilda',
      authors: ['Roald Dahl'],
      isbn13: '9780140328721',
      workKey: '/works/OL45804W',
      language: 'en',
    });

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL45804W',
              title: 'Matilda',
              author_name: ['Roald Dahl'],
              isbn: ['9780140328721'],
              language: ['eng'],
              first_publish_year: 1988,
            },
          ],
        });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return jsonResponse({
          items: [
            {
              volumeInfo: {
                title: 'Matilda',
                authors: ['Roald Dahl'],
                industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780140328721' }],
                description: 'A brilliant young girl with extraordinary powers.',
                language: 'en',
                publishedDate: '1988',
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const config = loadConfig({ DATA_DIR: '/tmp/fb-isbn-test' });
    const app = createApp({ db, config, fetchFn: mockFetch });

    // Validation cases
    expect((await app.request('/api/search?q=%20%20&profileId=leo')).status).toBe(400);
    expect((await app.request('/api/search?q=matilda&profileId=unknown')).status).toBe(404);
    expect((await app.request('/api/isbn/12345?profileId=leo')).status).toBe(400);
    expect((await app.request('/api/isbn/9780140328721?profileId=unknown')).status).toBe(404);

    // Valid ISBN-10 converts to ISBN-13, merges providers, and annotates wishlist duplicate
    const isbnRes = await app.request('/api/isbn/0140328726?profileId=leo');
    expect(isbnRes.status).toBe(200);
    const body = await isbnRes.json();
    expect(body.warnings).toEqual([]);
    expect(body.results).toHaveLength(1);
    expect(body.results[0]).toMatchObject({
      title: 'Matilda',
      isbn13: '9780140328721',
      workKey: '/works/OL45804W',
      description: 'A brilliant young girl with extraordinary powers.',
      duplicate: {
        status: 'wishlist',
        badge: 'On your wishlist',
      },
    });
  });

  it('enforces per-provider timeout via AbortSignal.timeout', async () => {
    const slowFetch = vi.fn((_input: string | URL | Request, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(signal.reason ?? new Error('Aborted'));
          return;
        }
        signal?.addEventListener('abort', () => {
          reject(signal.reason ?? new Error('Timed out'));
        });
      });
    }) as unknown as typeof fetch;

    await expect(
      searchOpenLibrary('timeout test', { fetchFn: slowFetch, timeoutMs: 25 })
    ).rejects.toThrow();
    await expect(
      lookupOpenLibraryIsbn('9780140328721', { fetchFn: slowFetch, timeoutMs: 25 })
    ).rejects.toThrow();
    await expect(
      searchGoogleBooks('timeout test', undefined, { fetchFn: slowFetch, timeoutMs: 25 })
    ).rejects.toThrow();
    await expect(
      lookupIsbnForProfile(db, 'leo', '9780140328721', { fetchFn: slowFetch, timeoutMs: 25 })
    ).resolves.toMatchObject({
      results: [],
    });
  });

  it('preserves queried ISBN, edition title, and Google Books language when Open Library returns multi-edition work arrays, yielding translation_owned', async () => {
    seedBook(db, {
      id: 'b-hp-en',
      profileId: 'leo',
      placement: 'owned',
      title: "Harry Potter and the Philosopher's Stone",
      authors: ['J. K. Rowling'],
      isbn13: '9780439708180',
      workKey: '/works/OL1W',
      language: 'en',
    });

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org/search.json')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL1W',
              title: "Harry Potter and the Philosopher's Stone",
              author_name: ['J. K. Rowling'],
              isbn: ['9780439708180', '9789631197860'],
              language: ['eng', 'hun'],
              first_publish_year: 1997,
            },
          ],
        });
      }
      if (url.includes('openlibrary.org/isbn/')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return jsonResponse({
          items: [
            {
              volumeInfo: {
                title: 'A bolcsek kove',
                authors: ['J. K. Rowling'],
                industryIdentifiers: [{ type: 'ISBN_13', identifier: '9789631197860' }],
                language: 'hu',
                publishedDate: '1999',
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const olOnly = await lookupOpenLibraryIsbn('9789631197860', { fetchFn: mockFetch });
    expect(olOnly).toMatchObject({
      isbn13: '9789631197860',
      language: null,
      workKey: '/works/OL1W',
    });

    const res = await lookupIsbnForProfile(db, 'leo', '9789631197860', { fetchFn: mockFetch });
    expect(res.warnings).toEqual([]);
    expect(res.results).toHaveLength(1);
    expect(res.results[0]).toMatchObject({
      title: 'A bolcsek kove',
      isbn13: '9789631197860',
      workKey: '/works/OL1W',
      language: 'hu',
      duplicate: {
        status: 'translation_owned',
        badge: 'You own this in English',
      },
    });
  });

  it('redacts Google Books API key from provider warning messages', async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org')) {
        return jsonResponse({ docs: [] });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        throw new Error(`Request failed for ${url}`);
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const res = await searchBooksForProfile(db, 'leo', 'Dune', {
      apiKey: 'AIzaSecretDemoKey123',
      fetchFn: mockFetch,
    });

    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).not.toContain('AIzaSecretDemoKey123');
    expect(res.warnings[0]).toContain('key=[REDACTED]');
  });

  it('suppresses Google Books HTTP 429 warning when Open Library succeeds, activates cooldown, and skips api_cache', async () => {
    let googleCallCount = 0;

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org/search.json')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL777W',
              title: 'Dog Man',
              author_name: ['Dav Pilkey'],
              isbn: ['9780545581608'],
              language: ['eng'],
              cover_i: 812345,
            },
          ],
        });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        googleCallCount += 1;
        return new Response('Too Many Requests', {
          status: 429,
          headers: { 'Retry-After': '120' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const first = await searchBooksForProfile(db, 'leo', 'Dog Man', { fetchFn: mockFetch });
    expect(first.warnings).toEqual([]);
    expect(first.results).toHaveLength(1);
    expect(first.results[0].coverUrl).toBe(
      'https://covers.openlibrary.org/b/id/812345-M.jpg?default=false'
    );
    expect(googleCallCount).toBe(1);
    expect(isGoogleBooksRateLimited()).toBe(true);

    // Partial failure should not write to 6h api_cache
    const cacheCount = db.prepare('SELECT COUNT(*) AS count FROM api_cache').get() as {
      count: number;
    };
    expect(cacheCount.count).toBe(0);

    // Subsequent search while cooled down skips calling Google Books HTTP endpoint altogether
    const second = await searchBooksForProfile(db, 'leo', 'Cat Kid', { fetchFn: mockFetch });
    expect(second.warnings).toEqual([]);
    expect(googleCallCount).toBe(1);
  });

  it('expands single-word compound query "Dogman" to "Dog Man" series and preserves distinct subtitles/workKeys', async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org/search.json')) {
        const parsed = new URL(url);
        const q = parsed.searchParams.get('q');
        if (q === 'Dogman') {
          return jsonResponse({
            docs: [
              {
                key: '/works/OL17610986W',
                title: 'Dog Man',
                author_name: ['Dav Pilkey'],
                language: ['eng'],
                cover_i: 7894142,
              },
            ],
          });
        }
        if (q === 'Dog Man') {
          return jsonResponse({
            docs: [
              {
                key: '/works/OL17610986W',
                title: 'Dog Man',
                author_name: ['Dav Pilkey'],
                language: ['eng'],
                cover_i: 7894142,
              },
              {
                key: '/works/OL20573281W',
                title: 'Dog Man',
                subtitle: 'Fetch-22',
                author_name: ['Dav Pilkey'],
                language: ['eng'],
                cover_i: 10080180,
              },
              {
                key: '/works/OL17922359W',
                title: 'Dog Man',
                subtitle: 'Lord of the Fleas',
                author_name: ['Dav Pilkey'],
                language: ['eng'],
                cover_i: 8754143,
              },
            ],
          });
        }
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return jsonResponse({ items: [] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const res = await searchBooksForProfile(db, 'leo', 'Dogman', { fetchFn: mockFetch });
    expect(res.warnings).toEqual([]);
    expect(res.results.map((r) => r.title)).toEqual([
      'Dog Man',
      'Dog Man: Fetch-22',
      'Dog Man: Lord of the Fleas',
    ]);
    expect(res.results[1].seriesName).toBe('Dog Man');
    expect(res.results[2].seriesName).toBe('Dog Man');
  });
});
