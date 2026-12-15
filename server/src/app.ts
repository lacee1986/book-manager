import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import type { AppConfig } from './config.js';
import { registerBookRoutes } from './routes/books.js';
import { registerCoverRoutes } from './routes/covers.js';
import { registerProfileRoutes } from './routes/profiles.js';
import { registerSearchRoutes } from './routes/search.js';

export interface AppDependencies {
  db: DatabaseSync;
  config: AppConfig;
  runReleaseCheck?: () => Promise<number>;
  fetchFn?: typeof fetch;
}

/**
 * Creates and wires the Hono API application.
 */
export function createApp(deps: AppDependencies): Hono {
  const app = new Hono();

  registerProfileRoutes(app, deps.db);
  registerBookRoutes(app, deps.db);
  registerCoverRoutes(app, deps.config.coversDir);
  registerSearchRoutes(app, deps.db, deps.config, deps.fetchFn);

  return app;
}
