import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Profile, ProfileRole, ThemeId } from '@family-bookshelf/shared';
import { useProfile } from '../context/ProfileContext';
import { api } from '../lib/api';
import { THEME_LIST, THEMES } from '../themes/themes';
import { AVATARS, Avatar } from './Avatar';

export interface ParentSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

interface ProfileFormDraft {
  name: string;
  role: ProfileRole;
  avatarId: string;
  themeId: ThemeId;
  readingLanguages: string[];
}

const LANGUAGE_OPTIONS = [
  { code: 'en', label: 'English (EN)' },
  { code: 'hu', label: 'Hungarian / Magyar (HU)' },
] as const;

function toggleLanguage(current: string[], code: string): string[] {
  const exists = current.includes(code);
  if (exists && current.length === 1) {
    return current;
  }
  return exists ? current.filter((item) => item !== code) : [...current, code];
}

function emptyDraft(): ProfileFormDraft {
  return {
    name: '',
    role: 'kid',
    avatarId: 'dino',
    themeId: 'forest',
    readingLanguages: ['en'],
  };
}

function draftFromProfile(profile: Profile): ProfileFormDraft {
  return {
    name: profile.name,
    role: profile.role,
    avatarId: profile.avatarId,
    themeId: profile.themeId,
    readingLanguages: profile.readingLanguages.length > 0 ? [...profile.readingLanguages] : ['en'],
  };
}

/**
 * PIN-gated Parent Settings modal for household profile CRUD, per-profile reading languages,
 * Parent PIN management, and manual new-release checks. Verified PIN lives in component state only.
 */
