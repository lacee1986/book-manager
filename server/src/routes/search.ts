import type { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { normalizeIsbn } from '@family-bookshelf/shared';
import type { AppConfig } from '../config.js';
import { lookupIsbnForProfile, searchBooksForProfile } from '../services/bookSearch.js';

function profileExists(db: DatabaseSync, profileId: string): boolean {
  const row = db.prepare('SELECT id FROM profiles WHERE id = ?').get(profileId) as
    | { id: string }
    | undefined;
  return Boolean(row);
}

/**
 * Registers international book search and ISBN lookup endpoints.
 */
export function registerSearchRoutes(
  app: Hono,
  db: DatabaseSync,
  config: AppConfig,
  fetchFn?: typeof fetch
): void {
  app.get('/api/search', async (c) => {
    const q = c.req.query('q')?.trim() ?? '';
    if (!q) {
      return c.json({ error: 'Query parameter q is required' }, 400);
    }

    const profileId = c.req.query('profileId')?.trim() ?? '';
    if (!profileId) {
      return c.json({ error: 'Query parameter profileId is required' }, 400);
    }
    if (!profileExists(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const result = await searchBooksForProfile(db, profileId, q, {
      apiKey: config.googleBooksApiKey,
      fetchFn,
    });
    return c.json(result);
  });

  app.get('/api/isbn/:code', async (c) => {
    const code = c.req.param('code')?.trim() ?? '';
    const profileId = c.req.query('profileId')?.trim() ?? '';
    if (!profileId) {
      return c.json({ error: 'Query parameter profileId is required' }, 400);
    }
    if (!profileExists(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    if (!normalizeIsbn(code)) {
      return c.json({ error: 'Invalid ISBN' }, 400);
    }

    const result = await lookupIsbnForProfile(db, profileId, code, {
      apiKey: config.googleBooksApiKey,
      fetchFn,
    });
    return c.json(result);
  });
}
