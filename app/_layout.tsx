import { router, Stack, useSegments } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { ActivityIndicator, Image, LogBox, StyleSheet, Text, View } from 'react-native';

// Expo Dev Client intenta activar keep-awake antes de que la Activity Android termine de resumir.
LogBox.ignoreLogs(['Unable to activate keep awake']);
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { CHESTAR_LOGO } from '@/components/PawPalsHeader';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { getActiveWalk, getDb } from '@/db/database';
import { seedDemoWalkIfNeeded } from '@/services/demoWalk';
import '@/services/mapbox';
import { ensureNotificationChannel, isPhotoPromptData } from '@/services/notifications';
import { ThemeProvider, useAppTheme } from '@/theme/ThemeContext';

const handledResponses = new Set<string>();

/** Deep link: tocar el aviso de foto abre directamente la cámara. */
function useNotificationObserver() {
  useEffect(() => {
    let mounted = true;

    const redirect = async (response: Notifications.NotificationResponse) => {
      const request = response.notification.request;
      if (handledResponses.has(request.identifier)) return;
      handledResponses.add(request.identifier);

      const data = request.content.data;
      if (!isPhotoPromptData(data)) return;
      const active = await getActiveWalk();
      if (!mounted || !active || active.id !== data.walkId) return;
      router.push({ pathname: '/camera', params: { walkId: data.walkId, promptId: request.identifier } });
    };

    const last = Notifications.getLastNotificationResponse();
    if (last) {
      redirect(last);
      Notifications.clearLastNotificationResponse();
    }

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      redirect(response);
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
}

function ThemedRootNavigator() {
  const { colors, paperTheme, applyRemoteTheme } = useAppTheme();
  const { session, loading, bundle } = useAuth();
  const segments = useSegments();

  // Sincronizar tema remoto guardado en `profiles` al iniciar sesión
  useEffect(() => {
    if (bundle?.profile) {
      applyRemoteTheme(bundle.profile.theme_mode, bundle.profile.accent_color);
    }
  }, [bundle?.profile?.theme_mode, bundle?.profile?.accent_color, applyRemoteTheme]);

  // Protección de rutas según estado de sesión Supabase (`onAuthStateChange`)
  useEffect(() => {
    if (loading) return;
    const inAuthGroup = segments[0] === '(auth)';
    if (!session && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (session && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [session, loading, segments]);

  return (
    <PaperProvider theme={paperTheme}>
      <StatusBar style={colors.mode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '800' },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="walk/live" options={{ headerShown: false }} />
        <Stack.Screen name="walk/active" options={{ title: 'Paseo en curso 🐾' }} />
        <Stack.Screen name="active-walk" options={{ title: 'Paseo en curso 🐾' }} />
        <Stack.Screen
          name="camera"
          options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }}
        />
        <Stack.Screen
          name="recap/[walkId]"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen name="walk/[id]" options={{ title: 'Recap del Paseo' }} />
      </Stack>

      {loading && (
        <View style={[styles.splashOverlay, { backgroundColor: colors.background }]}>
          <View style={[styles.splashLogoWrap, { borderColor: colors.primary + '66' }]}>
            <Image source={CHESTAR_LOGO} style={styles.splashLogo} resizeMode="cover" />
          </View>
          <Text style={[styles.splashTitle, { color: colors.text }]}>Chestar</Text>
          <ActivityIndicator color={colors.primary} style={{ marginTop: 18 }} />
        </View>
      )}
    </PaperProvider>
  );
}

export default function RootLayout() {
  useNotificationObserver();

  useEffect(() => {
    (async () => {
      await getDb();
      await seedDemoWalkIfNeeded();
    })().catch((e) => console.error('DB / demo init', e));
    ensureNotificationChannel().catch(() => undefined);
  }, []);

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <ThemeProvider>
          <ThemedRootNavigator />
        </ThemeProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splashOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99,
  },
  splashLogoWrap: {
    width: 82,
    height: 82,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#F6C344',
    borderWidth: 2,
    marginBottom: 14,
  },
  splashLogo: { width: '100%', height: '100%' },
  splashTitle: {
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
});
