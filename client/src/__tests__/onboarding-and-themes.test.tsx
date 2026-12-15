import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Profile, ThemeId } from '@family-bookshelf/shared';
import { App } from '../App';
import { api } from '../lib/api';

vi.mock('../lib/api', () => ({
  api: {
    getProfiles: vi.fn(),
    getPinStatus: vi.fn(),
    createProfile: vi.fn(),
    setPin: vi.fn(),
    switchProfileTheme: vi.fn(),
    getNotifications: vi.fn(),
    getBooks: vi.fn(),
  },
}));

const mockedApi = vi.mocked(api);

function mockMatchMedia(matches = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('Onboarding, Profile Picker, and 4 Themes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.dataset.theme = '';
    mockMatchMedia(false);
    mockedApi.getPinStatus.mockResolvedValue({ hasPin: false });
    mockedApi.getNotifications.mockResolvedValue({ notifications: [], unreadCount: 0 });
    mockedApi.getBooks.mockResolvedValue({ books: [] });
  });

  it('renders first-run onboarding when 0 profiles exist, creates parent + optional kid before setting PIN, and enters AppShell', async () => {
    const parentProfile: Profile = {
      id: 'parent-1',
      name: 'Éva',
      avatarId: 'reader',
      role: 'parent',
      themeId: 'cozy',
      readingLanguages: ['en', 'hu'],
      createdAt: '2026-12-15T10:00:00.000Z',
    };
    const kidProfile: Profile = {
      id: 'kid-1',
      name: 'Bálint',
      avatarId: 'dino',
      role: 'kid',
      themeId: 'forest',
      readingLanguages: ['hu'],
      createdAt: '2026-12-15T10:00:01.000Z',
    };

    const callOrder: string[] = [];
    mockedApi.getProfiles
      .mockResolvedValueOnce({ profiles: [] })
      .mockResolvedValue({ profiles: [parentProfile, kidProfile] });

    mockedApi.createProfile.mockImplementation(async (input) => {
      callOrder.push(`createProfile:${input.role}`);
      if (input.role === 'parent') return { profile: parentProfile };
      return { profile: kidProfile };
    });
    mockedApi.setPin.mockImplementation(async () => {
      callOrder.push('setPin');
      return { hasPin: true };
    });

    render(<App />);

    expect(await screen.findByRole('heading', { name: /welcome to family bookshelf/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/parent name/i), { target: { value: 'Éva' } });
    fireEvent.click(screen.getByRole('button', { name: /cozy library/i }));
    fireEvent.click(screen.getByLabelText(/hungarian/i));

    // Add optional kid profile
    fireEvent.click(screen.getByLabelText(/add a kid profile/i));
    fireEvent.change(screen.getByLabelText(/kid name/i), { target: { value: 'Bálint' } });

    // Optional 4-digit PIN
    fireEvent.change(screen.getByLabelText(/optional parent pin/i), { target: { value: '1234' } });

    fireEvent.click(screen.getByRole('button', { name: /start our bookshelf/i }));

    await waitFor(() => {
      expect(mockedApi.createProfile).toHaveBeenCalledTimes(2);
    });

    // Kid profile must be created BEFORE setting the PIN so it does not fail PIN auth
    expect(callOrder).toEqual(['createProfile:parent', 'createProfile:kid', 'setPin']);
    expect(mockedApi.setPin).toHaveBeenCalledWith('1234');

    // Enters AppShell with the 4 navigation tabs
    expect(await screen.findByRole('button', { name: /^shelf$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^wishlist$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^scan \/ add$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^discover$/i })).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('cozy');
  });

  it('renders Netflix-style profile picker when profiles exist, applies profile theme on select, and shows 4 nav tabs', async () => {
    const profiles: Profile[] = [
      {
        id: 'p1',
        name: 'Mom',
        avatarId: 'owl',
        role: 'parent',
        themeId: 'cozy',
        readingLanguages: ['en'],
        createdAt: '2026-12-15T10:00:00.000Z',
      },
      {
        id: 'p2',
        name: 'Zorka',
        avatarId: 'astronaut',
        role: 'kid',
        themeId: 'forest',
        readingLanguages: ['en', 'hu'],
        createdAt: '2026-12-15T10:01:00.000Z',
      },
    ];
    mockedApi.getProfiles.mockResolvedValue({ profiles });

    render(<App />);

    expect(await screen.findByRole('heading', { name: /who's reading/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /zorka/i }));

    expect(await screen.findByRole('button', { name: /^shelf$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^wishlist$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^scan \/ add$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^discover$/i })).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('forest');
  });

  it('switches themes across space, forest, comic, and cozy from the header theme menu', async () => {
    const profile: Profile = {
      id: 'p2',
      name: 'Leo',
      avatarId: 'robot',
      role: 'kid',
      themeId: 'space',
      readingLanguages: ['en'],
      createdAt: '2026-12-15T10:01:00.000Z',
    };
    mockedApi.getProfiles.mockResolvedValue({ profiles: [profile] });
    mockedApi.switchProfileTheme.mockImplementation(async (_id, themeId: ThemeId) => ({
      profile: { ...profile, themeId },
    }));

    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: /leo/i }));
    await screen.findByRole('button', { name: /^shelf$/i });
    expect(document.documentElement.dataset.theme).toBe('space');

    const themeSequence: Array<{ id: ThemeId; label: RegExp }> = [
      { id: 'forest', label: /adventure forest/i },
      { id: 'comic', label: /comic pop/i },
      { id: 'cozy', label: /cozy library/i },
      { id: 'space', label: /space explorer/i },
    ];

    for (const nextTheme of themeSequence) {
      fireEvent.click(screen.getByRole('button', { name: /theme/i }));
      fireEvent.click(screen.getByRole('menuitemradio', { name: nextTheme.label }));

      await waitFor(() => {
        expect(document.documentElement.dataset.theme).toBe(nextTheme.id);
      });
      expect(mockedApi.switchProfileTheme).toHaveBeenCalledWith('p2', nextTheme.id);
    }
  });
});
