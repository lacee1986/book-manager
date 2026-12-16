import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book, Profile } from '@family-bookshelf/shared';
import { CelebrationPop } from '../components/CelebrationPop';
import { ParentSettingsModal } from '../components/ParentSettingsModal';
import { WishlistView } from '../components/WishlistView';
import { api } from '../lib/api';

const parentProfile: Profile = {
  id: 'parent-1',
  name: 'Éva',
  avatarId: 'owl',
  role: 'parent',
  themeId: 'cozy',
  readingLanguages: ['en', 'hu'],
  createdAt: '2026-12-15T09:00:00.000Z',
};

const kidProfileOne: Profile = {
  id: 'kid-1',
  name: 'Bálint',
  avatarId: 'dino',
  role: 'kid',
  themeId: 'forest',
  readingLanguages: ['hu', 'en'],
  createdAt: '2026-12-15T09:01:00.000Z',
};

const kidProfileTwo: Profile = {
  id: 'kid-2',
  name: 'Zorka',
  avatarId: 'astronaut',
  role: 'kid',
  themeId: 'space',
  readingLanguages: ['en'],
  createdAt: '2026-12-15T09:02:00.000Z',
};

const mockRefreshProfiles = vi.fn<() => Promise<Profile[]>>();

const profileState: {
  profiles: Profile[];
  activeProfile: Profile;
  hasPin: boolean;
} = {
  profiles: [parentProfile, kidProfileOne, kidProfileTwo],
  activeProfile: kidProfileOne,
  hasPin: false,
};

vi.mock('../context/ProfileContext', () => ({
  useProfile: () => ({
    profiles: profileState.profiles,
    activeProfile: profileState.activeProfile,
    hasPin: profileState.hasPin,
    loading: false,
    error: null,
    selectProfile: vi.fn(),
    refreshProfiles: mockRefreshProfiles,
    switchTheme: vi.fn(),
    logoutToPicker: vi.fn(),
  }),
}));

vi.mock('../lib/api', () => ({
  api: {
    getBooks: vi.fn(),
    getPublicConfig: vi.fn(),
    markGotIt: vi.fn(),
    getFamilyWishlists: vi.fn(),
    updateBook: vi.fn(),
    deleteBook: vi.fn(),
    uploadCover: vi.fn(),
    verifyPin: vi.fn(),
    setPin: vi.fn(),
    createProfile: vi.fn(),
    updateProfile: vi.fn(),
    deleteProfile: vi.fn(),
    checkReleases: vi.fn(),
  },
}));

const mockedApi = vi.mocked(api);

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    profileId: 'kid-1',
    placement: 'wishlist',
    readingStatus: 'unread',
    authors: ['Unknown Author'],
    isbn13: null,
    isbn10: null,
    workKey: null,
    language: 'en',
    seriesName: null,
    seriesNumber: null,
    coverUrl: null,
    localCoverFilename: null,
    description: null,
    publishedYear: null,
    subjects: [],
    rating: null,
    notes: null,
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-15T10:00:00.000Z',
    ...overrides,
  };
}

