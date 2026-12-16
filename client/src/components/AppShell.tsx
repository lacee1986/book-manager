import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  Bell,
  BookOpen,
  BookPlus,
  Heart,
  Palette,
  Settings,
  Sparkles,
} from 'lucide-react';
import { useProfile } from '../context/ProfileContext';
import { THEME_LIST, THEMES } from '../themes/themes';
import { AppLogo } from './AppLogo';
import { Avatar } from './Avatar';

export type AppTab = 'shelf' | 'wishlist' | 'add' | 'discover';

export interface AppShellProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  unreadCount: number;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
  ownedCount: number;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof BookOpen }> = [
  { id: 'shelf', label: 'Shelf', icon: BookOpen },
  { id: 'wishlist', label: 'Wishlist', icon: Heart },
  { id: 'add', label: 'Add Books', icon: BookPlus },
  { id: 'discover', label: 'Discover', icon: Sparkles },
];

/**
 * Responsive application shell with bottom tab navigation (< 1024px) adapting to a
 * left sidebar (>= 1024px), profile switcher, quick theme menu, bell, and settings.
 */
export function AppShell({
  activeTab,
  onTabChange,
  unreadCount,
  onOpenNotifications,
  onOpenSettings,
  ownedCount,
  children,
}: AppShellProps) {
  const { activeProfile, switchTheme, logoutToPicker } = useProfile();
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [themeError, setThemeError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const activeProfileIdRef = useRef<string | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  activeProfileIdRef.current = activeProfile?.id ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setThemeError(null);
    setThemeMenuOpen(false);
  }, [activeProfile?.id]);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setThemeMenuOpen(false);
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [themeMenuOpen]);

  if (!activeProfile) {
    return null;
  }

  const currentTheme = THEMES[activeProfile.themeId] ?? THEMES.space;

  return (
    <div className="theme-canvas flex min-h-screen flex-col lg:flex-row">
      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-1 border-t px-2 py-1.5 lg:sticky lg:top-0 lg:inset-auto lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:items-stretch lg:justify-between lg:overflow-y-auto lg:border-r lg:border-t-0 lg:p-4"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-color)',
        }}
      >
        <div className="flex flex-1 items-center justify-around gap-0.5 lg:flex-none lg:flex-col lg:items-stretch lg:gap-1.5">
          <div className="mb-5 hidden items-center gap-3 px-2 pt-1 lg:flex">
            <AppLogo size={32} className="shrink-0" />
            <div className="min-w-0">
              <p className="font-display truncate text-base font-bold tracking-tight">Family Bookshelf</p>
              <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                {ownedCount} {ownedCount === 1 ? 'book' : 'books'} on shelf
              </p>
            </div>
          </div>

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onTabChange(item.id)}
                className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 py-1.5 text-[11px] font-semibold transition lg:flex-none lg:flex-row lg:justify-start lg:gap-3 lg:px-3.5 lg:py-2.5 lg:text-sm"
                style={{
                  backgroundColor: isActive ? 'var(--bg-surface-elevated)' : 'transparent',
                  color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                  borderLeft: isActive ? '4px solid var(--accent-primary)' : '4px solid transparent',
                }}
              >
                <Icon
                  className="h-4 w-4 shrink-0"
                  style={{ color: isActive ? 'var(--accent-primary)' : 'currentColor' }}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="order-first shrink-0 lg:order-last lg:pt-4">
          <button
            type="button"
            onClick={logoutToPicker}
            title={`Switch profile (${activeProfile.name})`}
            className="flex items-center gap-1.5 rounded-xl px-2 py-1.5 text-left text-xs font-bold transition lg:w-full lg:justify-between lg:gap-2.5 lg:px-3 lg:py-2.5"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
            }}
          >
            <span className="sr-only">Switch Profile: </span>
            <span className="flex min-w-0 items-center gap-2">
              <Avatar avatarId={activeProfile.avatarId} size={28} />
              <span className="max-w-[4.5rem] truncate text-[11px] font-bold sm:max-w-[7rem] lg:max-w-none lg:text-sm">
                {activeProfile.name}
              </span>
            </span>
            <ArrowLeftRight
              className="hidden h-4 w-4 shrink-0 lg:block"
              style={{ color: 'var(--text-secondary)' }}
            />
          </button>
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3 backdrop-blur-md sm:px-6"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderBottom: 'var(--border-width) solid var(--border-color)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2.5 lg:hidden">
              <AppLogo size={28} className="shrink-0" />
              <span className="font-display text-base font-bold tracking-tight">
                Family Bookshelf
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative" ref={themeMenuRef}>
              <button
                type="button"
                aria-label={`Theme: ${currentTheme.name}`}
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
                onClick={() => setThemeMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold sm:text-sm"
                style={{
                  backgroundColor: 'var(--bg-surface-elevated)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <Palette className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
                <span className="hidden sm:inline">{currentTheme.name}</span>
              </button>

              {themeMenuOpen && (
                <div
                  role="menu"
                  aria-label="Select shelf theme"
                  className="theme-surface absolute right-0 mt-2 max-h-[70vh] w-64 overflow-y-auto p-1.5"
                >
                  {THEME_LIST.map((theme) => {
                    const selected = activeProfile.themeId === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        onClick={() => {
                          const targetProfileId = activeProfile.id;
                          setThemeMenuOpen(false);
                          setThemeError(null);
                          void switchTheme(theme.id).catch((err: unknown) => {
                            if (mountedRef.current && activeProfileIdRef.current === targetProfileId) {
                              setThemeError(
                                err instanceof Error
                                  ? err.message
                                  : 'Could not save theme preference'
                              );
                            }
                          });
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold transition"
                        style={{
                          backgroundColor: selected ? 'var(--badge-bg)' : 'transparent',
                          color: selected ? 'var(--badge-text)' : 'var(--text-primary)',
                        }}
                      >
                        <span
                          className="flex h-4 w-7 shrink-0 overflow-hidden rounded-full border"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          <span
                            className="h-full w-1/2"
                            style={{ backgroundColor: theme.previewColors.bg }}
                          />
                          <span
                            className="h-full w-1/2"
                            style={{ backgroundColor: theme.previewColors.accent }}
                          />
                        </span>
                        <span className="truncate">{theme.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              aria-label="Notifications"
              onClick={onOpenNotifications}
              className="relative rounded-xl p-2 transition"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span
                  aria-label={`${unreadCount} unread notifications`}
                  className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-extrabold"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label="Settings"
              onClick={onOpenSettings}
              className="rounded-xl p-2 transition"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            >
              <Settings className="h-5 w-5" />
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 pb-24 sm:px-6 lg:pb-8">
          {themeError && (
            <div
              role="alert"
              className="mx-auto mb-4 max-w-6xl rounded-xl border border-red-400/50 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-500"
            >
              {themeError}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
