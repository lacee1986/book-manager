import { useEffect, useRef } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { PartyPopper, Sparkles, X } from 'lucide-react';

export interface CelebrationPopProps {
  message: string;
  onDone: () => void;
}

const SPARKLE_POSITIONS = [
  { x: -14, y: -12, delay: 0 },
  { x: 18, y: -14, delay: 0.06 },
  { x: 0, y: -18, delay: 0.12 },
];

function isReducedMotionPreferred(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Celebratory confirmation pop shown when a wishlist book is marked "Got it!"
 * and moved onto the reader's bookshelf. Respects prefers-reduced-motion.
 */
export function CelebrationPop({ message, onDone }: CelebrationPopProps) {
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const reducedMotion = isReducedMotionPreferred();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      onDoneRef.current();
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [message]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:bottom-6">
        <motion.div
          role="status"
          aria-live="polite"
          data-reduced-motion={reducedMotion ? 'true' : 'false'}
          initial={reducedMotion ? false : { opacity: 0, y: 18, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0, y: 8, scale: 0.96 }}
          transition={
            reducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 360, damping: 22 }
          }
          className="theme-surface pointer-events-auto relative flex max-w-md items-center gap-3 px-4 py-3"
          style={{
            borderColor: 'var(--accent-primary)',
            boxShadow: 'var(--card-shadow)',
          }}
        >
          {!reducedMotion && (
            <div className="pointer-events-none absolute -top-2 left-6" aria-hidden="true">
              {SPARKLE_POSITIONS.map((dot, idx) => (
                <motion.span
                  key={idx}
                  initial={{ opacity: 0, scale: 0.4, x: 0, y: 0 }}
                  animate={{ opacity: [0, 1, 0], scale: [0.5, 1.1, 0.7], x: dot.x, y: dot.y }}
                  transition={{ duration: 0.9, delay: dot.delay, ease: 'easeOut' }}
                  className="absolute"
                  style={{ color: 'var(--accent-secondary)' }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                </motion.span>
              ))}
            </div>
          )}

          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-contrast)',
            }}
          >
            <PartyPopper className="h-5 w-5" />
          </span>

          <p className="min-w-0 flex-1 text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
            {message}
          </p>

          <button
            type="button"
            aria-label="Dismiss celebration"
            onClick={() => onDoneRef.current()}
            className="rounded-lg p-1.5 transition"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              color: 'var(--text-secondary)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </motion.div>
      </div>
    </MotionConfig>
  );
}
