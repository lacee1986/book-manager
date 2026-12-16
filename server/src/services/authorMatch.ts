import { normalizeAuthorKey } from '@family-bookshelf/shared';

/**
 * Produces a token-order-independent canonical author key so Hungarian
 * "Family Given" and Western "Given Family" forms resolve to the same identity.
 */
export function canonicalAuthorKey(author: string): string {
  const exact = normalizeAuthorKey(author);
  if (!exact) {
    return '';
  }
  return exact.split(' ').filter(Boolean).sort().join(' ');
}

/**
 * Returns normalized exact and token-sorted keys for matching author names across word orders.
 */
export function authorMatchKeys(author: string): string[] {
  const exact = normalizeAuthorKey(author);
  if (!exact) {
    return [];
  }
  const canonical = canonicalAuthorKey(author);
  return canonical && canonical !== exact ? [exact, canonical] : [exact];
}

/**
 * Checks whether two author lists share at least one compatible author identity.
 */
export function authorsCompatible(
  a: string[],
  b: string[],
  opts: { allowEmptyWildcard?: boolean } = {}
): boolean {
  const allowEmptyWildcard = opts.allowEmptyWildcard ?? true;
  if (a.length === 0 && b.length === 0) {
    return true;
  }
  if (a.length === 0 || b.length === 0) {
    return allowEmptyWildcard;
  }

  const keysA = new Set(a.flatMap(authorMatchKeys));
  for (const author of b) {
    for (const key of authorMatchKeys(author)) {
      if (keysA.has(key)) {
        return true;
      }
    }
  }
  return false;
}
