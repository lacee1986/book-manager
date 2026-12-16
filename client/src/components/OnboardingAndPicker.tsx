import { useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { Lock, ShieldCheck, UserPlus } from 'lucide-react';
import type { Profile, ProfileRole, ThemeId } from '@family-bookshelf/shared';
import { useProfile } from '../context/ProfileContext';
import { api } from '../lib/api';
import { THEME_LIST } from '../themes/themes';
import { AppLogo } from './AppLogo';
import { AVATARS, Avatar } from './Avatar';

interface ProfileDraft {
  name: string;
  avatarId: string;
  themeId: ThemeId;
  readingLanguages: string[];
}

interface ProfileFieldsProps {
  idPrefix: string;
  nameLabel: string;
  namePlaceholder: string;
  draft: ProfileDraft;
  onChange: (next: ProfileDraft) => void;
  onPreviewTheme?: (themeId: ThemeId) => void;
  languageLabelPrefix?: string;
}

function toggleLanguage(current: string[], code: string): string[] {
  const exists = current.includes(code);
  if (exists && current.length === 1) {
    return current;
  }
  return exists ? current.filter((item) => item !== code) : [...current, code];
}

function ProfileFields({
  idPrefix,
  nameLabel,
  namePlaceholder,
  draft,
  onChange,
  onPreviewTheme,
  languageLabelPrefix = '',
}: ProfileFieldsProps) {
  const inputId = `${idPrefix}-name`;

  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor={inputId}
          className="mb-1.5 block text-sm font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          {nameLabel}
        </label>
        <input
          id={inputId}
          type="text"
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
          placeholder={namePlaceholder}
          className="w-full rounded-xl px-3.5 py-2.5 text-sm outline-none transition"
          style={{
            backgroundColor: 'var(--bg-surface-elevated)',
            color: 'var(--text-primary)',
            border: 'var(--border-width) solid var(--border-color)',
          }}
        />
      </div>

      <div>
        <span
          className="mb-2 block text-sm font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          Choose an avatar
        </span>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
          {AVATARS.map((avatar) => {
            const selected = draft.avatarId === avatar.id;
            return (
              <button
                key={avatar.id}
                type="button"
                aria-label={`${idPrefix} avatar ${avatar.label}`}
                aria-pressed={selected}
                onClick={() => onChange({ ...draft, avatarId: avatar.id })}
                className="flex flex-col items-center gap-1 rounded-xl p-2 text-xs transition"
                style={{
                  backgroundColor: selected ? 'var(--badge-bg)' : 'var(--bg-surface-elevated)',
                  border: selected
                    ? '2px solid var(--accent-primary)'
                    : '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <Avatar avatarId={avatar.id} size={36} />
                <span className="truncate text-[11px] font-medium">{avatar.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span
          className="mb-2 block text-sm font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          Bookshelf theme
        </span>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {THEME_LIST.map((theme) => {
            const selected = draft.themeId === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  onChange({ ...draft, themeId: theme.id });
                  onPreviewTheme?.(theme.id);
                }}
                className="flex items-center gap-3 rounded-xl p-3 text-left transition"
                style={{
                  backgroundColor: selected ? 'var(--badge-bg)' : 'var(--bg-surface-elevated)',
                  border: selected
                    ? '2px solid var(--accent-primary)'
                    : '1px solid var(--border-color)',
                }}
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
                  style={{
                    backgroundColor: theme.previewColors.bg,
                    borderColor: theme.previewColors.accent,
                  }}
                >
                  <span
                    className="h-2.5 w-6 rounded-sm"
                    style={{ backgroundColor: theme.previewColors.shelf }}
                  />
                </span>
                <span className="min-w-0">
                  <span
                    className="block text-sm font-bold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {theme.name}
                  </span>
                  <span className="block text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                    {theme.tagline}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span
          className="mb-2 block text-sm font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          Reading languages
        </span>
        <div className="flex flex-wrap gap-3">
          {[
            { code: 'en', label: `${languageLabelPrefix}English (EN)` },
            { code: 'hu', label: `${languageLabelPrefix}Hungarian / Magyar (HU)` },
          ].map((lang) => {
            const checked = draft.readingLanguages.includes(lang.code);
            return (
              <label
                key={lang.code}
                className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium"
                style={{
                  backgroundColor: checked ? 'var(--badge-bg)' : 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-primary)',
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    onChange({
                      ...draft,
                      readingLanguages: toggleLanguage(draft.readingLanguages, lang.code),
                    })
                  }
                />
                <span>{lang.label}</span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * First-run household onboarding wizard (at 0 profiles) and Netflix-style profile picker.
 */
export function OnboardingAndPicker() {
  const { profiles, selectProfile, refreshProfiles } = useProfile();

  const [parentDraft, setParentDraft] = useState<ProfileDraft>({
    name: '',
    avatarId: 'reader',
    themeId: 'space',
    readingLanguages: ['en'],
  });
  const [includeKid, setIncludeKid] = useState(false);
  const [kidDraft, setKidDraft] = useState<ProfileDraft>({
    name: '',
    avatarId: 'dino',
    themeId: 'forest',
    readingLanguages: ['en'],
  });
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdParent, setCreatedParent] = useState<Profile | null>(null);
  const createdParentRef = useRef<Profile | null>(null);
  const createdKidRef = useRef<Profile | null>(null);
  const pinSavedRef = useRef(false);

  if (profiles.length > 0) {
    return (
      <div className="theme-canvas min-h-screen px-4 py-10 sm:px-8">
        <div className="mx-auto max-w-4xl">
          <div className="mb-8 flex items-center gap-3.5">
            <AppLogo size={42} className="shrink-0 drop-shadow-sm" />
            <div>
              <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
                Who&apos;s reading today?
              </h1>
              <p className="mt-1 text-sm sm:text-base" style={{ color: 'var(--text-secondary)' }}>
                Pick a profile to open your bookshelf.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {profiles.map((profile, idx) => (
              <motion.button
                key={profile.id}
                type="button"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: idx * 0.04 }}
                whileHover={{ y: -4 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => selectProfile(profile)}
                className="theme-surface group flex flex-col items-center p-6 text-center transition"
              >
                <div
                  className="mb-4 rounded-full p-1.5 transition group-hover:scale-105"
                  style={{ border: '3px solid var(--accent-primary)' }}
                >
                  <Avatar avatarId={profile.avatarId} size={84} />
                </div>
                <span className="text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
                  {profile.name}
                </span>
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize"
                    style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
                  >
                    {profile.role}
                  </span>
                  {profile.readingLanguages.map((lang) => (
                    <span
                      key={lang}
                      className="rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase"
                      style={{
                        backgroundColor: 'var(--bg-surface-elevated)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {lang}
                    </span>
                  ))}
                </div>
              </motion.button>
            ))}
          </div>

          <div className="mt-10 mx-auto max-w-xl">
            <div className="shelf-plank" aria-hidden="true" />
          </div>
        </div>
      </div>
    );
  }

  async function handleOnboardingSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    const parentName = parentDraft.name.trim();
    if (!parentName) {
      setErrorMessage('Please enter a parent profile name.');
      return;
    }

    const trimmedKidName = kidDraft.name.trim();
    if (includeKid && !trimmedKidName) {
      setErrorMessage('Please enter a name for the kid profile or uncheck adding a kid profile.');
      return;
    }

    const trimmedPin = pin.trim();
    if (trimmedPin && !/^\d{4}$/.test(trimmedPin)) {
      setErrorMessage('Parent PIN must be exactly 4 digits, or leave it blank.');
      return;
    }

    setSubmitting(true);
    try {
      let parentProfile = createdParentRef.current;
      if (!parentProfile) {
        const res = await api.createProfile({
          name: parentName,
          avatarId: parentDraft.avatarId,
          role: 'parent' satisfies ProfileRole,
          themeId: parentDraft.themeId,
          readingLanguages: parentDraft.readingLanguages,
        });
        parentProfile = res.profile;
        createdParentRef.current = parentProfile;
        setCreatedParent(parentProfile);
      }

      if (includeKid && trimmedKidName && !createdKidRef.current) {
        const kidRes = await api.createProfile({
          name: trimmedKidName,
          avatarId: kidDraft.avatarId,
          role: 'kid' satisfies ProfileRole,
          themeId: kidDraft.themeId,
          readingLanguages: kidDraft.readingLanguages,
        });
        createdKidRef.current = kidRes.profile;
      }

      if (trimmedPin && !pinSavedRef.current) {
        await api.setPin(trimmedPin);
        pinSavedRef.current = true;
      }

      await refreshProfiles();
      selectProfile(parentProfile);
    } catch (err: unknown) {
      const baseMsg = err instanceof Error ? err.message : 'Failed to finish onboarding setup';
      if (createdParentRef.current) {
        setErrorMessage(
          `Your parent profile "${createdParentRef.current.name}" was created, but finishing setup failed: ${baseMsg}. You can retry remaining steps or continue to the app.`
        );
      } else {
        setErrorMessage(baseMsg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleContinueToApp() {
    const parentProfile = createdParentRef.current;
    if (!parentProfile || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await refreshProfiles();
      selectProfile(parentProfile);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not enter app with created profile'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="theme-canvas min-h-screen px-4 py-8 sm:px-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="mx-auto max-w-3xl"
      >
        <div className="mb-6 flex items-center gap-3.5">
          <AppLogo size={44} className="shrink-0 drop-shadow-sm" />
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">
              Welcome to Family Bookshelf
            </h1>
            <p className="mt-1 text-sm sm:text-base" style={{ color: 'var(--text-secondary)' }}>
              Set up your first parent shelf, optionally add a reader, and choose a look for each person.
            </p>
          </div>
        </div>

        <form onSubmit={handleOnboardingSubmit} className="theme-surface space-y-6 p-6 sm:p-8">
          <section className="space-y-4">
            <h2 className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              Parent profile
            </h2>
            <ProfileFields
              idPrefix="parent"
              nameLabel="Parent Name"
              namePlaceholder="e.g., Éva or Mom"
              draft={parentDraft}
              onChange={setParentDraft}
              onPreviewTheme={(themeId) => {
                document.documentElement.dataset.theme = themeId;
              }}
            />
          </section>

          <hr style={{ borderColor: 'var(--border-color)' }} />

          <section className="space-y-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-bold">
              <input
                type="checkbox"
                checked={includeKid}
                onChange={(e) => setIncludeKid(e.target.checked)}
              />
              <UserPlus className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
              <span>Add a kid profile now (optional)</span>
            </label>

            {includeKid && (
              <div
                className="rounded-2xl p-4 sm:p-5"
                style={{
                  backgroundColor: 'var(--bg-surface-elevated)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <ProfileFields
                  idPrefix="kid"
                  nameLabel="Kid Name"
                  namePlaceholder="e.g., Bálint or Zorka"
                  draft={kidDraft}
                  onChange={setKidDraft}
                  languageLabelPrefix="Kid "
                />
              </div>
            )}
          </section>

          <hr style={{ borderColor: 'var(--border-color)' }} />

          <section className="space-y-2">
            <label
              htmlFor="optional-parent-pin"
              className="flex items-center gap-2 text-sm font-bold"
              style={{ color: 'var(--text-primary)' }}
            >
              <Lock className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
              Optional Parent PIN
            </label>
            <input
              id="optional-parent-pin"
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="4 digits (leave blank for no PIN)"
              className="w-full rounded-xl px-3.5 py-2.5 text-sm outline-none sm:max-w-xs"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
                border: 'var(--border-width) solid var(--border-color)',
              }}
            />
            <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              Protects household profile edits and PIN changes only — switching shelves stays
              instant.
            </p>
          </section>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl px-4 py-3 text-sm font-medium"
              style={{
                backgroundColor: 'rgba(239, 68, 68, 0.14)',
                color: '#ef4444',
                border: '1px solid rgba(239, 68, 68, 0.4)',
              }}
            >
              {errorMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl px-5 py-3 text-base font-bold transition disabled:opacity-60 sm:w-auto"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-contrast)',
              }}
            >
              {submitting
                ? 'Setting up your library...'
                : createdParent
                  ? 'Retry Setup'
                  : 'Start Our Bookshelf'}
            </button>

            {createdParent && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleContinueToApp()}
                className="w-full rounded-xl px-5 py-3 text-base font-bold transition disabled:opacity-60 sm:w-auto"
                style={{
                  backgroundColor: 'var(--bg-surface-elevated)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                Continue to app
              </button>
            )}
          </div>
        </form>
      </motion.div>
    </div>
  );
}
