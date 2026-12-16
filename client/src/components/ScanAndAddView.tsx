import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  BookPlus,
  Check,
  CopyPlus,
  Heart,
  Loader2,
  Plus,
  Search,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  languageDisplayName,
  normalizeIsbn,
  type AnnotatedBookCandidate,
  type Book,
  type BookPlacement,
  type DuplicateInfo,
} from '@family-bookshelf/shared';
import { useProfile } from '../context/ProfileContext';
import { ApiError, api, type CreateBookInput } from '../lib/api';
import { toFastCoverUrl } from '../lib/covers';
import { BarcodeScanner } from './BarcodeScanner';
import { CelebrationPop } from './CelebrationPop';
import { ManualBookForm } from './ManualBookForm';

export interface ScanAndAddViewProps {
  onBookAdded?: (book: Book) => void;
}

function resolveBadgeText(duplicate: DuplicateInfo): string | null {
  if (duplicate.status === 'none') return null;
  if (duplicate.badge) return duplicate.badge;
  if (duplicate.status === 'owned') return 'Already on your shelf!';
  if (duplicate.status === 'translation_owned') {
    const lang = duplicate.ownedLanguage ? languageDisplayName(duplicate.ownedLanguage) : 'another language';
    return `You own this in ${lang}`;
  }
  if (duplicate.status === 'wishlist') return 'On your wishlist';
  if (duplicate.status === 'family_owned') {
    return `Owned by ${duplicate.ownerName || 'Family'}`;
  }
  return null;
}

function DuplicateBadge({ duplicate }: { duplicate: DuplicateInfo }) {
  const text = resolveBadgeText(duplicate);
  if (!text) return null;

  if (duplicate.status === 'owned') {
    return (
      <span
        data-duplicate-status="owned"
        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-extrabold text-emerald-700 dark:text-emerald-300"
      >
        <Check className="h-3.5 w-3.5" />
        {text}
      </span>
    );
  }

  if (duplicate.status === 'translation_owned') {
    return (
      <span
        data-duplicate-status="translation_owned"
        className="inline-flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-xs font-extrabold text-amber-700 dark:text-amber-300"
      >
        <AlertTriangle className="h-3.5 w-3.5" />
        {text}
      </span>
    );
  }

  if (duplicate.status === 'wishlist') {
    return (
      <span
        data-duplicate-status="wishlist"
        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-extrabold"
        style={{
          backgroundColor: 'var(--badge-bg)',
          color: 'var(--badge-text)',
          borderColor: 'var(--border-color)',
        }}
      >
        <Heart className="h-3.5 w-3.5" />
        {text}
      </span>
    );
  }

  return (
    <span
      data-duplicate-status="family_owned"
      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold"
      style={{
        backgroundColor: 'var(--bg-surface-elevated)',
        color: 'var(--text-secondary)',
        borderColor: 'var(--border-color)',
      }}
    >
      <Users className="h-3.5 w-3.5" />
      {text}
    </span>
  );
}

