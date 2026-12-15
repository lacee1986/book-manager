import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  BookPlus,
  Check,
  CopyPlus,
  Heart,
  Plus,
  Search,
  Sparkles,
  Users,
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

function CandidateCover({ title, coverUrl }: { title: string; coverUrl: string | null }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [coverUrl]);

  if (coverUrl && !failed) {
    return (
      <img
        src={coverUrl}
        alt={`${title} cover`}
        onError={() => setFailed(true)}
        className="h-32 w-22 shrink-0 rounded-lg object-cover shadow-sm"
      />
    );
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
      <section className="theme-surface space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
            >
              <Sparkles className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-extrabold sm:text-2xl">Scan &amp; Add Books</h1>
              <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                Search English, Hungarian, or international books, scan an ISBN, or add manually
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowManualForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition sm:text-sm"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
            }}
          >
            <BookPlus className="h-4 w-4" />
            Add Manually
          </button>
        </div>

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
              placeholder="Search by title, author, or ISBN (e.g. A Pál utcai fiúk, Harry Potter)..."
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

        <BarcodeScanner onIsbnDetected={handleIsbnDetected} />
      </section>

      {showManualForm && (
        <ManualBookForm
          initialIsbn={lastIsbn}
          onSaved={handleManualSaved}
          onCancel={() => setShowManualForm(false)}
        />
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
                  <CandidateCover title={candidate.title} coverUrl={candidate.coverUrl} />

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
                          <span
                            className="rounded-full px-2 py-0.5 font-semibold"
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

      {celebrationMessage && (
        <CelebrationPop
          message={celebrationMessage}
          onDone={() => setCelebrationMessage(null)}
        />
      )}
    </div>
  );
}
