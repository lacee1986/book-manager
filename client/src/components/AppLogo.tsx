import { useId } from 'react';

export interface AppLogoProps {
  size?: number;
  className?: string;
}

/**
 * Custom geometric bookshelf emblem for Family Bookshelf header, sidebar, and onboarding.
 */
export function AppLogo({ size = 32, className }: AppLogoProps) {
  const gradId = useId();

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={gradId} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1f6e43" />
          <stop offset="100%" stopColor="#0f4438" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${gradId})`} />
      <rect x="12" y="16" width="10" height="30" rx="2.5" fill="#f5b731" />
      <rect x="14.5" y="21" width="5" height="3" rx="1" fill="#ffffff" opacity="0.7" />
      <rect x="24" y="13" width="11" height="33" rx="2.5" fill="#f9fafb" />
      <rect x="27" y="19" width="5" height="12" rx="1" fill="#1f6e43" opacity="0.22" />
      <path
        d="M38.5 17.5 L47.5 15 L52 44.5 L43 47 Z"
        fill="#e05a47"
      />
      <rect x="10" y="46" width="44" height="6" rx="2.5" fill="#c79a6b" />
      <path
        d="M17 11 L18.2 13.4 L20.8 13.8 L18.9 15.6 L19.4 18.2 L17 16.9 L14.6 18.2 L15.1 15.6 L13.2 13.8 L15.8 13.4 Z"
        fill="#fde047"
      />
    </svg>
  );
}
