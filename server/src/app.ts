import type { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import type { AppConfig } from './config.js';
import { registerBookRoutes } from './routes/books.js';
import { registerCoverRoutes } from './routes/covers.js';
import { registerProfileRoutes } from './routes/profiles.js';

export interface AppDependencies {
  db: DatabaseSync;
  config: AppConfig;
  runReleaseCheck?: () => Promise<number>;
}

/**
 * Creates and wires the Hono API application.
 */
export function createApp(deps: AppDependencies): Hono {
  const app = new Hono();

  registerProfileRoutes(app, deps.db);
  registerBookRoutes(app, deps.db);
  registerCoverRoutes(app, deps.config.coversDir);

  return app;
}
