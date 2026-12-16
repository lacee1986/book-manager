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
  ocean: {
    id: 'ocean',
    name: 'Deep Ocean',
    tagline: 'Seafoam mist, coral reef & coastal driftwood shelves',
    previewColors: {
      bg: '#e6f4f7',
      surface: '#f7fcfd',
      shelf: '#7a5c43',
      accent: '#e05a47',
      text: '#0f293a',
    },
  },
  castle: {
    id: 'castle',
    name: "Dragon's Keep",
    tagline: 'Torchlit obsidian, storybook gold & carved mahogany shelves',
    previewColors: {
      bg: '#18131a',
      surface: '#241d27',
      shelf: '#5e3023',
      accent: '#e89f2c',
      text: '#f7efe2',
    },
  },
  sunset: {
    id: 'sunset',
    name: 'Sunset Reading',
    tagline: 'Warm apricot linen, terracotta ink & honey cedar shelves',
    previewColors: {
      bg: '#fbf0e6',
      surface: '#fffaf5',
      shelf: '#b86b35',
      accent: '#d95d2b',
      text: '#2b1c15',
    },
  },
  arcade: {
    id: 'arcade',
    name: 'Pixel Arcade',
    tagline: 'CRT charcoal grid, electric lime & steel cabinet shelves',
    previewColors: {
      bg: '#11161d',
      surface: '#1a222d',
      shelf: '#2c3b4f',
      accent: '#22d37a',
      text: '#eff7f6',
    },
  },
};

export const THEME_LIST: ThemeMeta[] = [
  THEMES.space,
  THEMES.forest,
  THEMES.comic,
  THEMES.cozy,
  THEMES.ocean,
  THEMES.castle,
  THEMES.sunset,
  THEMES.arcade,
];