function mockMatchMedia(reducedMotion = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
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

describe('WishlistView, CelebrationPop, Parent Peek & ParentSettingsModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMatchMedia(false);
    profileState.profiles = [parentProfile, kidProfileOne, kidProfileTwo];
    profileState.activeProfile = kidProfileOne;
    profileState.hasPin = false;
    mockRefreshProfiles.mockResolvedValue(profileState.profiles);
    mockedApi.getPublicConfig.mockResolvedValue({ bookstore: null });
  });

  it('marks a wishlist book as "Got it!", removes it from wishlist, notifies parent, and shows CelebrationPop', async () => {
    mockedApi.getPublicConfig.mockResolvedValue({
      bookstore: {
        name: 'Easons',
        searchUrl: 'https://www.easons.com/search?q={query}',
      },
    });
    const wishOne = makeBook({
      id: 'w1',
      profileId: 'kid-1',
      title: 'Tüskevár',
      authors: ['Fekete István'],
      language: 'hu',
    });
    const wishTwo = makeBook({
      id: 'w2',
      profileId: 'kid-1',
      title: 'The Hobbit',
      authors: ['J.R.R. Tolkien'],
    });

    mockedApi.getBooks.mockResolvedValue({ books: [wishOne, wishTwo] });
    mockedApi.markGotIt.mockResolvedValue({
      book: { ...wishOne, placement: 'owned' },
    });

    const onBookMovedToShelf = vi.fn();
    render(<WishlistView onOpenAdd={vi.fn()} onBookMovedToShelf={onBookMovedToShelf} />);

    expect(await screen.findByText('Tüskevár')).toBeInTheDocument();
    expect(screen.getByText('The Hobbit')).toBeInTheDocument();
    expect(mockedApi.getBooks).toHaveBeenCalledWith('kid-1', { placement: 'wishlist' });

    // Kid role must NOT see Family Wishlists peek
    expect(screen.queryByRole('heading', { name: /family wishlists/i })).not.toBeInTheDocument();
    expect(mockedApi.getFamilyWishlists).not.toHaveBeenCalled();

    const tuskevarCard = screen
      .getByRole('button', { name: 'Tüskevár' })
      .closest('div.group') as HTMLElement;
    expect(tuskevarCard).not.toBeNull();

    fireEvent.click(within(tuskevarCard).getByRole('button', { name: /got it!/i }));

    const easonsLink = within(tuskevarCard).getByRole('link', { name: /check on easons/i });
    expect(easonsLink).toHaveAttribute(
      'href',
      'https://www.easons.com/search?q=T%C3%BCskev%C3%A1r%20Fekete%20Istv%C3%A1n'
    );

    await waitFor(() => {
      expect(mockedApi.markGotIt).toHaveBeenCalledWith('kid-1', 'w1');
    });

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Tüskevár' })).not.toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: 'The Hobbit' })).toBeInTheDocument();
    expect(onBookMovedToShelf).toHaveBeenCalledTimes(1);

    // CelebrationPop confirmation appears
    const celebration = screen.getByRole('status');
    expect(celebration).toHaveTextContent(/tüskevár/i);
  });

  it('renders Family Wishlists read-only peek for parent role and allows switching between kid wishlists', async () => {
    profileState.activeProfile = parentProfile;

    const parentWish = makeBook({
      id: 'pw1',
      profileId: 'parent-1',
      title: 'Kincskereső kisködmön',
      authors: ['Móra Ferenc'],
      language: 'hu',
    });

    const balintWish = makeBook({
      id: 'kw1',
      profileId: 'kid-1',
      title: 'Percy Jackson: The Lightning Thief',
      authors: ['Rick Riordan'],
      seriesName: 'Percy Jackson',
      seriesNumber: 1,
    });

    const zorkaWish = makeBook({
      id: 'kw2',
      profileId: 'kid-2',
      title: 'Matilda',
      authors: ['Roald Dahl'],
    });

    mockedApi.getBooks.mockResolvedValue({ books: [parentWish] });
    mockedApi.getFamilyWishlists.mockResolvedValue({
      wishlists: [
        { profile: kidProfileOne, books: [balintWish] },
        { profile: kidProfileTwo, books: [zorkaWish] },
      ],
    });

    render(<WishlistView onOpenAdd={vi.fn()} />);

    const familyHeading = await screen.findByRole('heading', { name: /family wishlists/i });
    const familySection = familyHeading.closest('section') as HTMLElement;
    expect(familySection).not.toBeNull();

    expect(mockedApi.getFamilyWishlists).toHaveBeenCalledWith('parent-1');
    expect(within(familySection).getByText('Percy Jackson: The Lightning Thief')).toBeInTheDocument();

    // Read-only: no "Got it!" or delete buttons inside Family Wishlists, and omits bookstore link when unconfigured
    expect(within(familySection).queryByRole('button', { name: /got it!/i })).not.toBeInTheDocument();
    expect(within(familySection).queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
    expect(within(familySection).queryByRole('link', { name: /check on/i })).not.toBeInTheDocument();

    // Switch kid peek tab to Zorka
    fireEvent.click(within(familySection).getByRole('button', { name: /zorka/i }));
    expect(within(familySection).getByText('Matilda')).toBeInTheDocument();
    expect(within(familySection).queryByRole('button', { name: /got it!/i })).not.toBeInTheDocument();
  });

  it('gates ParentSettingsModal with 4-digit PIN when hasPin is true, manages reading languages & profiles, and triggers Check Now', async () => {
    profileState.activeProfile = parentProfile;
    profileState.hasPin = true;

    mockedApi.verifyPin
      .mockResolvedValueOnce({ valid: false })
      .mockResolvedValueOnce({ valid: true });

    mockedApi.updateProfile.mockResolvedValue({
      profile: {
        ...kidProfileOne,
        name: 'Bálint Örs',
        readingLanguages: ['hu'],
      },
    });
    mockedApi.checkReleases.mockResolvedValue({ createdCount: 2, warnings: [] });

    const { rerender } = render(<ParentSettingsModal open={true} onClose={vi.fn()} />);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText(/parent pin/i)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /check now/i })).not.toBeInTheDocument();

    // Wrong PIN keeps settings locked
    fireEvent.change(within(dialog).getByLabelText(/parent pin/i), { target: { value: '0000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /unlock/i }));

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /check now/i })).not.toBeInTheDocument();

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    // Valid PIN unlocks settings (stored only in React state, never localStorage)
    fireEvent.change(within(dialog).getByLabelText(/parent pin/i), { target: { value: '1234' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /unlock/i }));

    await waitFor(() => {
      expect(mockedApi.verifyPin).toHaveBeenCalledWith('1234');
    });

    expect(await within(dialog).findByRole('button', { name: /check now/i })).toBeInTheDocument();
    expect(setItemSpy).not.toHaveBeenCalled();
    setItemSpy.mockRestore();

    // Edit kid profile reading languages (uncheck EN, keep HU) and save UTF-8 name
    const balintRow = within(dialog).getByText('Bálint').closest('li, div[data-profile-id]') as HTMLElement;
    fireEvent.click(within(balintRow).getByRole('button', { name: /edit/i }));

    const nameInput = within(dialog).getByLabelText(/profile name/i);
    fireEvent.change(nameInput, { target: { value: 'Bálint Örs' } });

    const enCheckbox = within(dialog).getByLabelText(/english/i);
    const huCheckbox = within(dialog).getByLabelText(/hungarian/i);
    expect(enCheckbox).toBeChecked();
    expect(huCheckbox).toBeChecked();
    fireEvent.click(enCheckbox);

    fireEvent.click(within(dialog).getByRole('button', { name: /save profile/i }));

    await waitFor(() => {
      expect(mockedApi.updateProfile).toHaveBeenCalledWith(
        'kid-1',
        expect.objectContaining({
          name: 'Bálint Örs',
          readingLanguages: ['hu'],
        }),
        '1234'
      );
    });
    expect(mockRefreshProfiles).toHaveBeenCalled();

    // Trigger "Check Now" with verified PIN
    fireEvent.click(within(dialog).getByRole('button', { name: /check now/i }));

    await waitFor(() => {
      expect(mockedApi.checkReleases).toHaveBeenCalledWith('1234');
    });
    expect(await within(dialog).findByText(/2 new releases/i)).toBeInTheDocument();

    // Reopening modal re-prompts for PIN (no persistent PIN cache)
    rerender(<ParentSettingsModal open={false} onClose={vi.fn()} />);
    rerender(<ParentSettingsModal open={true} onClose={vi.fn()} />);
    expect(screen.getByLabelText(/parent pin/i)).toBeInTheDocument();
  });

  it('allows creating, deleting profiles and setting/clearing PIN when hasPin is false', async () => {
    profileState.activeProfile = parentProfile;
    profileState.hasPin = false;

    const newKid: Profile = {
      id: 'kid-3',
      name: 'Csenge',
      avatarId: 'fox',
      role: 'kid',
      themeId: 'comic',
      readingLanguages: ['hu', 'en'],
      createdAt: '2026-12-15T11:00:00.000Z',
    };
    mockedApi.createProfile.mockResolvedValue({ profile: newKid });
    mockedApi.deleteProfile.mockResolvedValue({ deleted: true });
    mockedApi.setPin.mockResolvedValue({ hasPin: true });

    render(<ParentSettingsModal open={true} onClose={vi.fn()} />);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText(/unlock.*pin/i)).not.toBeInTheDocument();

    // Create a new profile
    fireEvent.click(within(dialog).getByRole('button', { name: /add profile/i }));
    fireEvent.change(within(dialog).getByLabelText(/profile name/i), {
      target: { value: 'Csenge' },
    });
    fireEvent.click(within(dialog).getByLabelText(/hungarian/i));
    fireEvent.click(within(dialog).getByRole('button', { name: /create profile/i }));

    await waitFor(() => {
      expect(mockedApi.createProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Csenge',
          role: 'kid',
          readingLanguages: expect.arrayContaining(['en', 'hu']),
        }),
        undefined
      );
    });

    // Two-step delete on Zorka
    const zorkaRow = within(dialog).getByText('Zorka').closest('li, div[data-profile-id]') as HTMLElement;
    fireEvent.click(within(zorkaRow).getByRole('button', { name: /delete/i }));
    expect(mockedApi.deleteProfile).not.toHaveBeenCalled();
    fireEvent.click(within(zorkaRow).getByRole('button', { name: /confirm/i }));

    await waitFor(() => {
      expect(mockedApi.deleteProfile).toHaveBeenCalledWith('kid-2', undefined);
    });

    // Set a new 4-digit PIN
    fireEvent.change(within(dialog).getByLabelText(/new.*pin/i), {
      target: { value: '4321' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /save pin/i }));

    await waitFor(() => {
      expect(mockedApi.setPin).toHaveBeenCalledWith('4321', undefined);
    });
  });

  it('CelebrationPop respects prefers-reduced-motion and invokes onDone on dismiss', () => {
    mockMatchMedia(true);
    const onDone = vi.fn();

    render(<CelebrationPop message="Moved to your shelf!" onDone={onDone} />);

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('Moved to your shelf!');
    expect(banner.getAttribute('data-reduced-motion')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
