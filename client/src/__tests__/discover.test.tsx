import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Book,
  DiscoverResponse,
  NotificationItem,
  Profile,
  SuggestionItem,
  WatchedAuthor,
} from '@family-bookshelf/shared';
import { DiscoverView } from '../components/DiscoverView';
import { NotificationDrawer } from '../components/NotificationDrawer';
import { api } from '../lib/api';

const mockProfile: Profile = {
  id: 'kid-1',
  name: 'Zorka',
  avatarId: 'astronaut',
  role: 'kid',
  themeId: 'space',
  readingLanguages: ['en', 'hu'],
  createdAt: '2026-12-15T10:00:00.000Z',
};

let currentProfile: Profile = mockProfile;

vi.mock('../context/ProfileContext', () => ({
  useProfile: () => ({
    profiles: [currentProfile],
    activeProfile: currentProfile,
    hasPin: false,
    loading: false,
    error: null,
    selectProfile: vi.fn(),
    refreshProfiles: vi.fn(),
    switchTheme: vi.fn(),
    logoutToPicker: vi.fn(),
  }),
}));

vi.mock('../lib/api', () => ({
  ApiError: class ApiError extends Error {
    status: number;
    data?: unknown;
    constructor(message: string, status: number, data?: unknown) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.data = data;
    }
  },
  api: {
    getDiscover: vi.fn(),
    getNotifications: vi.fn(),
    updateNotification: vi.fn(),
    markAllNotificationsRead: vi.fn(),
    getWatchedAuthors: vi.fn(),
    setWatchedAuthor: vi.fn(),
    dismissSuggestion: vi.fn(),
    createBook: vi.fn(),
  },
}));

const mockedApi = vi.mocked(api);

function makeNotification(
  overrides: Partial<NotificationItem> & { id: string; title: string }
): NotificationItem {
  return {
    profileId: 'kid-1',
    workKey: '/works/OL999W',
    isbn13: '9780141321000',
    authorName: 'Tóth Krisztina',
    coverUrl: 'https://covers.openlibrary.org/b/id/1001-M.jpg',
    language: 'hu',
    publishedDate: '2026-11-01',
    isRead: false,
    isDismissed: false,
    createdAt: '2026-12-15T04:00:00.000Z',
    ...overrides,
  };
}

function makeSuggestion(
  overrides: Partial<SuggestionItem> & { suggestionKey: string; title: string; reason: string }
): SuggestionItem {
  return {
    authors: ['Rick Riordan'],
    isbn13: '9781423101475',
    workKey: '/works/OL100W',
    language: 'en',
    seriesName: null,
    seriesNumber: null,
    coverUrl: 'https://covers.openlibrary.org/b/id/2002-M.jpg',
    publishedYear: 2024,
    subjects: ['Fantasy'],
    ...overrides,
  };
}

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    profileId: 'kid-1',
    placement: 'wishlist',
    readingStatus: 'unread',
    authors: ['Rick Riordan'],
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

