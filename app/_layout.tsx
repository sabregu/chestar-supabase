import { router, Stack } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { getActiveWalk, getDb, notifyCommunityChanged } from '@/db/database';
import { seedDemoWalkIfNeeded } from '@/services/demoWalk';
import '@/services/mapbox';
import { ensureNotificationChannel, isPhotoPromptData } from '@/services/notifications';
import { seedTestCommunityIfEmpty } from '@/services/socialSeed';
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
  const { colors, paperTheme } = useAppTheme();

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
    </PaperProvider>
  );
}

export default function RootLayout() {
  useNotificationObserver();

  useEffect(() => {
    (async () => {
      await getDb();
      await seedTestCommunityIfEmpty();
      await seedDemoWalkIfNeeded();
      notifyCommunityChanged();
    })().catch((e) => console.error('DB / demo init', e));
    ensureNotificationChannel().catch(() => undefined);
  }, []);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ThemedRootNavigator />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
