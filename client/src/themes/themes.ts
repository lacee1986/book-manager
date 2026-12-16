import type { ThemeId } from '@family-bookshelf/shared';

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  previewColors: {
    bg: string;
    surface: string;
    shelf: string;
    accent: string;
    text: string;
  };
}

export const THEMES: Record<ThemeId, ThemeMeta> = {
  space: {
    id: 'space',
    name: 'Space Explorer',
    tagline: 'Planetarium navy, mission gold & starship shelves',
    previewColors: {
      bg: '#0e1326',
      surface: '#161e38',
      shelf: '#2b375e',
      accent: '#f5b731',
      text: '#f2f5fa',
    },
  },
  forest: {
    id: 'forest',
    name: 'Adventure Forest',
    tagline: 'Sage paper, pine ink & carved oak timber',
    previewColors: {
      bg: '#ebf2e6',
      surface: '#fafcf7',
      shelf: '#8b5e34',
      accent: '#1f6e43',
      text: '#152a1e',
    },
  },
  comic: {
    id: 'comic',
    name: 'Comic Pop',
    tagline: 'Newsprint panels, ink borders & bold primary shelves',
    previewColors: {
      bg: '#fcf9ee',
      surface: '#ffffff',
      shelf: '#ffd166',
      accent: '#e63946',
      text: '#141414',
    },
  },
  cozy: {
    id: 'cozy',
    name: 'Cozy Library',
    tagline: 'Stone linen, bookcloth teal & classic walnut shelves',
    previewColors: {
      bg: '#edeae2',
      surface: '#faf9f5',
      shelf: '#5c3d28',
      accent: '#1f5e5b',
      text: '#1e242b',
    },
  },
};

export const THEME_LIST: ThemeMeta[] = [
  THEMES.space,
  THEMES.forest,
  THEMES.comic,
  THEMES.cozy,
];
