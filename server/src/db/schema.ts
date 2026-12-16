import type { DatabaseSync } from 'node:sqlite';

/**
 * Applies idempotent SQLite DDL migrations and indexes.
 */
export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS household_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      avatar_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('parent', 'kid')),
      theme_id TEXT NOT NULL,
      reading_languages TEXT NOT NULL DEFAULT '["en"]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      placement TEXT NOT NULL CHECK(placement IN ('owned', 'wishlist')),
      reading_status TEXT NOT NULL CHECK(reading_status IN ('unread', 'reading', 'finished')) DEFAULT 'unread',
      title TEXT NOT NULL,
      normalized_title TEXT NOT NULL,
      authors_json TEXT NOT NULL DEFAULT '[]',
      primary_author_key TEXT NOT NULL DEFAULT '',
      isbn13 TEXT,
      isbn10 TEXT,
      work_key TEXT,
      language TEXT,
      series_name TEXT,
      series_number REAL,
      cover_url TEXT,
      local_cover_filename TEXT,
      description TEXT,
      published_year INTEGER,
      subjects_json TEXT NOT NULL DEFAULT '[]',
      rating INTEGER,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS watched_authors (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      author_key TEXT NOT NULL,
      author_name TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('follow', 'mute')),
      PRIMARY KEY (profile_id, author_key)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      work_key TEXT,
      isbn13 TEXT,
      title TEXT NOT NULL,
      author_name TEXT NOT NULL,
      cover_url TEXT,
      language TEXT,
      published_date TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      is_dismissed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dismissed_suggestions (
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      suggestion_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (profile_id, suggestion_key)
    );

    CREATE TABLE IF NOT EXISTS api_cache (
      cache_key TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_books_profile_placement ON books(profile_id, placement);
    CREATE INDEX IF NOT EXISTS idx_books_isbn13 ON books(isbn13);
    CREATE INDEX IF NOT EXISTS idx_books_work_key ON books(work_key);
    CREATE INDEX IF NOT EXISTS idx_notifications_profile_state ON notifications(profile_id, is_dismissed, is_read);
  `);
}
