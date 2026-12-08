export const THEME_IDS = [
  'warm-ledger',
  'forest-sage',
  'nordic-fjord',
  'midnight-slate',
  'obsidian-emerald',
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME: ThemeId = 'warm-ledger';
export const THEME_STORAGE_KEY = 'hisaab-theme';
export const THEME_COOKIE_KEY = 'hisaab-theme';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  description: string;
  mode: 'light' | 'dark';
  themeColor: string;
  swatches: {
    surface: string;
    card: string;
    primary: string;
    secondary: string;
    text: string;
  };
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'warm-ledger',
    name: 'Warm Ledger',
    description: 'Alabaster paper with burnt terracotta ink',
    mode: 'light',
    themeColor: '#903F00',
    swatches: {
      surface: '#FBF9F5',
      card: '#FFFFFF',
      primary: '#903F00',
      secondary: '#456818',
      text: '#1B1C1A',
    },
  },
  {
    id: 'forest-sage',
    name: 'Botanical Sage',
    description: 'Crisp ivory sheets with deep forest green',
    mode: 'light',
    themeColor: '#1B6B46',
    swatches: {
      surface: '#F6F9F5',
      card: '#FFFFFF',
      primary: '#1B6B46',
      secondary: '#0E6573',
      text: '#151E19',
    },
  },
  {
    id: 'nordic-fjord',
    name: 'Nordic Fjord',
    description: 'Cool mineral white with cobalt ink',
    mode: 'light',
    themeColor: '#1B56A8',
    swatches: {
      surface: '#F5F7FA',
      card: '#FFFFFF',
      primary: '#1B56A8',
      secondary: '#1E6B47',
      text: '#141A24',
    },
  },
  {
    id: 'midnight-slate',
    name: 'Midnight Ledger',
    description: 'Charcoal dark surfaces with warm amber',
    mode: 'dark',
    themeColor: '#191D23',
    swatches: {
      surface: '#111317',
      card: '#191D23',
      primary: '#F28C38',
      secondary: '#6CD47A',
      text: '#ECEEF2',
    },
  },
  {
    id: 'obsidian-emerald',
    name: 'Nocturne Mint',
    description: 'Deep obsidian night with emerald mint',
    mode: 'dark',
    themeColor: '#141F1B',
    swatches: {
      surface: '#0D1412',
      card: '#141F1B',
      primary: '#3AD49A',
      secondary: '#EAB348',
      text: '#EAF3EF',
    },
  },
];

export function isValidThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}

export function getThemeDefinition(id?: string | null): ThemeDefinition {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
