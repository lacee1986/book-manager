import fs from 'node:fs';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { startReleaseScheduler } from './scheduler.js';

const config = loadConfig();
fs.mkdirSync(config.coversDir, { recursive: true });

const db = openDatabase(config.dbPath);
const app = createApp({ db, config, fetchFn: globalThis.fetch });
const scheduler = startReleaseScheduler(db, config);

const server = serve(
  {
    fetch: app.fetch,
    port: config.port,
  },
  (info) => {
    console.info(`[server] Family Bookshelf listening on http://0.0.0.0:${info.port}`);
  }
);

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.info(`[server] Received ${signal}, shutting down...`);
  scheduler.stop();

  const fallbackTimer = setTimeout(() => {
    try {
      db.close();
    } catch {
      // Ignore database close errors on forced shutdown
    }
    process.exit(0);
  }, 3000);
  fallbackTimer.unref();

  server.close(() => {
    clearTimeout(fallbackTimer);
    try {
      db.close();
    } catch {
      // Ignore if already closed
    }
    process.exit(0);
  });

  if ('closeIdleConnections' in server && typeof server.closeIdleConnections === 'function') {
    server.closeIdleConnections();
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
