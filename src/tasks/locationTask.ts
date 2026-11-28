/**
 * Tarea de TaskManager para el GPS en segundo plano.
 * Se importa desde index.js (scope global) para que exista en modo headless.
 */
import type { LocationObject } from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import {
  LOCATION_TASK_NAME,
  MAX_ACCURACY_METERS,
  MIN_POINT_DISTANCE_METERS,
} from '@/constants';
import { addRoutePoint, addWalkDistance, getActiveWalk, getLastRoutePoint } from '@/db/database';
import { tickPhotoPrompt } from '@/services/photoScheduler';
import { haversineMeters } from '@/utils/geo';

interface LocationTaskData {
  locations: LocationObject[];
}

/**
 * Filtro anti-ruido: descarta precisión > 20 m y puntos a < 3 m del último
 * punto válido (evita zigzags en el mapa cuando el usuario se detiene).
 */
export async function processLocations(walkId: string, locations: LocationObject[]): Promise<number> {
  const sorted = [...locations].sort((a, b) => a.timestamp - b.timestamp);
  const last = await getLastRoutePoint(walkId);
  let lastLat = last?.latitude;
  let lastLon = last?.longitude;
  let lastTs = last?.timestamp ?? 0;
  let addedDistance = 0;
  let accepted = 0;

  for (const loc of sorted) {
    const { latitude, longitude, accuracy } = loc.coords;
    if (accuracy == null || accuracy > MAX_ACCURACY_METERS) continue;
    if (loc.timestamp <= lastTs) continue;

    if (lastLat !== undefined && lastLon !== undefined) {
      const d = haversineMeters(lastLat, lastLon, latitude, longitude);
      if (d < MIN_POINT_DISTANCE_METERS) continue;
      addedDistance += d;
    }

    await addRoutePoint({
      walk_id: walkId,
      latitude,
      longitude,
      accuracy,
      timestamp: Math.round(loc.timestamp),
    });
    lastLat = latitude;
    lastLon = longitude;
    lastTs = loc.timestamp;
    accepted++;
  }

  await addWalkDistance(walkId, addedDistance);
  return accepted;
}

TaskManager.defineTask<LocationTaskData>(LOCATION_TASK_NAME, async ({ data, error }) => {
  if (error) {
    console.warn('[locationTask]', error.message);
    return;
  }
  try {
    const walk = await getActiveWalk();
    if (!walk) return;
    if (data?.locations?.length) {
      await processLocations(walk.id, data.locations);
    }
    // Reloj del disparador de fotos (regla de expiración de 90 s).
    await tickPhotoPrompt(walk.id);
  } catch (e) {
    console.warn('[locationTask] error procesando ubicaciones', e);
  }
});
