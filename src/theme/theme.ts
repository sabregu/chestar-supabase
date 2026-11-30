/**
 * Especificación oficial del sistema de diseño Nocturne Canine (Material You / M3).
 * - Modo por defecto: "dark" (theme_mode: "dark" | "light" | "system")
 * - Superficies Dark Mode:
 *     Base / fondo: #121316
 *     Tarjetas / contenedores: #1B1B1F
 *     Contenedor elevado: #25262B
 *     Bordes sutiles: #2E3036
 * - Acento por defecto: "orange" (#FF763B), soportando "orange" | "crimson" | "purple"
 */

export type ThemeMode = 'dark' | 'light' | 'system';
export type ResolvedThemeMode = 'dark' | 'light';
export type AccentColorId = 'orange' | 'crimson' | 'purple';
export type ThemePaletteId = AccentColorId | 'energia' | 'pasion' | 'vibrante';

export interface PalettePreset {
  id: AccentColorId;
  legacyId: 'energia' | 'pasion' | 'vibrante';
  name: string;
  subtitle: string;
  primary: string;
  accentLight: string;
  containerDark: string;
  containerLight: string;
  swatchColors: [string, string, string];
}

export const NOCTURNE_DARK_SURFACES = {
  background: '#121316',
  surface: '#1B1B1F',
  surfaceLow: '#16171B',
  surfaceHigh: '#25262B',
  surfaceHighest: '#2E3036',
  border: '#2E3036',
  text: '#F3F4F6',
  textMuted: '#9EA2AE',
  headerBg: 'rgba(18,19,22,0.96)',
  tabBarBg: 'rgba(27,27,31,0.98)',
} as const;

export const NOCTURNE_LIGHT_SURFACES = {
  background: '#F7F7FA',
  surface: '#FFFFFF',
  surfaceLow: '#F1F2F6',
  surfaceHigh: '#E8E9F0',
  surfaceHighest: '#DCDee8',
  border: '#DFE1EC',
  text: '#121316',
  textMuted: '#5E6270',
  headerBg: 'rgba(247,247,250,0.96)',
  tabBarBg: 'rgba(255,255,255,0.98)',
} as const;

export const ACCENT_PRESETS: Record<AccentColorId, PalettePreset> = {
  orange: {
    id: 'orange',
    legacyId: 'energia',
    name: 'Energía',
    subtitle: 'Naranja Nocturne (#FF763B)',
    primary: '#FF763B',
    accentLight: '#FF9263',
    containerDark: '#4F2817',
    containerLight: '#FFE4D6',
    swatchColors: ['#FF763B', '#FF9263', '#FFB703'],
  },
  crimson: {
    id: 'crimson',
    legacyId: 'pasion',
    name: 'Pasión',
    subtitle: 'Carmesí (#EF233C)',
    primary: '#EF233C',
    accentLight: '#FF5C72',
    containerDark: '#52131D',
    containerLight: '#FFD9DF',
    swatchColors: ['#D90429', '#EF233C', '#FF8FA3'],
  },
  purple: {
    id: 'purple',
    legacyId: 'vibrante',
    name: 'Vibrante',
    subtitle: 'Púrpura (#9D4EDD)',
    primary: '#9D4EDD',
    accentLight: '#B870F5',
    containerDark: '#3B1C57',
    containerLight: '#F2E2FF',
    swatchColors: ['#7B2CBF', '#9D4EDD', '#E0AAFF'],
  },
};

export const PALETTE_PRESETS: Record<ThemePaletteId, PalettePreset> = {
  orange: ACCENT_PRESETS.orange,
  crimson: ACCENT_PRESETS.crimson,
  purple: ACCENT_PRESETS.purple,
  energia: ACCENT_PRESETS.orange,
  pasion: ACCENT_PRESETS.crimson,
  vibrante: ACCENT_PRESETS.purple,
};

export function normalizeAccentColor(input?: string | null): AccentColorId {
  if (input === 'crimson' || input === 'pasion') return 'crimson';
  if (input === 'purple' || input === 'vibrante') return 'purple';
  return 'orange';
}

export function normalizeThemeMode(input?: string | null): ThemeMode {
  if (input === 'light' || input === 'system') return input;
  return 'dark';
}
