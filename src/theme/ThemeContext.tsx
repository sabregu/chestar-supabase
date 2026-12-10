import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

import { getUserSetting, setUserSetting } from '@/db/database';
import {
  ACCENT_PRESETS,
  NOCTURNE_DARK_SURFACES,
  NOCTURNE_LIGHT_SURFACES,
  normalizeAccentColor,
  normalizeThemeMode,
  PALETTE_PRESETS,
  type AccentColorId,
  type PalettePreset,
  type ResolvedThemeMode,
  type ThemeMode,
  type ThemePaletteId,
} from '@/theme/theme';

export {
  ACCENT_PRESETS,
  NOCTURNE_DARK_SURFACES,
  NOCTURNE_LIGHT_SURFACES,
  PALETTE_PRESETS,
  type AccentColorId,
  type PalettePreset,
  type ResolvedThemeMode,
  type ThemeMode,
  type ThemePaletteId,
};

export interface AppThemeColors {
  mode: ResolvedThemeMode;
  themeMode: ThemeMode;
  accentColor: AccentColorId;
  paletteId: ThemePaletteId;
  background: string;
  surface: string;
  surfaceLow: string;
  surfaceHigh: string;
  surfaceHighest: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  accentLight: string;
  primaryContainer: string;
  primarySoft: string;
  onPrimary: string;
  success: string;
  warning: string;
  danger: string;
  headerBg: string;
  tabBarBg: string;
}

interface ThemeContextValue {
  mode: ResolvedThemeMode;
  themeMode: ThemeMode;
  accentColor: AccentColorId;
  paletteId: AccentColorId;
  palette: PalettePreset;
  colors: AppThemeColors;
  paperTheme: MD3Theme;
  setMode: (mode: ThemeMode) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setAccentColor: (accent: AccentColorId) => void;
  setPaletteId: (paletteId: ThemePaletteId) => void;
  applyRemoteTheme: (themeMode?: string | null, accentColor?: string | null) => void;
}

const THEME_STORAGE_KEY = 'pawpals_theme_v2';

interface StoredTheme {
  theme_mode: ThemeMode;
  accent_color: AccentColorId;
  mode?: ThemeMode;
  paletteId?: ThemePaletteId;
}

const DEFAULT_STORED_THEME: StoredTheme = {
  theme_mode: 'dark',
  accent_color: 'orange',
};

export function buildAppColors(
  resolvedMode: ResolvedThemeMode,
  themeMode: ThemeMode,
  accentColor: AccentColorId,
): AppThemeColors {
  const preset = ACCENT_PRESETS[accentColor] ?? ACCENT_PRESETS.orange;
  if (resolvedMode === 'dark') {
    return {
      mode: 'dark',
      themeMode,
      accentColor,
      paletteId: accentColor,
      background: NOCTURNE_DARK_SURFACES.background,
      surface: NOCTURNE_DARK_SURFACES.surface,
      surfaceLow: NOCTURNE_DARK_SURFACES.surfaceLow,
      surfaceHigh: NOCTURNE_DARK_SURFACES.surfaceHigh,
      surfaceHighest: NOCTURNE_DARK_SURFACES.surfaceHighest,
      border: NOCTURNE_DARK_SURFACES.border,
      text: NOCTURNE_DARK_SURFACES.text,
      textMuted: NOCTURNE_DARK_SURFACES.textMuted,
      primary: preset.primary,
      accentLight: preset.accentLight,
      primaryContainer: preset.containerDark,
      primarySoft: preset.containerDark,
      onPrimary: '#FFFFFF',
      success: '#10B981',
      warning: '#F59E0B',
      danger: '#EF4444',
      headerBg: NOCTURNE_DARK_SURFACES.headerBg,
      tabBarBg: NOCTURNE_DARK_SURFACES.tabBarBg,
    };
  }
  return {
    mode: 'light',
    themeMode,
    accentColor,
    paletteId: accentColor,
    background: NOCTURNE_LIGHT_SURFACES.background,
    surface: NOCTURNE_LIGHT_SURFACES.surface,
    surfaceLow: NOCTURNE_LIGHT_SURFACES.surfaceLow,
    surfaceHigh: NOCTURNE_LIGHT_SURFACES.surfaceHigh,
    surfaceHighest: NOCTURNE_LIGHT_SURFACES.surfaceHighest,
    border: NOCTURNE_LIGHT_SURFACES.border,
    text: NOCTURNE_LIGHT_SURFACES.text,
    textMuted: NOCTURNE_LIGHT_SURFACES.textMuted,
    primary: preset.primary,
    accentLight: preset.accentLight,
    primaryContainer: preset.containerLight,
    primarySoft: preset.containerLight,
    onPrimary: '#FFFFFF',
    success: '#059669',
    warning: '#D97706',
    danger: '#DC2626',
    headerBg: NOCTURNE_LIGHT_SURFACES.headerBg,
    tabBarBg: NOCTURNE_LIGHT_SURFACES.tabBarBg,
  };
}

