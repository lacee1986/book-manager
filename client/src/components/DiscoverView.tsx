import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  BellRing,
  BookOpen,
  Check,
  Heart,
  Layers,
  Loader2,
  UserCheck,
  UserX,
  Users,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  languageDisplayName,
  type DiscoverResponse,
  type NotificationItem,
  type SuggestionItem,
  type WatchedAuthor,
} from '@family-bookshelf/shared';
import { useProfile } from '../context/ProfileContext';
import { ApiError, api, type CreateBookInput } from '../lib/api';
import { toFastCoverUrl } from '../lib/covers';
import { CelebrationPop } from './CelebrationPop';

export interface DiscoverViewProps {
  onWishlistAdded?: () => void;
  refreshSignal?: number;
}

type SuggestionRailKey = 'nextInSeries' | 'moreByAuthors' | 'becauseYouRead';

const SUGGESTION_RAILS: Array<{
  key: SuggestionRailKey;
  title: string;
  emptyText: string;
}> = [
  {
    key: 'nextInSeries',
    title: 'Next in Your Series',
    emptyText: 'Add numbered series books to your shelf to see the next volume here.',
  },
  {
    key: 'moreByAuthors',
    title: 'More by Authors You Love',
    emptyText: 'More titles by your favorite authors will appear here as your shelf grows.',
  },
  {
    key: 'becauseYouRead',
    title: 'Because You Read...',
    emptyText: 'Finish or rate books you enjoy to unlock subject-based recommendations.',
  },
];

export function upgradeCoverUrl(coverUrl: string): string {
  if (coverUrl.includes('covers.openlibrary.org/')) {
    return coverUrl.replace(/-(S|M)\.jpg(\?.*)?$/i, '-L.jpg$2');
  }
  if (coverUrl.includes('books.google.com/books/')) {
    return coverUrl.replace(/([?&]zoom=)[015](&|$)/i, '$12$2');
  }
  return coverUrl;
}

type ZoomTarget =
  | {
      kind: 'suggestion';
      key: string;
      railKey: SuggestionRailKey;
      item: SuggestionItem;
      title: string;
      subtitle: string;
      reason: string;
      coverUrl: string;
      language: string | null;
      publishedYear: number | null;
    }
  | {
      kind: 'release';
      key: string;
      release: NotificationItem;
      title: string;
      subtitle: string;
      reason: string;
      coverUrl: string;
      language: string | null;
      publishedYear: number | null;
    };

function BookThumb({
  title,
  coverUrl,
  onZoom,
  onImageError,
}: {
  title: string;
  coverUrl: string | null;
  onZoom?: () => void;
  onImageError?: () => void;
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
        onImageError?.();
      }
    }
  }, [fastSrc, onImageError]);

  if (fastSrc && !failed) {
    const coverVisual = (
      <div
        className="relative h-36 w-24 shrink-0 overflow-hidden rounded-r-lg rounded-l-sm shadow-md sm:h-40 sm:w-28"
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
          onError={() => {
            setFailed(true);
            onImageError?.();
          }}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth <= 1 || e.currentTarget.naturalHeight <= 1) {
              setFailed(true);
              onImageError?.();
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
          className="group/cover relative shrink-0 cursor-zoom-in rounded-r-lg rounded-l-sm focus:outline-none focus-visible:ring-2"
        >
          {coverVisual}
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

    return coverVisual;
  }

  return (
    <div
      aria-hidden="true"
      className="flex h-36 w-24 shrink-0 flex-col items-center justify-center rounded-r-lg rounded-l-sm p-2 shadow-sm sm:h-40 sm:w-28"
      style={{
        backgroundColor: 'var(--bg-surface-elevated)',
        border: '1px solid var(--border-color)',
        borderLeft: '4px solid var(--accent-primary)',
        color: 'var(--accent-primary)',
      }}
    >
      <BookOpen className="h-6 w-6 opacity-80" />
    </div>
  );
}

