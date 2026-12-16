export const ALLOWED_PROXY_HOSTS = new Set([
  'covers.openlibrary.org',
  'books.google.com',
  'books.googleusercontent.com',
]);

/**
 * Rewrites external book cover URLs to right-sized thumbnails routed through the
 * local caching proxy `/api/covers/proxy` so repeated shelf & search renders load instantly.
 */
export function toFastCoverUrl(
  rawUrl: string | null | undefined,
  opts?: { highRes?: boolean }
): string | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith('/')) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  const hostname = parsed.hostname.toLowerCase();
  let normalizedUrl = trimmed;

  if (hostname === 'covers.openlibrary.org') {
    const targetSize = opts?.highRes ? '-L.jpg' : '-M.jpg';
    normalizedUrl = trimmed.replace(/-(S|M|L)\.jpg(\?.*)?$/i, `${targetSize}$2`);
  } else if (hostname === 'books.google.com' && opts?.highRes) {
    normalizedUrl = trimmed.replace(/([?&]zoom=)[015](&|$)/i, '$12$2');
  }

  if (
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    ALLOWED_PROXY_HOSTS.has(hostname)
  ) {
    return `/api/covers/proxy?url=${encodeURIComponent(normalizedUrl)}`;
  }

  return normalizedUrl;
}
