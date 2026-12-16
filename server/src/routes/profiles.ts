import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Context, Hono } from 'hono';
import {
  THEME_IDS,
  type Profile,
  type ProfileRole,
  type ThemeId,
} from '@family-bookshelf/shared';
import {
  getStoredPinHash,
  hashPin,
  isValidPinFormat,
  requireParentPin,
  setStoredPinHash,
  verifyPin,
} from '../services/pin.js';

interface ProfileRow {
  id: string;
  name: string;
  avatar_id: string;
  role: ProfileRole;
  theme_id: ThemeId;
  reading_languages: string;
  created_at: string;
}

const VALID_ROLES = new Set<ProfileRole>(['parent', 'kid']);
const VALID_THEMES = new Set<ThemeId>(THEME_IDS);

function mapProfileRow(row: ProfileRow): Profile {
  let readingLanguages: string[] = ['en'];
  try {
    const parsed = JSON.parse(row.reading_languages);
    if (Array.isArray(parsed) && parsed.length > 0) {
      readingLanguages = parsed.filter((item): item is string => typeof item === 'string');
    }
  } catch {
    readingLanguages = ['en'];
  }

  return {
    id: row.id,
    name: row.name,
    avatarId: row.avatar_id,
    role: row.role,
    themeId: row.theme_id,
    readingLanguages,
    createdAt: row.created_at,
  };
}

function parseReadingLanguages(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length === 0) {
    return null;
  }
  const normalized = Array.from(
    new Set(
      input
        .filter((item): item is string => typeof item === 'string')
        .map((code) => code.trim().toLowerCase())
        .filter((code) => code.length >= 2 && code.length <= 8)
    )
  );
  return normalized.length > 0 ? normalized : null;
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

/**
 * Registers health, household PIN, and profile CRUD endpoints.
 */
