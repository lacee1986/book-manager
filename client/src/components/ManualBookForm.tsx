import { useEffect, useId, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { BookPlus, Camera, X } from 'lucide-react';
import {
  languageDisplayName,
  normalizeIsbn,
  type Book,
  type BookPlacement,
  type ReadingStatus,
} from '@family-bookshelf/shared';
import { useProfile } from '../context/ProfileContext';
import { ApiError, api, type CreateBookInput } from '../lib/api';

export interface ManualBookFormProps {
  initialIsbn?: string;
  initialPlacement?: BookPlacement;
  onSaved: (book: Book) => void;
  onCancel: () => void;
}

const DEFAULT_LANGUAGE_CODES = ['en', 'hu', 'de', 'fr', 'es', 'it', 'ro', 'sk', 'pl', 'ja'];

const PLACEMENT_OPTIONS: Array<{ id: BookPlacement; label: string }> = [
  { id: 'owned', label: 'My Bookshelf' },
  { id: 'wishlist', label: 'Wishlist' },
];

const STATUS_OPTIONS: Array<{ id: ReadingStatus; label: string }> = [
  { id: 'unread', label: 'Unread' },
  { id: 'reading', label: 'Reading' },
  { id: 'finished', label: 'Finished' },
];

function parseAuthors(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Manual book entry form supporting full UTF-8 titles/authors (English, Hungarian, etc.),
 * language selection, series volume metadata, placement, and optional cover upload.
 */
export function ManualBookForm({
  initialIsbn = '',
  initialPlacement = 'owned',
  onSaved,
  onCancel,
}: ManualBookFormProps) {
  const { activeProfile } = useProfile();

  const titleId = useId();
  const authorsId = useId();
  const languageId = useId();
  const isbnId = useId();
  const seriesNameId = useId();
  const seriesNumberId = useId();
  const publishedYearId = useId();
  const notesId = useId();
  const coverInputId = useId();

  const languageOptions = useMemo(() => {
    const merged = new Set<string>(DEFAULT_LANGUAGE_CODES);
    for (const code of activeProfile?.readingLanguages ?? []) {
      const normalized = code.trim().toLowerCase();
      if (normalized) merged.add(normalized);
    }
    return Array.from(merged).map((code) => ({
      code,
      label: `${languageDisplayName(code)} (${code.toUpperCase()})`,
    }));
  }, [activeProfile?.readingLanguages]);

  const [title, setTitle] = useState('');
  const [authorsInput, setAuthorsInput] = useState('');
  const [placement, setPlacement] = useState<BookPlacement>(initialPlacement);
  const [readingStatus, setReadingStatus] = useState<ReadingStatus>('unread');
  const [language, setLanguage] = useState<string>(
    activeProfile?.readingLanguages[0]?.toLowerCase() || 'en'
  );
  const [isbn, setIsbn] = useState(initialIsbn);
  const [seriesName, setSeriesName] = useState('');
  const [seriesNumber, setSeriesNumber] = useState('');
  const [publishedYear, setPublishedYear] = useState('');
  const [notes, setNotes] = useState('');

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [uploadedCover, setUploadedCover] = useState<{ filename: string; url: string } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState(false);

  useEffect(() => {
    setIsbn(initialIsbn);
  }, [initialIsbn]);

  useEffect(() => {
    return () => {
      if (coverPreviewUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(coverPreviewUrl);
      }
    };
  }, [coverPreviewUrl]);

  const handleCoverChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    setCoverFile(file);
    setUploadedCover(null);
    if (file && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      setCoverPreviewUrl(URL.createObjectURL(file));
    } else {
      setCoverPreviewUrl(null);
    }
  };

  const submitBook = async (allowDuplicate: boolean) => {
    if (!activeProfile || submitting) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMessage('Book title is required.');
      return;
    }

    let parsedSeriesNumber: number | null = null;
    if (seriesNumber.trim() !== '') {
      const n = Number(seriesNumber.trim());
      if (!Number.isInteger(n) || n < 0) {
        setErrorMessage('Volume number must be a whole non-negative number.');
        return;
      }
      parsedSeriesNumber = n;
    }

    let parsedYear: number | null = null;
    if (publishedYear.trim() !== '') {
      const y = Number(publishedYear.trim());
      if (!Number.isInteger(y) || y < 0) {
        setErrorMessage('Published year must be a valid whole number.');
        return;
      }
      parsedYear = y;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setDuplicateConflict(false);

    try {
      let coverInfo = uploadedCover;
      if (coverFile && !coverInfo) {
        coverInfo = await api.uploadCover(coverFile);
        setUploadedCover(coverInfo);
      }

      const rawIsbn = isbn.trim();
      const cleanedIsbn = rawIsbn.replace(/[\s-]/g, '').toUpperCase();
      const normalizedIsbn13 = rawIsbn ? normalizeIsbn(rawIsbn) : null;

      const payload: CreateBookInput = {
        title: trimmedTitle,
        authors: parseAuthors(authorsInput),
        placement,
        readingStatus: placement === 'owned' ? readingStatus : 'unread',
        language: language.trim() || null,
        isbn13: normalizedIsbn13 ?? (cleanedIsbn.length === 13 ? cleanedIsbn : null),
        isbn10: cleanedIsbn.length === 10 ? cleanedIsbn : null,
        seriesName: seriesName.trim() || null,
        seriesNumber: parsedSeriesNumber,
        publishedYear: parsedYear,
        notes: notes.trim() || null,
        ...(coverInfo
          ? {
              localCoverFilename: coverInfo.filename,
              coverUrl: coverInfo.url,
            }
          : {}),
        ...(allowDuplicate ? { allowDuplicate: true } : {}),
      };

      const { book } = await api.createBook(activeProfile.id, payload);
      onSaved(book);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDuplicateConflict(true);
        setErrorMessage('This book is already on your shelf.');
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to save book');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submitBook(false);
  };

  return (
    <section
      className="theme-surface p-5 sm:p-6"
      aria-label="Add book manually"
    >
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
          >
            <BookPlus className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-extrabold sm:text-xl">Add Book Manually</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Enter any English, Hungarian, or international title with your own cover photo.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCancel}
          aria-label="Close manual entry form"
          className="rounded-xl p-2 transition"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-color)',
          }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-400/50 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-500"
        >
          <span>{errorMessage}</span>
          {duplicateConflict && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitBook(true)}
              className="rounded-lg px-3 py-1.5 text-xs font-extrabold"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-contrast)',
              }}
            >
              Add another copy
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label
              htmlFor={titleId}
              className="mb-1 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              Book Title *
            </label>
            <input
              id={titleId}
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. A Pál utcai fiúk"
              className="w-full rounded-xl px-3.5 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor={authorsId}
              className="mb-1 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              Author(s)
            </label>
            <input
              id={authorsId}
              type="text"
              value={authorsInput}
              onChange={(e) => setAuthorsInput(e.target.value)}
              placeholder="e.g. Molnár Ferenc"
              className="w-full rounded-xl px-3.5 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor={languageId}
              className="mb-1 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              Language
            </label>
            <select
              id={languageId}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full rounded-xl px-3.5 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            >
              {languageOptions.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-6">
          <div>
            <span
              className="mb-1.5 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              Add To
            </span>
            <div className="flex gap-2">
              {PLACEMENT_OPTIONS.map((option) => {
                const selected = placement === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setPlacement(option.id)}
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

          {placement === 'owned' && (
            <div>
              <span
                className="mb-1.5 block text-xs font-bold"
                style={{ color: 'var(--text-secondary)' }}
              >
                Reading Status
              </span>
              <div className="flex gap-2">
                {STATUS_OPTIONS.map((option) => {
                  const selected = readingStatus === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setReadingStatus(option.id)}
                      className="rounded-xl px-3 py-1.5 text-xs font-bold transition"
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
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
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
              placeholder="e.g. Ifjúsági klasszikusok"
              className="w-full rounded-xl px-3.5 py-2 text-sm outline-none"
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
              className="w-full rounded-xl px-3.5 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor={publishedYearId}
              className="mb-1 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              Published Year
            </label>
            <input
              id={publishedYearId}
              type="number"
              min="0"
              step="1"
              value={publishedYear}
              onChange={(e) => setPublishedYear(e.target.value)}
              placeholder="1907"
              className="w-full rounded-xl px-3.5 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor={isbnId}
              className="mb-1 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              ISBN (optional)
            </label>
            <input
              id={isbnId}
              type="text"
              value={isbn}
              onChange={(e) => setIsbn(e.target.value)}
              placeholder="9789631191233"
              className="w-full rounded-xl px-3.5 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>

          <div>
            <label
              htmlFor={coverInputId}
              className="mb-1 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              Cover Photo (optional)
            </label>
            <div className="flex items-center gap-3">
              <input
                id={coverInputId}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleCoverChange}
                className="sr-only"
              />
              <label
                htmlFor={coverInputId}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition"
                style={{
                  backgroundColor: 'var(--bg-surface-elevated)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <Camera className="h-4 w-4" />
                {coverFile ? 'Change Cover Photo' : 'Upload Cover Photo'}
              </label>
              {coverFile && (
                <span className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {coverFile.name}
                </span>
              )}
              {coverPreviewUrl && (
                <img
                  src={coverPreviewUrl}
                  alt="Selected cover preview"
                  className="h-10 w-7 rounded object-cover"
                />
              )}
            </div>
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
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Gift note, reading level, or edition details..."
            className="w-full rounded-xl px-3.5 py-2 text-sm outline-none"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="rounded-xl px-4 py-2 text-xs font-bold transition"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl px-5 py-2 text-xs font-extrabold transition disabled:opacity-60"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-contrast)',
            }}
          >
            {submitting ? 'Saving...' : 'Save Book'}
          </button>
        </div>
      </form>
    </section>
  );
}
