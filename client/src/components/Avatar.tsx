import type { ReactNode } from 'react';

export type AvatarId =
  | 'astronaut'
  | 'fox'
  | 'owl'
  | 'dino'
  | 'robot'
  | 'cat'
  | 'reader'
  | 'wizard';

export interface AvatarOption {
  id: AvatarId;
  label: string;
  bgColor: string;
  artwork: ReactNode;
}

export const AVATARS: readonly AvatarOption[] = [
  {
    id: 'astronaut',
    label: 'Astronaut',
    bgColor: '#1d4ed8',
    artwork: (
      <>
        <circle cx="32" cy="14" r="3" fill="#38bdf8" />
        <line x1="32" y1="17" x2="32" y2="21" stroke="#cbd5e1" strokeWidth="2.5" />
        <circle cx="32" cy="36" r="16" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="2.5" />
        <rect x="20" y="27" width="24" height="15" rx="7.5" fill="#0f172a" />
        <path d="M24 31c2-2 6-2 8-1" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" fill="none" />
        <circle cx="27" cy="35" r="1.5" fill="#7dd3fc" />
        <circle cx="37" cy="35" r="1.5" fill="#7dd3fc" />
      </>
    ),
  },
  {
    id: 'fox',
    label: 'Fox',
    bgColor: '#ea580c',
    artwork: (
      <>
        <polygon points="15,16 26,24 17,34" fill="#fb923c" />
        <polygon points="49,16 38,24 47,34" fill="#fb923c" />
        <polygon points="18,19 24,24 19,30" fill="#fed7aa" />
        <polygon points="46,19 40,24 45,30" fill="#fed7aa" />
        <ellipse cx="32" cy="37" rx="15" ry="13" fill="#f97316" />
        <path d="M18 39c4 7 10 11 14 11s10-4 14-11c-4-1-8 1-14 4-6-3-10-5-14-4Z" fill="#fff7ed" />
        <circle cx="26" cy="34" r="2.2" fill="#1f2937" />
        <circle cx="38" cy="34" r="2.2" fill="#1f2937" />
        <polygon points="29,41 35,41 32,45" fill="#1f2937" />
      </>
    ),
  },
  {
    id: 'owl',
    label: 'Owl',
    bgColor: '#7c3aed',
    artwork: (
      <>
        <polygon points="18,22 25,25 20,15" fill="#a78bfa" />
        <polygon points="46,22 39,25 44,15" fill="#a78bfa" />
        <ellipse cx="32" cy="37" rx="15" ry="15" fill="#8b5cf6" />
        <circle cx="25" cy="33" r="6.5" fill="#fefce8" />
        <circle cx="39" cy="33" r="6.5" fill="#fefce8" />
        <circle cx="25.5" cy="33" r="2.8" fill="#1e1b4b" />
        <circle cx="38.5" cy="33" r="2.8" fill="#1e1b4b" />
        <polygon points="29,38 35,38 32,44" fill="#f59e0b" />
      </>
    ),
  },
  {
    id: 'dino',
    label: 'Dino',
    bgColor: '#15803d',
    artwork: (
      <>
        <polygon points="22,18 27,13 30,20" fill="#facc15" />
        <polygon points="31,16 36,11 38,19" fill="#facc15" />
        <polygon points="39,19 45,15 44,23" fill="#facc15" />
        <path d="M18 46c0-14 6-24 16-24 9 0 15 6 15 13 0 5-4 8-10 8h-6v7H18Z" fill="#4ade80" />
        <circle cx="39" cy="29" r="2.3" fill="#052e16" />
        <path d="M35 37c4 0 8-1 10-3" stroke="#14532d" strokeWidth="2" strokeLinecap="round" fill="none" />
      </>
    ),
  },
  {
    id: 'robot',
    label: 'Robot',
    bgColor: '#0f766e',
    artwork: (
      <>
        <line x1="32" y1="14" x2="32" y2="21" stroke="#e2e8f0" strokeWidth="2.5" />
        <circle cx="32" cy="13" r="3" fill="#f43f5e" />
        <rect x="17" y="21" width="30" height="26" rx="6" fill="#cbd5e1" stroke="#475569" strokeWidth="2" />
        <rect x="22" y="27" width="20" height="8" rx="3" fill="#0f172a" />
        <circle cx="27" cy="31" r="2.2" fill="#2dd4bf" />
        <circle cx="37" cy="31" r="2.2" fill="#2dd4bf" />
        <rect x="24" y="39" width="16" height="4" rx="2" fill="#475569" />
      </>
    ),
  },
  {
    id: 'cat',
    label: 'Cat',
    bgColor: '#be185d',
    artwork: (
      <>
        <polygon points="17,28 19,14 29,23" fill="#fbcfe8" />
        <polygon points="47,28 45,14 35,23" fill="#fbcfe8" />
        <ellipse cx="32" cy="37" rx="15" ry="13" fill="#fdf2f8" />
        <circle cx="26" cy="35" r="2.2" fill="#312e81" />
        <circle cx="38" cy="35" r="2.2" fill="#312e81" />
        <polygon points="30,39 34,39 32,42" fill="#f472b6" />
        <line x1="15" y1="38" x2="22" y2="39" stroke="#9d174d" strokeWidth="1.8" strokeLinecap="round" />
        <line x1="49" y1="38" x2="42" y2="39" stroke="#9d174d" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  {
    id: 'reader',
    label: 'Bookworm',
    bgColor: '#b45309',
    artwork: (
      <>
        <circle cx="32" cy="27" r="10" fill="#fde68a" />
        <circle cx="28" cy="26" r="3" fill="none" stroke="#451a03" strokeWidth="1.8" />
        <circle cx="36" cy="26" r="3" fill="none" stroke="#451a03" strokeWidth="1.8" />
        <line x1="31" y1="26" x2="33" y2="26" stroke="#451a03" strokeWidth="1.8" />
        <path d="M16 40l16 5 16-5v10l-16 4-16-4V40Z" fill="#fffbeb" stroke="#78350f" strokeWidth="2" />
        <line x1="32" y1="45" x2="32" y2="54" stroke="#78350f" strokeWidth="2" />
      </>
    ),
  },
  {
    id: 'wizard',
    label: 'Wizard',
    bgColor: '#4338ca',
    artwork: (
      <>
        <polygon points="32,10 19,30 45,30" fill="#6366f1" />
        <ellipse cx="32" cy="30" rx="18" ry="4" fill="#4f46e5" />
        <polygon points="32,16 33.5,20 37.5,20 34.2,22.5 35.5,26.5 32,24 28.5,26.5 29.8,22.5 26.5,20 30.5,20" fill="#fde047" />
        <circle cx="32" cy="40" r="10" fill="#fed7aa" />
        <path d="M23 43c2 7 16 7 18 0-3 2-15 2-18 0Z" fill="#f8fafc" />
        <circle cx="28.5" cy="38" r="1.8" fill="#1e1b4b" />
        <circle cx="35.5" cy="38" r="1.8" fill="#1e1b4b" />
      </>
    ),
  },
] as const;

const AVATAR_MAP: Record<string, AvatarOption> = Object.fromEntries(
  AVATARS.map((avatar) => [avatar.id, avatar])
);

export interface AvatarProps {
  avatarId: string;
  size?: number;
  className?: string;
}

/**
 * Renders one of the 8 crisp inline SVG family avatars with an accessible label.
 */
export function Avatar({ avatarId, size = 48, className = '' }: AvatarProps) {
  const avatar = AVATAR_MAP[avatarId] ?? AVATAR_MAP.reader;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={`${avatar.label} avatar`}
      className={`shrink-0 rounded-full ${className}`.trim()}
    >
      <circle cx="32" cy="32" r="30" fill={avatar.bgColor} />
      {avatar.artwork}
    </svg>
  );
}
