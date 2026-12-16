import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Loader2, Star, Trash2, X } from 'lucide-react';
import { languageDisplayName, type Book, type ReadingStatus } from '@family-bookshelf/shared';
import { api } from '../lib/api';
import { toFastCoverUrl } from '../lib/covers';
import { resolveBookCoverUrl } from './BookCoverCard';

export interface BookDetailModalProps {
  book: Book | null;
  onClose: () => void;
  onUpdated: (book: Book) => void;
  onDeleted: (bookId: string) => void;
}

const STATUS_OPTIONS: Array<{ id: ReadingStatus; label: string }> = [
  { id: 'unread', label: 'Unread' },
  { id: 'reading', label: 'Reading' },
  { id: 'finished', label: 'Finished' },
];

/**
 * Modal for inspecting and editing a book's reading status, rating, series metadata,
 * notes, cover photo, and deleting with two-step confirmation.
 */
export function BookDetailModal({ book, onClose, onUpdated, onDeleted }: BookDetailModalProps) {
  const titleId = useId();
  const seriesNameId = useId();
  const seriesNumberId = useId();
  const notesId = useId();
  const coverUploadId = useId();

  const [seriesName, setSeriesName] = useState('');
  const [seriesNumber, setSeriesNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const coverImgRef = useRef<HTMLImageElement | null>(null);

  const [busyAction, setBusyAction] = useState<'status' | 'rating' | 'details' | 'cover' | 'delete' | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  useEffect(() => {
    setConfirmingDelete(false);
    setErrorMessage(null);
    setSavedFeedback(null);
    setBusyAction(null);
  }, [book?.id]);

  useEffect(() => {
    if (!book) return;
    setSeriesName(book.seriesName ?? '');
    setSeriesNumber(book.seriesNumber != null ? String(book.seriesNumber) : '');
    setNotes(book.notes ?? '');
    setImgFailed(false);
  }, [book?.id, book?.seriesName, book?.seriesNumber, book?.notes, book?.coverUrl, book?.localCoverFilename]);

  useEffect(() => {
    if (!book) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [book, onClose]);

  const coverSrc = !book
    ? null
    : book.localCoverFilename?.trim()
      ? resolveBookCoverUrl(book)
      : (toFastCoverUrl(book.coverUrl, { highRes: true }) ?? resolveBookCoverUrl(book));

  useEffect(() => {
    setImgLoaded(false);
  }, [coverSrc]);

  useEffect(() => {
    const el = coverImgRef.current;
    if (el && el.complete && el.naturalWidth > 1 && el.naturalHeight > 1) {
      setImgLoaded(true);
    }
  }, [coverSrc]);

  if (!book) {
    return null;
  }

  const showCoverImage = Boolean(coverSrc) && !imgFailed;
  const authorsText = book.authors.length > 0 ? book.authors.join(', ') : 'Unknown Author';

  const handleStatusChange = async (nextStatus: ReadingStatus) => {
    if (busyAction) return;
    setErrorMessage(null);
    setSavedFeedback(null);
    setBusyAction('status');
    try {
      const { book: updated } = await api.updateBook(book.profileId, book.id, {
        readingStatus: nextStatus,
      });
      onUpdated(updated);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update reading status');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRatingChange = async (nextRating: number | null) => {
    if (busyAction) return;
    setErrorMessage(null);
    setSavedFeedback(null);
    setBusyAction('rating');
    try {
      const { book: updated } = await api.updateBook(book.profileId, book.id, {
        rating: nextRating,
      });
      onUpdated(updated);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update rating');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveDetails = async (event: FormEvent) => {
    event.preventDefault();
    if (busyAction) return;
    setErrorMessage(null);
    setSavedFeedback(null);

    const trimmedSeries = seriesName.trim();
    const trimmedNumber = seriesNumber.trim();
    let parsedSeriesNumber: number | null = null;
    if (trimmedNumber !== '') {
      const n = Number(trimmedNumber);
      if (!Number.isFinite(n) || n < 0) {
        setErrorMessage('Volume number must be a non-negative number.');
        return;
      }
      parsedSeriesNumber = n;
    }

    setBusyAction('details');
    try {
      const { book: updated } = await api.updateBook(book.profileId, book.id, {
        seriesName: trimmedSeries || null,
        seriesNumber: parsedSeriesNumber,
        notes: notes.trim() || null,
      });
      onUpdated(updated);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save book details');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCoverUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busyAction) return;

    setErrorMessage(null);
    setSavedFeedback(null);
    setBusyAction('cover');
    try {
      const uploaded = await api.uploadCover(file);
      const { book: updated } = await api.updateBook(book.profileId, book.id, {
        localCoverFilename: uploaded.filename,
        coverUrl: uploaded.url,
      });
      setImgFailed(false);
      onUpdated(updated);
      setSavedFeedback('Cover photo updated');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to upload cover photo');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (busyAction) return;
    setErrorMessage(null);
    setBusyAction('delete');
    try {
      await api.deleteBook(book.profileId, book.id);
      onDeleted(book.id);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete book');
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="theme-surface relative max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close book details"
          className="absolute right-4 top-4 rounded-xl p-2 transition"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-color)',
          }}
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex flex-col gap-6 sm:flex-row">
          {/* Cover Preview & Replacement */}
          <div className="flex w-full shrink-0 flex-col items-center sm:w-44">
            <div
              className="aspect-[2/3] w-36 overflow-hidden rounded-r-lg rounded-l-sm sm:w-full"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                border: 'var(--border-width) solid var(--border-color)',
                boxShadow: 'var(--card-shadow)',
              }}
            >
              {showCoverImage ? (
                <div className="relative h-full w-full">
                  {!imgLoaded && (
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 flex items-center justify-center"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      <Loader2 className="h-6 w-6 animate-spin opacity-80" />
                    </div>
                  )}
                  <img
                    ref={coverImgRef}
                    src={coverSrc!}
                    alt={`${book.title} cover`}
                    onLoad={(e) => {
                      if (e.currentTarget.naturalWidth <= 1 || e.currentTarget.naturalHeight <= 1) {
                        setImgFailed(true);
                      } else {
                        setImgLoaded(true);
                      }
                    }}
                    onError={() => setImgFailed(true)}
                    className={`h-full w-full object-cover transition-opacity duration-200 ${
                      imgLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                </div>
              ) : (
                <div className="flex h-full w-full flex-col justify-between p-4">
                  <span className="text-sm font-extrabold leading-snug">{book.title}</span>
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {authorsText}
                  </span>
                </div>
              )}
            </div>

            <input
              id={coverUploadId}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Replace cover photo"
              onChange={handleCoverUpload}
              className="sr-only"
            />
            <label
              htmlFor={coverUploadId}
              className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            >
              <Camera className="h-3.5 w-3.5" />
              {busyAction === 'cover' ? 'Uploading...' : 'Replace Cover'}
            </label>
          </div>

          {/* Metadata & Controls */}
          <div className="min-w-0 flex-1 space-y-5 pr-6 sm:pr-8">
            <div>
              <h2 id={titleId} className="text-xl font-extrabold leading-tight sm:text-2xl">
                {book.title}
              </h2>
              <p className="mt-1 text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                {authorsText}
              </p>

              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {book.language && (
                  <span
                    className="rounded-full px-2.5 py-0.5 font-semibold"
                    style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
                  >
                    {languageDisplayName(book.language)}
                  </span>
                )}
                {book.publishedYear && (
                  <span
                    className="rounded-full px-2.5 py-0.5 font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {book.publishedYear}
                  </span>
                )}
                {(book.isbn13 || book.isbn10) && (
                  <span
                    className="rounded-full px-2.5 py-0.5 font-mono text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    ISBN {book.isbn13 ?? book.isbn10}
                  </span>
                )}
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-red-400/50 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500"
              >
                {errorMessage}
              </div>
            )}

            {savedFeedback && (
              <p
                role="status"
                className="rounded-xl px-3 py-1.5 text-xs font-bold"
                style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
              >
                {savedFeedback}
              </p>
            )}

            {/* Status Toggle */}
            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                Reading Status
              </span>
              <div className="flex flex-wrap gap-2">
                {STATUS_OPTIONS.map((option) => {
                  const selected = book.readingStatus === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      disabled={busyAction !== null}
                      onClick={() => void handleStatusChange(option.id)}
                      className="rounded-xl px-3.5 py-1.5 text-xs font-bold transition"
                      style={{
                        backgroundColor: selected
                          ? 'var(--accent-primary)'
                          : 'var(--bg-surface-elevated)',
                        color: selected ? 'var(--accent-contrast)' : 'var(--text-primary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 1-5 Star Rating */}
            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                Your Rating
              </span>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = (book.rating ?? 0) >= star;
                  return (
                    <button
                      key={star}
                      type="button"
                      aria-label={`Rate ${star} ${star === 1 ? 'star' : 'stars'}`}
                      aria-pressed={active}
                      disabled={busyAction !== null}
                      onClick={() => void handleRatingChange(star)}
                      className="rounded-lg p-1.5 transition"
                      style={{
                        backgroundColor: 'var(--bg-surface-elevated)',
                        color: active ? 'var(--accent-secondary)' : 'var(--text-secondary)',
                      }}
                    >
                      <Star
                        className="h-5 w-5"
                        fill={active ? 'currentColor' : 'none'}
                      />
                    </button>
                  );
                })}
                {book.rating != null && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleRatingChange(null)}
                    className="ml-2 text-xs font-semibold underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Series & Notes Form */}
            <form onSubmit={handleSaveDetails} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor={seriesNameId}
                    className="mb-1 block text-xs font-bold"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Series Name
                  </label>
                  <input
                    id={seriesNameId}
                    type="text"
                    value={seriesName}
                    onChange={(e) => setSeriesName(e.target.value)}
                    placeholder="e.g. Harry Potter"
                    className="w-full rounded-xl px-3 py-2 text-sm outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-color)',
                    }}
                  />
                </div>
                <div>
                  <label
                    htmlFor={seriesNumberId}
                    className="mb-1 block text-xs font-bold"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Volume #
                  </label>
                  <input
                    id={seriesNumberId}
                    type="number"
                    min="0"
                    step="1"
                    value={seriesNumber}
                    onChange={(e) => setSeriesNumber(e.target.value)}
                    placeholder="1"
                    className="w-full rounded-xl px-3 py-2 text-sm outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-color)',
                    }}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor={notesId}
                  className="mb-1 block text-xs font-bold"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Notes
                </label>
                <textarea
                  id={notesId}
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Favorite parts, who gave it to you, or reading thoughts..."
                  className="w-full rounded-xl px-3 py-2 text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface-elevated)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-color)',
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="rounded-xl px-4 py-2 text-sm font-bold transition"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  {busyAction === 'details' ? 'Saving...' : 'Save Details'}
                </button>

                {/* Two-step Delete Confirmation */}
                {!confirmingDelete ? (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmingDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-red-500 transition hover:bg-red-500/10"
                    style={{ border: '1px solid rgba(239, 68, 68, 0.35)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Book
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleConfirmDelete()}
                      className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-red-700"
                    >
                      {busyAction === 'delete' ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => setConfirmingDelete(false)}
                      className="rounded-xl px-3 py-2 text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-surface-elevated)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </form>

            {book.description && (
              <div className="border-t pt-3" style={{ borderColor: 'var(--border-color)' }}>
                <p className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--text-secondary)' }}>
                  About This Book
                </p>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {book.description}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