function CoverZoomModal({
  target,
  isAdded,
  isBusy,
  onClose,
  onAddToWishlist,
  onDismiss,
}: {
  target: ZoomTarget | null;
  isAdded: boolean;
  isBusy: boolean;
  onClose: () => void;
  onAddToWishlist: () => void;
  onDismiss?: () => void;
}) {
  const titleId = useId();
  const [highResFailed, setHighResFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const displaySrc = target
    ? highResFailed
      ? target.coverUrl
      : upgradeCoverUrl(target.coverUrl)
    : null;

  useEffect(() => {
    setHighResFailed(false);
    setLoaded(false);
  }, [target?.coverUrl]);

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
    if (!target) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [target, onClose]);

  if (!target || !displaySrc) {
    return null;
  }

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
              alt={`${target.title} large cover`}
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
              <span
                className="inline-flex max-w-full items-center rounded-lg px-2.5 py-1 text-[11px] font-bold leading-snug"
                style={{
                  backgroundColor: 'var(--badge-bg)',
                  color: 'var(--badge-text)',
                }}
              >
                <span className="truncate">{target.reason}</span>
              </span>
              <h2 id={titleId} className="font-display text-xl font-bold leading-snug">
                {target.title}
              </h2>
              <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                {target.subtitle}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                {target.language && (
                  <span
                    className="rounded-full px-2.5 py-0.5 font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {languageDisplayName(target.language)}
                  </span>
                )}
                {target.publishedYear && (
                  <span
                    className="rounded-full px-2.5 py-0.5 font-semibold"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {target.publishedYear}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isAdded || isBusy}
                onClick={onAddToWishlist}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-60"
                style={{
                  backgroundColor: isAdded
                    ? 'var(--bg-surface-elevated)'
                    : 'var(--accent-primary)',
                  color: isAdded ? 'var(--text-primary)' : 'var(--accent-contrast)',
                  border: isAdded ? '1px solid var(--border-color)' : 'none',
                }}
              >
                {isAdded ? <Check className="h-3.5 w-3.5" /> : <Heart className="h-3.5 w-3.5" />}
                {isAdded ? 'On Wishlist' : isBusy ? 'Adding...' : 'Add to Wishlist'}
              </button>

              {onDismiss && (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold transition"
                  style={{
                    backgroundColor: 'var(--bg-surface-elevated)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                  Not for me
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface WatchedAuthorsPanelProps {
  open: boolean;
  profileId: string;
  onClose: () => void;
  onAuthorsChanged?: () => void;
}

function WatchedAuthorsPanel({
  open,
  profileId,
  onClose,
  onAuthorsChanged,
}: WatchedAuthorsPanelProps) {
  const titleId = useId();
  const addInputId = useId();

  const [authors, setAuthors] = useState<WatchedAuthor[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [newAuthorName, setNewAuthorName] = useState('');
  const profileIdRef = useRef(profileId);
  profileIdRef.current = profileId;
  const onAuthorsChangedRef = useRef(onAuthorsChanged);
  onAuthorsChangedRef.current = onAuthorsChanged;

  const loadAuthors = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getWatchedAuthors(profileId);
      setAuthors(res.watchedAuthors);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load watched authors');
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    if (!open) return;
    void loadAuthors();
  }, [open, loadAuthors]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const updateMode = async (authorName: string, mode: 'follow' | 'mute' | 'reset', key: string) => {
    if (busyKey) return;
    const targetProfileId = profileId;
    setBusyKey(key);
    setError(null);
    try {
      const res = await api.setWatchedAuthor(targetProfileId, authorName, mode);
      if (profileIdRef.current !== targetProfileId) return;
      setAuthors(res.watchedAuthors);
      onAuthorsChangedRef.current?.();
    } catch (err) {
      if (profileIdRef.current !== targetProfileId) return;
      setError(err instanceof Error ? err.message : 'Could not update author preference');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddAuthor = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newAuthorName.trim();
    if (!trimmed || busyKey) return;
    const targetProfileId = profileId;
    setBusyKey('__new__');
    setError(null);
    try {
      const res = await api.setWatchedAuthor(targetProfileId, trimmed, 'follow');
      if (profileIdRef.current !== targetProfileId) return;
      setAuthors(res.watchedAuthors);
      setNewAuthorName('');
      onAuthorsChangedRef.current?.();
    } catch (err) {
      if (profileIdRef.current !== targetProfileId) return;
      setError(err instanceof Error ? err.message : 'Could not follow author');
    } finally {
      setBusyKey(null);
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
        className="theme-surface relative max-h-[85vh] w-full max-w-xl overflow-y-auto p-5 sm:p-6"
      >
        <div className="mb-4 flex items-start justify-between gap-3 pr-10">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
            >
              <Users className="h-4 w-4" />
            </span>
            <div>
              <h2 id={titleId} className="text-lg font-extrabold sm:text-xl">
                Manage Watched Authors
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Authors on your shelf are followed automatically. Mute authors you do not want release alerts for.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close watched authors"
            className="absolute right-4 top-4 rounded-xl p-2 transition"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleAddAuthor(e)} className="mb-4 flex flex-wrap gap-2">
          <label htmlFor={addInputId} className="sr-only">
            Author name to follow
          </label>
          <input
            id={addInputId}
            type="text"
            value={newAuthorName}
            onChange={(e) => setNewAuthorName(e.target.value)}
            placeholder="Follow another author (e.g. Berg Judit)..."
            className="min-w-[180px] flex-1 rounded-xl px-3 py-2 text-sm outline-none"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
            }}
          />
          <button
            type="submit"
            disabled={!newAuthorName.trim() || busyKey !== null}
            className="rounded-xl px-3.5 py-2 text-xs font-extrabold transition disabled:opacity-60"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-contrast)',
            }}
          >
            Follow Author
          </button>
        </form>

        {error && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-red-400/50 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500"
          >
            {error}
          </div>
        )}

        {loading ? (
          <p className="py-6 text-center text-sm font-semibold">Loading watched authors...</p>
        ) : authors.length === 0 ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            No watched authors yet. Add a book to your shelf or follow an author above.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {authors.map((author) => {
              const isMuted = author.mode === 'mute';
              const isBusy = busyKey === author.authorKey;
              return (
                <li
                  key={author.authorKey}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl p-3"
                  style={{
                    backgroundColor: 'var(--bg-surface-elevated)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-bold">{author.authorName}</span>
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase"
                        style={{
                          backgroundColor: isMuted ? 'rgba(239, 68, 68, 0.14)' : 'var(--badge-bg)',
                          color: isMuted ? '#ef4444' : 'var(--badge-text)',
                        }}
                      >
                        {isMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                        {isMuted ? 'Muted' : 'Following'}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {author.isAuto ? 'From shelf' : 'Custom'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!isMuted || busyKey !== null}
                      onClick={() => void updateMode(author.authorName, 'follow', author.authorKey)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-45"
                      style={{
                        backgroundColor: !isMuted ? 'var(--accent-primary)' : 'var(--bg-surface)',
                        color: !isMuted ? 'var(--accent-contrast)' : 'var(--text-primary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Follow
                    </button>

                    <button
                      type="button"
                      disabled={isMuted || busyKey !== null}
                      onClick={() => void updateMode(author.authorName, 'mute', author.authorKey)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-45"
                      style={{
                        backgroundColor: isMuted ? 'rgba(239, 68, 68, 0.16)' : 'var(--bg-surface)',
                        color: isMuted ? '#ef4444' : 'var(--text-primary)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <UserX className="h-3.5 w-3.5" />
                      Mute
                    </button>

                    {!author.isAuto && (
                      <button
                        type="button"
                        disabled={busyKey !== null || isBusy}
                        onClick={() => void updateMode(author.authorName, 'reset', author.authorKey)}
                        className="rounded-lg px-2 py-1.5 text-xs font-semibold transition disabled:opacity-45"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-secondary)',
                          border: '1px solid var(--border-color)',
                        }}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Discover view featuring New Releases from watched authors and three explainable,
 * metadata-driven suggestion rails with wishlist actions and author mute controls.
 */
export function DiscoverView({ onWishlistAdded, refreshSignal }: DiscoverViewProps) {
  const { activeProfile } = useProfile();

  const [discover, setDiscover] = useState<DiscoverResponse>({
    newReleases: [],
    nextInSeries: [],
    moreByAuthors: [],
    becauseYouRead: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [addedKeys, setAddedKeys] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [authorsPanelOpen, setAuthorsPanelOpen] = useState(false);
  const [celebrationMessage, setCelebrationMessage] = useState<string | null>(null);
  const [zoomTarget, setZoomTarget] = useState<ZoomTarget | null>(null);
  const [failedCovers, setFailedCovers] = useState<Record<string, boolean>>({});

  const requestRef = useRef(0);
  const onWishlistAddedRef = useRef(onWishlistAdded);
  onWishlistAddedRef.current = onWishlistAdded;

  const profileId = activeProfile?.id;
  const activeProfileIdRef = useRef(profileId);
  activeProfileIdRef.current = profileId;
  const prevRefreshSignalRef = useRef(refreshSignal);

  const loadDiscover = useCallback(async (opts?: { silent?: boolean }) => {
    if (!profileId) return;
    const reqId = ++requestRef.current;
    if (!opts?.silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await api.getDiscover(profileId);
      if (reqId !== requestRef.current) return;
      setDiscover(res);
    } catch (err) {
      if (reqId !== requestRef.current) return;
      if (!opts?.silent) {
        setError(err instanceof Error ? err.message : 'Failed to load Discover suggestions');
      }
    } finally {
      if (reqId === requestRef.current) {
        setLoading(false);
      }
    }
  }, [profileId]);

  useEffect(() => {
    setAddedKeys({});
    setFailedCovers({});
    setZoomTarget(null);
    setActionError(null);
    setAuthorsPanelOpen(false);
    setCelebrationMessage(null);
    void loadDiscover();
  }, [loadDiscover]);

  useEffect(() => {
    if (prevRefreshSignalRef.current !== refreshSignal) {
      prevRefreshSignalRef.current = refreshSignal;
      void loadDiscover({ silent: true });
    }
  }, [refreshSignal, loadDiscover]);

  if (!activeProfile) {
    return null;
  }

  const addToWishlist = async (key: string, payload: CreateBookInput, title: string) => {
    if (busyKey) return;
    const targetProfileId = activeProfile.id;
    setBusyKey(key);
    setActionError(null);
    try {
      await api.createBook(targetProfileId, {
        ...payload,
        placement: 'wishlist',
        readingStatus: 'unread',
      });
      if (activeProfileIdRef.current !== targetProfileId) return;
      setAddedKeys((prev) => ({ ...prev, [key]: true }));
      setCelebrationMessage(`"${title}" added to your wishlist!`);
      onWishlistAddedRef.current?.();
    } catch (err) {
      if (activeProfileIdRef.current !== targetProfileId) return;
      if (err instanceof ApiError && err.status === 409) {
        setAddedKeys((prev) => ({ ...prev, [key]: true }));
      } else {
        setActionError(err instanceof Error ? err.message : 'Could not add book to wishlist');
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSuggestionToWishlist = (item: SuggestionItem) =>
    addToWishlist(
      item.suggestionKey,
      {
        title: item.title,
        authors: item.authors,
        isbn13: item.isbn13,
        workKey: item.workKey,
        language: item.language,
        seriesName: item.seriesName,
        seriesNumber: item.seriesNumber,
        coverUrl: item.coverUrl,
        publishedYear: item.publishedYear,
        subjects: item.subjects,
      },
      item.title
    );

  const handleAddReleaseToWishlist = (release: NotificationItem) =>
    addToWishlist(
      `release:${release.id}`,
      {
        title: release.title,
        authors: release.authorName ? [release.authorName] : [],
        isbn13: release.isbn13,
        workKey: release.workKey,
        language: release.language,
        coverUrl: release.coverUrl,
      },
      release.title
    );

  const handleDismissSuggestion = async (railKey: SuggestionRailKey, item: SuggestionItem) => {
    const targetProfileId = activeProfile.id;
    const originalIndex = discover[railKey].findIndex(
      (entry) => entry.suggestionKey === item.suggestionKey
    );
    setActionError(null);
    setDiscover((prev) => ({
      ...prev,
      [railKey]: prev[railKey].filter((entry) => entry.suggestionKey !== item.suggestionKey),
    }));

    try {
      await api.dismissSuggestion(targetProfileId, item.suggestionKey);
    } catch (err) {
      if (activeProfileIdRef.current !== targetProfileId) {
        return;
      }
      setDiscover((prev) => {
        if (prev[railKey].some((entry) => entry.suggestionKey === item.suggestionKey)) {
          return prev;
        }
        const nextRail = [...prev[railKey]];
        const insertAt =
          originalIndex >= 0 ? Math.min(originalIndex, nextRail.length) : nextRail.length;
        nextRail.splice(insertAt, 0, item);
        return {
          ...prev,
          [railKey]: nextRail,
        };
      });
      setActionError(err instanceof Error ? err.message : 'Could not dismiss suggestion');
    }
  };

  const languageSummary = activeProfile.readingLanguages.map(languageDisplayName).join(', ');

  const visibleReleases = discover.newReleases.filter(
    (release) => Boolean(release.coverUrl) && !failedCovers[`release:${release.id}`]
  );

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <section className="theme-surface flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
        <div>
          <h1 className="font-display text-xl font-bold sm:text-2xl">Discover</h1>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
            New releases &amp; book picks in {languageSummary}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAuthorsPanelOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition sm:text-sm"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-color)',
          }}
        >
          <Users className="h-4 w-4" />
          Manage Watched Authors
        </button>
      </section>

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
          Finding book discoveries for {activeProfile.name}...
        </div>
      ) : error ? (
        <div role="alert" className="theme-surface space-y-3 p-6 text-center">
          <p className="text-sm font-bold text-red-500">{error}</p>
          <button
            type="button"
            onClick={() => void loadDiscover()}
            className="rounded-xl px-4 py-2 text-xs font-bold"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-contrast)',
            }}
          >
            Try Again
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {/* New from Your Authors */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <BellRing className="h-5 w-5" style={{ color: 'var(--accent-primary)' }} />
              <h2 className="text-lg font-extrabold sm:text-xl">New from Your Authors</h2>
            </div>

            {visibleReleases.length === 0 ? (
              <div
                className="theme-surface px-4 py-3 text-xs"
                style={{ color: 'var(--text-secondary)' }}
              >
                No new release alerts right now. Followed authors are checked automatically on schedule.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {visibleReleases.map((release) => {
                  const key = `release:${release.id}`;
                  const isAdded = Boolean(addedKeys[key]);
                  const isBusy = busyKey === key;
                  return (
                    <article key={release.id} className="theme-surface flex gap-4 p-4">
                      <BookThumb
                        title={release.title}
                        coverUrl={release.coverUrl}
                        onImageError={() =>
                          setFailedCovers((prev) => ({ ...prev, [key]: true }))
                        }
                        onZoom={
                          release.coverUrl
                            ? () =>
                                setZoomTarget({
                                  kind: 'release',
                                  key,
                                  release,
                                  title: release.title,
                                  subtitle: release.authorName,
                                  reason: 'New release from followed author',
                                  coverUrl: release.coverUrl!,
                                  language: release.language,
                                  publishedYear: null,
                                })
                            : undefined
                        }
                      />

                      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!release.isRead && (
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase"
                                style={{
                                  backgroundColor: 'var(--accent-primary)',
                                  color: 'var(--accent-contrast)',
                                }}
                              >
                                New
                              </span>
                            )}
                            {release.language && (
                              <span
                                className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                style={{
                                  backgroundColor: 'var(--badge-bg)',
                                  color: 'var(--badge-text)',
                                }}
                              >
                                {languageDisplayName(release.language)}
                              </span>
                            )}
                            {release.publishedDate && (
                              <span
                                className="text-[11px] font-semibold"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {release.publishedDate}
                              </span>
                            )}
                          </div>

                          <h3 className="text-base font-extrabold leading-snug">{release.title}</h3>
                          <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                            {release.authorName}
                          </p>
                        </div>

                        <div>
                          <button
                            type="button"
                            disabled={isAdded || busyKey !== null}
                            onClick={() => void handleAddReleaseToWishlist(release)}
                            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition disabled:opacity-60"
                            style={{
                              backgroundColor: isAdded
                                ? 'var(--bg-surface-elevated)'
                                : 'var(--accent-primary)',
                              color: isAdded ? 'var(--text-primary)' : 'var(--accent-contrast)',
                              border: isAdded ? '1px solid var(--border-color)' : 'none',
                            }}
                          >
                            {isAdded ? <Check className="h-3.5 w-3.5" /> : <Heart className="h-3.5 w-3.5" />}
                            {isAdded ? 'On Wishlist' : isBusy ? 'Adding...' : 'Add to Wishlist'}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Three Suggestion Rails */}
          {SUGGESTION_RAILS.map((rail) => {
            const items = discover[rail.key].filter((item) => {
              if (failedCovers[item.suggestionKey]) return false;
              if (rail.key === 'nextInSeries') return true;
              return Boolean(item.coverUrl);
            });
            return (
              <section key={rail.key} className="space-y-3">
                <div className="flex items-center gap-2 px-1">
                  <Layers className="h-5 w-5" style={{ color: 'var(--accent-primary)' }} />
                  <h2 className="text-lg font-extrabold sm:text-xl">{rail.title}</h2>
                </div>

                {items.length === 0 ? (
                  <div
                    className="theme-surface px-4 py-3 text-xs"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {rail.emptyText}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {items.map((item) => {
                      const isAdded = Boolean(addedKeys[item.suggestionKey]);
                      const isBusy = busyKey === item.suggestionKey;
                      const authorsText =
                        item.authors.length > 0 ? item.authors.join(', ') : 'Unknown Author';

                      return (
                        <article key={item.suggestionKey} className="theme-surface flex gap-4 p-4">
                          <BookThumb
                            title={item.title}
                            coverUrl={item.coverUrl}
                            onImageError={() =>
                              setFailedCovers((prev) => ({
                                ...prev,
                                [item.suggestionKey]: true,
                              }))
                            }
                            onZoom={
                              item.coverUrl
                                ? () =>
                                    setZoomTarget({
                                      kind: 'suggestion',
                                      key: item.suggestionKey,
                                      railKey: rail.key,
                                      item,
                                      title: item.title,
                                      subtitle: authorsText,
                                      reason: item.reason,
                                      coverUrl: item.coverUrl!,
                                      language: item.language,
                                      publishedYear: item.publishedYear,
                                    })
                                : undefined
                            }
                          />

                          <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                            <div className="space-y-1.5">
                              <span
                                className="inline-flex max-w-full items-center rounded-lg px-2.5 py-1 text-[11px] font-bold leading-snug"
                                style={{
                                  backgroundColor: 'var(--badge-bg)',
                                  color: 'var(--badge-text)',
                                }}
                              >
                                <span className="truncate">{item.reason}</span>
                              </span>

                              <h3 className="text-base font-extrabold leading-snug">{item.title}</h3>
                              <p
                                className="text-xs font-medium"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {authorsText}
                              </p>

                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {item.language && (
                                  <span
                                    className="rounded-full px-2 py-0.5 font-bold"
                                    style={{
                                      backgroundColor: 'var(--bg-surface-elevated)',
                                      color: 'var(--text-primary)',
                                    }}
                                  >
                                    {languageDisplayName(item.language)}
                                  </span>
                                )}
                                {item.publishedYear && (
                                  <span
                                    className="rounded-full px-2 py-0.5 font-semibold"
                                    style={{
                                      backgroundColor: 'var(--bg-surface-elevated)',
                                      color: 'var(--text-secondary)',
                                    }}
                                  >
                                    {item.publishedYear}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isAdded || busyKey !== null}
                                onClick={() => void handleAddSuggestionToWishlist(item)}
                                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition disabled:opacity-60"
                                style={{
                                  backgroundColor: isAdded
                                    ? 'var(--bg-surface-elevated)'
                                    : 'var(--accent-primary)',
                                  color: isAdded ? 'var(--text-primary)' : 'var(--accent-contrast)',
                                  border: isAdded ? '1px solid var(--border-color)' : 'none',
                                }}
                              >
                                {isAdded ? (
                                  <Check className="h-3.5 w-3.5" />
                                ) : (
                                  <Heart className="h-3.5 w-3.5" />
                                )}
                                {isAdded
                                  ? 'On Wishlist'
                                  : isBusy
                                    ? 'Adding...'
                                    : 'Add to Wishlist'}
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleDismissSuggestion(rail.key, item)}
                                className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold transition"
                                style={{
                                  backgroundColor: 'var(--bg-surface-elevated)',
                                  color: 'var(--text-secondary)',
                                  border: '1px solid var(--border-color)',
                                }}
                              >
                                <X className="h-3.5 w-3.5" />
                                Not for me
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <WatchedAuthorsPanel
        open={authorsPanelOpen}
        profileId={activeProfile.id}
        onClose={() => setAuthorsPanelOpen(false)}
        onAuthorsChanged={() => void loadDiscover({ silent: true })}
      />

      <CoverZoomModal
        target={zoomTarget}
        isAdded={Boolean(zoomTarget && addedKeys[zoomTarget.key])}
        isBusy={Boolean(zoomTarget && busyKey === zoomTarget.key)}
        onClose={() => setZoomTarget(null)}
        onAddToWishlist={() => {
          if (!zoomTarget) return;
          if (zoomTarget.kind === 'release') {
            void handleAddReleaseToWishlist(zoomTarget.release);
          } else {
            void handleAddSuggestionToWishlist(zoomTarget.item);
          }
        }}
        onDismiss={
          zoomTarget?.kind === 'suggestion'
            ? () => {
                const { railKey, item } = zoomTarget;
                setZoomTarget(null);
                void handleDismissSuggestion(railKey, item);
              }
            : undefined
        }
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
