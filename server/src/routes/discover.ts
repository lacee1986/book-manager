import type { DatabaseSync } from 'node:sqlite';
import type { Context, Hono } from 'hono';
import { type NotificationItem, normalizeAuthorKey } from '@family-bookshelf/shared';
import type { AppConfig } from '../config.js';
import { canonicalAuthorKey } from '../services/authorMatch.js';
import { requireParentPin } from '../services/pin.js';
import { getWatchedAuthors, runReleaseCheck } from '../services/releaseChecker.js';
import { getSuggestionsForProfile } from '../services/suggestions.js';

interface NotificationRow {
  id: string;
  profile_id: string;
  work_key: string | null;
  isbn13: string | null;
  title: string;
  author_name: string;
  cover_url: string | null;
  language: string | null;
  published_date: string | null;
  is_read: number;
  is_dismissed: number;
  created_at: string;
}

export type ReleaseCheckRunner = () => Promise<number | { createdCount: number; warnings?: string[] }>;

function profileExists(db: DatabaseSync, profileId: string): boolean {
  const row = db.prepare('SELECT id FROM profiles WHERE id = ?').get(profileId) as
    | { id: string }
    | undefined;
  return Boolean(row);
}

function mapNotificationRow(row: NotificationRow): NotificationItem {
  return {
    id: row.id,
    profileId: row.profile_id,
    workKey: row.work_key,
    isbn13: row.isbn13,
    title: row.title,
    authorName: row.author_name,
    coverUrl: row.cover_url,
    language: row.language,
    publishedDate: row.published_date,
    isRead: Boolean(row.is_read),
    isDismissed: Boolean(row.is_dismissed),
    createdAt: row.created_at,
  };
}

