import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Profile, ThemeId } from '@family-bookshelf/shared';
import { api } from '../lib/api';
import { THEMES } from '../themes/themes';

const ACTIVE_PROFILE_STORAGE_KEY = 'family-bookshelf:activeProfileId';

function readStoredProfileId(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function writeStoredProfileId(profileId: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ACTIVE_PROFILE_STORAGE_KEY, profileId);
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function clearStoredProfileId(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(ACTIVE_PROFILE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function syncThemeColorMeta(themeId: ThemeId): void {
  if (typeof document === 'undefined') return;
  const theme = THEMES[themeId] ?? THEMES.space;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme.previewColors.surface);
  }
}

export interface ProfileContextValue {
  profiles: Profile[];
  activeProfile: Profile | null;
  hasPin: boolean;
  loading: boolean;
  error: string | null;
  selectProfile: (profileOrId: Profile | string) => void;
  refreshProfiles: () => Promise<Profile[]>;
  switchTheme: (themeId: ThemeId) => Promise<void>;
  logoutToPicker: () => void;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeProfile, setActiveProfile] = useState<Profile | null>(null);
  const [hasPin, setHasPin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const activeProfileIdRef = useRef<string | null>(null);
  const themeRequestRef = useRef(0);

  activeProfileIdRef.current = activeProfile?.id ?? null;

  const refreshProfiles = useCallback(async (): Promise<Profile[]> => {
    const [{ profiles: nextProfiles }, { hasPin: nextHasPin }] = await Promise.all([
      api.getProfiles(),
      api.getPinStatus(),
    ]);
    setProfiles(nextProfiles);
    setHasPin(nextHasPin);
    setActiveProfile((current) => {
      const targetId = current?.id ?? readStoredProfileId();
      if (!targetId) {
        activeProfileIdRef.current = null;
        return null;
      }
      const matched = nextProfiles.find((p) => p.id === targetId) ?? null;
      activeProfileIdRef.current = matched?.id ?? null;
      if (!matched) {
        clearStoredProfileId();
      } else {
        document.documentElement.dataset.theme = matched.themeId;
        syncThemeColorMeta(matched.themeId);
      }
      return matched;
    });
    return nextProfiles;
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    refreshProfiles()
      .then(() => {
        if (active) setError(null);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load family profiles');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshProfiles]);

  useEffect(() => {
    if (activeProfile) {
      document.documentElement.dataset.theme = activeProfile.themeId;
      syncThemeColorMeta(activeProfile.themeId);
    }
  }, [activeProfile]);

  const selectProfile = useCallback(
    (profileOrId: Profile | string) => {
      const target =
        typeof profileOrId === 'string'
          ? profiles.find((p) => p.id === profileOrId) ?? null
          : profileOrId;
      if (!target) return;
      activeProfileIdRef.current = target.id;
      writeStoredProfileId(target.id);
      document.documentElement.dataset.theme = target.themeId;
      syncThemeColorMeta(target.themeId);
      setActiveProfile(target);
    },
    [profiles]
  );

  const switchTheme = useCallback(
    async (themeId: ThemeId) => {
      if (!activeProfile) return;
      const targetId = activeProfile.id;
      const reqId = ++themeRequestRef.current;
      const previousTheme = activeProfile.themeId;
      const optimisticProfile: Profile = { ...activeProfile, themeId };
      document.documentElement.dataset.theme = themeId;
      syncThemeColorMeta(themeId);
      setActiveProfile(optimisticProfile);
      setProfiles((prev) => prev.map((p) => (p.id === targetId ? optimisticProfile : p)));

      try {
        const { profile: saved } = await api.switchProfileTheme(targetId, themeId);
        setProfiles((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
        if (activeProfileIdRef.current === targetId && themeRequestRef.current === reqId) {
          document.documentElement.dataset.theme = saved.themeId;
          syncThemeColorMeta(saved.themeId);
          setActiveProfile(saved);
        }
      } catch (err) {
        setProfiles((prev) =>
          prev.map((p) => (p.id === targetId ? { ...p, themeId: previousTheme } : p))
        );
        if (activeProfileIdRef.current === targetId && themeRequestRef.current === reqId) {
          document.documentElement.dataset.theme = previousTheme;
          syncThemeColorMeta(previousTheme);
          setActiveProfile((current) =>
            current && current.id === targetId ? { ...current, themeId: previousTheme } : current
          );
        }
        throw err;
      }
    },
    [activeProfile]
  );

  const logoutToPicker = useCallback(() => {
    activeProfileIdRef.current = null;
    clearStoredProfileId();
    setActiveProfile(null);
  }, []);

  const value = useMemo<ProfileContextValue>(
    () => ({
      profiles,
      activeProfile,
      hasPin,
      loading,
      error,
      selectProfile,
      refreshProfiles,
      switchTheme,
      logoutToPicker,
    }),
    [
      profiles,
      activeProfile,
      hasPin,
      loading,
      error,
      selectProfile,
      refreshProfiles,
      switchTheme,
      logoutToPicker,
    ]
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

/**
 * Returns household profiles, active profile state, and theme/switching actions.
 */
export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) {
    throw new Error('useProfile must be used inside a ProfileProvider');
  }
  return ctx;
}
