import * as Location from 'expo-location';
import { Linking } from 'react-native';

import { LOCATION_INTERVAL_MS, LOCATION_TASK_NAME } from '@/constants';
import {
  completeWalk,
  createWalk,
  getActiveWalk,
  getPawPalsSettings,
  type Walk,
} from '@/db/database';
import { requestNotificationPermission } from '@/services/notifications';
import { cancelPhotoPrompts, scheduleNextPhotoPrompt } from '@/services/photoScheduler';

export type PermissionResult = { ok: true } | { ok: false; reason: string; openSettings?: boolean };

/** Ubicación (primer plano + "Permitir todo el tiempo") y notificaciones. */
export async function requestWalkPermissions(): Promise<PermissionResult> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') {
    return { ok: false, reason: 'Necesitamos acceso a tu ubicación para registrar el paseo.', openSettings: !fg.canAskAgain };
  }
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') {
    return {
      ok: false,
      reason:
        'Para seguir el recorrido con la pantalla apagada, elegí "Permitir todo el tiempo" en el permiso de ubicación.',
      openSettings: true,
    };
  }
  const servicesOn = await Location.hasServicesEnabledAsync();
  if (!servicesOn) {
    return { ok: false, reason: 'Activá el GPS del teléfono para iniciar el paseo.' };
  }
  const notif = await requestNotificationPermission();
  if (!notif) {
    return {
      ok: false,
      reason: 'Activá las notificaciones: así te avisamos cuándo sacar cada foto.',
      openSettings: true,
    };
  }
  return { ok: true };
}

export function openAppSettings() {
  Linking.openSettings().catch(() => undefined);
}

async function startLocationUpdates(): Promise<void> {
  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME).catch(() => false);
  if (running) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: LOCATION_INTERVAL_MS,
    distanceInterval: 0, // el filtro de 3 m se aplica en la tarea
    deferredUpdatesInterval: LOCATION_INTERVAL_MS,
    mayShowUserSettingsDialog: true,
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.Fitness,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: '🐾 Paseo en curso',
      notificationBody: 'Registrando el recorrido con tu perro…',
      notificationColor: '#FF7A1A',
      killServiceOnDestroy: false,
    },
  });
}

async function stopLocationUpdates(): Promise<void> {
  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME).catch(() => false);
  if (running) await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
}

/** Crea el paseo, arranca el foreground service GPS y programa el primer aviso. */
export async function startWalk(): Promise<Walk> {
  const existing = await getActiveWalk();
  if (existing) {
    await ensureTrackingForActiveWalk();
    return existing;
  }
  const walk = await createWalk();
  try {
    await startLocationUpdates();
    const settings = await getPawPalsSettings();
    if (settings.autoPhotosEnabled) {
      await scheduleNextPhotoPrompt(walk.id);
    }
  } catch (e) {
    await completeWalk(walk.id).catch(() => undefined);
    throw e;
  }
  return walk;
}

export const startTracking = startWalk;

/** Si la app se reinició con un paseo activo, re-asegura el servicio GPS. */
export async function ensureTrackingForActiveWalk(): Promise<void> {
  const walk = await getActiveWalk();
  if (!walk) return;
  await startLocationUpdates();
}

export async function finishWalk(walkId: string): Promise<void> {
  await stopLocationUpdates().catch((e) => console.warn('stopLocationUpdates', e));
  // Primero se marca como completado (la tarea headless deja de "tickear")
  // y recién después se cancelan los avisos pendientes.
  await completeWalk(walkId);
  await cancelPhotoPrompts();
}
