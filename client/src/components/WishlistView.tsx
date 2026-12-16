import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { Check, ExternalLink, Eye, Heart, Plus, Sparkles } from 'lucide-react';
import type { Book } from '@family-bookshelf/shared';
import { useProfile } from '../context/ProfileContext';
import { api, type BookstoreConfig, type FamilyWishlistGroup } from '../lib/api';
import { Avatar } from './Avatar';
import { BookCoverCard } from './BookCoverCard';
import { BookDetailModal } from './BookDetailModal';
import { CelebrationPop } from './CelebrationPop';

export interface WishlistViewProps {
  onOpenAdd?: () => void;
  onBookMovedToShelf?: () => void;
}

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

function chunkItems<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [];
  const safeSize = Math.max(1, size);
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

function buildBookstoreSearchUrl(
  book: Pick<Book, 'title' | 'authors'>,
  searchUrlTemplate: string
): string | null {
  const firstAuthor = book.authors.find(
    (author) => author.trim() && author.trim().toLowerCase() !== 'unknown author'
  );
  const query = firstAuthor ? `${book.title.trim()} ${firstAuthor.trim()}` : book.title.trim();
  const encoded = encodeURIComponent(query);
  const rawUrl = searchUrlTemplate.includes('{query}')
    ? searchUrlTemplate.replace(/\{query\}/g, encoded)
    : `${searchUrlTemplate}${searchUrlTemplate.includes('?') ? '&' : '?'}q=${encoded}`;

  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

interface WishlistRowsProps {
  books: Book[];
  columns: number;
  bookstore: BookstoreConfig | null;
  onSelectBook: (book: Book) => void;
  readOnly?: boolean;
  movingBookId?: string | null;
  onGotIt?: (book: Book) => void;
}

function WishlistRows({
  books,
  columns,
  bookstore,
  onSelectBook,
  readOnly = false,
  movingBookId = null,
  onGotIt,
}: WishlistRowsProps) {
  const rows = useMemo(() => chunkItems(books, columns), [books, columns]);

  return (
    <div className="space-y-8">
      {rows.map((row, rowIdx) => (
        <div key={rowIdx} className="space-y-0">
          <div className="grid grid-cols-2 items-start gap-4 px-2 pb-3 sm:grid-cols-3 sm:gap-5 sm:px-4 md:grid-cols-4 lg:grid-cols-5">
            {row.map((book) => {
              const showGotIt = !readOnly && Boolean(onGotIt);
              const bookstoreHref = bookstore
                ? buildBookstoreSearchUrl(book, bookstore.searchUrl)
                : null;
              const footerAction =
                showGotIt || bookstoreHref ? (
                  <div className="flex flex-col gap-1.5">
                    {showGotIt && onGotIt && (
                      <button
                        type="button"
                        disabled={movingBookId === book.id}
                        onClick={() => onGotIt(book)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition disabled:opacity-60"
                        style={{
                          backgroundColor: 'var(--accent-primary)',
                          color: 'var(--accent-contrast)',
                        }}
                      >
                        <Check className="h-3.5 w-3.5" />
                        {movingBookId === book.id ? 'Moving...' : 'Got it!'}
                      </button>
                    )}
                    {bookstoreHref && bookstore && (
                      <a
                        href={bookstoreHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex w-full items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition hover:opacity-85"
                        style={{
                          backgroundColor: 'var(--bg-surface-elevated)',
                          color: 'var(--text-secondary)',
                          border: '1px solid var(--border-color)',
                        }}
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span>Check on {bookstore.name}</span>
                      </a>
                    )}
                  </div>
                ) : undefined;

              return (
                <BookCoverCard
                  key={book.id}
                  book={book}
                  onSelect={onSelectBook}
                  priority={rowIdx === 0}
                  footerAction={footerAction}
                />
              );
            })}
          </div>
          <div className="shelf-plank" aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}

/**
 * Reader's wishlist shelf with one-tap "Got it!" celebration and, for parent profiles,
 * a read-only Family Wishlists peek switcher for kid profiles.
 */
export function WishlistView({ onOpenAdd, onBookMovedToShelf }: WishlistViewProps) {
  const { activeProfile } = useProfile();
  const columns = useShelfColumns();

  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [movingBookId, setMovingBookId] = useState<string | null>(null);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [celebrationMessage, setCelebrationMessage] = useState<string | null>(null);
  const [bookstore, setBookstore] = useState<BookstoreConfig | null>(null);

  const [familyWishlists, setFamilyWishlists] = useState<FamilyWishlistGroup[]>([]);
  const [familyLoading, setFamilyLoading] = useState(false);
  const [familyError, setFamilyError] = useState<string | null>(null);
  const [selectedKidId, setSelectedKidId] = useState<string | null>(null);

  const loadRequestRef = useRef(0);
  const familyRequestRef = useRef(0);
  const onBookMovedRef = useRef(onBookMovedToShelf);
  onBookMovedRef.current = onBookMovedToShelf;

  const profileId = activeProfile?.id;
  const isParent = activeProfile?.role === 'parent';

  const loadWishlist = useCallback(async () => {
    if (!profileId) return;
    const requestId = ++loadRequestRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getBooks(profileId, { placement: 'wishlist' });
      if (requestId !== loadRequestRef.current) return;
      setBooks(res.books);
    } catch (err) {
      if (requestId !== loadRequestRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load wishlist');
    } finally {
      if (requestId === loadRequestRef.current) {
        setLoading(false);
      }
    }
  }, [profileId]);

  const loadFamilyWishlists = useCallback(async () => {
    if (!profileId || !isParent) {
      setFamilyWishlists([]);
      setSelectedKidId(null);
      setFamilyError(null);
      setFamilyLoading(false);
      return;
    }
    const requestId = ++familyRequestRef.current;
    setFamilyLoading(true);
    setFamilyError(null);
    try {
      const res = await api.getFamilyWishlists(profileId);
      if (requestId !== familyRequestRef.current) return;
      setFamilyWishlists(res.wishlists);
      setSelectedKidId((current) => {
        if (current && res.wishlists.some((group) => group.profile.id === current)) {
          return current;
        }
        return res.wishlists[0]?.profile.id ?? null;
      });
    } catch (err) {
      if (requestId !== familyRequestRef.current) return;
      setFamilyError(err instanceof Error ? err.message : 'Failed to load family wishlists');
    } finally {
      if (requestId === familyRequestRef.current) {
        setFamilyLoading(false);
      }
    }
  }, [profileId, isParent]);

  useEffect(() => {
    setSelectedBook(null);
    setActionError(null);
    setCelebrationMessage(null);
  }, [profileId]);

  useEffect(() => {
    void loadWishlist();
  }, [loadWishlist]);

  useEffect(() => {
    void loadFamilyWishlists();
  }, [loadFamilyWishlists]);

  useEffect(() => {
    let active = true;
    api
      .getPublicConfig()
      .then((cfg) => {
        if (active) setBookstore(cfg.bookstore ?? null);
      })
      .catch(() => {
        if (active) setBookstore(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleGotIt = useCallback(
    async (book: Book) => {
      if (!profileId || movingBookId) return;
      setActionError(null);
      setMovingBookId(book.id);
      try {
        await api.markGotIt(profileId, book.id);
        setBooks((prev) => prev.filter((item) => item.id !== book.id));
        setSelectedBook((current) => (current?.id === book.id ? null : current));
        setCelebrationMessage(`"${book.title}" moved to your bookshelf!`);
        onBookMovedRef.current?.();
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Could not move book to shelf');
      } finally {
        setMovingBookId(null);
      }
    },
    [profileId, movingBookId]
  );

  const handleBookUpdated = useCallback((updated: Book) => {
    if (updated.placement !== 'wishlist') {
      setBooks((prev) => prev.filter((item) => item.id !== updated.id));
      setSelectedBook(null);
      onBookMovedRef.current?.();
      return;
    }
    setBooks((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setSelectedBook(updated);
  }, []);

  const handleBookDeleted = useCallback((bookId: string) => {
    setBooks((prev) => prev.filter((item) => item.id !== bookId));
    setSelectedBook(null);
  }, []);

  if (!activeProfile) {
    return null;
  }

  const activeKidGroup =
    familyWishlists.find((group) => group.profile.id === selectedKidId) ??
    familyWishlists[0] ??
    null;

  return (
    <MotionConfig reducedMotion="user">
      <div className="mx-auto max-w-6xl space-y-8">
        <section className="space-y-6">
          <div className="theme-surface flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <span
                className="flex h-10 w-10 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
              >
                <Heart className="h-5 w-5" />
              </span>
              <div>
                <h1 className="text-xl font-extrabold sm:text-2xl">
                  {activeProfile.name}&apos;s Wishlist
                </h1>
                <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                  {books.length} {books.length === 1 ? 'book' : 'books'} wished for — tap Got it!
                  when it arrives
                </p>
              </div>
            </div>

            {onOpenAdd && (
              <button
                type="button"
                onClick={onOpenAdd}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold sm:text-sm"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-contrast)',
                }}
              >
                <Plus className="h-4 w-4" />
                Add to Wishlist
              </button>
            )}
          </div>

          {actionError && (
            <div
              role="alert"
              className="rounded-xl border border-red-400/50 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-500"
            >
              {actionError}
            </div>
          )}

          {loading ? (
            <div className="theme-surface p-8 text-center text-sm font-semibold">
              Loading your wishlist...
            </div>
          ) : error ? (
            <div role="alert" className="theme-surface space-y-3 p-6 text-center">
              <p className="text-sm font-bold text-red-500">{error}</p>
              <button
                type="button"
                onClick={() => void loadWishlist()}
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
            <div className="theme-surface flex flex-col items-center gap-3 p-8 text-center">
              <Sparkles className="h-9 w-9" style={{ color: 'var(--accent-primary)' }} />
              <p className="text-base font-extrabold">Your wishlist is empty right now</p>
              <p className="max-w-md text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                Save books you want to read next from Add Books or Discover.
              </p>
              {onOpenAdd && (
                <button
                  type="button"
                  onClick={onOpenAdd}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Add Books
                </button>
              )}
            </div>
          ) : (
            <WishlistRows
              books={books}
              columns={columns}
              bookstore={bookstore}
              onSelectBook={setSelectedBook}
              movingBookId={movingBookId}
              onGotIt={(book) => void handleGotIt(book)}
            />
          )}
        </section>

        {isParent && (
          <section className="space-y-5">
            <div className="theme-surface space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className="flex h-9 w-9 items-center justify-center rounded-xl"
                    style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
                  >
                    <Eye className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-lg font-extrabold sm:text-xl">Family Wishlists</h2>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Read-only peek at your kids&apos; wishlists for birthdays &amp; surprises
                    </p>
                  </div>
                </div>
              </div>

              {familyWishlists.length > 0 && (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Kid wishlists">
                  {familyWishlists.map((group) => {
                    const selected = activeKidGroup?.profile.id === group.profile.id;
                    return (
                      <button
                        key={group.profile.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedKidId(group.profile.id)}
                        className="inline-flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 text-xs font-bold transition"
                        style={{
                          backgroundColor: selected
                            ? 'var(--accent-primary)'
                            : 'var(--bg-surface-elevated)',
                          color: selected ? 'var(--accent-contrast)' : 'var(--text-primary)',
                          border: '1px solid var(--border-color)',
                        }}
                      >
                        <Avatar avatarId={group.profile.avatarId} size={24} />
                        <span>{group.profile.name}</span>
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold"
                          style={{
                            backgroundColor: selected ? 'rgba(255,255,255,0.22)' : 'var(--badge-bg)',
                            color: selected ? 'var(--accent-contrast)' : 'var(--badge-text)',
                          }}
                        >
                          {group.books.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {familyLoading ? (
              <div className="theme-surface p-6 text-center text-sm font-semibold">
                Loading family wishlists...
              </div>
            ) : familyError ? (
              <div role="alert" className="theme-surface space-y-2 p-6 text-center">
                <p className="text-sm font-bold text-red-500">{familyError}</p>
                <button
                  type="button"
                  onClick={() => void loadFamilyWishlists()}
                  className="rounded-xl px-4 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  Retry
                </button>
              </div>
            ) : familyWishlists.length === 0 ? (
              <div
                className="theme-surface p-6 text-center text-sm"
                style={{ color: 'var(--text-secondary)' }}
              >
                No kid profiles yet. Add a kid profile in Settings to peek at their wishlist here.
              </div>
            ) : activeKidGroup && activeKidGroup.books.length === 0 ? (
              <div
                className="theme-surface p-6 text-center text-sm"
                style={{ color: 'var(--text-secondary)' }}
              >
                {activeKidGroup.profile.name}&apos;s wishlist is currently empty.
              </div>
            ) : activeKidGroup ? (
              <WishlistRows
                books={activeKidGroup.books}
                columns={columns}
                bookstore={bookstore}
                readOnly={true}
                onSelectBook={() => undefined}
              />
            ) : null}
          </section>
        )}

        <BookDetailModal
          book={selectedBook}
          onClose={() => setSelectedBook(null)}
          onUpdated={handleBookUpdated}
          onDeleted={handleBookDeleted}
        />

        {celebrationMessage && (
          <CelebrationPop
            message={celebrationMessage}
            onDone={() => setCelebrationMessage(null)}
          />
        )}
      </div>
    </MotionConfig>
  );
}
