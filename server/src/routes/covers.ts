import fs from 'node:fs';
import type { Hono } from 'hono';
import {
  cacheRemoteCover,
  CoverValidationError,
  getCoverContentType,
  resolveSafeCoverPath,
  saveUploadedCover,
} from '../services/covers.js';

const ALLOWED_PROXY_HOSTS = new Set([
  'covers.openlibrary.org',
  'books.google.com',
  'books.googleusercontent.com',
]);

/**
 * Registers cover image upload, caching proxy, and safe static serving endpoints.
 */
export function registerCoverRoutes(
  app: Hono,
  coversDir: string,
  fetchFn: typeof fetch = fetch
): void {
  const inFlightProxy = new Map<string, Promise<string | null>>();

  app.post('/api/covers', async (c) => {
    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch {
      return c.json({ error: 'Invalid multipart form data' }, 400);
    }

    const file = formData.get('file');
    if (!(file instanceof File)) {
      return c.json({ error: 'Missing file field' }, 400);
    }

    try {
      const saved = await saveUploadedCover(coversDir, file);
      return c.json(saved, 201);
    } catch (err) {
      if (err instanceof CoverValidationError) {
        return c.json({ error: err.message }, 400);
      }
      throw err;
    }
  });

  app.get('/api/covers/proxy', async (c) => {
    const rawUrl = c.req.query('url')?.trim();
    if (!rawUrl) {
      return c.json({ error: 'Missing url query parameter' }, 400);
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return c.json({ error: 'Invalid cover url' }, 400);
    }

    if (
      (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') ||
      !ALLOWED_PROXY_HOSTS.has(parsedUrl.hostname.toLowerCase())
    ) {
      return c.json({ error: 'Cover host not allowed' }, 400);
    }

    const normalizedUrl = parsedUrl.toString();
    let pending = inFlightProxy.get(normalizedUrl);
    if (!pending) {
      pending = cacheRemoteCover(coversDir, normalizedUrl, fetchFn).finally(() => {
        inFlightProxy.delete(normalizedUrl);
      });
      inFlightProxy.set(normalizedUrl, pending);
    }

    const cachedPath = await pending;
    if (!cachedPath || !cachedPath.startsWith('/api/covers/')) {
      return c.json(
        { error: 'Cover not found' },
        404,
        { 'Cache-Control': 'public, max-age=300' }
      );
    }

    const filename = cachedPath.slice('/api/covers/'.length);
    const safePath = resolveSafeCoverPath(coversDir, filename);
    const contentType = safePath ? getCoverContentType(filename) : null;
    if (!safePath || !contentType) {
      return c.json({ error: 'Cover not found' }, 404);
    }

    try {
      const data = await fs.promises.readFile(safePath);
      return c.body(new Uint8Array(data), 200, {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=604800, immutable',
      });
    } catch {
      return c.json({ error: 'Cover not found' }, 404);
    }
  });

  app.get('/api/covers/:filename', async (c) => {
    const filename = c.req.param('filename');
    const safePath = resolveSafeCoverPath(coversDir, filename);
    const contentType = safePath ? getCoverContentType(filename) : null;

    if (!safePath || !contentType) {
      return c.json({ error: 'Invalid cover filename' }, 400);
    }

    try {
      const stat = await fs.promises.stat(safePath);
      if (!stat.isFile()) {
        return c.json({ error: 'Cover not found' }, 404);
      }
      const data = await fs.promises.readFile(safePath);
      return c.body(new Uint8Array(data), 200, {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400',
      });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return c.json({ error: 'Cover not found' }, 404);
      }
      throw err;
    }
  });
}