export function ParentSettingsModal({ open, onClose }: ParentSettingsModalProps) {
  const { profiles, hasPin, refreshProfiles } = useProfile();

  const titleId = useId();
  const pinGateInputId = useId();
  const newPinInputId = useId();
  const profileNameInputId = useId();
  const profileRoleSelectId = useId();

  // Verified PIN is kept strictly in React state for the open modal session only
  const [verifiedPin, setVerifiedPin] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState(false);

  const [formMode, setFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProfileFormDraft>(emptyDraft);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);

  const [newPin, setNewPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [pinFeedback, setPinFeedback] = useState<string | null>(null);
  const [pinSectionError, setPinSectionError] = useState<string | null>(null);

  const [checkingReleases, setCheckingReleases] = useState(false);
  const [releaseSummary, setReleaseSummary] = useState<string | null>(null);
  const [releaseError, setReleaseError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setVerifiedPin(null);
      setPinInput('');
      setPinError(null);
      setVerifyingPin(false);
      setFormMode('closed');
      setEditingProfileId(null);
      setConfirmDeleteId(null);
      setProfileError(null);
      setProfileFeedback(null);
      setNewPin('');
      setPinFeedback(null);
      setPinSectionError(null);
      setReleaseSummary(null);
      setReleaseError(null);
    }
  }, [open]);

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

  const isUnlocked = !hasPin || verifiedPin !== null;
  const activePin = hasPin ? verifiedPin ?? undefined : undefined;

  async function handleUnlockSubmit(event: FormEvent) {
    event.preventDefault();
    setPinError(null);

    const trimmed = pinInput.trim();
    if (!/^\d{4}$/.test(trimmed)) {
      setPinError('Please enter your 4-digit Parent PIN.');
      return;
    }

    setVerifyingPin(true);
    try {
      const res = await api.verifyPin(trimmed);
      if (!res.valid) {
        setPinError('Invalid PIN. Please try again.');
        return;
      }
      setVerifiedPin(trimmed);
      setPinInput('');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Invalid PIN. Please try again.');
    } finally {
      setVerifyingPin(false);
    }
  }

  function openCreateForm() {
    setFormMode('create');
    setEditingProfileId(null);
    setDraft(emptyDraft());
    setProfileError(null);
    setProfileFeedback(null);
    setConfirmDeleteId(null);
  }

  function openEditForm(profile: Profile) {
    setFormMode('edit');
    setEditingProfileId(profile.id);
    setDraft(draftFromProfile(profile));
    setProfileError(null);
    setProfileFeedback(null);
    setConfirmDeleteId(null);
  }

  async function handleProfileSubmit(event: FormEvent) {
    event.preventDefault();
    setProfileError(null);
    setProfileFeedback(null);

    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      setProfileError('Profile name is required.');
      return;
    }

    setProfileBusy(true);
    try {
      if (formMode === 'create') {
        await api.createProfile(
          {
            name: trimmedName,
            role: draft.role,
            avatarId: draft.avatarId,
            themeId: draft.themeId,
            readingLanguages: draft.readingLanguages,
          },
          activePin
        );
        await refreshProfiles();
        setFormMode('closed');
        setProfileFeedback(`Added profile "${trimmedName}".`);
      } else if (formMode === 'edit' && editingProfileId) {
        await api.updateProfile(
          editingProfileId,
          {
            name: trimmedName,
            role: draft.role,
            avatarId: draft.avatarId,
            themeId: draft.themeId,
            readingLanguages: draft.readingLanguages,
          },
          activePin
        );
        await refreshProfiles();
        setFormMode('closed');
        setEditingProfileId(null);
        setProfileFeedback(`Saved changes for "${trimmedName}".`);
      }
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleDeleteProfile(profile: Profile) {
    if (profileBusy || profiles.length <= 1) return;
    setProfileError(null);
    setProfileFeedback(null);
    setProfileBusy(true);
    try {
      await api.deleteProfile(profile.id, activePin);
      await refreshProfiles();
      setConfirmDeleteId(null);
      if (editingProfileId === profile.id) {
        setFormMode('closed');
        setEditingProfileId(null);
      }
      setProfileFeedback(`Deleted profile "${profile.name}".`);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Could not delete profile.');
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleSavePin(event: FormEvent) {
    event.preventDefault();
    setPinSectionError(null);
    setPinFeedback(null);

    const trimmed = newPin.trim();
    if (!/^\d{4}$/.test(trimmed)) {
      setPinSectionError('PIN must be exactly 4 digits.');
      return;
    }

    setPinSaving(true);
    try {
      await api.setPin(trimmed, activePin);
      setVerifiedPin(trimmed);
      setNewPin('');
      await refreshProfiles();
      setPinFeedback('Parent PIN updated.');
    } catch (err) {
      setPinSectionError(err instanceof Error ? err.message : 'Could not update Parent PIN.');
    } finally {
      setPinSaving(false);
    }
  }

  async function handleClearPin() {
    if (pinSaving) return;
    setPinSectionError(null);
    setPinFeedback(null);
    setPinSaving(true);
    try {
      await api.setPin(null, activePin);
      setVerifiedPin(null);
      setNewPin('');
      await refreshProfiles();
      setPinFeedback('Parent PIN removed.');
    } catch (err) {
      setPinSectionError(err instanceof Error ? err.message : 'Could not remove Parent PIN.');
    } finally {
      setPinSaving(false);
    }
  }

  async function handleCheckReleases() {
    if (checkingReleases) return;
    setReleaseError(null);
    setReleaseSummary(null);
    setCheckingReleases(true);
    try {
      const result = await api.checkReleases(activePin);
      const countText =
        result.createdCount === 0
          ? 'No new releases found right now.'
          : `Found ${result.createdCount} new ${result.createdCount === 1 ? 'release' : 'releases'}.`;
      const warningText =
        result.warnings && result.warnings.length > 0
          ? ` (${result.warnings.join('; ')})`
          : '';
      setReleaseSummary(`${countText}${warningText}`);
    } catch (err) {
      setReleaseError(err instanceof Error ? err.message : 'Release check failed.');
    } finally {
      setCheckingReleases(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-8 backdrop-blur-xs sm:px-6 sm:py-10"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="theme-surface relative max-h-[82vh] w-full max-w-2xl overflow-y-auto px-5 py-7 sm:px-7 sm:py-8"
      >
        <div className="mb-5 flex items-start justify-between gap-3 pr-10">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
            >
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h2 id={titleId} className="text-xl font-extrabold sm:text-2xl">
                Parent Settings
              </h2>
              <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                Manage family profiles, reading languages, Parent PIN &amp; release checks
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close parent settings"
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

        {!isUnlocked ? (
          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div
              className="rounded-2xl p-4 sm:p-5"
              style={{
                backgroundColor: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-color)',
              }}
            >
              <div className="mb-3 flex items-center gap-2 text-sm font-bold">
                <Lock className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
                <span>Parent PIN required to edit household settings</span>
              </div>

              <label
                htmlFor={pinGateInputId}
                className="mb-1.5 block text-xs font-bold uppercase tracking-wide"
                style={{ color: 'var(--text-secondary)' }}
              >
                Parent PIN
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  id={pinGateInputId}
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4-digit PIN"
                  autoFocus
                  className="w-40 rounded-xl px-3.5 py-2 text-sm tracking-widest outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    border: 'var(--border-width) solid var(--border-color)',
                  }}
                />
                <button
                  type="submit"
                  disabled={verifyingPin}
                  className="rounded-xl px-4 py-2 text-sm font-bold transition disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  {verifyingPin ? 'Checking...' : 'Unlock'}
                </button>
              </div>

              {pinError && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-red-400/50 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500"
                >
                  {pinError}
                </div>
              )}
            </div>
          </form>
        ) : (
          <div className="space-y-6">
            {/* Household Profiles Section */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
                  <h3 className="text-base font-extrabold">Family Profiles</h3>
                </div>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Profile
                </button>
              </div>

              {profileError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-400/50 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500"
                >
                  {profileError}
                </div>
              )}

              {profileFeedback && (
                <p
                  role="status"
                  className="rounded-xl px-3 py-2 text-xs font-bold"
                  style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
                >
                  {profileFeedback}
                </p>
              )}

              <ul className="space-y-2">
                {profiles.map((profile) => {
                  const themeName = THEMES[profile.themeId]?.name ?? profile.themeId;
                  const confirming = confirmDeleteId === profile.id;
                  return (
                    <li
                      key={profile.id}
                      data-profile-id={profile.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl p-3"
                      style={{
                        backgroundColor: 'var(--bg-surface-elevated)',
                        border: '1px solid var(--border-color)',
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar avatarId={profile.avatarId} size={40} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-bold">{profile.name}</span>
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                              style={{
                                backgroundColor: 'var(--badge-bg)',
                                color: 'var(--badge-text)',
                              }}
                            >
                              {profile.role}
                            </span>
                          </div>
                          <div
                            className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <span>{themeName}</span>
                            <span>•</span>
                            <span className="uppercase">
                              {profile.readingLanguages.join(', ')}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Edit ${profile.name}`}
                          onClick={() => openEditForm(profile)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--border-color)',
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>

                        {!confirming ? (
                          <button
                            type="button"
                            aria-label={`Delete ${profile.name}`}
                            disabled={profiles.length <= 1 || profileBusy}
                            onClick={() => setConfirmDeleteId(profile.id)}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-red-500 disabled:opacity-40"
                            style={{ border: '1px solid rgba(239, 68, 68, 0.35)' }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={profileBusy}
                              onClick={() => void handleDeleteProfile(profile)}
                              className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              disabled={profileBusy}
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg px-2 py-1.5 text-xs font-semibold"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-primary)',
                                border: '1px solid var(--border-color)',
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {formMode !== 'closed' && (
                <form
                  onSubmit={handleProfileSubmit}
                  className="space-y-4 rounded-2xl p-4"
                  style={{
                    backgroundColor: 'var(--bg-surface-elevated)',
                    border: 'var(--border-width) solid var(--accent-primary)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-extrabold">
                      {formMode === 'create' ? 'New Household Profile' : 'Edit Profile'}
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setFormMode('closed');
                        setEditingProfileId(null);
                      }}
                      className="text-xs font-semibold underline"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={profileNameInputId}
                        className="mb-1 block text-xs font-bold"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Profile Name
                      </label>
                      <input
                        id={profileNameInputId}
                        type="text"
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        placeholder="e.g., Zorka or Éva"
                        className="w-full rounded-xl px-3 py-2 text-sm outline-none"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--border-color)',
                        }}
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={profileRoleSelectId}
                        className="mb-1 block text-xs font-bold"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Role
                      </label>
                      <select
                        id={profileRoleSelectId}
                        value={draft.role}
                        onChange={(e) =>
                          setDraft({ ...draft, role: e.target.value as ProfileRole })
                        }
                        className="w-full rounded-xl px-3 py-2 text-sm outline-none"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          border: '1px solid var(--border-color)',
                        }}
                      >
                        <option value="kid">Kid</option>
                        <option value="parent">Parent</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <span
                      className="mb-1.5 block text-xs font-bold"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Avatar
                    </span>
                    <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
                      {AVATARS.map((avatar) => {
                        const selected = draft.avatarId === avatar.id;
                        return (
                          <button
                            key={avatar.id}
                            type="button"
                            aria-label={`Avatar ${avatar.label}`}
                            aria-pressed={selected}
                            onClick={() => setDraft({ ...draft, avatarId: avatar.id })}
                            className="flex flex-col items-center gap-1 rounded-xl p-1.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: selected ? 'var(--badge-bg)' : 'var(--bg-surface)',
                              border: selected
                                ? '2px solid var(--accent-primary)'
                                : '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <Avatar avatarId={avatar.id} size={30} />
                            <span className="truncate">{avatar.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span
                      className="mb-1.5 block text-xs font-bold"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Bookshelf Theme
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {THEME_LIST.map((theme) => {
                        const selected = draft.themeId === theme.id;
                        return (
                          <button
                            key={theme.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setDraft({ ...draft, themeId: theme.id })}
                            className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold"
                            style={{
                              backgroundColor: selected ? 'var(--badge-bg)' : 'var(--bg-surface)',
                              border: selected
                                ? '2px solid var(--accent-primary)'
                                : '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <span
                              className="h-3.5 w-3.5 shrink-0 rounded-full border"
                              style={{
                                backgroundColor: theme.previewColors.accent,
                                borderColor: theme.previewColors.bg,
                              }}
                            />
                            <span>{theme.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span
                      className="mb-1.5 block text-xs font-bold"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Reading Languages
                    </span>
                    <div className="flex flex-wrap gap-2.5">
                      {LANGUAGE_OPTIONS.map((lang) => {
                        const checked = draft.readingLanguages.includes(lang.code);
                        return (
                          <label
                            key={lang.code}
                            className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold"
                            style={{
                              backgroundColor: checked ? 'var(--badge-bg)' : 'var(--bg-surface)',
                              border: '1px solid var(--border-color)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setDraft({
                                  ...draft,
                                  readingLanguages: toggleLanguage(
                                    draft.readingLanguages,
                                    lang.code
                                  ),
                                })
                              }
                            />
                            <span>{lang.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-1">
                    <button
                      type="submit"
                      disabled={profileBusy}
                      className="rounded-xl px-4 py-2 text-xs font-extrabold sm:text-sm"
                      style={{
                        backgroundColor: 'var(--accent-primary)',
                        color: 'var(--accent-contrast)',
                      }}
                    >
                      {profileBusy
                        ? 'Saving...'
                        : formMode === 'create'
                          ? 'Create Profile'
                          : 'Save Profile'}
                    </button>
                  </div>
                </form>
              )}
            </section>

            <hr style={{ borderColor: 'var(--border-color)' }} />

            {/* Parent PIN Management Section */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4" style={{ color: 'var(--accent-primary)' }} />
                  <h3 className="text-base font-extrabold">Household Parent PIN</h3>
                </div>
                <span
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                  style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
                >
                  {hasPin ? 'PIN Active' : 'No PIN Set'}
                </span>
              </div>

              <form onSubmit={handleSavePin} className="flex flex-wrap items-end gap-3">
                <div>
                  <label
                    htmlFor={newPinInputId}
                    className="mb-1 block text-xs font-bold"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {hasPin ? 'New 4-Digit PIN' : 'Set New 4-Digit PIN'}
                  </label>
                  <input
                    id={newPinInputId}
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="4 digits"
                    className="w-36 rounded-xl px-3 py-2 text-sm tracking-widest outline-none"
                    style={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-color)',
                    }}
                  />
                </div>

                <button
                  type="submit"
                  disabled={pinSaving}
                  className="rounded-xl px-4 py-2 text-xs font-bold sm:text-sm"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-contrast)',
                  }}
                >
                  {pinSaving ? 'Saving...' : 'Save PIN'}
                </button>

                {hasPin && (
                  <button
                    type="button"
                    disabled={pinSaving}
                    onClick={() => void handleClearPin()}
                    className="rounded-xl px-3.5 py-2 text-xs font-bold text-red-500"
                    style={{ border: '1px solid rgba(239, 68, 68, 0.35)' }}
                  >
                    Remove PIN
                  </button>
                )}
              </form>

              {pinSectionError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-400/50 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500"
                >
                  {pinSectionError}
                </div>
              )}

              {pinFeedback && (
                <p
                  role="status"
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold"
                  style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {pinFeedback}
                </p>
              )}
            </section>

            <hr style={{ borderColor: 'var(--border-color)' }} />

            {/* Manual Release Check Section */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold">Release Checker</h3>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Check watched authors now for new book releases in each profile&apos;s reading
                    languages.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={checkingReleases}
                  onClick={() => void handleCheckReleases()}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold sm:text-sm"
                  style={{
                    backgroundColor: 'var(--accent-secondary)',
                    color: 'var(--accent-secondary-contrast)',
                  }}
                >
                  <RefreshCw className={`h-4 w-4 ${checkingReleases ? 'animate-spin' : ''}`} />
                  {checkingReleases ? 'Checking...' : 'Check Now'}
                </button>
              </div>

              {releaseError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-400/50 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500"
                >
                  {releaseError}
                </div>
              )}

              {releaseSummary && (
                <p
                  role="status"
                  className="rounded-xl px-3 py-2 text-xs font-bold"
                  style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
                >
                  {releaseSummary}
                </p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
