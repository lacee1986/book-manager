import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/database.js';
import { createApp } from '../app.js';

describe('Health, Profiles & Household PIN API', () => {
  let db: DatabaseSync;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = openDatabase(':memory:');
    const config = loadConfig({ DATA_DIR: '/tmp/fb-test' });
    app = createApp({ db, config });
  });

  afterEach(() => {
    db.close();
  });

  it('returns 200 ok on GET /api/health and exposes safe optional bookstore config on GET /api/config', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });

    const defaultCfgRes = await app.request('/api/config');
    expect(defaultCfgRes.status).toBe(200);
    expect(await defaultCfgRes.json()).toEqual({ bookstore: null });

    const easonsApp = createApp({
      db,
      config: loadConfig({
        DATA_DIR: '/tmp/fb-test',
        BOOKSTORE_NAME: 'Easons',
        BOOKSTORE_SEARCH_URL: 'https://www.easons.com/search?q={query}',
      }),
    });
    const easonsCfgRes = await easonsApp.request('/api/config');
    expect(easonsCfgRes.status).toBe(200);
    expect(await easonsCfgRes.json()).toEqual({
      bookstore: {
        name: 'Easons',
        searchUrl: 'https://www.easons.com/search?q={query}',
      },
    });

    const unsafeApp = createApp({
      db,
      config: loadConfig({
        DATA_DIR: '/tmp/fb-test',
        BOOKSTORE_NAME: 'Bad',
        BOOKSTORE_SEARCH_URL: 'javascript:alert(1)',
      }),
    });
    const unsafeCfgRes = await unsafeApp.request('/api/config');
    expect(unsafeCfgRes.status).toBe(200);
    expect(await unsafeCfgRes.json()).toEqual({ bookstore: null });
  });

  it('allows first-run onboarding profile creation with default and custom readingLanguages', async () => {
    const res1 = await app.request('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Mom',
        avatarId: 'reader',
        role: 'parent',
        themeId: 'cozy',
      }),
    });
    expect(res1.status).toBe(201);
    const body1 = await res1.json();
    expect(body1.profile).toMatchObject({
      name: 'Mom',
      avatarId: 'reader',
      role: 'parent',
      themeId: 'cozy',
      readingLanguages: ['en'],
    });
    expect(typeof body1.profile.id).toBe('string');

    const res2 = await app.request('/api/profiles', {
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
    expect(res2.status).toBe(201);
    const body2 = await res2.json();
    expect(body2.profile.readingLanguages).toEqual(['en', 'hu']);

    const listRes = await app.request('/api/profiles');
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.profiles).toHaveLength(2);
  });

  it('validates and sets household PIN and gates admin actions when PIN is set', async () => {
    // Initially no PIN
    const status0 = await app.request('/api/pin/status');
    expect(status0.status).toBe(200);
    expect(await status0.json()).toEqual({ hasPin: false });

    // Create initial profile while 0 profiles exist
    const seedRes = await app.request('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Dad',
        avatarId: 'owl',
        role: 'parent',
        themeId: 'forest',
      }),
    });
    expect(seedRes.status).toBe(201);
    const { profile: dad } = await seedRes.json();

    // Invalid non-4-digit PIN returns 400
    const badPinRes = await app.request('/api/pin', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '12ab' }),
    });
    expect(badPinRes.status).toBe(400);

    // Set valid 4-digit PIN
    const setPinRes = await app.request('/api/pin', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234' }),
    });
    expect(setPinRes.status).toBe(200);

    const status1 = await app.request('/api/pin/status');
    expect(status1.status).toBe(200);
    expect(await status1.json()).toEqual({ hasPin: true });

    // POST /api/pin/verify checks PIN
    const verifyBad = await app.request('/api/pin/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '9999' }),
    });
    expect(verifyBad.status).toBe(401);

    const verifyOk = await app.request('/api/pin/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '1234' }),
    });
    expect(verifyOk.status).toBe(200);
    expect(await verifyOk.json()).toEqual({ valid: true });

    // GET /api/profiles remains open (200) for instant switching
    const getProfiles = await app.request('/api/profiles');
    expect(getProfiles.status).toBe(200);

    // Admin actions fail with 401 without X-Parent-Pin
    const unauthPost = await app.request('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Maya',
        avatarId: 'fox',
        role: 'kid',
        themeId: 'comic',
      }),
    });
    expect(unauthPost.status).toBe(401);

    const unauthPatch = await app.request(`/api/profiles/${dad.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Dad Updated' }),
    });
    expect(unauthPatch.status).toBe(401);

    const unauthDelete = await app.request(`/api/profiles/${dad.id}`, {
      method: 'DELETE',
    });
    expect(unauthDelete.status).toBe(401);

    const unauthPinChange = await app.request('/api/pin', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '5678' }),
    });
    expect(unauthPinChange.status).toBe(401);

    // Same admin actions succeed with X-Parent-Pin: 1234
    const authPost = await app.request('/api/profiles', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Parent-Pin': '1234',
      },
      body: JSON.stringify({
        name: 'Maya',
        avatarId: 'fox',
        role: 'kid',
        themeId: 'comic',
        readingLanguages: ['en', 'hu'],
      }),
    });
    expect(authPost.status).toBe(201);
    const { profile: maya } = await authPost.json();

    const authPatch = await app.request(`/api/profiles/${maya.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Parent-Pin': '1234',
      },
      body: JSON.stringify({ themeId: 'space', readingLanguages: ['hu'] }),
    });
    expect(authPatch.status).toBe(200);
    const patched = await authPatch.json();
    expect(patched.profile.themeId).toBe('space');
    expect(patched.profile.readingLanguages).toEqual(['hu']);

    const authDelete = await app.request(`/api/profiles/${maya.id}`, {
      method: 'DELETE',
      headers: { 'X-Parent-Pin': '1234' },
    });
    expect(authDelete.status).toBe(200);

    const authClearPin = await app.request('/api/pin', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Parent-Pin': '1234',
      },
      body: JSON.stringify({ pin: null }),
    });
    expect(authClearPin.status).toBe(200);
    expect(await authClearPin.json()).toEqual({ hasPin: false });
  });

  it('allows switching profile theme via PATCH /api/profiles/:id/theme without PIN even when PIN is set', async () => {
    const createRes = await app.request('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bence',
        avatarId: 'dino',
        role: 'parent',
        themeId: 'space',
      }),
    });
    expect(createRes.status).toBe(201);
    const { profile: parent } = await createRes.json();

    const kidRes = await app.request('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Zorka',
        avatarId: 'fox',
        role: 'kid',
        themeId: 'forest',
      }),
    });
    expect(kidRes.status).toBe(201);
    const { profile: kid } = await kidRes.json();

    // Set household PIN so admin routes require X-Parent-Pin
    const pinRes = await app.request('/api/pin', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '4321' }),
    });
    expect(pinRes.status).toBe(200);

    // Kid can switch theme without X-Parent-Pin
    const themeRes = await app.request(`/api/profiles/${kid.id}/theme`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ themeId: 'comic' }),
    });
    expect(themeRes.status).toBe(200);
    const updated = await themeRes.json();
    expect(updated.profile).toMatchObject({
      id: kid.id,
      name: 'Zorka',
      themeId: 'comic',
    });

    // Persists in database
    const listRes = await app.request('/api/profiles');
    const listBody = await listRes.json();
    const persistedKid = listBody.profiles.find((p: { id: string }) => p.id === kid.id);
    expect(persistedKid.themeId).toBe('comic');
    expect(parent.themeId).toBe('space');

    // Supports new themes as well as classic themes without X-Parent-Pin
    const oceanThemeRes = await app.request(`/api/profiles/${kid.id}/theme`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ themeId: 'ocean' }),
    });
    expect(oceanThemeRes.status).toBe(200);
    expect((await oceanThemeRes.json()).profile.themeId).toBe('ocean');

    // Invalid theme returns 400
    const badThemeRes = await app.request(`/api/profiles/${kid.id}/theme`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ themeId: 'neon' }),
    });
    expect(badThemeRes.status).toBe(400);

    // Unknown profile returns 404
    const missingRes = await app.request('/api/profiles/does-not-exist/theme', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ themeId: 'cozy' }),
    });
    expect(missingRes.status).toBe(404);
  });
});
