import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type { Book, ReadingStatus } from '@family-bookshelf/shared';

export interface BookCoverCardProps {
  book: Book;
  onSelect: (book: Book) => void;
  badge?: ReactNode;
  footerAction?: ReactNode;
}

interface CoverPalette {
  bg: string;
  spine: string;
  border: string;
  text: string;
}

const FALLBACK_PALETTES: CoverPalette[] = [
  { bg: '#1e3a5f', spine: '#102542', border: '#60a5fa', text: '#f8fafc' },
  { bg: '#2d5a3c', spine: '#1b3b26', border: '#86efac', text: '#f0fdf4' },
  { bg: '#7c2d12', spine: '#4a1a0a', border: '#fdba74', text: '#fff7ed' },
  { bg: '#581c87', spine: '#3b0764', border: '#d8b4fe', text: '#faf5ff' },
  { bg: '#831843', spine: '#500724', border: '#f9a8d4', text: '#fdf2f8' },
  { bg: '#3f3f46', spine: '#18181b', border: '#fcd34d', text: '#fafafa' },
];

function getFallbackPalette(title: string): CoverPalette {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.codePointAt(i)!) >>> 0;
  }
  return FALLBACK_PALETTES[hash % FALLBACK_PALETTES.length];
}

export function resolveBookCoverUrl(book: Pick<Book, 'coverUrl' | 'localCoverFilename'>): string | null {
  if (book.coverUrl && book.coverUrl.trim()) {
    return book.coverUrl;
  }
  if (book.localCoverFilename && book.localCoverFilename.trim()) {
    return `/api/covers/${encodeURIComponent(book.localCoverFilename)}`;
  }
  return null;
}

function getStatusPill(status: ReadingStatus): { label: string; bg: string; color: string } | null {
  if (status === 'reading') {
    return {
      label: 'Reading',
      bg: 'var(--accent-primary)',
      color: 'var(--accent-contrast)',
    };
  }
  if (status === 'finished') {
    return {
      label: 'Done',
      bg: 'var(--badge-bg)',
      color: 'var(--badge-text)',
    };
  }
  return null;
}

function getLanguagePill(language: string | null): string | null {
  if (!language) return null;
  const normalized = language.trim().toLowerCase();
  if (!normalized || normalized === 'en' || normalized === 'eng') {
    return null;
  }
  return normalized.toUpperCase();
}

/**
 * Illustrated cover card standing on a shelf ledge with lift/tilt Motion animation,
 * graceful fallback cover art, status/series/language pills, and reusable slots for Wishlist.
 */
export function BookCoverCard({ book, onSelect, badge, footerAction }: BookCoverCardProps) {
  const coverSrc = resolveBookCoverUrl(book);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverSrc]);

  const showImage = Boolean(coverSrc) && !imgFailed;
  const palette = getFallbackPalette(book.title);
  const statusPill = getStatusPill(book.readingStatus);
  const languagePill = getLanguagePill(book.language);
  const authorsText = book.authors.length > 0 ? book.authors.join(', ') : 'Unknown Author';

  return (
    <motion.div
      className="group flex flex-col items-stretch"
      whileHover={{ y: -6, rotate: -1.5, scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
    >
      <button
        type="button"
        onClick={() => onSelect(book)}
        aria-label={book.title}
        className="flex w-full flex-col text-left focus:outline-none focus-visible:ring-2"
        style={{
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="relative aspect-[2/3] w-full overflow-hidden rounded-r-lg rounded-l-sm transition-shadow"
          style={{
            border: 'var(--border-width) solid var(--border-color)',
            boxShadow: 'var(--card-shadow)',
            backgroundColor: 'var(--bg-surface-elevated)',
          }}
        >
          {showImage ? (
            <>
              <img
                src={coverSrc!}
                alt={`${book.title} cover`}
                onError={() => setImgFailed(true)}
                onLoad={(e) => {
                  if (e.currentTarget.naturalWidth <= 1 || e.currentTarget.naturalHeight <= 1) {
                    setImgFailed(true);
                  }
                }}
                className="h-full w-full object-cover"
                loading="lazy"
              />
              <div className="book-spine-overlay pointer-events-none absolute inset-0" aria-hidden="true" />
            </>
          ) : (
            <div
              className="relative flex h-full w-full flex-col justify-between p-3 pl-5"
              style={{
                backgroundColor: palette.bg,
                color: palette.text,
              }}
            >
              <div
                className="absolute inset-y-0 left-0 w-2.5"
                style={{ backgroundColor: palette.spine }}
                aria-hidden="true"
              />
              <div
                className="flex h-full flex-col justify-between rounded border p-2"
                style={{ borderColor: `${palette.border}55` }}
              >
                <span className="line-clamp-4 text-xs font-extrabold leading-snug sm:text-sm">
                  {book.title}
                </span>
                <span className="line-clamp-2 text-[11px] font-medium opacity-85">
                  {authorsText}
                </span>
              </div>
            </div>
          )}

          {/* Top badges: custom badge and reading status */}
          <div className="pointer-events-none absolute inset-x-1.5 top-1.5 flex flex-wrap items-start justify-between gap-1">
            <div className="flex flex-wrap gap-1">{badge}</div>
            {statusPill && (
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-extrabold shadow-sm"
                style={{
                  backgroundColor: statusPill.bg,
                  color: statusPill.color,
                }}
              >
                {statusPill.label}
              </span>
            )}
          </div>

          {/* Bottom badges: series volume and non-English language */}
          {(book.seriesNumber != null || languagePill) && (
            <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-end justify-between gap-1">
              {book.seriesNumber != null ? (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-extrabold shadow-sm"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  Book #{book.seriesNumber}
                </span>
              ) : (
                <span />
              )}

              {languagePill && (
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-extrabold shadow-sm"
                  style={{
                    backgroundColor: 'var(--accent-secondary)',
                    color: 'var(--accent-secondary-contrast)',
                  }}
                >
                  {languagePill}
                </span>
              )}
            </div>
          )}
        </div>

        {showImage && (
          <div className="mt-2 px-0.5">
            <p className="line-clamp-1 text-xs font-bold sm:text-sm">{book.title}</p>
            <p
              className="line-clamp-1 text-[11px]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {authorsText}
            </p>
          </div>
        )}
      </button>

      {footerAction && <div className="mt-2">{footerAction}</div>}
    </motion.div>
  );
}
