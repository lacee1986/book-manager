import type {
  AnnotatedBookCandidate,
  Book,
  BookPlacement,
  DiscoverResponse,
  NotificationItem,
  Profile,
  ProfileRole,
  ReadingStatus,
  ThemeId,
  WatchedAuthor,
} from '@family-bookshelf/shared';

export class ApiError extends Error {
  status: number;
  data?: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export interface CreateProfileInput {
  name: string;
  avatarId: string;
  role: ProfileRole;
  themeId: ThemeId;
  readingLanguages?: string[];
}

export type UpdateProfileInput = Partial<CreateProfileInput>;

export interface CreateBookInput {
  title: string;
  placement?: BookPlacement;
  readingStatus?: ReadingStatus;
  authors?: string[];
  isbn13?: string | null;
  isbn10?: string | null;
  workKey?: string | null;
  language?: string | null;
  seriesName?: string | null;
  seriesNumber?: number | null;
  coverUrl?: string | null;
  localCoverFilename?: string | null;
  description?: string | null;
  publishedYear?: number | null;
  subjects?: string[];
  rating?: number | null;
  notes?: string | null;
  allowDuplicate?: boolean;
}

export type UpdateBookInput = Partial<Omit<CreateBookInput, 'allowDuplicate'>>;

export interface BookFilters {
  placement?: BookPlacement;
  status?: ReadingStatus;
  series?: string;
  q?: string;
}

export interface FamilyWishlistGroup {
  profile: Profile;
  books: Book[];
}

export interface BookstoreConfig {
  name: string;
  searchUrl: string;
}

export interface PublicConfig {
  bookstore: BookstoreConfig | null;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
  });

  let data: unknown = null;
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  }

  if (!res.ok) {
    const errorMsg =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Request failed with status ${res.status}`;
    throw new ApiError(errorMsg, res.status, data);
  }

  return data as T;
}

function pinHeaders(parentPin?: string): HeadersInit | undefined {
  return parentPin ? { 'X-Parent-Pin': parentPin } : undefined;
}

export const api = {
  getHealth(): Promise<{ status: string }> {
    return request('/api/health');
  },

  getPublicConfig(): Promise<PublicConfig> {
    return request('/api/config');
  },

  getPinStatus(): Promise<{ hasPin: boolean }> {
    return request('/api/pin/status');
  },

  setPin(pin: string | null, currentPin?: string): Promise<{ hasPin: boolean }> {
    return request('/api/pin', {
      method: 'PUT',
      headers: pinHeaders(currentPin),
      body: JSON.stringify({ pin }),
    });
  },

  verifyPin(pin: string): Promise<{ valid: boolean }> {
    return request('/api/pin/verify', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    });
  },

  getProfiles(): Promise<{ profiles: Profile[] }> {
    return request('/api/profiles');
  },

  createProfile(input: CreateProfileInput, parentPin?: string): Promise<{ profile: Profile }> {
    return request('/api/profiles', {
      method: 'POST',
      headers: pinHeaders(parentPin),
      body: JSON.stringify(input),
    });
  },

  updateProfile(
    id: string,
    input: UpdateProfileInput,
    parentPin?: string
  ): Promise<{ profile: Profile }> {
    return request(`/api/profiles/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: pinHeaders(parentPin),
      body: JSON.stringify(input),
    });
  },

  switchProfileTheme(id: string, themeId: ThemeId): Promise<{ profile: Profile }> {
    return request(`/api/profiles/${encodeURIComponent(id)}/theme`, {
      method: 'PATCH',
      body: JSON.stringify({ themeId }),
    });
  },

  deleteProfile(id: string, parentPin?: string): Promise<{ deleted: boolean }> {
    return request(`/api/profiles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: pinHeaders(parentPin),
    });
  },

  getBooks(profileId: string, filters?: BookFilters): Promise<{ books: Book[] }> {
    const params = new URLSearchParams();
    if (filters?.placement) params.set('placement', filters.placement);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.series) params.set('series', filters.series);
    if (filters?.q) params.set('q', filters.q);
    const qs = params.toString();
    const suffix = qs ? `?${qs}` : '';
    return request(`/api/profiles/${encodeURIComponent(profileId)}/books${suffix}`);
  },

  createBook(profileId: string, input: CreateBookInput): Promise<{ book: Book }> {
    return request(`/api/profiles/${encodeURIComponent(profileId)}/books`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateBook(
    profileId: string,
    bookId: string,
    input: UpdateBookInput
  ): Promise<{ book: Book }> {
    return request(
      `/api/profiles/${encodeURIComponent(profileId)}/books/${encodeURIComponent(bookId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  },

  deleteBook(profileId: string, bookId: string): Promise<{ deleted: boolean }> {
    return request(
      `/api/profiles/${encodeURIComponent(profileId)}/books/${encodeURIComponent(bookId)}`,
      {
        method: 'DELETE',
      }
    );
  },

  markGotIt(profileId: string, bookId: string): Promise<{ book: Book }> {
    return request(
      `/api/profiles/${encodeURIComponent(profileId)}/books/${encodeURIComponent(bookId)}/got-it`,
      {
        method: 'POST',
      }
    );
  },

  getFamilyWishlists(profileId: string): Promise<{ wishlists: FamilyWishlistGroup[] }> {
    return request(`/api/profiles/${encodeURIComponent(profileId)}/family-wishlists`);
  },

  uploadCover(file: File): Promise<{ filename: string; url: string }> {
    const formData = new FormData();
    formData.append('file', file);
    return request('/api/covers', {
      method: 'POST',
      body: formData,
    });
  },

  searchBooks(
    profileId: string,
    query: string
  ): Promise<{ results: AnnotatedBookCandidate[]; warnings: string[] }> {
    const params = new URLSearchParams({
      q: query,
      profileId,
    });
    return request(`/api/search?${params.toString()}`);
  },

  lookupIsbn(
    profileId: string,
    code: string
  ): Promise<{ results: AnnotatedBookCandidate[]; warnings: string[] }> {
    const params = new URLSearchParams({ profileId });
    return request(`/api/isbn/${encodeURIComponent(code)}?${params.toString()}`);
  },

  getDiscover(profileId: string): Promise<DiscoverResponse> {
    return request(`/api/profiles/${encodeURIComponent(profileId)}/discover`);
  },

  getNotifications(
    profileId: string
  ): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
    return request(`/api/profiles/${encodeURIComponent(profileId)}/notifications`);
  },

  updateNotification(
    profileId: string,
    notifId: string,
    input: { isRead?: boolean; isDismissed?: boolean }
  ): Promise<{ notification: NotificationItem }> {
    return request(
      `/api/profiles/${encodeURIComponent(profileId)}/notifications/${encodeURIComponent(notifId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  },

  markAllNotificationsRead(profileId: string): Promise<{ updatedCount: number }> {
    return request(`/api/profiles/${encodeURIComponent(profileId)}/notifications/mark-all-read`, {
      method: 'POST',
    });
  },

  getWatchedAuthors(profileId: string): Promise<{ watchedAuthors: WatchedAuthor[] }> {
    return request(`/api/profiles/${encodeURIComponent(profileId)}/watched-authors`);
  },

  setWatchedAuthor(
    profileId: string,
    authorName: string,
    mode: 'follow' | 'mute' | 'reset'
  ): Promise<{ watchedAuthors: WatchedAuthor[] }> {
    return request(`/api/profiles/${encodeURIComponent(profileId)}/watched-authors`, {
      method: 'PUT',
      body: JSON.stringify({ authorName, mode }),
    });
  },

  dismissSuggestion(
    profileId: string,
    suggestionKey: string
  ): Promise<{ dismissed: boolean; suggestionKey: string }> {
    return request(`/api/profiles/${encodeURIComponent(profileId)}/suggestions/dismiss`, {
      method: 'POST',
      body: JSON.stringify({ suggestionKey }),
    });
  },

  checkReleases(parentPin?: string): Promise<{ createdCount: number; warnings?: string[] }> {
    return request('/api/admin/check-releases', {
      method: 'POST',
      headers: pinHeaders(parentPin),
    });
  },
};
