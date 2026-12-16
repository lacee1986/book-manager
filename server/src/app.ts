import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { getMimeType } from 'hono/utils/mime';
import type { AppConfig } from './config.js';
import { registerBookRoutes } from './routes/books.js';
import { registerCoverRoutes } from './routes/covers.js';
import { type ReleaseCheckRunner, registerDiscoverRoutes } from './routes/discover.js';
import { registerProfileRoutes } from './routes/profiles.js';
import { registerSearchRoutes } from './routes/search.js';

export interface AppDependencies {
  db: DatabaseSync;
  config: AppConfig;
  runReleaseCheck?: ReleaseCheckRunner;
  fetchFn?: typeof fetch;
}

function registerSpaStaticFallback(app: Hono, clientDistDir: string): void {
  const indexPath = path.join(clientDistDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    return;
  }

  const resolvedRoot = path.resolve(clientDistDir);

  app.get('*', async (c, next) => {
    const reqPath = c.req.path;
    if (reqPath === '/api' || reqPath.startsWith('/api/')) {
      return next();
    }

    const relativePath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const candidatePath = path.resolve(resolvedRoot, relativePath);

    const insideRoot =
      candidatePath === resolvedRoot || candidatePath.startsWith(`${resolvedRoot}${path.sep}`);

    if (insideRoot && fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
      const data = await fs.promises.readFile(candidatePath);
      const mime = candidatePath.endsWith('.webmanifest')
        ? 'application/manifest+json'
        : (getMimeType(candidatePath) ?? 'application/octet-stream');
      const headers: Record<string, string> = { 'Content-Type': mime };
      if (relativePath === 'sw.js') {
        headers['Cache-Control'] = 'no-cache';
      }
      return c.body(data, 200, headers);
    }

    const html = await fs.promises.readFile(indexPath);
    return c.body(html, 200, { 'Content-Type': 'text/html; charset=utf-8' });
  });
}

/**
 * Creates and wires the Hono API application and optional static SPA fallback.
 */
export function createApp(deps: AppDependencies): Hono {
  const app = new Hono();

  app.get('/api/config', (c) => {
    return c.json({ bookstore: deps.config.bookstore });
  });

  registerProfileRoutes(app, deps.db);
  registerBookRoutes(app, deps.db, {
    coversDir: deps.config.coversDir,
    fetchFn: deps.fetchFn,
  });
  registerCoverRoutes(app, deps.config.coversDir, deps.fetchFn);
  registerSearchRoutes(app, deps.db, deps.config, deps.fetchFn);
  registerDiscoverRoutes(app, deps.db, deps.config, {
    runReleaseCheck: deps.runReleaseCheck,
    fetchFn: deps.fetchFn,
  });
  registerSpaStaticFallback(app, deps.config.clientDistDir);

  return app;
}