function buildPaperTheme(colors: AppThemeColors): MD3Theme {
  const base = colors.mode === 'dark' ? MD3DarkTheme : MD3LightTheme;
  return {
    ...base,
    roundness: 6,
    colors: {
      ...base.colors,
      primary: colors.primary,
      onPrimary: '#FFFFFF',
      primaryContainer: colors.primaryContainer,
      onPrimaryContainer: colors.text,
      secondary: colors.accentLight,
      onSecondary: '#FFFFFF',
      secondaryContainer: colors.primaryContainer,
      onSecondaryContainer: colors.text,
      tertiary: colors.accentLight,
      background: colors.background,
      onBackground: colors.text,
      surface: colors.surface,
      onSurface: colors.text,
      surfaceVariant: colors.surfaceHigh,
      onSurfaceVariant: colors.textMuted,
      outline: colors.border,
    },
  };
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [stored, setStored] = useState<StoredTheme>(DEFAULT_STORED_THEME);

  useEffect(() => {
    getUserSetting<StoredTheme>(THEME_STORAGE_KEY, DEFAULT_STORED_THEME)
      .then((loaded) => {
        const theme_mode = normalizeThemeMode(loaded.theme_mode ?? loaded.mode);
        const accent_color = normalizeAccentColor(loaded.accent_color ?? loaded.paletteId);
        setStored({ theme_mode, accent_color });
      })
      .catch(() => undefined);
  }, []);

  const setThemeMode = useCallback((nextMode: ThemeMode) => {
    const normalized = normalizeThemeMode(nextMode);
    setStored((prev) => {
      const next: StoredTheme = { ...prev, theme_mode: normalized };
      setUserSetting(THEME_STORAGE_KEY, next).catch(() => undefined);
      return next;
    });
  }, []);

  const setAccentColor = useCallback((nextAccent: AccentColorId) => {
    const normalized = normalizeAccentColor(nextAccent);
    setStored((prev) => {
      const next: StoredTheme = { ...prev, accent_color: normalized };
      setUserSetting(THEME_STORAGE_KEY, next).catch(() => undefined);
      return next;
    });
  }, []);

  const applyRemoteTheme = useCallback(
    (remoteMode?: string | null, remoteAccent?: string | null) => {
      setStored((prev) => {
        const theme_mode = remoteMode ? normalizeThemeMode(remoteMode) : prev.theme_mode;
        const accent_color = remoteAccent
          ? normalizeAccentColor(remoteAccent)
          : prev.accent_color;
        if (theme_mode === prev.theme_mode && accent_color === prev.accent_color) {
          return prev;
        }
        const next: StoredTheme = { theme_mode, accent_color };
        setUserSetting(THEME_STORAGE_KEY, next).catch(() => undefined);
        return next;
      });
    },
    [],
  );

  const setPaletteId = useCallback(
    (id: ThemePaletteId) => {
      setAccentColor(normalizeAccentColor(id));
    },
    [setAccentColor],
  );

  const resolvedMode: ResolvedThemeMode = useMemo(() => {
    if (stored.theme_mode === 'system') {
      return systemScheme === 'light' ? 'light' : 'dark';
    }
    return stored.theme_mode === 'light' ? 'light' : 'dark';
  }, [stored.theme_mode, systemScheme]);

  const value = useMemo<ThemeContextValue>(() => {
    const colors = buildAppColors(resolvedMode, stored.theme_mode, stored.accent_color);
    const palette = ACCENT_PRESETS[stored.accent_color] ?? ACCENT_PRESETS.orange;
    return {
      mode: resolvedMode,
      themeMode: stored.theme_mode,
      accentColor: stored.accent_color,
      paletteId: stored.accent_color,
      palette,
      colors,
      paperTheme: buildPaperTheme(colors),
      setMode: setThemeMode,
      setThemeMode,
      setAccentColor,
      setPaletteId,
      applyRemoteTheme,
    };
  }, [
    resolvedMode,
    stored.theme_mode,
    stored.accent_color,
    setThemeMode,
    setAccentColor,
    setPaletteId,
    applyRemoteTheme,
  ]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useAppTheme debe usarse dentro de ThemeProvider');
  }
  return ctx;
}
