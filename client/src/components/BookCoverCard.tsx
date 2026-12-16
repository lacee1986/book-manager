import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { BookOpen, Loader2 } from 'lucide-react';
import type { Book, ReadingStatus } from '@family-bookshelf/shared';
import { toFastCoverUrl } from '../lib/covers';

export interface BookCoverCardProps {
  book: Book;
  onSelect: (book: Book) => void;
  badge?: ReactNode;
  footerAction?: ReactNode;
  priority?: boolean;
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

function getBookMonogram(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'B';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

function getFallbackPalette(title: string): CoverPalette {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.codePointAt(i)!) >>> 0;
  }
  return FALLBACK_PALETTES[hash % FALLBACK_PALETTES.length];
}

export function resolveBookCoverUrl(book: Pick<Book, 'coverUrl' | 'localCoverFilename'>): string | null {
  if (book.localCoverFilename && book.localCoverFilename.trim()) {
    return `/api/covers/${encodeURIComponent(book.localCoverFilename)}`;
  }
  return toFastCoverUrl(book.coverUrl);
}

function getStatusRibbon(
  status: ReadingStatus
): { label: string; background: string; color: string; borderColor: string } | null {
  if (status === 'reading') {
    return {
      label: 'Reading',
      background: 'linear-gradient(135deg, #059669 0%, #22c55e 100%)',
      color: '#ffffff',
      borderColor: 'rgba(255, 255, 255, 0.4)',
    };
  }
  if (status === 'finished') {
    return {
      label: 'Done',
      background: 'linear-gradient(135deg, #15803d 0%, #16a34a 100%)',
      color: '#ffffff',
      borderColor: 'rgba(255, 255, 255, 0.35)',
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
export function BookCoverCard({ book, onSelect, badge, footerAction, priority = false }: BookCoverCardProps) {
  const coverSrc = resolveBookCoverUrl(book);
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setImgFailed(false);
    setImgLoaded(false);
  }, [coverSrc]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 1 && el.naturalHeight > 1) {
        setImgLoaded(true);
      } else if (el.naturalWidth === 1 || el.naturalHeight === 1) {
        setImgFailed(true);
      }
    }
  }, [coverSrc]);

  const showImage = Boolean(coverSrc) && !imgFailed;
  const palette = getFallbackPalette(book.title);
  const statusRibbon = getStatusRibbon(book.readingStatus);
  const languagePill = getLanguagePill(book.language);
  const authorsText = book.authors.length > 0 ? book.authors.join(', ') : '';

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
            backgroundColor: palette.bg,
          }}
        >
          {/* Stylized hardcover backdrop shown immediately while cover streams or on fallback */}
          <div
            aria-hidden="true"
            className="relative flex h-full w-full flex-col justify-between p-3 pl-5"
            style={{
              backgroundColor: palette.bg,
              color: palette.text,
            }}
          >
            <div
              className="absolute inset-y-0 left-0 w-2.5"
              style={{ backgroundColor: palette.spine }}
            />
            <div
              className="flex h-full flex-col items-center justify-center gap-2 rounded border p-2 text-center"
              style={{ borderColor: `${palette.border}55` }}
            >
              {showImage && !imgLoaded ? (
                <Loader2
                  data-testid="cover-loading-spinner"
                  className="h-6 w-6 animate-spin opacity-85"
                  style={{ color: palette.border }}
                />
              ) : (
                <>
                  <BookOpen className="h-6 w-6 opacity-80" style={{ color: palette.border }} />
                  <span
                    className="font-display text-sm font-extrabold tracking-widest opacity-85"
                    style={{ color: palette.border }}
                  >
                    {getBookMonogram(book.title)}
                  </span>
                </>
              )}
            </div>
          </div>

          {showImage && (
            <>
              <img
                ref={imgRef}
                src={coverSrc!}
                alt={`${book.title} cover`}
                onError={() => setImgFailed(true)}
                onLoad={(e) => {
                  if (e.currentTarget.naturalWidth <= 1 || e.currentTarget.naturalHeight <= 1) {
                    setImgFailed(true);
                  } else {
                    setImgLoaded(true);
                  }
                }}
                className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
                  imgLoaded ? 'opacity-100' : 'opacity-0'
                }`}
                loading={priority ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority={priority ? 'high' : undefined}
              />
              {imgLoaded && (
                <div className="book-spine-overlay pointer-events-none absolute inset-0" aria-hidden="true" />
              )}
            </>
          )}

          {/* Top badges: custom badge and reading status ribbon */}
          {badge && (
            <div className="pointer-events-none absolute left-1.5 top-1.5 flex flex-wrap gap-1">
              {badge}
            </div>
          )}
          {statusRibbon && (
            <span
              data-status-ribbon={book.readingStatus}
              className="pointer-events-none absolute -right-[30px] top-[14px] w-[112px] rotate-45 py-1 text-center text-[10px] font-extrabold uppercase tracking-wider shadow-md"
              style={{
                background: statusRibbon.background,
                color: statusRibbon.color,
                borderTop: `1px solid ${statusRibbon.borderColor}`,
                borderBottom: `1px solid ${statusRibbon.borderColor}`,
                textShadow: '0 1px 1px rgba(0, 0, 0, 0.25)',
              }}
            >
              {statusRibbon.label}
            </span>
          )}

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

        <div className="mt-2 min-h-[2.35rem] px-0.5">
          <p className="line-clamp-1 text-xs font-bold leading-snug sm:text-sm">{book.title}</p>
          <p
            className="line-clamp-1 min-h-[1rem] text-[11px] leading-snug"
            style={{ color: 'var(--text-secondary)' }}
          >
            {authorsText || '\u00A0'}
          </p>
        </div>
      </button>

      {footerAction && <div className="mt-2">{footerAction}</div>}
    </motion.div>
  );
}
