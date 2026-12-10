/**
 * Cliente único de Supabase para Chestar.
 *
 * - Sesión persistida en AsyncStorage (sobrevive a reinicios de la app).
 * - `autoRefreshToken: true` + start/stop según AppState (recomendación oficial para React Native).
 * - `detectSessionInUrl: false` porque no hay redirecciones OAuth en la URL (app nativa).
 */
import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, type AppStateStatus } from 'react-native';

const RAW_SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim();
const SUPABASE_URL = (() => {
  if (!RAW_SUPABASE_URL) return '';
  try {
    return new URL(RAW_SUPABASE_URL).origin;
  } catch {
    return RAW_SUPABASE_URL.replace(/\/+$/, '');
  }
})();
const SUPABASE_ANON_KEY = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim();

/** `false` si faltan las variables EXPO_PUBLIC_SUPABASE_* en `.env`. */
export const SUPABASE_CONFIGURED = SUPABASE_URL.startsWith('http') && SUPABASE_ANON_KEY.length > 20;

export const SUPABASE_PUBLIC_URL = SUPABASE_URL;
export const SUPABASE_PUBLIC_ANON_KEY = SUPABASE_ANON_KEY;

if (!SUPABASE_CONFIGURED) {
  console.warn(
    '[supabase] Faltan EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY en .env — las llamadas remotas fallarán.',
  );
}

export const supabase = createClient(
  SUPABASE_CONFIGURED ? SUPABASE_URL : 'https://placeholder.supabase.co',
  SUPABASE_CONFIGURED ? SUPABASE_ANON_KEY : 'public-anon-key-placeholder',
  {
    auth: {
      storage: AsyncStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    realtime: {
      params: { eventsPerSecond: 10 },
    },
  },
);

// Refresca el token sólo mientras la app está en primer plano.
let currentAppState: AppStateStatus = AppState.currentState;
AppState.addEventListener('change', (state) => {
  if (state === currentAppState) return;
  currentAppState = state;
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});
