import fs from 'node:fs';
import type { Hono } from 'hono';
import {
  CoverValidationError,
  getCoverContentType,
  resolveSafeCoverPath,
  saveUploadedCover,
} from '../services/covers.js';

/**
 * Registers cover image upload and safe static serving endpoints.
 */
export function registerCoverRoutes(app: Hono, coversDir: string): void {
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
