import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function installMemoryStorage(): void {
  const store = new Map<string, string>();
  const memoryStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    writable: true,
    value: memoryStorage,
  });
}

describe('Onboarding, Profile Picker, and 4 Themes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installMemoryStorage();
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
    expect(screen.getByRole('button', { name: /^add books$/i })).toBeInTheDocument();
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
    expect(screen.getByRole('button', { name: /^add books$/i })).toBeInTheDocument();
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
      { id: 'ocean', label: /deep ocean/i },
      { id: 'castle', label: /dragon's keep/i },
      { id: 'sunset', label: /sunset reading/i },
      { id: 'arcade', label: /pixel arcade/i },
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

  it('does not clobber active profile or leak unhandled rejection if switchTheme settles or rejects after profile switch/logout', async () => {
    const profileA: Profile = {
      id: 'p1',
      name: 'Mom',
      avatarId: 'owl',
      role: 'parent',
      themeId: 'cozy',
      readingLanguages: ['en'],
      createdAt: '2026-12-15T10:00:00.000Z',
    };
    const profileB: Profile = {
      id: 'p2',
      name: 'Zorka',
      avatarId: 'astronaut',
      role: 'kid',
      themeId: 'forest',
      readingLanguages: ['en'],
      createdAt: '2026-12-15T10:01:00.000Z',
    };

    mockedApi.getProfiles.mockResolvedValue({ profiles: [profileA, profileB] });

    let rejectThemeCall!: (reason?: unknown) => void;
    mockedApi.switchProfileTheme.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectThemeCall = reject;
        })
    );

    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    const onWindowUnhandled = (event: PromiseRejectionEvent) => {
      unhandledRejections.push(event.reason);
    };
    const nodeProcess = (
      globalThis as {
        process?: {
          on: (event: string, listener: (reason: unknown) => void) => void;
          off: (event: string, listener: (reason: unknown) => void) => void;
        };
      }
    ).process;

    nodeProcess?.on('unhandledRejection', onUnhandled);
    window.addEventListener('unhandledrejection', onWindowUnhandled);

    try {
      render(<App />);

      fireEvent.click(await screen.findByRole('button', { name: /mom/i }));
      await screen.findByRole('button', { name: /^shelf$/i });
      expect(document.documentElement.dataset.theme).toBe('cozy');

      // Start switching Mom's theme to comic, then immediately switch back to picker and pick Zorka
      fireEvent.click(screen.getByRole('button', { name: /theme/i }));
      fireEvent.click(screen.getByRole('menuitemradio', { name: /comic pop/i }));
      fireEvent.click(screen.getByRole('button', { name: /switch profile/i }));

      fireEvent.click(await screen.findByRole('button', { name: /zorka/i }));
      await screen.findByRole('button', { name: /^shelf$/i });
      expect(document.documentElement.dataset.theme).toBe('forest');

      // Now Mom's pending switchTheme rejects
      await act(async () => {
        rejectThemeCall(new Error('Network offline'));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

      expect(unhandledRejections).toEqual([]);
      expect(document.documentElement.dataset.theme).toBe('forest');
      expect(screen.getByText('Zorka')).toBeInTheDocument();
    } finally {
      nodeProcess?.off('unhandledRejection', onUnhandled);
      window.removeEventListener('unhandledrejection', onWindowUnhandled);
    }
  });

  it('resumes onboarding from the failed step without creating a duplicate parent profile on retry and offers Continue to app', async () => {
    const parentProfile: Profile = {
      id: 'parent-1',
      name: 'Éva',
      avatarId: 'reader',
      role: 'parent',
      themeId: 'space',
      readingLanguages: ['en'],
      createdAt: '2026-12-15T10:00:00.000Z',
    };
    const kidProfile: Profile = {
      id: 'kid-1',
      name: 'Bálint',
      avatarId: 'dino',
      role: 'kid',
      themeId: 'forest',
      readingLanguages: ['en'],
      createdAt: '2026-12-15T10:00:01.000Z',
    };

    mockedApi.getProfiles
      .mockResolvedValueOnce({ profiles: [] })
      .mockResolvedValue({ profiles: [parentProfile, kidProfile] });

    mockedApi.createProfile
      .mockResolvedValueOnce({ profile: parentProfile })
      .mockRejectedValueOnce(new Error('Kid creation failed'))
      .mockResolvedValueOnce({ profile: kidProfile });
    mockedApi.setPin.mockResolvedValue({ hasPin: true });

    render(<App />);

    expect(await screen.findByRole('heading', { name: /welcome to family bookshelf/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/parent name/i), { target: { value: 'Éva' } });
    fireEvent.click(screen.getByLabelText(/add a kid profile/i));
    fireEvent.change(screen.getByLabelText(/kid name/i), { target: { value: 'Bálint' } });
    fireEvent.change(screen.getByLabelText(/optional parent pin/i), { target: { value: '1234' } });

    fireEvent.click(screen.getByRole('button', { name: /start our bookshelf/i }));

    // Shows clear recovery alert and "Continue to app" option
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Éva/);
    expect(screen.getByRole('button', { name: /continue to app/i })).toBeInTheDocument();

    // Retry setup: must NOT call createProfile for parent again (only 1 parent + 2nd attempt for kid = 3 total)
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(mockedApi.setPin).toHaveBeenCalledWith('1234');
    });
    expect(mockedApi.createProfile).toHaveBeenCalledTimes(3);
    expect(mockedApi.createProfile.mock.calls.map((c) => c[0].role)).toEqual([
      'parent',
      'kid',
      'kid',
    ]);

    expect(await screen.findByRole('button', { name: /^shelf$/i })).toBeInTheDocument();
  });

  it('allows entering the app via Continue to app after partial onboarding failure', async () => {
    const parentProfile: Profile = {
      id: 'parent-1',
      name: 'Éva',
      avatarId: 'reader',
      role: 'parent',
      themeId: 'space',
      readingLanguages: ['en'],
      createdAt: '2026-12-15T10:00:00.000Z',
    };

    mockedApi.getProfiles
      .mockResolvedValueOnce({ profiles: [] })
      .mockResolvedValue({ profiles: [parentProfile] });
    mockedApi.createProfile.mockResolvedValueOnce({ profile: parentProfile });
    mockedApi.setPin.mockRejectedValueOnce(new Error('PIN save failed'));

    render(<App />);
    expect(await screen.findByRole('heading', { name: /welcome to family bookshelf/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/parent name/i), { target: { value: 'Éva' } });
    fireEvent.change(screen.getByLabelText(/optional parent pin/i), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: /start our bookshelf/i }));

    const continueBtn = await screen.findByRole('button', { name: /continue to app/i });
    fireEvent.click(continueBtn);

    expect(await screen.findByRole('button', { name: /^shelf$/i })).toBeInTheDocument();
    expect(mockedApi.createProfile).toHaveBeenCalledTimes(1);
  });

  it('persists active profile across page reload and clears it when switching profiles', async () => {
    const profile: Profile = {
      id: 'p2',
      name: 'Zorka',
      avatarId: 'astronaut',
      role: 'kid',
      themeId: 'forest',
      readingLanguages: ['en'],
      createdAt: '2026-12-15T10:01:00.000Z',
    };
    mockedApi.getProfiles.mockResolvedValue({ profiles: [profile] });

    const firstRender = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /zorka/i }));
    await screen.findByRole('button', { name: /^shelf$/i });
    expect(window.localStorage.getItem('family-bookshelf:activeProfileId')).toBe('p2');
    firstRender.unmount();

    // Re-mounting (simulating refresh) restores Zorka straight to Shelf without picker
    const secondRender = render(<App />);
    expect(await screen.findByRole('button', { name: /^shelf$/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /who's reading/i })).not.toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('forest');

    // Switching profile clears persisted ID and returns to picker
    fireEvent.click(screen.getByRole('button', { name: /switch profile/i }));
    expect(await screen.findByRole('heading', { name: /who's reading/i })).toBeInTheDocument();
    expect(window.localStorage.getItem('family-bookshelf:activeProfileId')).toBeNull();
    secondRender.unmount();
  });
});
