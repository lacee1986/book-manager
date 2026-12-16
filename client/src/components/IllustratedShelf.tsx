import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { BookOpen, Layers, Plus, Search, X } from 'lucide-react';
import { normalizeText, type Book, type ReadingStatus } from '@family-bookshelf/shared';
import { useProfile } from '../context/ProfileContext';
import { api } from '../lib/api';
import { BookCoverCard } from './BookCoverCard';
import { BookDetailModal } from './BookDetailModal';

export interface IllustratedShelfProps {
  onOpenAdd: () => void;
  onBooksCountChange?: (count: number) => void;
}

type ShelfFilter = 'all' | 'reading' | 'finished' | 'series';

type ShelfSlot =
  | { kind: 'book'; book: Book }
  | { kind: 'missing'; key: string; volumeNumber: number; seriesName: string }
  | { kind: 'add'; key: string };

interface SeriesGroup {
  key: string;
  seriesName: string;
  slots: ShelfSlot[];
  ownedCount: number;
}

const FILTER_OPTIONS: Array<{ id: ShelfFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'reading', label: 'Reading' },
  { id: 'finished', label: 'Finished' },
  { id: 'series', label: 'Series' },
];

const MAX_GAP_SLOTS_PER_JUMP = 20;

function getColumnsForWidth(width: number): number {
  if (width < 640) return 2;
  if (width < 768) return 3;
  if (width < 1024) return 4;
  return 5;
}

