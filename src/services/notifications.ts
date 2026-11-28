import * as Notifications from 'expo-notifications';

import { PHOTO_CHANNEL_ID } from '@/constants';

// Mostrar el aviso de foto también cuando la app está en primer plano.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let channelReady: Promise<void> | null = null;

/** Crea (una sola vez) el canal Android de alta prioridad para los avisos de foto. */
export function ensureNotificationChannel(): Promise<void> {
  if (!channelReady) {
    channelReady = Notifications.setNotificationChannelAsync(PHOTO_CHANNEL_ID, {
      name: 'Momentos para fotografiar',
      description: 'Avisos aleatorios (cada 3-5 min) para sacar una foto durante el paseo',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 300, 150, 300],
      lightColor: '#FF7A1A',
      sound: 'default',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    })
      .then(() => undefined)
      .catch((error) => {
        channelReady = null;
        throw error;
      });
  }
  return channelReady;
}

export async function requestNotificationPermission(): Promise<boolean> {
  await ensureNotificationChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.granted;
}

export interface PhotoPromptData {
  type: 'photo-prompt';
  walkId: string;
  promptId: string;
  [key: string]: unknown;
}

export function isPhotoPromptData(data: unknown): data is PhotoPromptData {
  return (
    !!data &&
    typeof data === 'object' &&
    (data as PhotoPromptData).type === 'photo-prompt' &&
    typeof (data as PhotoPromptData).walkId === 'string'
  );
}
