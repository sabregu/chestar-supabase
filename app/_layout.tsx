import { router, Stack } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { COLORS } from '@/constants';
import { getActiveWalk, getDb } from '@/db/database';
import '@/services/mapbox';
import { ensureNotificationChannel, isPhotoPromptData } from '@/services/notifications';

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
      if (!mounted || !active || active.id !== data.walkId) return; // aviso de un paseo ya terminado
      router.push({ pathname: '/camera', params: { walkId: data.walkId, promptId: request.identifier } });
    };

    // App abierta en frío desde la notificación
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

export default function RootLayout() {
  useNotificationObserver();

  useEffect(() => {
    getDb().catch((e) => console.error('DB init', e));
    ensureNotificationChannel().catch(() => undefined);
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: COLORS.background },
          headerTintColor: COLORS.text,
          headerTitleStyle: { fontWeight: '800' },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: COLORS.background },
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Paseo Recap 🐾' }} />
        <Stack.Screen name="active-walk" options={{ title: 'Paseo en curso' }} />
        <Stack.Screen
          name="camera"
          options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade' }}
        />
        <Stack.Screen
          name="recap/[walkId]"
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen name="walk/[id]" options={{ title: 'Tu paseo' }} />
      </Stack>
    </SafeAreaProvider>
  );
}
