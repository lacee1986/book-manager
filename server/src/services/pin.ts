import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { MiddlewareHandler } from 'hono';

const PIN_PATTERN = /^\d{4}$/;
const PIN_SETTING_KEY = 'parent_pin_hash';

/**
 * Validates that a PIN is strictly a 4-digit string.
 */
export function isValidPinFormat(pin: unknown): pin is string {
  return typeof pin === 'string' && PIN_PATTERN.test(pin);
}

/**
 * Hashes a 4-digit household PIN using per-PIN random salt and scrypt.
 */
export function hashPin(pin: string): string {
  if (!isValidPinFormat(pin)) {
    throw new Error('PIN must be a 4-digit number');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

/**
 * Verifies a candidate 4-digit PIN against a stored salt:hash string in constant time.
 */
export function verifyPin(pin: string, stored: string): boolean {
  if (!isValidPinFormat(pin)) {
    return false;
  }
  const parts = stored.split(':');
  if (parts.length !== 2) {
    return false;
  }
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }

  const expected = Buffer.from(expectedHex, 'hex');
  const actual = crypto.scryptSync(pin, salt, 64);
  if (expected.length !== actual.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, actual);
}

export function getStoredPinHash(db: DatabaseSync): string | null {
  const row = db
    .prepare('SELECT value FROM household_settings WHERE key = ?')
    .get(PIN_SETTING_KEY) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setStoredPinHash(db: DatabaseSync, hash: string | null): void {
  if (hash === null) {
    db.prepare('DELETE FROM household_settings WHERE key = ?').run(PIN_SETTING_KEY);
    return;
  }
  db.prepare(
    `INSERT INTO household_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(PIN_SETTING_KEY, hash);
}

/**
 * Hono middleware that gates admin actions behind X-Parent-Pin when a household PIN is configured.
 */
export function requireParentPin(db: DatabaseSync): MiddlewareHandler {
  return async (c, next) => {
    const storedHash = getStoredPinHash(db);
    if (!storedHash) {
      await next();
      return;
    }

    const providedPin = c.req.header('X-Parent-Pin') ?? '';
    if (!verifyPin(providedPin, storedHash)) {
      return c.json({ error: 'Valid X-Parent-Pin header is required' }, 401);
    }

    await next();
  };
}
