import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/database.js';
import { startReleaseScheduler } from '../scheduler.js';
import { getWatchedAuthors, runReleaseCheck } from '../services/releaseChecker.js';

function seedProfile(
  db: DatabaseSync,
  id: string,
  name: string,
  readingLanguages: string[] = ['en', 'hu'],
  role: 'parent' | 'kid' = 'kid'
): void {
  db.prepare(
    `INSERT INTO profiles (id, name, avatar_id, role, theme_id, reading_languages, created_at)
     VALUES (?, ?, 'astronaut', ?, 'space', ?, ?)`
  ).run(id, name, role, JSON.stringify(readingLanguages), '2026-01-01T00:00:00.000Z');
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

describe('Author New-Release Checker & Notifications', () => {
  let db: DatabaseSync;
  const fixedNow = new Date('2026-12-15T10:00:00.000Z');

  beforeEach(() => {
    db = openDatabase(':memory:');
    seedProfile(db, 'leo', 'Leo', ['en', 'hu'], 'kid');
  });

  afterEach(() => {
    db.close();
  });

  it('derives watched authors from owned books, honors mute/follow overrides, and clears overrides on reset', async () => {
    seedBook(db, {
      id: 'b-owned-1',
      profileId: 'leo',
      placement: 'owned',
      title: 'The Lightning Thief',
      authors: ['Rick Riordan'],
      isbn13: '9780786838653',
      workKey: '/works/OL100W',
      language: 'en',
    });
    seedBook(db, {
      id: 'b-owned-2',
      profileId: 'leo',
      placement: 'owned',
      title: 'Dune',
      authors: ['Frank Herbert'],
      isbn13: '9780441172719',
      workKey: '/works/OL200W',
      language: 'en',
    });
    seedBook(db, {
      id: 'b-wish-only',
      profileId: 'leo',
      placement: 'wishlist',
      title: 'The Hobbit',
      authors: ['J. R. R. Tolkien'],
      isbn13: '9780547928227',
      workKey: '/works/OL300W',
      language: 'en',
    });

    // Initially auto-derived from owned books only (not wishlist)
    const initial = getWatchedAuthors(db, 'leo');
    expect(initial.map((w) => w.authorName)).toEqual(['Frank Herbert', 'Rick Riordan']);
    expect(initial.every((w) => w.mode === 'follow' && w.isAuto === true)).toBe(true);

    const config = loadConfig({ DATA_DIR: '/tmp/fb-release-test' });
    const app = createApp({ db, config });

    // Mute Frank Herbert
    const muteRes = await app.request('/api/profiles/leo/watched-authors', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorName: 'Frank Herbert', mode: 'mute' }),
    });
    expect(muteRes.status).toBe(200);

    // Explicitly follow an unowned author (Suzanne Collins)
    const followRes = await app.request('/api/profiles/leo/watched-authors', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorName: 'Suzanne Collins', mode: 'follow' }),
    });
    expect(followRes.status).toBe(200);

    const listRes = await app.request('/api/profiles/leo/watched-authors');
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.watchedAuthors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ authorName: 'Frank Herbert', mode: 'mute' }),
        expect.objectContaining({ authorName: 'Rick Riordan', mode: 'follow', isAuto: true }),
        expect.objectContaining({ authorName: 'Suzanne Collins', mode: 'follow', isAuto: false }),
      ])
    );

    const queriedAuthors: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const decoded = decodeURIComponent(url);
      queriedAuthors.push(decoded);
      if (url.includes('openlibrary.org')) {
        if (decoded.includes('Suzanne Collins')) {
          return jsonResponse({
            docs: [
              {
                key: '/works/OL900W',
                title: 'Sunrise on the Reaping',
                author_name: ['Suzanne Collins'],
                isbn: ['9781546171461'],
                language: ['eng'],
                first_publish_year: 2026,
              },
            ],
          });
        }
        return jsonResponse({ docs: [] });
      }
      return jsonResponse({ items: [] });
    }) as unknown as typeof fetch;

    const checkResult = await runReleaseCheck(db, {
      profileId: 'leo',
      fetchFn: mockFetch,
      now: fixedNow,
    });
    expect(checkResult.createdCount).toBe(1);
    expect(queriedAuthors.some((u) => u.includes('Frank Herbert'))).toBe(false);
    expect(queriedAuthors.some((u) => u.includes('Rick Riordan'))).toBe(true);
    expect(queriedAuthors.some((u) => u.includes('Suzanne Collins'))).toBe(true);

    // Reset Frank Herbert (restores auto follow) and reset Suzanne Collins (removes manual follow)
    const resetHerbert = await app.request('/api/profiles/leo/watched-authors', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorName: 'Frank Herbert', mode: 'reset' }),
    });
    expect(resetHerbert.status).toBe(200);

    const resetCollins = await app.request('/api/profiles/leo/watched-authors', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorName: 'Suzanne Collins', mode: 'reset' }),
    });
    expect(resetCollins.status).toBe(200);

    const afterReset = getWatchedAuthors(db, 'leo');
    expect(afterReset.map((w) => w.authorName)).toEqual(['Frank Herbert', 'Rick Riordan']);
    expect(afterReset.every((w) => w.mode === 'follow' && w.isAuto === true)).toBe(true);
  });

  it('filters releases by readingLanguages (en, hu, null) and window (now - 12 months .. future), excluding de/ja and old books', async () => {
    seedBook(db, {
      id: 'b-molnar',
      profileId: 'leo',
      placement: 'owned',
      title: 'Existing Book',
      authors: ['Ferenc Molnár'],
      isbn13: '9789631197129',
      workKey: '/works/OL111W',
      language: 'hu',
    });

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL201W',
              title: 'Recent English Edition',
              author_name: ['Ferenc Molnár'],
              isbn: ['9780140000001'],
              language: ['eng'],
              first_publish_year: 2026,
            },
            {
              key: '/works/OL202W',
              title: 'Új magyar kiadás',
              author_name: ['Ferenc Molnár'],
              isbn: ['9789630000002'],
              language: ['hun'],
              first_publish_year: 2026,
            },
            {
              key: '/works/OL203W',
              title: 'German Translation',
              author_name: ['Ferenc Molnár'],
              isbn: ['9783161484100'],
              language: ['ger'],
              first_publish_year: 2026,
            },
            {
              key: '/works/OL204W',
              title: 'Old Classic Edition',
              author_name: ['Ferenc Molnár'],
              isbn: ['9780140000004'],
              language: ['eng'],
              first_publish_year: 2020,
            },
          ],
        });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return jsonResponse({
          items: [
            {
              volumeInfo: {
                title: 'Upcoming Untagged Release',
                authors: ['Ferenc Molnár'],
                industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780140000005' }],
                publishedDate: '2027-03-01',
              },
            },
            {
              volumeInfo: {
                title: 'Japanese Edition',
                authors: ['Ferenc Molnár'],
                industryIdentifiers: [{ type: 'ISBN_13', identifier: '9784000000006' }],
                language: 'ja',
                publishedDate: '2026-08-15',
              },
            },
            {
              volumeInfo: {
                title: 'Just Over 12 Months Ago',
                authors: ['Ferenc Molnár'],
                industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780140000007' }],
                language: 'en',
                publishedDate: '2025-11-30',
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const result = await runReleaseCheck(db, {
      profileId: 'leo',
      fetchFn: mockFetch,
      now: fixedNow,
    });

    expect(result.warnings).toEqual([]);
    expect(result.createdCount).toBe(3);

    const notifs = db
      .prepare('SELECT title, language, published_date FROM notifications WHERE profile_id = ? ORDER BY title ASC')
      .all('leo') as Array<{ title: string; language: string | null; published_date: string | null }>;

    expect(notifs.map((n) => n.title)).toEqual([
      'Recent English Edition',
      'Upcoming Untagged Release',
      'Új magyar kiadás',
    ]);
  });

  it('skips owned, wishlisted, and dismissed works, is idempotent, and degrades gracefully when one provider fails', async () => {
    seedBook(db, {
      id: 'b-owned',
      profileId: 'leo',
      placement: 'owned',
      title: 'Owned Book',
      authors: ['Rick Riordan'],
      isbn13: '9780140000011',
      workKey: '/works/OL301W',
      language: 'en',
    });
    seedBook(db, {
      id: 'b-wish',
      profileId: 'leo',
      placement: 'wishlist',
      title: 'Wishlisted Book',
      authors: ['Rick Riordan'],
      isbn13: '9780140000012',
      workKey: '/works/OL302W',
      language: 'en',
    });

    let openLibraryDown = false;
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org')) {
        if (openLibraryDown) {
          return new Response('Upstream error', { status: 500 });
        }
        return jsonResponse({
          docs: [
            {
              key: '/works/OL301W',
              title: 'Owned Book',
              author_name: ['Rick Riordan'],
              isbn: ['9780140000011'],
              language: ['eng'],
              first_publish_year: 2026,
            },
            {
              key: '/works/OL302W',
              title: 'Wishlisted Book',
              author_name: ['Rick Riordan'],
              isbn: ['9780140000012'],
              language: ['eng'],
              first_publish_year: 2026,
            },
            {
              key: '/works/OL303W',
              title: 'Brand New Adventure',
              author_name: ['Rick Riordan'],
              isbn: ['9780140000013'],
              language: ['eng'],
              first_publish_year: 2026,
            },
          ],
        });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        return jsonResponse({
          items: [
            {
              volumeInfo: {
                title: 'Google Books Exclusive Release',
                authors: ['Rick Riordan'],
                industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780140000014' }],
                language: 'en',
                publishedDate: '2026-09-01',
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    // First run creates Brand New Adventure + Google Books Exclusive Release
    const run1 = await runReleaseCheck(db, { profileId: 'leo', fetchFn: mockFetch, now: fixedNow });
    expect(run1.createdCount).toBe(2);
    expect(run1.warnings).toEqual([]);

    // Repeated run is idempotent
    const run2 = await runReleaseCheck(db, { profileId: 'leo', fetchFn: mockFetch, now: fixedNow });
    expect(run2.createdCount).toBe(0);

    // Dismiss one notification via HTTP route and mark all remaining read
    const config = loadConfig({ DATA_DIR: '/tmp/fb-notif-test' });
    const app = createApp({ db, config, fetchFn: mockFetch });

    const listRes = await app.request('/api/profiles/leo/notifications');
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.notifications).toHaveLength(2);

    const target = listBody.notifications.find(
      (n: { title: string }) => n.title === 'Brand New Adventure'
    );
    const dismissRes = await app.request(`/api/profiles/leo/notifications/${target.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isDismissed: true }),
    });
    expect(dismissRes.status).toBe(200);
    expect((await dismissRes.json()).notification.isDismissed).toBe(true);

    const markAllRes = await app.request('/api/profiles/leo/notifications/mark-all-read', {
      method: 'POST',
    });
    expect(markAllRes.status).toBe(200);

    const afterDismissList = await (await app.request('/api/profiles/leo/notifications')).json();
    expect(afterDismissList.notifications).toHaveLength(1);
    expect(afterDismissList.notifications[0].isRead).toBe(true);

    // Expire cache and simulate Open Library outage: should not throw, should not recreate dismissed item
    db.prepare('DELETE FROM api_cache').run();
    openLibraryDown = true;
    const run3 = await runReleaseCheck(db, { profileId: 'leo', fetchFn: mockFetch, now: fixedNow });
    expect(run3.createdCount).toBe(0);
    expect(run3.warnings.length).toBeGreaterThanOrEqual(1);
  });

  it('deduplicates author lookups across profiles sequentially, reuses api_cache, and starts/stops scheduler', async () => {
    seedProfile(db, 'mom', 'Mom', ['en'], 'parent');
    seedBook(db, {
      id: 'leo-1',
      profileId: 'leo',
      placement: 'owned',
      title: 'Percy 1',
      authors: ['Rick Riordan'],
      isbn13: '9780786838653',
      language: 'en',
    });
    seedBook(db, {
      id: 'mom-1',
      profileId: 'mom',
      placement: 'owned',
      title: 'Percy 1',
      authors: ['Rick Riordan'],
      isbn13: '9780786838653',
      language: 'en',
    });

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL777W',
              title: 'New English Release',
              author_name: ['Rick Riordan'],
              isbn: ['9780140000777'],
              language: ['eng'],
              first_publish_year: 2026,
            },
            {
              key: '/works/OL778W',
              title: 'Új magyar kiadás',
              author_name: ['Rick Riordan'],
              isbn: ['9789630000778'],
              language: ['hun'],
              first_publish_year: 2026,
            },
          ],
        });
      }
      return jsonResponse({ items: [] });
    }) as unknown as typeof fetch;

    const firstRun = await runReleaseCheck(db, { fetchFn: mockFetch, now: fixedNow });
    // Unique author queried once across OL + GB (2 calls total, not 4)
    expect(mockFetch).toHaveBeenCalledTimes(2);
    // Leo gets en + hu (2), Mom gets en only (1) => 3 notifications total
    expect(firstRun.createdCount).toBe(3);

    // Second run hits api_cache without calling fetchFn
    mockFetch.mockClear();
    const secondRun = await runReleaseCheck(db, { fetchFn: mockFetch, now: fixedNow });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(secondRun.createdCount).toBe(0);

    const config = loadConfig({ DATA_DIR: '/tmp/fb-sched-test', RELEASE_CHECK_CRON: '0 4 * * *' });
    const scheduler = startReleaseScheduler(db, config);
    expect(() => scheduler.stop()).not.toThrow();
  });

  it('ignores reprint publish_date when first_publish_year is backlist (e.g. 2005 with 2026 reprint)', async () => {
    seedBook(db, {
      id: 'b-backlist-seed',
      profileId: 'leo',
      placement: 'owned',
      title: 'Percy 1',
      authors: ['Rick Riordan'],
      isbn13: '9780786838653',
      language: 'en',
    });

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org')) {
        return jsonResponse({
          docs: [
            {
              key: '/works/OL2005W',
              title: 'Backlist Book With 2026 Reprint',
              author_name: ['Rick Riordan'],
              isbn: ['9780140002005'],
              language: ['eng'],
              first_publish_year: 2005,
              publish_date: ['2026-01-01'],
            },
            {
              key: '/works/OL2026W',
              title: 'Genuine 2026 Release',
              author_name: ['Rick Riordan'],
              isbn: ['9780140002026'],
              language: ['eng'],
              first_publish_year: 2026,
              publish_date: ['2024-01-01', '2026-06-15'],
            },
          ],
        });
      }
      return jsonResponse({ items: [] });
    }) as unknown as typeof fetch;

    const result = await runReleaseCheck(db, {
      profileId: 'leo',
      fetchFn: mockFetch,
      now: fixedNow,
    });
    expect(result.createdCount).toBe(1);

    const notifs = db
      .prepare('SELECT title, published_date FROM notifications WHERE profile_id = ?')
      .all('leo') as Array<{ title: string; published_date: string | null }>;
    expect(notifs).toEqual([
      { title: 'Genuine 2026 Release', published_date: '2026-06-15' },
    ]);
  });

  it('coalesces Hungarian Family Given vs Given Family author orders in watched authors and mute overrides', async () => {
    seedBook(db, {
      id: 'b-hu-order-1',
      profileId: 'leo',
      placement: 'owned',
      title: 'A Pál utcai fiúk',
      authors: ['Molnár Ferenc'],
      language: 'hu',
    });
    seedBook(db, {
      id: 'b-hu-order-2',
      profileId: 'leo',
      placement: 'owned',
      title: 'Az éhes város',
      authors: ['Ferenc Molnár'],
      language: 'hu',
    });

    const watched = getWatchedAuthors(db, 'leo');
    expect(watched).toHaveLength(1);
    expect(watched[0]).toMatchObject({
      mode: 'follow',
      isAuto: true,
    });

    const config = loadConfig({ DATA_DIR: '/tmp/fb-hu-author-test' });
    const app = createApp({ db, config });
    const muteRes = await app.request('/api/profiles/leo/watched-authors', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorName: 'Ferenc Molnár', mode: 'mute' }),
    });
    expect(muteRes.status).toBe(200);
    const muteBody = await muteRes.json();
    expect(muteBody.watchedAuthors).toHaveLength(1);
    expect(muteBody.watchedAuthors[0]).toMatchObject({
      mode: 'mute',
      isAuto: true,
    });

    const mockFetch = vi.fn() as unknown as typeof fetch;
    const releaseRes = await runReleaseCheck(db, {
      profileId: 'leo',
      fetchFn: mockFetch,
      now: fixedNow,
    });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(releaseRes.createdCount).toBe(0);
  });

  it('redacts Google Books API key from release check warnings', async () => {
    seedBook(db, {
      id: 'b-warn-key',
      profileId: 'leo',
      placement: 'owned',
      title: 'Percy 1',
      authors: ['Rick Riordan'],
      language: 'en',
    });

    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('openlibrary.org')) {
        return jsonResponse({ docs: [] });
      }
      if (url.includes('googleapis.com/books/v1/volumes')) {
        throw new Error(`HTTP error for ${url}`);
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as unknown as typeof fetch;

    const result = await runReleaseCheck(db, {
      profileId: 'leo',
      apiKey: 'AIzaReleaseSecret999',
      fetchFn: mockFetch,
      now: fixedNow,
    });

    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).not.toContain('AIzaReleaseSecret999');
    expect(result.warnings[0]).toContain('key=[REDACTED]');
  });
});