function listActiveNotifications(db: DatabaseSync, profileId: string): NotificationItem[] {
  const rows = db
    .prepare(
      `SELECT id, profile_id, work_key, isbn13, title, author_name,
              cover_url, language, published_date, is_read, is_dismissed, created_at
       FROM notifications
       WHERE profile_id = ? AND is_dismissed = 0
       ORDER BY created_at DESC`
    )
    .all(profileId) as unknown as NotificationRow[];

  return rows.map(mapNotificationRow);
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
 * Registers Discover rails, notifications, watched-author controls, suggestion dismissal,
 * and PIN-gated manual release-check routes.
 */
export function registerDiscoverRoutes(
  app: Hono,
  db: DatabaseSync,
  config: AppConfig,
  opts?: { runReleaseCheck?: ReleaseCheckRunner; fetchFn?: typeof fetch }
): void {
  const pinGuard = requireParentPin(db);

  app.get('/api/profiles/:profileId/discover', async (c) => {
    const profileId = c.req.param('profileId');
    if (!profileExists(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const newReleases = listActiveNotifications(db, profileId);
    const suggestions = await getSuggestionsForProfile(db, profileId, {
      apiKey: config.googleBooksApiKey,
      fetchFn: opts?.fetchFn,
    });

    return c.json({
      newReleases,
      ...suggestions,
    });
  });

  app.get('/api/profiles/:profileId/notifications', (c) => {
    const profileId = c.req.param('profileId');
    if (!profileExists(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const notifications = listActiveNotifications(db, profileId);
    const unreadCount = notifications.filter((n) => !n.isRead).length;
    return c.json({ notifications, unreadCount });
  });

  app.patch('/api/profiles/:profileId/notifications/:notifId', async (c) => {
    const profileId = c.req.param('profileId');
    const notifId = c.req.param('notifId');
    if (!profileExists(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const existing = db
      .prepare(
        `SELECT id, profile_id, work_key, isbn13, title, author_name,
                cover_url, language, published_date, is_read, is_dismissed, created_at
         FROM notifications
         WHERE id = ? AND profile_id = ?`
      )
      .get(notifId, profileId) as NotificationRow | undefined;

    if (!existing) {
      return c.json({ error: 'Notification not found' }, 404);
    }

    const body = await readJsonBody(c);
    if (!body) {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    if (body.isRead !== undefined && typeof body.isRead !== 'boolean') {
      return c.json({ error: 'isRead must be a boolean' }, 400);
    }
    if (body.isDismissed !== undefined && typeof body.isDismissed !== 'boolean') {
      return c.json({ error: 'isDismissed must be a boolean' }, 400);
    }

    const nextIsRead = body.isRead !== undefined ? (body.isRead ? 1 : 0) : existing.is_read;
    const nextIsDismissed =
      body.isDismissed !== undefined ? (body.isDismissed ? 1 : 0) : existing.is_dismissed;

    db.prepare(
      'UPDATE notifications SET is_read = ?, is_dismissed = ? WHERE id = ? AND profile_id = ?'
    ).run(nextIsRead, nextIsDismissed, notifId, profileId);

    const updated = db
      .prepare(
        `SELECT id, profile_id, work_key, isbn13, title, author_name,
                cover_url, language, published_date, is_read, is_dismissed, created_at
         FROM notifications
         WHERE id = ? AND profile_id = ?`
      )
      .get(notifId, profileId) as unknown as NotificationRow;

    return c.json({ notification: mapNotificationRow(updated) });
  });

  app.post('/api/profiles/:profileId/notifications/mark-all-read', (c) => {
    const profileId = c.req.param('profileId');
    if (!profileExists(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const result = db
      .prepare(
        'UPDATE notifications SET is_read = 1 WHERE profile_id = ? AND is_dismissed = 0 AND is_read = 0'
      )
      .run(profileId);

    return c.json({ updatedCount: Number(result.changes) });
  });

  app.get('/api/profiles/:profileId/watched-authors', (c) => {
    const profileId = c.req.param('profileId');
    if (!profileExists(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    return c.json({ watchedAuthors: getWatchedAuthors(db, profileId) });
  });

  app.put('/api/profiles/:profileId/watched-authors', async (c) => {
    const profileId = c.req.param('profileId');
    if (!profileExists(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const body = await readJsonBody(c);
    if (!body) {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const authorName = typeof body.authorName === 'string' ? body.authorName.trim() : '';
    const authorKey = normalizeAuthorKey(authorName);
    if (!authorName || !authorKey) {
      return c.json({ error: 'authorName is required' }, 400);
    }

    const mode = body.mode;
    if (mode !== 'follow' && mode !== 'mute' && mode !== 'reset') {
      return c.json({ error: 'mode must be follow, mute, or reset' }, 400);
    }

    const existingOverrides = db
      .prepare('SELECT author_key, author_name FROM watched_authors WHERE profile_id = ?')
      .all(profileId) as Array<{ author_key: string; author_name: string }>;
    const targetGroupKey = canonicalAuthorKey(authorName) || authorKey;
    const equivalentKeys = existingOverrides
      .filter((row) => (canonicalAuthorKey(row.author_name || row.author_key) || row.author_key) === targetGroupKey)
      .map((row) => row.author_key);

    if (mode === 'reset') {
      const keysToDelete = equivalentKeys.length > 0 ? equivalentKeys : [authorKey];
      const delStmt = db.prepare(
        'DELETE FROM watched_authors WHERE profile_id = ? AND author_key = ?'
      );
      for (const key of keysToDelete) {
        delStmt.run(profileId, key);
      }
    } else {
      const delStmt = db.prepare(
        'DELETE FROM watched_authors WHERE profile_id = ? AND author_key = ?'
      );
      for (const key of equivalentKeys) {
        if (key !== authorKey) {
          delStmt.run(profileId, key);
        }
      }
      db.prepare(
        `INSERT INTO watched_authors (profile_id, author_key, author_name, mode)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(profile_id, author_key) DO UPDATE SET
           author_name = excluded.author_name,
           mode = excluded.mode`
      ).run(profileId, authorKey, authorName, mode);
    }

    return c.json({ watchedAuthors: getWatchedAuthors(db, profileId) });
  });

  app.post('/api/profiles/:profileId/suggestions/dismiss', async (c) => {
    const profileId = c.req.param('profileId');
    if (!profileExists(db, profileId)) {
      return c.json({ error: 'Profile not found' }, 404);
    }

    const body = await readJsonBody(c);
    if (!body) {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const suggestionKey = typeof body.suggestionKey === 'string' ? body.suggestionKey.trim() : '';
    if (!suggestionKey) {
      return c.json({ error: 'suggestionKey is required' }, 400);
    }

    db.prepare(
      `INSERT INTO dismissed_suggestions (profile_id, suggestion_key, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT(profile_id, suggestion_key) DO NOTHING`
    ).run(profileId, suggestionKey, new Date().toISOString());

    return c.json({ dismissed: true, suggestionKey });
  });

  app.post('/api/admin/check-releases', pinGuard, async (c) => {
    if (opts?.runReleaseCheck) {
      const outcome = await opts.runReleaseCheck();
      if (typeof outcome === 'number') {
        return c.json({ createdCount: outcome });
      }
      return c.json(outcome);
    }

    const result = await runReleaseCheck(db, {
      apiKey: config.googleBooksApiKey,
      fetchFn: opts?.fetchFn,
    });
    return c.json(result);
  });
}
