import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Bell, BookOpen, Check, CheckCheck, Heart, Trash2, X } from 'lucide-react';
import { languageDisplayName, type NotificationItem } from '@family-bookshelf/shared';
import { useProfile } from '../context/ProfileContext';
import { ApiError, api } from '../lib/api';

export interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  onUnreadCountChange?: (count: number) => void;
  onWishlistAdded?: () => void;
  onNotificationsChanged?: () => void;
}

function NotificationCover({ title, coverUrl }: { title: string; coverUrl: string | null }) {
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
        className="h-20 w-14 shrink-0 rounded-md object-cover shadow-xs"
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="flex h-20 w-14 shrink-0 flex-col items-center justify-center rounded-md p-1.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-color)',
        borderLeft: '3px solid var(--accent-primary)',
        color: 'var(--accent-primary)',
      }}
    >
      <BookOpen className="h-5 w-5 opacity-80" />
    </div>
  );
}

/**
 * Slide-over drawer for a reader's in-app new-release notifications,
 * supporting mark-read, mark-all-read, dismiss, and one-tap Add to Wishlist.
 */
export function NotificationDrawer({
  open,
  onClose,
  onUnreadCountChange,
  onWishlistAdded,
  onNotificationsChanged,
}: NotificationDrawerProps) {
  const { activeProfile } = useProfile();
  const titleId = useId();

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});

  const requestRef = useRef(0);
  const onUnreadCountChangeRef = useRef(onUnreadCountChange);
  onUnreadCountChangeRef.current = onUnreadCountChange;
  const onWishlistAddedRef = useRef(onWishlistAdded);
  onWishlistAddedRef.current = onWishlistAdded;
  const onNotificationsChangedRef = useRef(onNotificationsChanged);
  onNotificationsChangedRef.current = onNotificationsChanged;

  const profileId = activeProfile?.id;

  const loadNotifications = useCallback(async () => {
    if (!profileId || !open) return;
    const reqId = ++requestRef.current;
    setLoading(true);
    setError(null);
    setActionError(null);
    try {
      const res = await api.getNotifications(profileId);
      if (reqId !== requestRef.current) return;
      setNotifications(res.notifications);
      onUnreadCountChangeRef.current?.(res.unreadCount);
    } catch (err) {
      if (reqId !== requestRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      if (reqId === requestRef.current) {
        setLoading(false);
      }
    }
  }, [profileId, open]);

  useEffect(() => {
    if (!open) {
      setActionError(null);
      return;
    }
    void loadNotifications();
  }, [open, loadNotifications]);

  useEffect(() => {
    setAddedIds({});
  }, [profileId]);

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

  if (!open || !activeProfile) {
    return null;
  }

  const unreadCount = notifications.filter((item) => !item.isRead).length;

  const handleMarkRead = async (item: NotificationItem) => {
    if (busyId || markingAll || item.isRead) return;
    setBusyId(item.id);
    setActionError(null);
    try {
      const res = await api.updateNotification(activeProfile.id, item.id, { isRead: true });
      const next = notifications.map((entry) =>
        entry.id === item.id ? res.notification : entry
      );
      setNotifications(next);
      onUnreadCountChangeRef.current?.(next.filter((entry) => !entry.isRead).length);
      onNotificationsChangedRef.current?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not mark notification as read');
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (item: NotificationItem) => {
    if (busyId || markingAll) return;
    setBusyId(item.id);
    setActionError(null);
    try {
      await api.updateNotification(activeProfile.id, item.id, { isDismissed: true });
      const next = notifications.filter((entry) => entry.id !== item.id);
      setNotifications(next);
      onUnreadCountChangeRef.current?.(next.filter((entry) => !entry.isRead).length);
      onNotificationsChangedRef.current?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not dismiss notification');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (busyId || markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    setActionError(null);
    try {
      await api.markAllNotificationsRead(activeProfile.id);
      const next = notifications.map((entry) => ({ ...entry, isRead: true }));
      setNotifications(next);
      onUnreadCountChangeRef.current?.(0);
      onNotificationsChangedRef.current?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not mark all notifications as read');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleAddToWishlist = async (item: NotificationItem) => {
    if (busyId || markingAll) return;
    setBusyId(item.id);
    setActionError(null);
    try {
      await api.createBook(activeProfile.id, {
        title: item.title,
        authors: item.authorName ? [item.authorName] : [],
        placement: 'wishlist',
        readingStatus: 'unread',
        workKey: item.workKey,
        isbn13: item.isbn13,
        coverUrl: item.coverUrl,
        language: item.language,
      });
      setAddedIds((prev) => ({ ...prev, [item.id]: true }));
      onWishlistAddedRef.current?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setAddedIds((prev) => ({ ...prev, [item.id]: true }));
      } else {
        setActionError(err instanceof Error ? err.message : 'Could not add book to wishlist');
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          borderLeft: 'var(--border-width) solid var(--border-color)',
        }}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-4"
          style={{ borderBottom: '1px solid var(--border-color)' }}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
            >
              <Bell className="h-4 w-4" />
            </span>
            <div>
              <h2 id={titleId} className="text-base font-extrabold sm:text-lg">
                Notifications
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {unreadCount === 0 ? 'All caught up' : `${unreadCount} unread`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={unreadCount === 0 || Boolean(busyId) || markingAll}
              onClick={() => void handleMarkAllRead()}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-45"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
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
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {actionError && (
            <div
              role="alert"
              className="rounded-xl border border-red-400/50 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500"
            >
              {actionError}
            </div>
          )}

          {loading ? (
            <div className="py-10 text-center text-sm font-semibold">Loading notifications...</div>
          ) : error ? (
            <div role="alert" className="space-y-3 py-8 text-center">
              <p className="text-sm font-bold text-red-500">{error}</p>
              <button
                type="button"
                onClick={() => void loadNotifications()}
                className="rounded-xl px-4 py-2 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-contrast)',
                }}
              >
                Try Again
              </button>
            </div>
          ) : notifications.length === 0 ? (
            <div
              className="rounded-2xl p-6 text-center text-sm"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border-color)',
              }}
            >
              You&apos;re all caught up! New releases from your watched authors will show up here.
            </div>
          ) : (
            <ul className="space-y-3">
              {notifications.map((item) => {
                const isAdded = Boolean(addedIds[item.id]);

                return (
                  <li
                    key={item.id}
                    className="rounded-2xl p-3.5 transition"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      border: item.isRead
                        ? '1px solid var(--border-color)'
                        : '1.5px solid var(--accent-primary)',
                    }}
                  >
                    <div className="flex gap-3">
                      <NotificationCover title={item.title} coverUrl={item.coverUrl} />

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!item.isRead && (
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
                          {item.language && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor: 'var(--badge-bg)',
                                color: 'var(--badge-text)',
                              }}
                            >
                              {languageDisplayName(item.language)}
                            </span>
                          )}
                          {item.publishedDate && (
                            <span
                              className="text-[11px] font-semibold"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {item.publishedDate}
                            </span>
                          )}
                        </div>

                        <p className="text-sm font-extrabold leading-snug">{item.title}</p>
                        <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                          {item.authorName}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            disabled={isAdded || Boolean(busyId) || markingAll}
                            onClick={() => void handleAddToWishlist(item)}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition disabled:opacity-60"
                            style={{
                              backgroundColor: isAdded
                                ? 'var(--bg-surface)'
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
                            {isAdded ? 'On Wishlist' : 'Add to Wishlist'}
                          </button>

                          {!item.isRead && (
                            <button
                              type="button"
                              disabled={Boolean(busyId) || markingAll}
                              onClick={() => void handleMarkRead(item)}
                              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-50"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--border-color)',
                              }}
                            >
                              <Check className="h-3.5 w-3.5" />
                              Mark read
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={Boolean(busyId) || markingAll}
                            onClick={() => void handleDismiss(item)}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-secondary)',
                              border: '1px solid var(--border-color)',
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Dismiss
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
