export const THEME_IDS = [
  'space',
  'forest',
  'comic',
  'cozy',
  'ocean',
  'castle',
  'sunset',
  'arcade',
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export type ProfileRole = 'parent' | 'kid';

export type BookPlacement = 'owned' | 'wishlist';

export type ReadingStatus = 'unread' | 'reading' | 'finished';

export type DuplicateStatus =
  | 'none'
  | 'owned'
  | 'translation_owned'
  | 'wishlist'
  | 'family_owned';

export type WatchedAuthorMode = 'follow' | 'mute';

export interface Profile {
  id: string;
  name: string;
  avatarId: string;
  role: ProfileRole;
  themeId: ThemeId;
  readingLanguages: string[];
  createdAt: string;
}

export interface Book {
  id: string;
  profileId: string;
  placement: BookPlacement;
  readingStatus: ReadingStatus;
  title: string;
  authors: string[];
  isbn13: string | null;
  isbn10: string | null;
  workKey: string | null;
  language: string | null;
  seriesName: string | null;
  seriesNumber: number | null;
  coverUrl: string | null;
  localCoverFilename: string | null;
  description: string | null;
  publishedYear: number | null;
  subjects: string[];
  rating: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DuplicateInfo {
  status: DuplicateStatus;
  badge: string | null;
  existingBookId?: string | null;
  ownerName?: string | null;
  ownedLanguage?: string | null;
}

export interface BookCandidate {
  source: 'open_library' | 'google_books' | 'merged';
  title: string;
  authors: string[];
  isbn13: string | null;
  isbn10: string | null;
  workKey: string | null;
  language: string | null;
  seriesName: string | null;
  seriesNumber: number | null;
  coverUrl: string | null;
  description: string | null;
  publishedYear: number | null;
  subjects: string[];
}

export interface AnnotatedBookCandidate extends BookCandidate {
  duplicate: DuplicateInfo;
}

export interface NotificationItem {
  id: string;
  profileId: string;
  workKey: string | null;
  isbn13: string | null;
  title: string;
  authorName: string;
  coverUrl: string | null;
  language: string | null;
  publishedDate: string | null;
  isRead: boolean;
  isDismissed: boolean;
  createdAt: string;
}

export interface SuggestionItem {
  suggestionKey: string;
  reason: string;
  title: string;
  authors: string[];
  isbn13: string | null;
  workKey: string | null;
  language: string | null;
  seriesName: string | null;
  seriesNumber: number | null;
  coverUrl: string | null;
  publishedYear: number | null;
  subjects: string[];
}

export interface DiscoverResponse {
  newReleases: NotificationItem[];
  nextInSeries: SuggestionItem[];
  moreByAuthors: SuggestionItem[];
  becauseYouRead: SuggestionItem[];
}

export interface WatchedAuthor {
  profileId: string;
  authorKey: string;
  authorName: string;
  mode: WatchedAuthorMode;
  isAuto?: boolean;
}
