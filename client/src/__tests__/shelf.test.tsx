import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book, Profile } from '@family-bookshelf/shared';
import { BookCoverCard } from '../components/BookCoverCard';
import { BookDetailModal } from '../components/BookDetailModal';
import { IllustratedShelf } from '../components/IllustratedShelf';
import { api } from '../lib/api';

const mockProfile: Profile = {
  id: 'kid-1',
  name: 'Bálint',
  avatarId: 'dino',
  role: 'kid',
  themeId: 'forest',
  readingLanguages: ['hu', 'en'],
  createdAt: '2026-12-15T10:00:00.000Z',
};

vi.mock('../context/ProfileContext', () => ({
  useProfile: () => ({
    profiles: [mockProfile],
    activeProfile: mockProfile,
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
  api: {
    getBooks: vi.fn(),
    updateBook: vi.fn(),
    deleteBook: vi.fn(),
    uploadCover: vi.fn(),
  },
}));

const mockedApi = vi.mocked(api);

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    profileId: 'kid-1',
    placement: 'owned',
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

const sampleBooks: Book[] = [
  makeBook({
    id: 'b1',
    title: 'A Pál utcai fiúk',
    authors: ['Molnár Ferenc'],
    language: 'hu',
    readingStatus: 'reading',
    coverUrl: 'https://example.com/pal-utcai.jpg',
  }),
  makeBook({
    id: 'b2',
    title: 'The Dragon Keeper',
    authors: ['Carole Wilkinson'],
    language: 'en',
    readingStatus: 'finished',
    seriesName: 'Dragonkeeper',
    seriesNumber: 1,
    rating: 5,
    notes: 'Great fantasy opener',
  }),
  makeBook({
    id: 'b3',
    title: 'Dragon Moon',
    authors: ['Carole Wilkinson'],
    language: 'en',
    readingStatus: 'unread',
    seriesName: 'Dragonkeeper',
    seriesNumber: 3,
  }),
];

describe('IllustratedShelf, BookCoverCard, and BookDetailModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedApi.getBooks.mockResolvedValue({ books: sampleBooks });
  });

  it('renders books standing on shelf ledges with status, series, and non-English language badges', async () => {
    const onOpenAdd = vi.fn();
    const onBooksCountChange = vi.fn();

    const { container } = render(
      <IllustratedShelf onOpenAdd={onOpenAdd} onBooksCountChange={onBooksCountChange} />
    );

    expect(await screen.findByText('A Pál utcai fiúk')).toBeInTheDocument();
    expect(screen.getByText('The Dragon Keeper')).toBeInTheDocument();
    expect(screen.getByText('Dragon Moon')).toBeInTheDocument();

    // Shelf planks rendered beneath books
    expect(container.querySelectorAll('.shelf-plank').length).toBeGreaterThanOrEqual(1);

    // Status pills: Reading on b1 and Done on b2
    const palCard = screen.getByRole('button', { name: 'A Pál utcai fiúk' });
    const dragonCard = screen.getByRole('button', { name: 'The Dragon Keeper' });
    const moonCard = screen.getByRole('button', { name: 'Dragon Moon' });

    expect(within(palCard).getByText(/^reading$/i)).toHaveAttribute(
      'data-status-ribbon',
      'reading'
    );
    expect(within(dragonCard).getByText(/^done$/i)).toHaveAttribute(
      'data-status-ribbon',
      'finished'
    );

    // Series pills (#1 and #3)
    expect(within(dragonCard).getByText(/#1/)).toBeInTheDocument();
    expect(within(moonCard).getByText(/#3/)).toBeInTheDocument();

    // Non-English language pill (HU), but no EN badge
    expect(within(palCard).getByText('HU')).toBeInTheDocument();
    expect(screen.queryByText('EN')).not.toBeInTheDocument();

    expect(onBooksCountChange).toHaveBeenCalledWith(3);

    // Filter pills work cleanly
    fireEvent.click(screen.getByRole('button', { name: /^reading$/i }));
    expect(screen.getByText('A Pál utcai fiúk')).toBeInTheDocument();
    expect(screen.queryByText('The Dragon Keeper')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^series$/i }));
    expect(screen.queryByText('A Pál utcai fiúk')).not.toBeInTheDocument();
    expect(screen.getByText('The Dragon Keeper')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^all$/i }));
    expect(screen.getByText('A Pál utcai fiúk')).toBeInTheDocument();

    // + Add Books slot triggers onOpenAdd
    fireEvent.click(screen.getByRole('button', { name: /add books/i }));
    expect(onOpenAdd).toHaveBeenCalledTimes(1);
  });

  it('filters Hungarian titles diacritic-insensitively via "Do I have this?" search', async () => {
    render(<IllustratedShelf onOpenAdd={vi.fn()} />);

    await screen.findByText('A Pál utcai fiúk');

    const searchInput = screen.getByLabelText(/do i have this\?/i);
    fireEvent.change(searchInput, { target: { value: 'pal utcai' } });

    expect(screen.getByText('A Pál utcai fiúk')).toBeInTheDocument();
    expect(screen.queryByText('The Dragon Keeper')).not.toBeInTheDocument();
    expect(screen.queryByText('Dragon Moon')).not.toBeInTheDocument();
  });

  it('groups books by series in numeric order and shows missing-volume gap indicators', async () => {
    // Provide #3 before #1 to ensure numeric sorting
    mockedApi.getBooks.mockResolvedValue({
      books: [sampleBooks[2], sampleBooks[0], sampleBooks[1]],
    });

    render(<IllustratedShelf onOpenAdd={vi.fn()} />);

    await screen.findByText('Dragon Moon');

    fireEvent.click(screen.getByRole('button', { name: /group by series/i }));

    expect(screen.getByRole('heading', { name: /dragonkeeper/i })).toBeInTheDocument();
    expect(screen.getByText(/#2 missing/i)).toBeInTheDocument();

    // Verify numeric order within the Dragonkeeper section: #1 -> #2 missing -> #3
    const seriesSection = screen.getByRole('heading', { name: /dragonkeeper/i }).closest('section');
    expect(seriesSection).not.toBeNull();
    const sectionText = seriesSection?.textContent ?? '';
    expect(sectionText.indexOf('The Dragon Keeper')).toBeLessThan(sectionText.indexOf('#2 missing'));
    expect(sectionText.indexOf('#2 missing')).toBeLessThan(sectionText.indexOf('Dragon Moon'));
  });

  it('opens BookDetailModal on click, updates status immediately, and requires two-step confirmation before deleting', async () => {
    const updatedBook: Book = {
      ...sampleBooks[0],
      readingStatus: 'finished',
    };
    mockedApi.updateBook.mockResolvedValue({ book: updatedBook });
    mockedApi.deleteBook.mockResolvedValue({ deleted: true });

    render(<IllustratedShelf onOpenAdd={vi.fn()} />);

    fireEvent.click(await screen.findByText('A Pál utcai fiúk'));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'A Pál utcai fiúk' })).toBeInTheDocument();

    // Change status to Finished
    fireEvent.click(within(dialog).getByRole('button', { name: /^finished$/i }));

    await waitFor(() => {
      expect(mockedApi.updateBook).toHaveBeenCalledWith('kid-1', 'b1', {
        readingStatus: 'finished',
      });
    });

    // Two-step delete confirmation
    fireEvent.click(within(dialog).getByRole('button', { name: /delete book/i }));
    expect(mockedApi.deleteBook).not.toHaveBeenCalled();

    const confirmBtn = within(dialog).getByRole('button', { name: /confirm delete/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockedApi.deleteBook).toHaveBeenCalledWith('kid-1', 'b1');
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.queryByText('A Pál utcai fiúk')).not.toBeInTheDocument();
  });

  it('falls back gracefully to stylized cover art when cover image fails or is missing, and supports badge/footerAction props', () => {
    const bookWithBrokenCover = makeBook({
      id: 'b-broken',
      title: 'Tüskevár',
      authors: ['Fekete István'],
      coverUrl: 'https://example.com/broken.jpg',
    });

    render(
      <BookCoverCard
        book={bookWithBrokenCover}
        onSelect={vi.fn()}
        badge={<span>Mom&apos;s Shelf</span>}
        footerAction={<button type="button">Got it!</button>}
      />
    );

    expect(screen.getByText("Mom's Shelf")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Got it!' })).toBeInTheDocument();

    const img = screen.getByRole('img', { name: /tüskevár cover/i });
    fireEvent.error(img);

    // After broken image fallback, title and author remain crisply displayed in fallback cover art
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getAllByText('Tüskevár').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Fekete István').length).toBeGreaterThanOrEqual(1);
  });

  it('updates rating, saves series/notes, and replaces cover photo in BookDetailModal', async () => {
    const onUpdated = vi.fn();
    const onDeleted = vi.fn();
    const onClose = vi.fn();

    mockedApi.updateBook.mockImplementation(async (_profileId, _bookId, input) => ({
      book: {
        ...sampleBooks[1],
        ...input,
      },
    }));
    mockedApi.uploadCover.mockResolvedValue({
      filename: 'new-cover.jpg',
      url: '/api/covers/new-cover.jpg',
    });

    render(
      <BookDetailModal
        book={sampleBooks[1]}
        onClose={onClose}
        onUpdated={onUpdated}
        onDeleted={onDeleted}
      />
    );

    // 4-star rating click
    fireEvent.click(screen.getByRole('button', { name: /rate 4 stars/i }));
    await waitFor(() => {
      expect(mockedApi.updateBook).toHaveBeenCalledWith('kid-1', 'b2', { rating: 4 });
    });

    // Update series, volume, notes
    fireEvent.change(screen.getByLabelText(/series name/i), {
      target: { value: 'Dragonkeeper Saga' },
    });
    fireEvent.change(screen.getByLabelText(/volume/i), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/notes/i), { target: { value: 'Loved the ending!' } });
    fireEvent.click(screen.getByRole('button', { name: /save details/i }));

    await waitFor(() => {
      expect(mockedApi.updateBook).toHaveBeenCalledWith('kid-1', 'b2', {
        seriesName: 'Dragonkeeper Saga',
        seriesNumber: 2,
        notes: 'Loved the ending!',
      });
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Replace cover photo
    const file = new File(['fake-png'], 'cover.png', { type: 'image/png' });
    const fileInput = screen.getByLabelText(/replace cover photo/i);
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(mockedApi.uploadCover).toHaveBeenCalledWith(file);
    });
    await waitFor(() => {
      expect(mockedApi.updateBook).toHaveBeenCalledWith('kid-1', 'b2', {
        localCoverFilename: 'new-cover.jpg',
        coverUrl: '/api/covers/new-cover.jpg',
      });
    });
  });

  it('does not refetch api.getBooks when parent passes a new inline onBooksCountChange callback on re-render', async () => {
    function ParentWrapper() {
      const [state, setState] = useState({ count: 0, updates: 0 });
      return (
        <div>
          <span data-testid="parent-count">{state.count}</span>
          <button
            type="button"
            onClick={() => setState((prev) => ({ ...prev, updates: prev.updates + 1 }))}
          >
            Re-render parent
          </button>
          <IllustratedShelf
            onOpenAdd={vi.fn()}
            onBooksCountChange={(nextCount) =>
              setState((prev) => ({ count: nextCount, updates: prev.updates + 1 }))
            }
          />
        </div>
      );
    }

    render(<ParentWrapper />);

    expect(await screen.findByText('A Pál utcai fiúk')).toBeInTheDocument();
    expect(screen.getByTestId('parent-count')).toHaveTextContent('3');

    fireEvent.click(screen.getByRole('button', { name: /re-render parent/i }));

    await waitFor(() => {
      expect(mockedApi.getBooks).toHaveBeenCalledTimes(1);
    });
  });
});