export function registerProfileRoutes(app: Hono, db: DatabaseSync): void {
  const pinGuard = requireParentPin(db);

  app.get('/api/health', (c) => {
    return c.json({ status: 'ok' });
  });

  app.get('/api/pin/status', (c) => {
    return c.json({ hasPin: getStoredPinHash(db) !== null });
  });

  app.put('/api/pin', pinGuard, async (c) => {
    const body = await readJsonBody(c);
    if (!body || !('pin' in body)) {
      return c.json({ error: 'Request body must include pin (4-digit string or null)' }, 400);
    }

    if (body.pin === null) {
      setStoredPinHash(db, null);
      return c.json({ hasPin: false });
    }

    if (!isValidPinFormat(body.pin)) {
      return c.json({ error: 'PIN must be exactly 4 digits' }, 400);
    }

    setStoredPinHash(db, hashPin(body.pin));
    return c.json({ hasPin: true });
  });

  app.post('/api/pin/verify', async (c) => {
    const storedHash = getStoredPinHash(db);
    if (!storedHash) {
      return c.json({ valid: true });
    }

    const body = await readJsonBody(c);
    const pin = body?.pin;
    if (!isValidPinFormat(pin) || !verifyPin(pin, storedHash)) {
      return c.json({ valid: false, error: 'Invalid PIN' }, 401);
    }

    return c.json({ valid: true });
  });

  app.get('/api/profiles', (c) => {
    const rows = db
      .prepare('SELECT id, name, avatar_id, role, theme_id, reading_languages, created_at FROM profiles ORDER BY created_at ASC')
      .all() as unknown as ProfileRow[];
    return c.json({ profiles: rows.map(mapProfileRow) });
  });

  app.post(
    '/api/profiles',
    async (c, next) => {
      const countRow = db
        .prepare('SELECT COUNT(*) AS count FROM profiles')
        .get() as { count: number };
      if (countRow.count === 0) {
        await next();
        return;
      }
      return pinGuard(c, next);
    },
    async (c) => {
      const body = await readJsonBody(c);
      if (!body) {
        return c.json({ error: 'Invalid JSON body' }, 400);
      }

      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name) {
        return c.json({ error: 'Profile name is required' }, 400);
      }

      const countRow = db
        .prepare('SELECT COUNT(*) AS count FROM profiles')
        .get() as { count: number };
      const defaultRole: ProfileRole = countRow.count === 0 ? 'parent' : 'kid';
      const role = body.role === undefined ? defaultRole : body.role;
      if (typeof role !== 'string' || !VALID_ROLES.has(role as ProfileRole)) {
        return c.json({ error: 'Invalid profile role' }, 400);
      }

      const themeId = body.themeId === undefined ? 'space' : body.themeId;
      if (typeof themeId !== 'string' || !VALID_THEMES.has(themeId as ThemeId)) {
        return c.json({ error: 'Invalid themeId' }, 400);
      }

      const avatarId =
        body.avatarId === undefined
          ? 'astronaut'
          : typeof body.avatarId === 'string'
            ? body.avatarId.trim()
            : '';
      if (!avatarId) {
        return c.json({ error: 'Invalid avatarId' }, 400);
      }

      let readingLanguages: string[] = ['en'];
      if (body.readingLanguages !== undefined) {
        const parsed = parseReadingLanguages(body.readingLanguages);
        if (!parsed) {
          return c.json({ error: 'readingLanguages must be a non-empty array of language codes' }, 400);
        }
        readingLanguages = parsed;
      }

      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      db.prepare(
        `INSERT INTO profiles (id, name, avatar_id, role, theme_id, reading_languages, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, name, avatarId, role, themeId, JSON.stringify(readingLanguages), createdAt);

      const profile: Profile = {
        id,
        name,
        avatarId,
        role: role as ProfileRole,
        themeId: themeId as ThemeId,
        readingLanguages,
        createdAt,
      };

      return c.json({ profile }, 201);
    }
  );

  app.patch('/api/profiles/:id', pinGuard, async (c) => {
    const id = c.req.param('id');
    const existing = db
      .prepare('SELECT id, name, avatar_id, role, theme_id, reading_languages, created_at FROM profiles WHERE id = ?')
      .get(id) as ProfileRow | undefined;

    if (!existing) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const body = await readJsonBody(c);
    if (!body) {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const current = mapProfileRow(existing);
    let nextName = current.name;
    let nextAvatarId = current.avatarId;
    let nextRole = current.role;
    let nextThemeId = current.themeId;
    let nextLanguages = current.readingLanguages;

    if (body.name !== undefined) {
      const trimmed = typeof body.name === 'string' ? body.name.trim() : '';
      if (!trimmed) {
        return c.json({ error: 'Profile name cannot be empty' }, 400);
      }
      nextName = trimmed;
    }

    if (body.avatarId !== undefined) {
      const trimmed = typeof body.avatarId === 'string' ? body.avatarId.trim() : '';
      if (!trimmed) {
        return c.json({ error: 'avatarId cannot be empty' }, 400);
      }
      nextAvatarId = trimmed;
    }

    if (body.role !== undefined) {
      if (typeof body.role !== 'string' || !VALID_ROLES.has(body.role as ProfileRole)) {
        return c.json({ error: 'Invalid profile role' }, 400);
      }
      nextRole = body.role as ProfileRole;
    }

    if (body.themeId !== undefined) {
      if (typeof body.themeId !== 'string' || !VALID_THEMES.has(body.themeId as ThemeId)) {
        return c.json({ error: 'Invalid themeId' }, 400);
      }
      nextThemeId = body.themeId as ThemeId;
    }

    if (body.readingLanguages !== undefined) {
      const parsed = parseReadingLanguages(body.readingLanguages);
      if (!parsed) {
        return c.json({ error: 'readingLanguages must be a non-empty array of language codes' }, 400);
      }
      nextLanguages = parsed;
    }

    db.prepare(
      `UPDATE profiles
       SET name = ?, avatar_id = ?, role = ?, theme_id = ?, reading_languages = ?
       WHERE id = ?`
    ).run(nextName, nextAvatarId, nextRole, nextThemeId, JSON.stringify(nextLanguages), id);

    const updated: Profile = {
      id: current.id,
      name: nextName,
      avatarId: nextAvatarId,
      role: nextRole,
      themeId: nextThemeId,
      readingLanguages: nextLanguages,
      createdAt: current.createdAt,
    };

    return c.json({ profile: updated });
  });

  app.patch('/api/profiles/:id/theme', async (c) => {
    const id = c.req.param('id');
    const existing = db
      .prepare('SELECT id, name, avatar_id, role, theme_id, reading_languages, created_at FROM profiles WHERE id = ?')
      .get(id) as ProfileRow | undefined;

    if (!existing) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const body = await readJsonBody(c);
    if (!body) {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    if (typeof body.themeId !== 'string' || !VALID_THEMES.has(body.themeId as ThemeId)) {
      return c.json({ error: 'Invalid themeId' }, 400);
    }

    const nextThemeId = body.themeId as ThemeId;
    db.prepare('UPDATE profiles SET theme_id = ? WHERE id = ?').run(nextThemeId, id);

    const profile: Profile = {
      ...mapProfileRow(existing),
      themeId: nextThemeId,
    };

    return c.json({ profile });
  });

  app.delete('/api/profiles/:id', pinGuard, (c) => {
    const id = c.req.param('id');
    const result = db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
    if (result.changes === 0) {
      return c.json({ error: 'Profile not found' }, 404);
    }
    return c.json({ deleted: true });
  });
}
