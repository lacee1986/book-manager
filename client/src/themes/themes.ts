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
    tagline: 'Starlit galaxy, glowing HUD accents & metallic deck shelves',
    previewColors: {
      bg: '#0b1026',
      surface: '#161e3d',
      shelf: '#2a3763',
      accent: '#38bdf8',
      text: '#f1f5f9',
    },
  },
  forest: {
    id: 'forest',
    name: 'Adventure Forest',
    tagline: 'Sunlit canopy, mossy greens & warm hand-carved timber planks',
    previewColors: {
      bg: '#f2f7ef',
      surface: '#ffffff',
      shelf: '#8b5e34',
      accent: '#2f855a',
      text: '#1c3124',
    },
  },
  comic: {
    id: 'comic',
    name: 'Comic Pop',
    tagline: 'Crisp ink borders, bold primary colors & graphic display ledges',
    previewColors: {
      bg: '#fff9db',
      surface: '#ffffff',
      shelf: '#facc15',
      accent: '#ef4444',
      text: '#111827',
    },
  },
  cozy: {
    id: 'cozy',
    name: 'Cozy Library',
    tagline: 'Warm parchment, brass lamplight & classic oak bookcases',
    previewColors: {
      bg: '#f8f2e7',
      surface: '#fffdf8',
      shelf: '#6b4226',
      accent: '#b45309',
      text: '#2c1e16',
    },
  },
};

export const THEME_LIST: ThemeMeta[] = [
  THEMES.space,
  THEMES.forest,
  THEMES.comic,
  THEMES.cozy,
];
