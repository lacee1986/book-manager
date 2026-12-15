import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Profile, ThemeId } from '@family-bookshelf/shared';
import { api } from '../lib/api';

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

  const refreshProfiles = useCallback(async (): Promise<Profile[]> => {
    const [{ profiles: nextProfiles }, { hasPin: nextHasPin }] = await Promise.all([
      api.getProfiles(),
      api.getPinStatus(),
    ]);
    setProfiles(nextProfiles);
    setHasPin(nextHasPin);
    setActiveProfile((current) => {
      if (!current) return null;
      return nextProfiles.find((p) => p.id === current.id) ?? null;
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
    }
  }, [activeProfile]);

  const selectProfile = useCallback(
    (profileOrId: Profile | string) => {
      const target =
        typeof profileOrId === 'string'
          ? profiles.find((p) => p.id === profileOrId) ?? null
          : profileOrId;
      if (!target) return;
      document.documentElement.dataset.theme = target.themeId;
      setActiveProfile(target);
    },
    [profiles]
  );

  const switchTheme = useCallback(
    async (themeId: ThemeId) => {
      if (!activeProfile) return;
      const previousTheme = activeProfile.themeId;
      const optimisticProfile: Profile = { ...activeProfile, themeId };
      document.documentElement.dataset.theme = themeId;
      setActiveProfile(optimisticProfile);
      setProfiles((prev) => prev.map((p) => (p.id === activeProfile.id ? optimisticProfile : p)));

      try {
        const { profile: saved } = await api.switchProfileTheme(activeProfile.id, themeId);
        document.documentElement.dataset.theme = saved.themeId;
        setActiveProfile(saved);
        setProfiles((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      } catch (err) {
        const reverted: Profile = { ...activeProfile, themeId: previousTheme };
        document.documentElement.dataset.theme = previousTheme;
        setActiveProfile(reverted);
        setProfiles((prev) => prev.map((p) => (p.id === reverted.id ? reverted : p)));
        throw err;
      }
    },
    [activeProfile]
  );

  const logoutToPicker = useCallback(() => {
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