describe('DiscoverView and NotificationDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentProfile = mockProfile;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it('renders New from Your Authors and the 3 suggestion sections with reason pills', async () => {
    const discoverData: DiscoverResponse = {
      newReleases: [
        makeNotification({
          id: 'notif-1',
          title: 'Malacka és a többiek',
          authorName: 'Tóth Krisztina',
          language: 'hu',
        }),
      ],
      nextInSeries: [
        makeSuggestion({
          suggestionKey: 'series:percy:3',
          reason: "Next in Percy Jackson (#3) — you're reading #2",
          title: "The Titan's Curse",
          authors: ['Rick Riordan'],
          seriesName: 'Percy Jackson',
          seriesNumber: 3,
        }),
      ],
      moreByAuthors: [
        makeSuggestion({
          suggestionKey: 'work:/works/OL222W',
          reason: 'More by Berg Judit',
          title: 'Rumini Tükör-szigeten',
          authors: ['Berg Judit'],
          language: 'hu',
        }),
      ],
      becauseYouRead: [
        makeSuggestion({
          suggestionKey: 'work:/works/OL333W',
          reason: 'Because you loved Percy Jackson',
          title: 'The Red Pyramid',
          authors: ['Rick Riordan'],
        }),
      ],
    };

    mockedApi.getDiscover.mockResolvedValue(discoverData);

    render(<DiscoverView />);

    expect(await screen.findByRole('heading', { name: /new from your authors/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /next in your series/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /more by authors you love/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /because you read/i })).toBeInTheDocument();

    expect(screen.getByText('Malacka és a többiek')).toBeInTheDocument();
    expect(screen.getByText("The Titan's Curse")).toBeInTheDocument();
    expect(screen.getByText("Next in Percy Jackson (#3) — you're reading #2")).toBeInTheDocument();
    expect(screen.getByText('Rumini Tükör-szigeten')).toBeInTheDocument();
    expect(screen.getByText('More by Berg Judit')).toBeInTheDocument();
    expect(screen.getByText('The Red Pyramid')).toBeInTheDocument();
    expect(screen.getByText('Because you loved Percy Jackson')).toBeInTheDocument();
  });

  it('adds suggestion to wishlist and dismisses suggestion immediately on Not for me', async () => {
    const discoverData: DiscoverResponse = {
      newReleases: [],
      nextInSeries: [
        makeSuggestion({
          suggestionKey: 'series:percy:3',
          reason: 'Next in Percy Jackson (#3)',
          title: "The Titan's Curse",
          authors: ['Rick Riordan'],
          isbn13: '9781423101475',
          workKey: '/works/OL100W',
          language: 'en',
          seriesName: 'Percy Jackson',
          seriesNumber: 3,
        }),
      ],
      moreByAuthors: [
        makeSuggestion({
          suggestionKey: 'work:/works/OL222W',
          reason: 'More by Berg Judit',
          title: 'Rumini',
          authors: ['Berg Judit'],
          language: 'hu',
        }),
      ],
      becauseYouRead: [],
    };

    const onWishlistAdded = vi.fn();
    mockedApi.getDiscover.mockResolvedValue(discoverData);
    mockedApi.createBook.mockResolvedValue({
      book: makeBook({ id: 'book-w1', title: "The Titan's Curse" }),
    });
    mockedApi.dismissSuggestion.mockResolvedValue({
      dismissed: true,
      suggestionKey: 'work:/works/OL222W',
    });

    render(<DiscoverView onWishlistAdded={onWishlistAdded} />);

    const titanHeading = await screen.findByText("The Titan's Curse");
    const titanCard = titanHeading.closest('article')!;
    fireEvent.click(within(titanCard).getByRole('button', { name: /add to wishlist/i }));

    await waitFor(() => {
      expect(mockedApi.createBook).toHaveBeenCalledWith(
        'kid-1',
        expect.objectContaining({
          title: "The Titan's Curse",
          authors: ['Rick Riordan'],
          placement: 'wishlist',
          seriesName: 'Percy Jackson',
          seriesNumber: 3,
        })
      );
    });
    expect(onWishlistAdded).toHaveBeenCalledTimes(1);

    const ruminiCard = screen.getByText('Rumini').closest('article')!;
    fireEvent.click(within(ruminiCard).getByRole('button', { name: /not for me/i }));

    expect(screen.queryByText('Rumini')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mockedApi.dismissSuggestion).toHaveBeenCalledWith('kid-1', 'work:/works/OL222W');
    });
  });

  it('opens Manage Watched Authors panel and toggles mute/follow', async () => {
    mockedApi.getDiscover.mockResolvedValue({
      newReleases: [],
      nextInSeries: [],
      moreByAuthors: [],
      becauseYouRead: [],
    });

    const initialAuthors: WatchedAuthor[] = [
      {
        profileId: 'kid-1',
        authorKey: 'berg judit',
        authorName: 'Berg Judit',
        mode: 'follow',
        isAuto: true,
      },
      {
        profileId: 'kid-1',
        authorKey: 'rick riordan',
        authorName: 'Rick Riordan',
        mode: 'mute',
        isAuto: false,
      },
    ];

    const afterMute: WatchedAuthor[] = [
      {
        profileId: 'kid-1',
        authorKey: 'berg judit',
        authorName: 'Berg Judit',
        mode: 'mute',
        isAuto: false,
      },
      initialAuthors[1],
    ];

    const afterFollow: WatchedAuthor[] = [
      afterMute[0],
      {
        profileId: 'kid-1',
        authorKey: 'rick riordan',
        authorName: 'Rick Riordan',
        mode: 'follow',
        isAuto: false,
      },
    ];

    mockedApi.getWatchedAuthors.mockResolvedValue({ watchedAuthors: initialAuthors });
    mockedApi.setWatchedAuthor
      .mockResolvedValueOnce({ watchedAuthors: afterMute })
      .mockResolvedValueOnce({ watchedAuthors: afterFollow });

    render(<DiscoverView />);

    await screen.findByRole('heading', { name: /new from your authors/i });
    fireEvent.click(screen.getByRole('button', { name: /manage watched authors/i }));

    expect(await screen.findByText('Berg Judit')).toBeInTheDocument();
    expect(screen.getByText('Rick Riordan')).toBeInTheDocument();

    const bergRow = screen.getByText('Berg Judit').closest('li')!;
    fireEvent.click(within(bergRow).getByRole('button', { name: /mute/i }));

    await waitFor(() => {
      expect(mockedApi.setWatchedAuthor).toHaveBeenCalledWith('kid-1', 'Berg Judit', 'mute');
    });

    const rickRow = screen.getByText('Rick Riordan').closest('li')!;
    fireEvent.click(within(rickRow).getByRole('button', { name: /follow/i }));

    await waitFor(() => {
      expect(mockedApi.setWatchedAuthor).toHaveBeenCalledWith('kid-1', 'Rick Riordan', 'follow');
    });
  });

  it('NotificationDrawer renders notifications, marks read, dismisses, marks all read, and adds to wishlist', async () => {
    const notifications: NotificationItem[] = [
      makeNotification({
        id: 'n1',
        title: 'Rumini és a négy jogar',
        authorName: 'Berg Judit',
        isRead: false,
      }),
      makeNotification({
        id: 'n2',
        title: 'Percy Jackson: Chalice of the Gods',
        authorName: 'Rick Riordan',
        language: 'en',
        isRead: false,
      }),
    ];

    mockedApi.getNotifications.mockResolvedValue({
      notifications,
      unreadCount: 2,
    });
    mockedApi.updateNotification.mockImplementation(async (_pid, id, input) => ({
      notification: {
        ...notifications.find((n) => n.id === id)!,
        isRead: input.isRead ?? false,
        isDismissed: input.isDismissed ?? false,
      },
    }));
    mockedApi.markAllNotificationsRead.mockResolvedValue({ updatedCount: 1 });
    mockedApi.createBook.mockResolvedValue({
      book: makeBook({ id: 'book-n2', title: 'Percy Jackson: Chalice of the Gods' }),
    });

    const onClose = vi.fn();
    const onUnreadCountChange = vi.fn();
    const onWishlistAdded = vi.fn();

    render(
      <NotificationDrawer
        open={true}
        onClose={onClose}
        onUnreadCountChange={onUnreadCountChange}
        onWishlistAdded={onWishlistAdded}
      />
    );

    expect(await screen.findByText('Rumini és a négy jogar')).toBeInTheDocument();
    expect(screen.getByText('Percy Jackson: Chalice of the Gods')).toBeInTheDocument();
    expect(onUnreadCountChange).toHaveBeenCalledWith(2);

    // Mark first notification read
    const firstCard = screen.getByText('Rumini és a négy jogar').closest('li')!;
    fireEvent.click(within(firstCard).getByRole('button', { name: /mark read/i }));

    await waitFor(() => {
      expect(mockedApi.updateNotification).toHaveBeenCalledWith('kid-1', 'n1', { isRead: true });
    });
    await waitFor(() => {
      expect(onUnreadCountChange).toHaveBeenCalledWith(1);
    });

    // Add second notification to wishlist
    const secondCard = screen.getByText('Percy Jackson: Chalice of the Gods').closest('li')!;
    fireEvent.click(within(secondCard).getByRole('button', { name: /add to wishlist/i }));

    await waitFor(() => {
      expect(mockedApi.createBook).toHaveBeenCalledWith(
        'kid-1',
        expect.objectContaining({
          title: 'Percy Jackson: Chalice of the Gods',
          authors: ['Rick Riordan'],
          placement: 'wishlist',
        })
      );
    });
    expect(onWishlistAdded).toHaveBeenCalledTimes(1);

    // Mark all read
    fireEvent.click(screen.getByRole('button', { name: /mark all read/i }));
    await waitFor(() => {
      expect(mockedApi.markAllNotificationsRead).toHaveBeenCalledWith('kid-1');
    });
    await waitFor(() => {
      expect(onUnreadCountChange).toHaveBeenCalledWith(0);
    });

    // Dismiss first notification
    const updatedFirstCard = screen.getByText('Rumini és a négy jogar').closest('li')!;
    fireEvent.click(within(updatedFirstCard).getByRole('button', { name: /dismiss/i }));

    await waitFor(() => {
      expect(mockedApi.updateNotification).toHaveBeenCalledWith('kid-1', 'n1', {
        isDismissed: true,
      });
    });
    expect(screen.queryByText('Rumini és a négy jogar')).not.toBeInTheDocument();
  });

  it('refreshes DiscoverView after WatchedAuthorsPanel edits and refreshSignal updates, and restores only the failed suggestion on dismiss rollback', async () => {
    const initialDiscover: DiscoverResponse = {
      newReleases: [
        makeNotification({
          id: 'rel-1',
          title: 'New Release Book',
          authorName: 'Berg Judit',
        }),
      ],
      nextInSeries: [],
      moreByAuthors: [
        makeSuggestion({
          suggestionKey: 'work:/works/OL1W',
          reason: 'More by Berg Judit',
          title: 'Suggestion Alpha',
          authors: ['Berg Judit'],
        }),
        makeSuggestion({
          suggestionKey: 'work:/works/OL2W',
          reason: 'More by Berg Judit',
          title: 'Suggestion Beta',
          authors: ['Berg Judit'],
        }),
      ],
      becauseYouRead: [],
    };

    mockedApi.getDiscover.mockResolvedValue(initialDiscover);
    mockedApi.getWatchedAuthors.mockResolvedValue({
      watchedAuthors: [
        {
          profileId: 'kid-1',
          authorKey: 'berg judit',
          authorName: 'Berg Judit',
          mode: 'follow',
          isAuto: true,
        },
      ],
    });
    mockedApi.setWatchedAuthor.mockResolvedValue({
      watchedAuthors: [
        {
          profileId: 'kid-1',
          authorKey: 'berg judit',
          authorName: 'Berg Judit',
          mode: 'mute',
          isAuto: true,
        },
      ],
    });

    const { rerender } = render(<DiscoverView refreshSignal={0} />);
    await screen.findByText('Suggestion Alpha');
    expect(mockedApi.getDiscover).toHaveBeenCalledTimes(1);

    // Refresh when refreshSignal increments (e.g. NotificationDrawer mutation in App)
    rerender(<DiscoverView refreshSignal={1} />);
    await waitFor(() => {
      expect(mockedApi.getDiscover).toHaveBeenCalledTimes(2);
    });

    // Editing watched authors refreshes DiscoverView
    fireEvent.click(screen.getByRole('button', { name: /manage watched authors/i }));
    const dialog = await screen.findByRole('dialog');
    const bergRow = (await within(dialog).findByText('Berg Judit')).closest('li')!;
    fireEvent.click(within(bergRow).getByRole('button', { name: /mute/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: /close watched authors/i }));

    await waitFor(() => {
      expect(mockedApi.getDiscover).toHaveBeenCalledTimes(3);
    });

    // Dismissing Alpha (fails slowly) and Beta (succeeds) restores ONLY Alpha
    let rejectAlpha!: (reason?: unknown) => void;
    mockedApi.dismissSuggestion
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectAlpha = reject;
          })
      )
      .mockResolvedValueOnce({
        dismissed: true,
        suggestionKey: 'work:/works/OL2W',
      });

    const alphaCard = screen.getByText('Suggestion Alpha').closest('article')!;
    fireEvent.click(within(alphaCard).getByRole('button', { name: /not for me/i }));
    const betaCard = screen.getByText('Suggestion Beta').closest('article')!;
    fireEvent.click(within(betaCard).getByRole('button', { name: /not for me/i }));

    expect(screen.queryByText('Suggestion Alpha')).not.toBeInTheDocument();
    expect(screen.queryByText('Suggestion Beta')).not.toBeInTheDocument();

    rejectAlpha(new Error('Server unavailable'));

    expect(await screen.findByText('Suggestion Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Suggestion Beta')).not.toBeInTheDocument();

    // Switching profile while dismiss is in flight prevents stale rollback onto new profile
    let rejectProfileSwitch!: (reason?: unknown) => void;
    mockedApi.dismissSuggestion.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectProfileSwitch = reject;
        })
    );
    const alphaAgain = screen.getByText('Suggestion Alpha').closest('article')!;
    fireEvent.click(within(alphaAgain).getByRole('button', { name: /not for me/i }));

    currentProfile = {
      ...mockProfile,
      id: 'parent-1',
      name: 'Mom',
      role: 'parent',
    };
    mockedApi.getDiscover.mockResolvedValueOnce({
      newReleases: [],
      nextInSeries: [],
      moreByAuthors: [
        makeSuggestion({
          suggestionKey: 'work:/works/MOM1W',
          reason: 'More by Agatha Christie',
          title: 'Mom Book Only',
          authors: ['Agatha Christie'],
        }),
      ],
      becauseYouRead: [],
    });
    rerender(<DiscoverView refreshSignal={1} />);
    expect(await screen.findByText('Mom Book Only')).toBeInTheDocument();

    rejectProfileSwitch(new Error('Late error'));
    await waitFor(() => {
      expect(screen.queryByText('Suggestion Alpha')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Mom Book Only')).toBeInTheDocument();
  });

  it('disables NotificationDrawer row buttons while another notification mutation is busy and notifies on changes', async () => {
    const notifications: NotificationItem[] = [
      makeNotification({ id: 'n1', title: 'Book One', isRead: false }),
      makeNotification({ id: 'n2', title: 'Book Two', isRead: false }),
    ];

    let resolveMarkRead!: (val: { notification: NotificationItem }) => void;
    mockedApi.getNotifications.mockResolvedValue({ notifications, unreadCount: 2 });
    mockedApi.updateNotification.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMarkRead = resolve;
        })
    );

    const onNotificationsChanged = vi.fn();
    render(
      <NotificationDrawer
        open={true}
        onClose={vi.fn()}
        onNotificationsChanged={onNotificationsChanged}
      />
    );

    const card1 = (await screen.findByText('Book One')).closest('li')!;
    const card2 = screen.getByText('Book Two').closest('li')!;

    fireEvent.click(within(card1).getByRole('button', { name: /mark read/i }));

    expect(within(card2).getByRole('button', { name: /add to wishlist/i })).toBeDisabled();
    expect(within(card2).getByRole('button', { name: /mark read/i })).toBeDisabled();
    expect(within(card2).getByRole('button', { name: /dismiss/i })).toBeDisabled();

    resolveMarkRead({ notification: { ...notifications[0], isRead: true } });
    await waitFor(() => {
      expect(onNotificationsChanged).toHaveBeenCalledTimes(1);
    });
  });

  it('hides coverless recommendations and opens CoverZoomModal with upgraded high-res cover on cover click', async () => {
    mockedApi.getDiscover.mockResolvedValue({
      newReleases: [],
      nextInSeries: [],
      moreByAuthors: [
        makeSuggestion({
          suggestionKey: 'work:/works/OL_WITH_COVER',
          reason: 'More by Dav Pilkey',
          title: 'Cat Kid Comic Club',
          authors: ['Dav Pilkey'],
          coverUrl: 'https://covers.openlibrary.org/b/id/123456-M.jpg',
        }),
        makeSuggestion({
          suggestionKey: 'work:/works/OL_NO_COVER',
          reason: 'More by Dav Pilkey',
          title: 'Coverless Hidden Book',
          authors: ['Dav Pilkey'],
          coverUrl: null,
        }),
      ],
      becauseYouRead: [],
    });

    render(<DiscoverView />);

    expect(await screen.findByText('Cat Kid Comic Club')).toBeInTheDocument();
    expect(screen.queryByText('Coverless Hidden Book')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /zoom cover for cat kid comic club/i }));

    const dialog = await screen.findByRole('dialog');
    const largeCover = within(dialog).getByRole('img', { name: /cat kid comic club large cover/i });
    expect(largeCover).toHaveAttribute('src', 'https://covers.openlibrary.org/b/id/123456-L.jpg');

    fireEvent.click(within(dialog).getByRole('button', { name: /close cover zoom/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
