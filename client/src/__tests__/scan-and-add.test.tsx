import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnnotatedBookCandidate, Book, Profile } from '@family-bookshelf/shared';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { ManualBookForm } from '../components/ManualBookForm';
import { ScanAndAddView } from '../components/ScanAndAddView';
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
    searchBooks: vi.fn(),
    lookupIsbn: vi.fn(),
    createBook: vi.fn(),
    markGotIt: vi.fn(),
    uploadCover: vi.fn(),
  },
}));

const mockDecodeFromImageUrl = vi.fn();
const mockDecodeFromVideoDevice = vi.fn();
const mockStopControls = vi.fn();

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class MockBrowserMultiFormatReader {
    decodeFromImageUrl = mockDecodeFromImageUrl;
    decodeFromVideoDevice = mockDecodeFromVideoDevice;
    static releaseAllStreams = vi.fn();
  },
}));

const mockedApi = vi.mocked(api);

function makeCandidate(
  overrides: Partial<AnnotatedBookCandidate> & { title: string }
): AnnotatedBookCandidate {
  return {
    source: 'merged',
    authors: ['Unknown Author'],
    isbn13: null,
    isbn10: null,
    workKey: null,
    language: 'en',
    seriesName: null,
    seriesNumber: null,
    coverUrl: null,
    description: null,
    publishedYear: 2020,
    subjects: [],
    duplicate: {
      status: 'none',
      badge: null,
    },
    ...overrides,
  };
}

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    profileId: 'kid-1',
    placement: 'owned',
    readingStatus: 'unread',
    authors: ['Molnár Ferenc'],
    isbn13: null,
    isbn10: null,
    workKey: null,
    language: 'hu',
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

