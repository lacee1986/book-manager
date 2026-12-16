import type { DatabaseSync } from 'node:sqlite';
import cron from 'node-cron';
import type { AppConfig } from './config.js';
import { runReleaseCheck } from './services/releaseChecker.js';

const DEFAULT_CRON = '0 4 * * *';

/**
 * Starts the daily node-cron scheduler that checks followed authors for new releases.
 */
export function startReleaseScheduler(
  db: DatabaseSync,
  config: AppConfig
): { stop: () => void } {
  const expression = cron.validate(config.releaseCheckCron)
    ? config.releaseCheckCron
    : DEFAULT_CRON;

  if (expression !== config.releaseCheckCron) {
    console.warn(
      `[scheduler] Invalid RELEASE_CHECK_CRON "${config.releaseCheckCron}", falling back to "${DEFAULT_CRON}"`
    );
  }

  let running = false;
  const task = cron.schedule(
    expression,
    async () => {
      if (running) {
        return;
      }
      running = true;
      try {
        const result = await runReleaseCheck(db, {
          apiKey: config.googleBooksApiKey,
        });
        console.info(
          `[scheduler] Release check complete: ${result.createdCount} new notifications` +
            (result.warnings.length > 0 ? ` (${result.warnings.length} warnings)` : '')
        );
      } catch (error) {
        console.error('[scheduler] Release check failed:', error);
      } finally {
        running = false;
      }
    },
    {
      timezone: process.env.TZ || undefined,
    }
  );

  return {
    stop: () => {
      task.stop();
    },
  };
}
