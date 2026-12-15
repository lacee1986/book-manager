import fs from 'node:fs';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { startReleaseScheduler } from './scheduler.js';

const config = loadConfig();
fs.mkdirSync(config.coversDir, { recursive: true });

const db = openDatabase(config.dbPath);
const app = createApp({ db, config });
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

function shutdown(signal: string): void {
  console.info(`[server] Received ${signal}, shutting down...`);
  scheduler.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