describe('ScanAndAddView, BarcodeScanner, and ManualBookForm', () => {
  const originalIsSecureContext = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
  const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.clearAllMocks();
    mockStopControls.mockReset();
    mockDecodeFromVideoDevice.mockResolvedValue({ stop: mockStopControls });
    URL.createObjectURL = vi.fn(() => 'blob:mock-barcode-image');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    if (originalIsSecureContext) {
      Object.defineProperty(window, 'isSecureContext', originalIsSecureContext);
    }
    if (originalMediaDevices) {
      Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
    }
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('renders all 4 Duplicate Guard badges accurately and wires shelf, duplicate override, and Got it! actions', async () => {
    const candidates: AnnotatedBookCandidate[] = [
      makeCandidate({
        title: 'Already Owned Book',
        authors: ['Author One'],
        isbn13: '9780140328721',
        duplicate: {
          status: 'owned',
          badge: 'Already on your shelf!',
          existingBookId: 'book-owned-1',
        },
      }),
      makeCandidate({
        title: 'Tüskevár (Magyar kiadás)',
        authors: ['Fekete István'],
        language: 'hu',
        workKey: '/works/OL123W',
        duplicate: {
          status: 'translation_owned',
          badge: 'You own this in English',
          existingBookId: 'book-en-1',
          ownedLanguage: 'en',
        },
      }),
      makeCandidate({
        title: 'Wished Book',
        authors: ['Author Three'],
        duplicate: {
          status: 'wishlist',
          badge: 'On your wishlist',
          existingBookId: 'wish-1',
        },
      }),
      makeCandidate({
        title: 'Family Shared Book',
        authors: ['Author Four'],
        duplicate: {
          status: 'family_owned',
          badge: 'Owned by Leo',
          existingBookId: 'leo-book-1',
          ownerName: 'Leo',
        },
      }),
    ];

    mockedApi.searchBooks.mockResolvedValue({ results: candidates, warnings: [] });
    mockedApi.createBook.mockImplementation(async (_profileId, input) => ({
      book: makeBook({
        id: 'created-1',
        title: input.title,
        authors: input.authors ?? [],
        placement: input.placement ?? 'owned',
        language: input.language ?? 'en',
      }),
    }));
    mockedApi.markGotIt.mockResolvedValue({
      book: makeBook({ id: 'wish-1', title: 'Wished Book', placement: 'owned' }),
    });

    const onBookAdded = vi.fn();
    render(<ScanAndAddView onBookAdded={onBookAdded} />);

    const searchInput = screen.getByLabelText(/search books/i);
    fireEvent.change(searchInput, { target: { value: 'dragon' } });
    fireEvent.submit(searchInput.closest('form')!);

    expect(await screen.findByRole('heading', { name: 'Already Owned Book' })).toBeInTheDocument();
    expect(mockedApi.searchBooks).toHaveBeenCalledWith('kid-1', 'dragon');

    // 1) "Already on your shelf!" disables primary add and reveals "Add another copy"
    const ownedCard = screen.getByTestId('candidate-card-0');
    expect(within(ownedCard).getByText('Already on your shelf!')).toBeInTheDocument();
    expect(within(ownedCard).getByRole('button', { name: /add to shelf/i })).toBeDisabled();
    const addAnotherBtn = within(ownedCard).getByRole('button', { name: /add another copy/i });
    fireEvent.click(addAnotherBtn);

    await waitFor(() => {
      expect(mockedApi.createBook).toHaveBeenCalledWith(
        'kid-1',
        expect.objectContaining({
          title: 'Already Owned Book',
          placement: 'owned',
          allowDuplicate: true,
        })
      );
    });

    // 2) "You own this in English" shows amber soft warning while still allowing 1-tap add
    const translationCard = screen.getByTestId('candidate-card-1');
    const translationBadge = within(translationCard).getByText('You own this in English');
    expect(translationBadge).toBeInTheDocument();
    expect(translationBadge).toHaveAttribute('data-duplicate-status', 'translation_owned');
    const translationAddBtn = within(translationCard).getByRole('button', { name: /add to shelf/i });
    expect(translationAddBtn).toBeEnabled();
    expect(within(translationCard).getByRole('button', { name: /add to wishlist/i })).toBeEnabled();

    fireEvent.click(translationAddBtn);
    await waitFor(() => {
      expect(mockedApi.createBook).toHaveBeenCalledWith(
        'kid-1',
        expect.objectContaining({
          title: 'Tüskevár (Magyar kiadás)',
          language: 'hu',
          workKey: '/works/OL123W',
          placement: 'owned',
        })
      );
    });

    // 3) "On your wishlist" shows quick "Got it!" calling api.markGotIt
    const wishlistCard = screen.getByTestId('candidate-card-2');
    expect(within(wishlistCard).getByText('On your wishlist')).toBeInTheDocument();
    const gotItBtn = within(wishlistCard).getByRole('button', { name: /got it!/i });
    fireEvent.click(gotItBtn);

    await waitFor(() => {
      expect(mockedApi.markGotIt).toHaveBeenCalledWith('kid-1', 'wish-1');
    });

    // 4) "Owned by Leo" shows subtle family badge while still allowing add
    const familyCard = screen.getByTestId('candidate-card-3');
    const familyBadge = within(familyCard).getByText('Owned by Leo');
    expect(familyBadge).toBeInTheDocument();
    expect(familyBadge).toHaveAttribute('data-duplicate-status', 'family_owned');
    expect(within(familyCard).getByRole('button', { name: /add to shelf/i })).toBeEnabled();
    expect(within(familyCard).getByRole('button', { name: /add to wishlist/i })).toBeEnabled();

    expect(onBookAdded).toHaveBeenCalledTimes(3);
  });

  it('does not attempt getUserMedia on plain HTTP and renders ISBN text input plus capture="environment" photo fallback', async () => {
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: false,
    });
    const getUserMediaMock = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    mockDecodeFromImageUrl.mockResolvedValue({
      getText: () => '9789631191233',
    });

    const onIsbnDetected = vi.fn();
    render(<BarcodeScanner onIsbnDetected={onIsbnDetected} />);

    // No camera attempt or crash on plain HTTP
    expect(getUserMediaMock).not.toHaveBeenCalled();
    expect(mockDecodeFromVideoDevice).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /start camera/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // ISBN text input works with inputMode="text" and autoCapitalize="characters" for ISBN-10 'X'
    const isbnInput = screen.getByLabelText(/isbn/i);
    expect(isbnInput).toHaveAttribute('inputMode', 'text');
    expect(isbnInput).toHaveAttribute('autoCapitalize', 'characters');
    fireEvent.change(isbnInput, { target: { value: '0-8044-2957-X' } });
    fireEvent.submit(isbnInput.closest('form')!);
    expect(onIsbnDetected).toHaveBeenCalledWith('9780804429573');

    fireEvent.change(isbnInput, { target: { value: '978-0-14-032872-1' } });
    fireEvent.submit(isbnInput.closest('form')!);
    expect(onIsbnDetected).toHaveBeenCalledWith('9780140328721');

    // Photo capture fallback input exists with accept="image/*" and capture="environment"
    const photoInput = screen.getByLabelText(/barcode photo/i) as HTMLInputElement;
    expect(photoInput).toHaveAttribute('type', 'file');
    expect(photoInput).toHaveAttribute('accept', 'image/*');
    expect(photoInput).toHaveAttribute('capture', 'environment');

    const imageFile = new File(['barcode-bytes'], 'barcode.jpg', { type: 'image/jpeg' });
    fireEvent.change(photoInput, { target: { files: [imageFile] } });

    await waitFor(() => {
      expect(mockDecodeFromImageUrl).toHaveBeenCalledWith('blob:mock-barcode-image');
    });
    await waitFor(() => {
      expect(onIsbnDetected).toHaveBeenCalledWith('9789631191233');
    });
  });

  it('supports live camera toggle on HTTPS/localhost and cleans up camera stream on unmount', async () => {
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: true,
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });

    const onIsbnDetected = vi.fn();
    const { unmount } = render(<BarcodeScanner onIsbnDetected={onIsbnDetected} />);

    const startCameraBtn = screen.getByRole('button', { name: /start camera/i });
    fireEvent.click(startCameraBtn);

    await waitFor(() => {
      expect(mockDecodeFromVideoDevice).toHaveBeenCalledTimes(1);
    });

    unmount();
    expect(mockStopControls).toHaveBeenCalledTimes(1);
  });

  it('submits Hungarian title/author, language hu, series info, and optional cover upload from ManualBookForm', async () => {
    mockedApi.uploadCover.mockResolvedValue({
      filename: 'pal-utcai-cover.jpg',
      url: '/api/covers/pal-utcai-cover.jpg',
    });
    const savedBook = makeBook({
      id: 'manual-1',
      title: 'A Pál utcai fiúk',
      authors: ['Molnár Ferenc'],
      language: 'hu',
      seriesName: 'Ifjúsági klasszikusok',
      seriesNumber: 1,
      localCoverFilename: 'pal-utcai-cover.jpg',
      coverUrl: '/api/covers/pal-utcai-cover.jpg',
    });
    mockedApi.createBook.mockResolvedValue({ book: savedBook });

    const onSaved = vi.fn();
    const onCancel = vi.fn();
    render(<ManualBookForm initialIsbn="9789631191233" onSaved={onSaved} onCancel={onCancel} />);

    fireEvent.change(screen.getByLabelText(/book title/i), {
      target: { value: 'A Pál utcai fiúk' },
    });
    fireEvent.change(screen.getByLabelText(/author/i), {
      target: { value: 'Molnár Ferenc' },
    });
    fireEvent.change(screen.getByLabelText(/language/i), {
      target: { value: 'hu' },
    });
    fireEvent.change(screen.getByLabelText(/series name/i), {
      target: { value: 'Ifjúsági klasszikusok' },
    });
    fireEvent.change(screen.getByLabelText(/volume/i), {
      target: { value: '1' },
    });

    const coverInput = screen.getByLabelText(/cover photo/i) as HTMLInputElement;
    expect(coverInput).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');

    const createObjectUrlMock = URL.createObjectURL as ReturnType<typeof vi.fn>;
    createObjectUrlMock
      .mockReturnValueOnce('blob:cover-preview-1')
      .mockReturnValueOnce('blob:cover-preview-2');

    const firstCoverFile = new File(['cover-1'], 'first.png', { type: 'image/png' });
    fireEvent.change(coverInput, { target: { files: [firstCoverFile] } });
    expect(coverInput.value).toBe('');

    const coverFile = new File(['cover-img'], 'pal-utcai.png', { type: 'image/png' });
    fireEvent.change(coverInput, {
      target: { files: [coverFile] },
    });
    expect(coverInput.value).toBe('');
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover-preview-1');

    fireEvent.click(screen.getByRole('button', { name: /save book/i }));

    await waitFor(() => {
      expect(mockedApi.uploadCover).toHaveBeenCalledWith(coverFile);
    });
    await waitFor(() => {
      expect(mockedApi.createBook).toHaveBeenCalledWith(
        'kid-1',
        expect.objectContaining({
          title: 'A Pál utcai fiúk',
          authors: ['Molnár Ferenc'],
          isbn13: '9789631191233',
          language: 'hu',
          seriesName: 'Ifjúsági klasszikusok',
          seriesNumber: 1,
          localCoverFilename: 'pal-utcai-cover.jpg',
          coverUrl: '/api/covers/pal-utcai-cover.jpg',
          placement: 'owned',
        })
      );
    });
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(savedBook);
    });
  });

  it('opens ManualBookForm from ScanAndAddView and triggers lookupIsbn when barcode scanner detects an ISBN', async () => {
    mockedApi.lookupIsbn.mockResolvedValue({
      results: [
        makeCandidate({
          title: 'Egri csillagok',
          authors: ['Gárdonyi Géza'],
          isbn13: '9789631191233',
          language: 'hu',
        }),
      ],
      warnings: [],
    });

    render(<ScanAndAddView />);

    expect(screen.getByTestId('barcode-scanner-container')).toHaveClass('mobile-tablet-only');

    const isbnInput = screen.getByLabelText(/isbn-10 or isbn-13/i);
    fireEvent.change(isbnInput, { target: { value: '9789631191233' } });
    fireEvent.submit(isbnInput.closest('form')!);

    await waitFor(() => {
      expect(mockedApi.lookupIsbn).toHaveBeenCalledWith('kid-1', '9789631191233');
    });
    expect(await screen.findByRole('heading', { name: 'Egri csillagok' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add manually/i }));
    expect(screen.getByRole('heading', { name: /add book manually/i })).toBeInTheDocument();
  });

  it('clears stale lastIsbn when running a non-ISBN title search before opening ManualBookForm', async () => {
    mockedApi.lookupIsbn.mockResolvedValue({
      results: [
        makeCandidate({
          title: 'Egri csillagok',
          authors: ['Gárdonyi Géza'],
          isbn13: '9789631191233',
          language: 'hu',
        }),
      ],
      warnings: [],
    });
    mockedApi.searchBooks.mockResolvedValue({
      results: [],
      warnings: [],
    });

    render(<ScanAndAddView />);

    expect(screen.getByTestId('barcode-scanner-container')).toHaveClass('mobile-tablet-only');

    // First look up an ISBN
    const isbnScannerInput = screen.getByLabelText(/isbn-10 or isbn-13/i);
    fireEvent.change(isbnScannerInput, { target: { value: '9789631191233' } });
    fireEvent.submit(isbnScannerInput.closest('form')!);

    expect(await screen.findByRole('heading', { name: 'Egri csillagok' })).toBeInTheDocument();

    // Then perform a non-ISBN title search that yields no results
    const searchInput = screen.getByLabelText(/search books/i);
    fireEvent.change(searchInput, { target: { value: 'A Pál utcai fiúk' } });
    fireEvent.submit(searchInput.closest('form')!);

    expect(await screen.findByText(/no matching books found/i)).toBeInTheDocument();

    // Open ManualBookForm from the empty state ("Add Book Manually")
    fireEvent.click(screen.getByRole('button', { name: /add book manually/i }));

    const manualIsbnInput = screen.getByLabelText(/isbn \(optional\)/i) as HTMLInputElement;
    expect(manualIsbnInput.value).toBe('');
  });

  it('shows a loading spinner until search cover loads and opens high-res zoom modal on cover click', async () => {
    mockedApi.searchBooks.mockResolvedValue({
      results: [
        makeCandidate({
          title: 'Dog Man',
          authors: ['Dav Pilkey'],
          coverUrl: 'https://covers.openlibrary.org/b/id/812345-M.jpg?default=false',
          description: 'Part dog, part man, all hero.',
        }),
      ],
      warnings: [],
    });

    render(<ScanAndAddView />);

    const searchInput = screen.getByLabelText(/search books/i);
    fireEvent.change(searchInput, { target: { value: 'Dog Man' } });
    fireEvent.submit(searchInput.closest('form')!);

    expect(await screen.findByRole('heading', { name: 'Dog Man' })).toBeInTheDocument();

    // Spinner is shown before image load finishes
    expect(screen.getByTestId('cover-loading-spinner')).toBeInTheDocument();

    const thumb = screen.getByRole('img', { name: /dog man cover/i });
    Object.defineProperty(thumb, 'naturalWidth', { value: 120, configurable: true });
    Object.defineProperty(thumb, 'naturalHeight', { value: 180, configurable: true });
    fireEvent.load(thumb);

    expect(screen.queryByTestId('cover-loading-spinner')).not.toBeInTheDocument();

    // Clicking the cover opens the zoom modal with upgraded -L.jpg cover
    fireEvent.click(screen.getByRole('button', { name: /zoom cover for dog man/i }));
    const dialog = await screen.findByRole('dialog');
    const largeCover = within(dialog).getByRole('img', { name: /dog man large cover/i });
    expect(largeCover).toHaveAttribute(
      'src',
      `/api/covers/proxy?url=${encodeURIComponent('https://covers.openlibrary.org/b/id/812345-L.jpg?default=false')}`
    );

    fireEvent.click(within(dialog).getByRole('button', { name: /close cover zoom/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('provides one-tap See series and More by author buttons on search results', async () => {
    mockedApi.searchBooks
      .mockResolvedValueOnce({
        results: [
          makeCandidate({
            title: 'Dog Man: Fetch-22',
            authors: ['Dav Pilkey'],
            seriesName: 'Dog Man',
            coverUrl: 'https://covers.openlibrary.org/b/id/10080180-M.jpg?default=false',
          }),
        ],
        warnings: [],
      })
      .mockResolvedValueOnce({
        results: [
          makeCandidate({
            title: 'Dog Man',
            authors: ['Dav Pilkey'],
          }),
          makeCandidate({
            title: 'Dog Man: Fetch-22',
            authors: ['Dav Pilkey'],
          }),
        ],
        warnings: [],
      });

    render(<ScanAndAddView />);

    const searchInput = screen.getByLabelText(/search books/i);
    fireEvent.change(searchInput, { target: { value: 'Dogman' } });
    fireEvent.submit(searchInput.closest('form')!);

    const seeSeriesBtn = await screen.findByRole('button', { name: /see dog man series/i });
    expect(screen.getByRole('button', { name: /more by dav pilkey/i })).toBeInTheDocument();

    fireEvent.click(seeSeriesBtn);
    await waitFor(() => {
      expect(mockedApi.searchBooks).toHaveBeenCalledWith('kid-1', 'Dog Man');
    });
  });
});