function useShelfColumns(): number {
  const [columns, setColumns] = useState<number>(() =>
    typeof window !== 'undefined' ? getColumnsForWidth(window.innerWidth) : 4
  );

  useEffect(() => {
    const handleResize = () => {
      setColumns(getColumnsForWidth(window.innerWidth));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return columns;
}

function chunkSlots<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [];
  const safeSize = Math.max(1, size);
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

function matchesSearch(book: Book, queryNorm: string): boolean {
  if (!queryNorm) return true;
  const titleMatch = normalizeText(book.title).includes(queryNorm);
  if (titleMatch) return true;

  const authorMatch = book.authors.some((author) => normalizeText(author).includes(queryNorm));
  if (authorMatch) return true;

  if (book.seriesName && normalizeText(book.seriesName).includes(queryNorm)) {
    return true;
  }

  const compactQuery = queryNorm.replace(/\s+/g, '');
  if (book.isbn13 && book.isbn13.toLowerCase().includes(compactQuery)) return true;
  if (book.isbn10 && book.isbn10.toLowerCase().includes(compactQuery)) return true;

  return false;
}

function matchesFilter(book: Book, filter: ShelfFilter): boolean {
  switch (filter) {
    case 'reading':
      return book.readingStatus === ('reading' satisfies ReadingStatus);
    case 'finished':
      return book.readingStatus === ('finished' satisfies ReadingStatus);
    case 'series':
      return Boolean(book.seriesName && book.seriesName.trim().length > 0);
    case 'all':
    default:
      return true;
  }
}

function buildSeriesView(books: Book[]): { groups: SeriesGroup[]; standalone: Book[] } {
  const map = new Map<string, { seriesName: string; books: Book[] }>();
  const standalone: Book[] = [];

  for (const book of books) {
    const rawSeries = book.seriesName?.trim();
    if (!rawSeries) {
      standalone.push(book);
      continue;
    }
    const key = normalizeText(rawSeries) || rawSeries.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.books.push(book);
    } else {
      map.set(key, { seriesName: rawSeries, books: [book] });
    }
  }

  const groups: SeriesGroup[] = [];
  for (const [key, entry] of map.entries()) {
    const sorted = [...entry.books].sort((a, b) => {
      const aNum = a.seriesNumber ?? Number.POSITIVE_INFINITY;
      const bNum = b.seriesNumber ?? Number.POSITIVE_INFINITY;
      if (aNum !== bNum) return aNum - bNum;
      return a.title.localeCompare(b.title);
    });

    const slots: ShelfSlot[] = [];
    let prevIntVolume: number | null = null;

    for (const book of sorted) {
      if (book.seriesNumber != null && Number.isInteger(book.seriesNumber)) {
        if (prevIntVolume !== null && book.seriesNumber - prevIntVolume > 1) {
          const gapEnd = Math.min(
            book.seriesNumber - 1,
            prevIntVolume + MAX_GAP_SLOTS_PER_JUMP
          );
          for (let vol = prevIntVolume + 1; vol <= gapEnd; vol += 1) {
            slots.push({
              kind: 'missing',
              key: `${key}-missing-${vol}`,
              volumeNumber: vol,
              seriesName: entry.seriesName,
            });
          }
        }
        prevIntVolume = book.seriesNumber;
      }
      slots.push({ kind: 'book', book });
    }

    groups.push({
      key,
      seriesName: entry.seriesName,
      slots,
      ownedCount: sorted.length,
    });
  }

  groups.sort((a, b) => a.seriesName.localeCompare(b.seriesName));
  return { groups, standalone };
}

function AddToShelfSlot({ onOpenAdd }: { onOpenAdd: () => void }) {
  return (
    <div className="flex flex-col items-stretch">
      <button
        type="button"
        onClick={onOpenAdd}
        aria-label="Add books to shelf"
        className="flex aspect-[2/3] w-full flex-col items-center justify-center gap-2 rounded-r-lg rounded-l-sm border-2 border-dashed p-3 text-center transition hover:opacity-90"
        style={{
          borderColor: 'var(--accent-primary)',
          backgroundColor: 'var(--bg-surface-elevated)',
          color: 'var(--accent-primary)',
        }}
      >
        <span
          className="flex h-10 w-10 items-center justify-center rounded-full"
          style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
        >
          <Plus className="h-5 w-5" />
        </span>
        <span className="text-xs font-extrabold sm:text-sm">+ Add Books</span>
      </button>
    </div>
  );
}

function MissingVolumeSlot({
  volumeNumber,
  seriesName,
  onOpenAdd,
}: {
  volumeNumber: number;
  seriesName: string;
  onOpenAdd: () => void;
}) {
  return (
    <div className="flex flex-col items-stretch">
      <button
        type="button"
        onClick={onOpenAdd}
        aria-label={`${seriesName} volume ${volumeNumber} missing`}
        className="flex aspect-[2/3] w-full flex-col items-center justify-center gap-1.5 rounded-r-lg rounded-l-sm border-2 border-dashed p-3 text-center transition hover:opacity-90"
        style={{
          borderColor: 'var(--border-color)',
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-secondary)',
        }}
      >
        <span className="text-xs font-extrabold sm:text-sm">#{volumeNumber} missing</span>
        <span className="text-[11px] opacity-80">Tap to add</span>
      </button>
    </div>
  );
}

function ShelfRows({
  slots,
  columns,
  onSelectBook,
  onOpenAdd,
}: {
  slots: ShelfSlot[];
  columns: number;
  onSelectBook: (book: Book) => void;
  onOpenAdd: () => void;
}) {
  const rows = chunkSlots(slots, columns);

  return (
    <div className="space-y-8">
      {rows.map((row, rowIndex) => (
        <div key={rowIndex} className="space-y-0">
          <div className="grid grid-cols-2 items-start gap-4 px-2 pb-3 sm:grid-cols-3 sm:gap-5 sm:px-4 md:grid-cols-4 lg:grid-cols-5">
            {row.map((slot) => {
              if (slot.kind === 'book') {
                return (
                  <BookCoverCard
                    key={slot.book.id}
                    book={slot.book}
                    onSelect={onSelectBook}
                    priority={rowIndex === 0}
                  />
                );
              }
              if (slot.kind === 'missing') {
                return (
                  <MissingVolumeSlot
                    key={slot.key}
                    volumeNumber={slot.volumeNumber}
                    seriesName={slot.seriesName}
                    onOpenAdd={onOpenAdd}
                  />
                );
              }
              return <AddToShelfSlot key={slot.key} onOpenAdd={onOpenAdd} />;
            })}
          </div>
          <div className="shelf-plank" aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}

/**
 * Illustrated Bookshelf (Layout A) with horizontal themed shelf ledges,
 * instant diacritic-insensitive "Do I have this?" search, filters,
 * series grouping with missing-volume indicators, and book detail modal.
 */
export function IllustratedShelf({ onOpenAdd, onBooksCountChange }: IllustratedShelfProps) {
  const { activeProfile } = useProfile();
  const columns = useShelfColumns();

  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<ShelfFilter>('all');
  const [groupBySeries, setGroupBySeries] = useState(false);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const loadRequestRef = useRef(0);
  const onBooksCountChangeRef = useRef(onBooksCountChange);
  onBooksCountChangeRef.current = onBooksCountChange;

  const profileId = activeProfile?.id;

  const loadBooks = useCallback(async () => {
    if (!profileId) return;
    const requestId = ++loadRequestRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getBooks(profileId, { placement: 'owned' });
      if (requestId !== loadRequestRef.current) return;
      setBooks(res.books);
      onBooksCountChangeRef.current?.(res.books.length);
    } catch (err) {
      if (requestId !== loadRequestRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load books');
    } finally {
      if (requestId === loadRequestRef.current) {
        setLoading(false);
      }
    }
  }, [profileId]);

  useEffect(() => {
    void loadBooks();
  }, [loadBooks]);

  const queryNorm = useMemo(() => normalizeText(searchQuery), [searchQuery]);

  const filteredBooks = useMemo(
    () =>
      books.filter(
        (book) => matchesFilter(book, activeFilter) && matchesSearch(book, queryNorm)
      ),
    [books, activeFilter, queryNorm]
  );

  const seriesView = useMemo(
    () => (groupBySeries ? buildSeriesView(filteredBooks) : null),
    [groupBySeries, filteredBooks]
  );

  const handleBookUpdated = useCallback(
    (updated: Book) => {
      const next =
        updated.placement === 'owned'
          ? books.map((item) => (item.id === updated.id ? updated : item))
          : books.filter((item) => item.id !== updated.id);
      setBooks(next);
      onBooksCountChangeRef.current?.(next.length);
      setSelectedBook(updated.placement === 'owned' ? updated : null);
    },
    [books]
  );

  const handleBookDeleted = useCallback(
    (bookId: string) => {
      const next = books.filter((item) => item.id !== bookId);
      setBooks(next);
      onBooksCountChangeRef.current?.(next.length);
      setSelectedBook(null);
    },
    [books]
  );

  const standardSlots: ShelfSlot[] = useMemo(() => {
    const items: ShelfSlot[] = filteredBooks.map((book) => ({ kind: 'book', book }));
    items.push({ kind: 'add', key: 'shelf-add-slot' });
    return items;
  }, [filteredBooks]);

  if (!activeProfile) {
    return null;
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Controls Toolbar */}
        <section className="theme-surface p-4 sm:p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h1 className="text-xl font-extrabold sm:text-2xl">
                {activeProfile.name}&apos;s Bookshelf
              </h1>
              <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                {books.length} {books.length === 1 ? 'book' : 'books'} standing on your shelf
              </p>
            </div>

            {/* Instant "Do I have this?" Search */}
            <div className="relative w-full md:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-secondary)' }}
              />
              <input
                type="search"
                aria-label="Do I have this?"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Do I have this? Search title, author, series..."
                className="w-full rounded-xl py-2 pl-9 pr-8 text-sm outline-none transition"
                style={{
                  backgroundColor: 'var(--bg-surface-elevated)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-color)',
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            {/* Filter Pills */}
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Shelf filters">
              {FILTER_OPTIONS.map((filter) => {
                const selected = activeFilter === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setActiveFilter(filter.id)}
                    className="rounded-full px-3.5 py-1.5 text-xs font-bold transition"
                    style={{
                      backgroundColor: selected
                        ? 'var(--accent-primary)'
                        : 'var(--bg-surface-elevated)',
                      color: selected ? 'var(--accent-contrast)' : 'var(--text-primary)',
                      border: '1px solid var(--border-color)',
                    }}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>

            {/* Group by Series Toggle */}
            <button
              type="button"
              aria-pressed={groupBySeries}
              onClick={() => setGroupBySeries((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold transition"
              style={{
                backgroundColor: groupBySeries
                  ? 'var(--accent-secondary)'
                  : 'var(--bg-surface-elevated)',
                color: groupBySeries ? 'var(--accent-secondary-contrast)' : 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            >
              <Layers className="h-3.5 w-3.5" />
              Group by Series
            </button>
          </div>
        </section>

        {/* Shelf Content */}
        {loading ? (
          <div className="theme-surface p-8 text-center text-sm font-semibold">
            Loading your bookshelf...
          </div>
        ) : error ? (
          <div role="alert" className="theme-surface space-y-3 p-6 text-center">
            <p className="text-sm font-bold text-red-500">{error}</p>
            <button
              type="button"
              onClick={() => void loadBooks()}
              className="rounded-xl px-4 py-2 text-xs font-bold"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-contrast)',
              }}
            >
              Try Again
            </button>
          </div>
        ) : books.length === 0 ? (
          <div className="space-y-6">
            <div className="theme-surface flex flex-col items-center gap-3 p-6 text-center">
              <BookOpen className="h-10 w-10" style={{ color: 'var(--accent-primary)' }} />
              <p className="text-base font-extrabold">Your bookshelf is ready for its first book!</p>
              <p className="max-w-md text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                Search by title, author, or ISBN to place your favorite stories on the shelf.
              </p>
            </div>
            <ShelfRows
              slots={[{ kind: 'add', key: 'empty-add-slot' }]}
              columns={columns}
              onSelectBook={setSelectedBook}
              onOpenAdd={onOpenAdd}
            />
          </div>
        ) : filteredBooks.length === 0 ? (
          <div className="space-y-6">
            <div className="theme-surface flex flex-col items-center gap-3 p-6 text-center">
              <p className="text-sm font-bold">
                No books match {searchQuery ? `"${searchQuery}"` : 'this filter'}.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveFilter('all');
                  }}
                  className="rounded-xl px-3.5 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--bg-surface-elevated)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  Clear Filters
                </button>
                <button
                  type="button"
                  onClick={onOpenAdd}
                  className="rounded-xl px-3.5 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  + Add Books
                </button>
              </div>
            </div>
          </div>
        ) : groupBySeries && seriesView ? (
          <div className="space-y-10">
            {seriesView.groups.map((group) => (
              <section key={group.key} className="space-y-4">
                <div className="flex items-center justify-between px-2">
                  <h2 className="text-lg font-extrabold sm:text-xl">{group.seriesName}</h2>
                  <span
                    className="rounded-full px-3 py-0.5 text-xs font-bold"
                    style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
                  >
                    {group.ownedCount} {group.ownedCount === 1 ? 'volume' : 'volumes'}
                  </span>
                </div>
                <ShelfRows
                  slots={group.slots}
                  columns={columns}
                  onSelectBook={setSelectedBook}
                  onOpenAdd={onOpenAdd}
                />
              </section>
            ))}

            {seriesView.standalone.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center justify-between px-2">
                  <h2 className="text-lg font-extrabold sm:text-xl">Standalone Books</h2>
                  <span
                    className="rounded-full px-3 py-0.5 text-xs font-bold"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {seriesView.standalone.length}{' '}
                    {seriesView.standalone.length === 1 ? 'book' : 'books'}
                  </span>
                </div>
                <ShelfRows
                  slots={[
                    ...seriesView.standalone.map(
                      (book): ShelfSlot => ({ kind: 'book', book })
                    ),
                    { kind: 'add', key: 'series-standalone-add' },
                  ]}
                  columns={columns}
                  onSelectBook={setSelectedBook}
                  onOpenAdd={onOpenAdd}
                />
              </section>
            )}

            {seriesView.standalone.length === 0 && (
              <ShelfRows
                slots={[{ kind: 'add', key: 'series-footer-add' }]}
                columns={columns}
                onSelectBook={setSelectedBook}
                onOpenAdd={onOpenAdd}
              />
            )}
          </div>
        ) : (
          <ShelfRows
            slots={standardSlots}
            columns={columns}
            onSelectBook={setSelectedBook}
            onOpenAdd={onOpenAdd}
          />
        )}

        <BookDetailModal
          book={selectedBook}
          onClose={() => setSelectedBook(null)}
          onUpdated={handleBookUpdated}
          onDeleted={handleBookDeleted}
        />
      </div>
    </MotionConfig>
  );
}