function CandidateCover({
  title,
  coverUrl,
  onZoom,
}: {
  title: string;
  coverUrl: string | null;
  onZoom?: () => void;
}) {
  const fastSrc = toFastCoverUrl(coverUrl);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [fastSrc]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 1 && el.naturalHeight > 1) {
        setLoaded(true);
      } else if (el.naturalWidth === 1 || el.naturalHeight === 1) {
        setFailed(true);
      }
    }
  }, [fastSrc]);

  if (fastSrc && !failed) {
    const visual = (
      <div
        className="relative h-32 w-22 shrink-0 overflow-hidden rounded-r-lg rounded-l-sm shadow-sm"
        style={{
          backgroundColor: 'var(--bg-surface-elevated)',
          border: '1px solid var(--border-color)',
        }}
      >
        {!loaded && (
          <div
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center"
            style={{ color: 'var(--accent-primary)' }}
          >
            <Loader2 data-testid="cover-loading-spinner" className="h-5 w-5 animate-spin opacity-80" />
          </div>
        )}
        <img
          ref={imgRef}
          src={fastSrc}
          alt={`${title} cover`}
          onError={() => setFailed(true)}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth <= 1 || e.currentTarget.naturalHeight <= 1) {
              setFailed(true);
            } else {
              setLoaded(true);
            }
          }}
          loading="lazy"
          decoding="async"
          className={`h-full w-full object-cover transition-all duration-200 group-hover/cover:scale-[1.03] ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </div>
    );

    if (onZoom) {
      return (
        <button
          type="button"
          onClick={onZoom}
          aria-label={`Zoom cover for ${title}`}
          className="group/cover relative h-32 w-22 shrink-0 cursor-zoom-in rounded-r-lg rounded-l-sm focus:outline-none focus-visible:ring-2"
        >
          {visual}
          {loaded && (
            <div className="book-spine-overlay pointer-events-none absolute inset-0 rounded-r-lg rounded-l-sm" aria-hidden="true" />
          )}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full opacity-85 shadow-sm transition group-hover/cover:opacity-100"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
            }}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </span>
        </button>
      );
    }

    return visual;
  }

  return (
    <div
      aria-hidden="true"
      className="flex h-32 w-22 shrink-0 flex-col justify-between rounded-lg p-2.5 shadow-sm"
      style={{
        backgroundColor: 'var(--bg-surface-elevated)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-primary)',
      }}
    >
      <BookOpen className="h-4 w-4 opacity-70" />
      <span className="line-clamp-3 text-[11px] font-extrabold leading-tight">{title}</span>
    </div>
  );
}

function SearchCoverZoomModal({
  candidate,
  isBusy,
  anyBusy,
  onClose,
  onAddToShelf,
  onAddAnotherCopy,
  onAddToWishlist,
  onGotIt,
}: {
  candidate: AnnotatedBookCandidate | null;
  isBusy: boolean;
  anyBusy: boolean;
  onClose: () => void;
  onAddToShelf: () => void;
  onAddAnotherCopy: () => void;
  onAddToWishlist: () => void;
  onGotIt: () => void;
}) {
  const titleId = useId();
  const [highResFailed, setHighResFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const displaySrc = candidate?.coverUrl
    ? toFastCoverUrl(candidate.coverUrl, { highRes: !highResFailed })
    : null;

  useEffect(() => {
    setHighResFailed(false);
    setLoaded(false);
  }, [candidate?.coverUrl]);

  useEffect(() => {
    setLoaded(false);
  }, [displaySrc]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 1 && el.naturalHeight > 1) {
      setLoaded(true);
    }
  }, [displaySrc]);

  useEffect(() => {
    if (!candidate) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [candidate, onClose]);

  if (!candidate || !displaySrc) {
    return null;
  }

  const dup = candidate.duplicate;
  const isOwned = dup.status === 'owned';
  const isWishlist = dup.status === 'wishlist';
  const authorsText =
    candidate.authors.length > 0 ? candidate.authors.join(', ') : 'Unknown Author';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="theme-surface relative max-h-[90vh] w-full max-w-lg overflow-y-auto p-5 sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close cover zoom"
          className="absolute right-4 top-4 rounded-xl p-2 transition"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-color)',
          }}
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col items-center gap-5 pt-2 sm:flex-row sm:items-start">
          <div
            className="relative aspect-[2/3] w-52 shrink-0 overflow-hidden rounded-r-xl rounded-l-sm shadow-lg sm:w-56"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              border: 'var(--border-width) solid var(--border-color)',
            }}
          >
            {!loaded && (
              <div
                aria-hidden="true"
                className="absolute inset-0 flex items-center justify-center"
                style={{ color: 'var(--accent-primary)' }}
              >
                <Loader2 className="h-6 w-6 animate-spin opacity-80" />
              </div>
            )}
            <img
              ref={imgRef}
              src={displaySrc}
              alt={`${candidate.title} large cover`}
              onLoad={(e) => {
                if (e.currentTarget.naturalWidth > 1 && e.currentTarget.naturalHeight > 1) {
                  setLoaded(true);
                } else if (!highResFailed) {
                  setHighResFailed(true);
                }
              }}
              onError={() => {
                if (!highResFailed) {
                  setHighResFailed(true);
                }
              }}
              className={`h-full w-full object-cover transition-opacity duration-200 ${
                loaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
            {loaded && (
              <div className="book-spine-overlay pointer-events-none absolute inset-0" aria-hidden="true" />
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
            <div className="space-y-2 pr-6">
              {dup.status !== 'none' && <DuplicateBadge duplicate={dup} />}
              <h2 id={titleId} className="font-display text-xl font-bold leading-snug">
                {candidate.title}
              </h2>
              <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                {authorsText}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                {candidate.language && (
                  <span
                    className="rounded-full px-2.5 py-0.5 font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {languageDisplayName(candidate.language)}
                  </span>
                )}
                {candidate.publishedYear && (
                  <span
                    className="rounded-full px-2.5 py-0.5 font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {candidate.publishedYear}
                  </span>
                )}
                {candidate.seriesName && (
                  <span
                    className="rounded-full px-2.5 py-0.5 font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {candidate.seriesName}
                    {candidate.seriesNumber != null ? ` #${candidate.seriesNumber}` : ''}
                  </span>
                )}
              </div>

              {candidate.description && (
                <p
                  className="line-clamp-4 pt-1 text-xs leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {candidate.description}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isWishlist ? (
                <button
                  type="button"
                  disabled={anyBusy}
                  onClick={onGotIt}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  <Check className="h-3.5 w-3.5" />
                  {isBusy ? 'Moving...' : 'Got it!'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isOwned || anyBusy}
                    onClick={onAddToShelf}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      color: 'var(--accent-contrast)',
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {isBusy ? 'Adding...' : 'Add to Shelf'}
                  </button>

                  {isOwned ? (
                    <button
                      type="button"
                      disabled={anyBusy}
                      onClick={onAddAnotherCopy}
                      className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--bg-surface-elevated)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                      Add another copy
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={anyBusy}
                      onClick={onAddToWishlist}
                      className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--bg-surface-elevated)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <Heart className="h-3.5 w-3.5" />
                      Add to Wishlist
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function buildCreateBookPayload(
  candidate: AnnotatedBookCandidate,
  placement: BookPlacement,
  allowDuplicate: boolean
): CreateBookInput {
  return {
    title: candidate.title,
    authors: candidate.authors,
    placement,
    readingStatus: 'unread',
    isbn13: candidate.isbn13,
    isbn10: candidate.isbn10,
    workKey: candidate.workKey,
    language: candidate.language,
    seriesName: candidate.seriesName,
    seriesNumber: candidate.seriesNumber,
    coverUrl: candidate.coverUrl,
    description: candidate.description,
    publishedYear: candidate.publishedYear,
    subjects: candidate.subjects,
    ...(allowDuplicate ? { allowDuplicate: true } : {}),
  };
}

/**
 * Scan & Add workspace combining international book search, Duplicate Guard badges,
 * HTTPS/HTTP-safe barcode scanning, and manual book creation.
 */
export function ScanAndAddView({ onBookAdded }: ScanAndAddViewProps) {
  const { activeProfile } = useProfile();
  const searchInputId = useId();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AnnotatedBookCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyIndex, setBusyIndex] = useState<number | null>(null);
  const [showManualForm, setShowManualForm] = useState(false);
  const [lastIsbn, setLastIsbn] = useState('');
  const [celebrationMessage, setCelebrationMessage] = useState<string | null>(null);
  const [zoomIndex, setZoomIndex] = useState<number | null>(null);

  const requestCounterRef = useRef(0);
  const onBookAddedRef = useRef(onBookAdded);
  onBookAddedRef.current = onBookAdded;

  const profileId = activeProfile?.id;

  useEffect(() => {
    requestCounterRef.current += 1;
    setQuery('');
    setLastIsbn('');
    setResults([]);
    setWarnings([]);
    setHasSearched(false);
    setSearching(false);
    setSearchError(null);
    setActionError(null);
    setShowManualForm(false);
    setCelebrationMessage(null);
    setZoomIndex(null);
  }, [profileId]);

  const runSearch = useCallback(
    async (rawQuery: string, forceIsbn = false) => {
      if (!profileId) return;
      const trimmed = rawQuery.trim();
      if (!trimmed) return;

      const requestId = ++requestCounterRef.current;
      setSearching(true);
      setSearchError(null);
      setActionError(null);
      setZoomIndex(null);
      setHasSearched(true);

      const normalizedIsbn = normalizeIsbn(trimmed);
      setLastIsbn(normalizedIsbn ?? '');

      try {
        const res =
          forceIsbn || normalizedIsbn
            ? await api.lookupIsbn(profileId, normalizedIsbn ?? trimmed)
            : await api.searchBooks(profileId, trimmed);

        if (requestId !== requestCounterRef.current) return;
        setResults(res.results);
        setWarnings(res.warnings ?? []);
      } catch (err) {
        if (requestId !== requestCounterRef.current) return;
        setResults([]);
        setWarnings([]);
        setSearchError(
          err instanceof Error ? err.message : 'Book search failed. You can still add books manually.'
        );
      } finally {
        if (requestId === requestCounterRef.current) {
          setSearching(false);
        }
      }
    },
    [profileId]
  );

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    void runSearch(query, false);
  };

  const handleIsbnDetected = useCallback(
    (isbn: string) => {
      setLastIsbn(isbn);
      setQuery(isbn);
      setShowManualForm(false);
      void runSearch(isbn, true);
    },
    [runSearch]
  );

  const handleAddCandidate = async (
    idx: number,
    placement: BookPlacement,
    allowDuplicate = false
  ) => {
    if (!activeProfile || busyIndex !== null) return;
    const candidate = results[idx];
    if (!candidate) return;

    setBusyIndex(idx);
    setActionError(null);
    try {
      const payload = buildCreateBookPayload(candidate, placement, allowDuplicate);
      const { book } = await api.createBook(activeProfile.id, payload);

      setResults((prev) =>
        prev.map((item, i) =>
          i === idx
            ? {
                ...item,
                duplicate:
                  placement === 'owned'
                    ? {
                        status: 'owned',
                        badge: 'Already on your shelf!',
                        existingBookId: book.id,
                        ownerName: activeProfile.name,
                        ownedLanguage: book.language,
                      }
                    : {
                        status: 'wishlist',
                        badge: 'On your wishlist',
                        existingBookId: book.id,
                        ownerName: activeProfile.name,
                      },
              }
            : item
        )
      );

      setCelebrationMessage(
        placement === 'owned'
          ? `"${book.title}" added to your bookshelf!`
          : `"${book.title}" added to your wishlist!`
      );
      onBookAddedRef.current?.(book);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setResults((prev) =>
          prev.map((item, i) =>
            i === idx
              ? {
                  ...item,
                  duplicate: {
                    status: 'owned',
                    badge: 'Already on your shelf!',
                    ownerName: activeProfile.name,
                  },
                }
              : item
          )
        );
      } else {
        setActionError(err instanceof Error ? err.message : 'Could not add this book');
      }
    } finally {
      setBusyIndex(null);
    }
  };

  const handleGotIt = async (idx: number) => {
    if (!activeProfile || busyIndex !== null) return;
    const candidate = results[idx];
    if (!candidate) return;

    const existingBookId = candidate.duplicate.existingBookId;
    if (!existingBookId) {
      await handleAddCandidate(idx, 'owned', false);
      return;
    }

    setBusyIndex(idx);
    setActionError(null);
    try {
      const { book } = await api.markGotIt(activeProfile.id, existingBookId);
      setResults((prev) =>
        prev.map((item, i) =>
          i === idx
            ? {
                ...item,
                duplicate: {
                  status: 'owned',
                  badge: 'Already on your shelf!',
                  existingBookId: book.id,
                  ownerName: activeProfile.name,
                  ownedLanguage: book.language,
                },
              }
            : item
        )
      );
      setCelebrationMessage(`"${book.title}" moved to your bookshelf!`);
      onBookAddedRef.current?.(book);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not move book from wishlist');
    } finally {
      setBusyIndex(null);
    }
  };

  const handleManualSaved = (book: Book) => {
    setShowManualForm(false);
    setCelebrationMessage(
      book.placement === 'owned'
        ? `"${book.title}" added to your bookshelf!`
        : `"${book.title}" added to your wishlist!`
    );
    onBookAddedRef.current?.(book);
  };

  if (!activeProfile) {
    return null;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <section className="theme-surface space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold sm:text-2xl">Add Books</h1>
            <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
              Find books by title, author, series, or ISBN — or enter one yourself.
            </p>
          </div>

          <div
            className="inline-flex rounded-xl p-1"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              border: '1px solid var(--border-color)',
            }}
          >
            <button
              type="button"
              aria-pressed={!showManualForm}
              onClick={() => setShowManualForm(false)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition"
              style={{
                backgroundColor: !showManualForm ? 'var(--accent-primary)' : 'transparent',
                color: !showManualForm ? 'var(--accent-contrast)' : 'var(--text-secondary)',
              }}
            >
              <Search className="h-3.5 w-3.5" />
              Search Catalog
            </button>
            <button
              type="button"
              aria-pressed={showManualForm}
              onClick={() => setShowManualForm(true)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition"
              style={{
                backgroundColor: showManualForm ? 'var(--accent-primary)' : 'transparent',
                color: showManualForm ? 'var(--accent-contrast)' : 'var(--text-secondary)',
              }}
            >
              <BookPlus className="h-3.5 w-3.5" />
              Add Manually
            </button>
          </div>
        </div>

        {!showManualForm && (
          <>
            <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2">
              <div className="min-w-[220px] flex-1">
                <label htmlFor={searchInputId} className="sr-only">
                  Search books by title, author, or ISBN
                </label>
                <input
                  id={searchInputId}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search title, author, series, or ISBN (e.g. Dog Man, Harry Potter)..."
                  className="w-full rounded-xl px-4 py-2.5 text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface-elevated)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>
              <button
                type="submit"
                disabled={searching || !query.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-extrabold transition disabled:opacity-60 sm:text-sm"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-contrast)',
                }}
              >
                <Search className="h-4 w-4" />
                {searching ? 'Searching...' : 'Search'}
              </button>
            </form>

            <div
              className="mobile-tablet-only border-t pt-4"
              style={{ borderColor: 'var(--border-color)' }}
              data-testid="barcode-scanner-container"
            >
              <BarcodeScanner onIsbnDetected={handleIsbnDetected} />
            </div>
          </>
        )}
      </section>

      {showManualForm && (
        <ManualBookForm
          initialIsbn={lastIsbn}
          onSaved={handleManualSaved}
          onCancel={() => setShowManualForm(false)}
        />
      )}

      {!showManualForm && !hasSearched && !searching && !searchError && (
        <div className="theme-surface flex flex-col items-center gap-3 p-6 text-center sm:p-8">
          <BookOpen className="h-8 w-8" style={{ color: 'var(--accent-primary)' }} />
          <p className="text-sm font-extrabold sm:text-base">
            Check if you already own a book before adding it
          </p>
          <p className="max-w-lg text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Search Open Library &amp; Google Books by title, series, author, or ISBN. Already-owned books and translations are flagged automatically.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <span className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
              Try:
            </span>
            {['Dog Man', 'Harry Potter', 'Diary of a Wimpy Kid'].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setQuery(sample);
                  void runSearch(sample, false);
                }}
                className="rounded-full px-3 py-1 text-xs font-bold transition hover:opacity-85"
                style={{
                  backgroundColor: 'var(--badge-bg)',
                  color: 'var(--badge-text)',
                }}
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
        >
          {warnings.join(' • ')}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-400/50 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-500"
        >
          {actionError}
        </div>
      )}

      {searchError && (
        <div role="alert" className="theme-surface space-y-3 p-6 text-center">
          <p className="text-sm font-bold text-red-500">{searchError}</p>
          <button
            type="button"
            onClick={() => setShowManualForm(true)}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-contrast)',
            }}
          >
            <Plus className="h-4 w-4" />
            Add Book Manually
          </button>
        </div>
      )}

      {searching && (
        <div className="theme-surface p-8 text-center text-sm font-semibold">
          Searching book catalogs...
        </div>
      )}

      {!searching && hasSearched && !searchError && results.length === 0 && (
        <div className="theme-surface flex flex-col items-center gap-3 p-8 text-center">
          <BookOpen className="h-9 w-9" style={{ color: 'var(--accent-primary)' }} />
          <p className="text-base font-extrabold">No matching books found</p>
          <p className="max-w-md text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            Try another spelling or add the book directly with your own title and cover photo.
          </p>
          <button
            type="button"
            onClick={() => setShowManualForm(true)}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-contrast)',
            }}
          >
            <BookPlus className="h-4 w-4" />
            Add Book Manually
          </button>
        </div>
      )}

      {!searching && results.length > 0 && (
        <section className="space-y-4" aria-label="Search results">
          <h2 className="text-sm font-extrabold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
            Results ({results.length})
          </h2>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {results.map((candidate, idx) => {
              const dup = candidate.duplicate;
              const isOwned = dup.status === 'owned';
              const isWishlist = dup.status === 'wishlist';
              const isBusy = busyIndex === idx;
              const authorsText =
                candidate.authors.length > 0 ? candidate.authors.join(', ') : 'Unknown Author';

              return (
                <article
                  key={`${candidate.isbn13 ?? candidate.workKey ?? candidate.title}-${idx}`}
                  data-testid={`candidate-card-${idx}`}
                  className="theme-surface flex gap-4 p-4"
                >
                  <CandidateCover
                    title={candidate.title}
                    coverUrl={candidate.coverUrl}
                    onZoom={candidate.coverUrl ? () => setZoomIndex(idx) : undefined}
                  />

                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="text-base font-extrabold leading-snug">
                          {candidate.title}
                        </h3>
                      </div>

                      <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {authorsText}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {candidate.language && (
                          <span
                            className="rounded-full px-2 py-0.5 font-bold"
                            style={{
                              backgroundColor: 'var(--bg-surface-elevated)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {languageDisplayName(candidate.language)}
                          </span>
                        )}
                        {candidate.publishedYear && (
                          <span
                            className="rounded-full px-2 py-0.5 font-semibold"
                            style={{
                              backgroundColor: 'var(--bg-surface-elevated)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {candidate.publishedYear}
                          </span>
                        )}
                        {candidate.seriesName && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuery(candidate.seriesName!);
                              void runSearch(candidate.seriesName!, false);
                            }}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold transition hover:opacity-85"
                            style={{
                              backgroundColor: 'var(--badge-bg)',
                              color: 'var(--badge-text)',
                            }}
                          >
                            See {candidate.seriesName} series
                          </button>
                        )}
                        {candidate.authors[0] &&
                          candidate.authors[0].trim().toLowerCase() !== 'unknown author' && (
                            <button
                              type="button"
                              onClick={() => {
                                const author = candidate.authors[0].trim();
                                setQuery(author);
                                void runSearch(author, false);
                              }}
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold transition hover:opacity-85"
                              style={{
                                backgroundColor: 'var(--bg-surface-elevated)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border-color)',
                              }}
                            >
                              More by {candidate.authors[0].trim()}
                            </button>
                          )}
                      </div>

                      {dup.status !== 'none' && (
                        <div className="pt-1">
                          <DuplicateBadge duplicate={dup} />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {isWishlist ? (
                        <button
                          type="button"
                          disabled={busyIndex !== null}
                          onClick={() => void handleGotIt(idx)}
                          className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition disabled:opacity-60"
                          style={{
                            backgroundColor: 'var(--accent-primary)',
                            color: 'var(--accent-contrast)',
                          }}
                        >
                          <Check className="h-3.5 w-3.5" />
                          {isBusy ? 'Moving...' : 'Got it!'}
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isOwned || busyIndex !== null}
                            onClick={() => void handleAddCandidate(idx, 'owned', false)}
                            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--accent-primary)',
                              color: 'var(--accent-contrast)',
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {isBusy ? 'Adding...' : 'Add to Shelf'}
                          </button>

                          {isOwned ? (
                            <button
                              type="button"
                              disabled={busyIndex !== null}
                              onClick={() => void handleAddCandidate(idx, 'owned', true)}
                              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition disabled:opacity-60"
                              style={{
                                backgroundColor: 'var(--bg-surface-elevated)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--border-color)',
                              }}
                            >
                              <CopyPlus className="h-3.5 w-3.5" />
                              Add another copy
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyIndex !== null}
                              onClick={() => void handleAddCandidate(idx, 'wishlist', false)}
                              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition disabled:opacity-60"
                              style={{
                                backgroundColor: 'var(--bg-surface-elevated)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--border-color)',
                              }}
                            >
                              <Heart className="h-3.5 w-3.5" />
                              Add to Wishlist
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <SearchCoverZoomModal
        candidate={zoomIndex !== null ? (results[zoomIndex] ?? null) : null}
        isBusy={zoomIndex !== null && busyIndex === zoomIndex}
        anyBusy={busyIndex !== null}
        onClose={() => setZoomIndex(null)}
        onAddToShelf={() => {
          if (zoomIndex !== null) void handleAddCandidate(zoomIndex, 'owned', false);
        }}
        onAddAnotherCopy={() => {
          if (zoomIndex !== null) void handleAddCandidate(zoomIndex, 'owned', true);
        }}
        onAddToWishlist={() => {
          if (zoomIndex !== null) void handleAddCandidate(zoomIndex, 'wishlist', false);
        }}
        onGotIt={() => {
          if (zoomIndex !== null) void handleGotIt(zoomIndex);
        }}
      />

      {celebrationMessage && (
        <CelebrationPop
          message={celebrationMessage}
          onDone={() => setCelebrationMessage(null)}
        />
      )}
    </div>
  );
}
