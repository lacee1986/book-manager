import path from 'node:path';

export interface BookstoreConfig {
  name: string;
  searchUrl: string;
}

export interface AppConfig {
  port: number;
  dataDir: string;
  coversDir: string;
  dbPath: string;
  googleBooksApiKey?: string;
  releaseCheckCron: string;
  clientDistDir: string;
  bookstore: BookstoreConfig | null;
}

function parseBookstoreConfig(env: NodeJS.ProcessEnv): BookstoreConfig | null {
  const name = env.BOOKSTORE_NAME?.trim() ?? '';
  const searchUrl = env.BOOKSTORE_SEARCH_URL?.trim() ?? '';
  if (!name || !searchUrl) {
    return null;
  }

  try {
    const testUrl = new URL(searchUrl.replace(/\{query\}/g, 'book'));
    if (testUrl.protocol !== 'http:' && testUrl.protocol !== 'https:') {
      return null;
    }
    return { name, searchUrl };
  } catch {
    return null;
  }
}

/**
 * Parses deployment configuration from environment variables with NAS-ready defaults.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsedPort = Number(env.PORT);
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
      ? parsedPort
      : 3080;

  const dataDir = env.DATA_DIR
    ? path.resolve(env.DATA_DIR)
    : path.resolve(process.cwd(), 'data');

  const coversDir = path.join(dataDir, 'covers');
  const dbPath = env.DB_PATH ? path.resolve(env.DB_PATH) : path.join(dataDir, 'books.db');

  const googleBooksApiKey = env.GOOGLE_BOOKS_API_KEY?.trim() || undefined;
  const releaseCheckCron = env.RELEASE_CHECK_CRON?.trim() || '0 4 * * *';
  const clientDistDir = env.CLIENT_DIST_DIR
    ? path.resolve(env.CLIENT_DIST_DIR)
    : path.resolve(import.meta.dirname, '../../client/dist');
  const bookstore = parseBookstoreConfig(env);

  return {
    port,
    dataDir,
    coversDir,
    dbPath,
    googleBooksApiKey,
    releaseCheckCron,
    clientDistDir,
    bookstore,
  };
}
