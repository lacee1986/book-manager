import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/database.js';
import { createApp } from '../app.js';

describe('Bookshelf, Wishlist & Parent Peek API', () => {
  let db: DatabaseSync;
  let app: ReturnType<typeof createApp>;
  let parentId: string;
  let kidId: string;

  beforeEach(async () => {
    db = openDatabase(':memory:');
    const config = loadConfig({ DATA_DIR: '/tmp/fb-test' });
    app = createApp({ db, config });

    const parentRes = await app.request('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Mom',
        avatarId: 'reader',
        role: 'parent',
        themeId: 'cozy',
        readingLanguages: ['en', 'hu'],
      }),
    });
    parentId = (await parentRes.json()).profile.id;

    const kidRes = await app.request('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Leo',
        avatarId: 'astronaut',
        role: 'kid',
        themeId: 'space',
        readingLanguages: ['en', 'hu'],
      }),
    });
    kidId = (await kidRes.json()).profile.id;
  });

  afterEach(() => {
    db.close();
  });

  it('adds an owned book, blocks exact duplicate with 409 unless allowDuplicate=true, and allows translation edition', async () => {
    const createRes = await app.request(`/api/profiles/${parentId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'The Paul Street Boys',
        authors: ['Ferenc Molnar'],
        isbn13: '9780140328721',
        workKey: '/works/OL12345W',
        language: 'en',
        placement: 'owned',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.book).toMatchObject({
      profileId: parentId,
      placement: 'owned',
      readingStatus: 'unread',
      title: 'The Paul Street Boys',
      authors: ['Ferenc Molnar'],
      isbn13: '9780140328721',
      workKey: '/works/OL12345W',
      language: 'en',
    });

    // Exact duplicate blocked with 409
    const dupRes = await app.request(`/api/profiles/${parentId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'The Paul Street Boys',
        authors: ['Ferenc Molnar'],
        isbn13: '9780140328721',
        workKey: '/works/OL12345W',
        language: 'en',
        placement: 'owned',
      }),
    });
    expect(dupRes.status).toBe(409);
    const dupBody = await dupRes.json();
    expect(dupBody.duplicate).toMatchObject({
      status: 'owned',
      badge: 'Already on your shelf!',
    });

    // Explicit allowDuplicate: true succeeds
    const allowRes = await app.request(`/api/profiles/${parentId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'The Paul Street Boys',
        authors: ['Ferenc Molnar'],
        isbn13: '9780140328721',
        workKey: '/works/OL12345W',
        language: 'en',
        placement: 'owned',
        allowDuplicate: true,
      }),
    });
    expect(allowRes.status).toBe(201);

    // Second-language translation edition is allowed even though translation_owned triggers
    const translationRes = await app.request(`/api/profiles/${parentId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'A Pál utcai fiúk',
        authors: ['Molnár Ferenc'],
        isbn13: '9789631197860',
        workKey: '/works/OL12345W',
        language: 'hu',
        placement: 'owned',
      }),
    });
    expect(translationRes.status).toBe(201);
    const translationBody = await translationRes.json();
    expect(translationBody.book.title).toBe('A Pál utcai fiúk');
    expect(translationBody.book.language).toBe('hu');
  });

  it('supports Hungarian diacritic-insensitive local search and shelf filters', async () => {
    await app.request(`/api/profiles/${parentId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'A Pál utcai fiúk',
        authors: ['Molnár Ferenc'],
        language: 'hu',
        placement: 'owned',
        readingStatus: 'finished',
        seriesName: 'Klasszikusok',
        seriesNumber: 1,
        coverUrl: 'https://example.com/remote.jpg',
        localCoverFilename: 'abc123.png',
      }),
    });

    await app.request(`/api/profiles/${parentId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Dune',
        authors: ['Frank Herbert'],
        language: 'en',
        placement: 'owned',
        readingStatus: 'reading',
      }),
    });

    const searchRes = await app.request(
      `/api/profiles/${parentId}/books?placement=owned&q=pal%20utcai`
    );
    expect(searchRes.status).toBe(200);
    const searchBody = await searchRes.json();
    expect(searchBody.books).toHaveLength(1);
    expect(searchBody.books[0].title).toBe('A Pál utcai fiúk');
    expect(searchBody.books[0].coverUrl).toBe('/api/covers/abc123.png');
    expect(searchBody.books[0].localCoverFilename).toBe('abc123.png');

    const statusRes = await app.request(
      `/api/profiles/${parentId}/books?placement=owned&status=reading`
    );
    expect(statusRes.status).toBe(200);
    const statusBody = await statusRes.json();
    expect(statusBody.books).toHaveLength(1);
    expect(statusBody.books[0].title).toBe('Dune');

    const seriesRes = await app.request(
      `/api/profiles/${parentId}/books?placement=owned&series=klasszikusok`
    );
    expect(seriesRes.status).toBe(200);
    expect((await seriesRes.json()).books).toHaveLength(1);
  });

  it('updates, moves wishlist item with got-it, and deletes books', async () => {
    const wishRes = await app.request(`/api/profiles/${kidId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Percy Jackson',
        authors: ['Rick Riordan'],
        placement: 'wishlist',
      }),
    });
    expect(wishRes.status).toBe(201);
    const bookId = (await wishRes.json()).book.id;

    const patchRes = await app.request(`/api/profiles/${kidId}/books/${bookId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        readingStatus: 'reading',
        rating: 5,
        notes: 'Great start!',
        seriesName: 'Camp Half-Blood',
        seriesNumber: 1,
      }),
    });
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).book).toMatchObject({
      readingStatus: 'reading',
      rating: 5,
      notes: 'Great start!',
      seriesName: 'Camp Half-Blood',
      seriesNumber: 1,
    });

    const gotItRes = await app.request(`/api/profiles/${kidId}/books/${bookId}/got-it`, {
      method: 'POST',
    });
    expect(gotItRes.status).toBe(200);
    const gotItBody = await gotItRes.json();
    expect(gotItBody.book.placement).toBe('owned');

    const wishlistAfter = await app.request(`/api/profiles/${kidId}/books?placement=wishlist`);
    expect((await wishlistAfter.json()).books).toHaveLength(0);

    const ownedAfter = await app.request(`/api/profiles/${kidId}/books?placement=owned`);
    expect((await ownedAfter.json()).books).toHaveLength(1);

    const delRes = await app.request(`/api/profiles/${kidId}/books/${bookId}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true });

    const delMissing = await app.request(`/api/profiles/${kidId}/books/${bookId}`, {
      method: 'DELETE',
    });
    expect(delMissing.status).toBe(404);
  });

  it('returns kid wishlists for parent profile and 403 for kid profile', async () => {
    await app.request(`/api/profiles/${kidId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Kid Wish Book',
        authors: ['Kid Author'],
        placement: 'wishlist',
      }),
    });
    await app.request(`/api/profiles/${kidId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Kid Owned Book',
        authors: ['Kid Author'],
        placement: 'owned',
      }),
    });
    await app.request(`/api/profiles/${parentId}/books`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Parent Wish Book',
        authors: ['Parent Author'],
        placement: 'wishlist',
      }),
    });

    const parentPeek = await app.request(`/api/profiles/${parentId}/family-wishlists`);
    expect(parentPeek.status).toBe(200);
    const peekBody = await parentPeek.json();
    expect(peekBody.wishlists).toHaveLength(1);
    expect(peekBody.wishlists[0].profile.id).toBe(kidId);
    expect(peekBody.wishlists[0].books).toHaveLength(1);
    expect(peekBody.wishlists[0].books[0].title).toBe('Kid Wish Book');

    const kidPeek = await app.request(`/api/profiles/${kidId}/family-wishlists`);
    expect(kidPeek.status).toBe(403);
  });
});
