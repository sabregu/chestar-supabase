/**
 * Paseo de prueba pre-cargado:
 * "Jerónimo Salguero 319 (Almagro) ↔ Av. Córdoba y Salguero (Ida y vuelta + Plaza Almagro)"
 *
 * Utiliza exactamente el mismo flujo 3D (`Map3DView.tsx` + `RecapStage.tsx` + `LocalVideoEncoder`)
 * que los paseos reales: sin videos 2D pre-dibujados ni mapas 2D alternativos.
 */
import * as FileSystem from 'expo-file-system/legacy';
import { Image } from 'react-native';

import demoRouteData from '@/constants/demoRouteData.json';
import { addRoutePoint, addWalkPhoto, getDb, getWalk, setWalkVideoUri } from '@/db/database';
import type { LngLat } from '@/utils/geo';

export const DEMO_WALK_ID = 'demo-salguero-319-cordoba';
export const DEMO_WALK_TITLE = 'Salguero 319 ↔ Av. Córdoba (Almagro)';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const DEMO_PHOTO_1 = require('../../assets/demo/photo1.jpg');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const DEMO_PHOTO_2 = require('../../assets/demo/photo2.jpg');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const DEMO_PHOTO_3 = require('../../assets/demo/photo3.jpg');

async function copyDemoPhotoToDocument(
  assetRelativePath: string,
  moduleId: number,
  destUri: string,
): Promise<string> {
  const info = await FileSystem.getInfoAsync(destUri);
  if (info.exists) return destUri;

  try {
    await FileSystem.copyAsync({
      from: `${FileSystem.bundleDirectory ?? 'asset:///'}${assetRelativePath}`,
      to: destUri,
    });
    const check = await FileSystem.getInfoAsync(destUri);
    if (check.exists) return destUri;
  } catch {
    // Fallback a Metro / resolveAssetSource
  }

  const resolved = Image.resolveAssetSource(moduleId);
  if (resolved?.uri) {
    if (resolved.uri.startsWith('http://') || resolved.uri.startsWith('https://')) {
      await FileSystem.downloadAsync(resolved.uri, destUri);
    } else {
      await FileSystem.copyAsync({ from: resolved.uri, to: destUri });
    }
  }
  return destUri;
}

export async function seedDemoWalkIfNeeded(): Promise<void> {
  try {
    // Si existía el viejo video esquemático 2D (`videos/demo-salguero-319-cordoba.mp4`),
    // lo eliminamos para que el paseo de prueba use siempre Map3DView + LocalVideoEncoder.
    const legacy2dVideo = `${FileSystem.documentDirectory}videos/${DEMO_WALK_ID}.mp4`;
    const existing = await getWalk(DEMO_WALK_ID);
    if (existing) {
      if (existing.video_uri === legacy2dVideo) {
        await FileSystem.deleteAsync(legacy2dVideo, { idempotent: true }).catch(() => undefined);
        await setWalkVideoUri(DEMO_WALK_ID, null);
      }
      return;
    }

    await FileSystem.deleteAsync(legacy2dVideo, { idempotent: true }).catch(() => undefined);

    const photosDir = `${FileSystem.documentDirectory}photos/${DEMO_WALK_ID}/`;
    await FileSystem.makeDirectoryAsync(photosDir, { intermediates: true }).catch(() => undefined);

    const [photo1Uri, photo2Uri, photo3Uri] = await Promise.all([
      copyDemoPhotoToDocument('demo/photo1.jpg', DEMO_PHOTO_1, `${photosDir}photo-corrientes.jpg`),
      copyDemoPhotoToDocument('demo/photo2.jpg', DEMO_PHOTO_2, `${photosDir}photo-cordoba.jpg`),
      copyDemoPhotoToDocument('demo/photo3.jpg', DEMO_PHOTO_3, `${photosDir}photo-plaza-almagro.jpg`),
    ]);

    const rawWaypoints = demoRouteData.rawWaypoints as LngLat[];
    const matchedCoords = demoRouteData.matchedCoords as LngLat[];
    const distanceMeters = demoRouteData.distanceMeters;
    const durationSeconds = 24 * 60 + 15; // 24m 15s
    const endedAt = Date.now() - 15 * 60_000;
    const startedAt = endedAt - durationSeconds * 1000;

    const db = await getDb();
    await db.runAsync(
      `INSERT INTO walks (id, started_at, ended_at, distance_meters, duration_seconds, video_uri, matched_route_geojson, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      DEMO_WALK_ID,
      startedAt,
      endedAt,
      distanceMeters,
      durationSeconds,
      null,
      JSON.stringify(matchedCoords),
      'completed',
    );

    const stepMs = Math.floor((durationSeconds * 1000) / Math.max(1, rawWaypoints.length - 1));
    for (let i = 0; i < rawWaypoints.length; i++) {
      const [lng, lat] = rawWaypoints[i];
      await addRoutePoint({
        walk_id: DEMO_WALK_ID,
        latitude: lat,
        longitude: lng,
        accuracy: 4.5,
        timestamp: startedAt + i * stepMs,
      });
    }

    const demoPhotos = [
      {
        id: `${DEMO_WALK_ID}-p1`,
        uri: photo1Uri,
        lng: -58.41902,
        lat: -34.60332, // Salguero y Av. Corrientes
        ts: startedAt + Math.floor(durationSeconds * 0.22) * 1000,
      },
      {
        id: `${DEMO_WALK_ID}-p2`,
        uri: photo2Uri,
        lng: -58.41736,
        lat: -34.59758, // Av. Córdoba y Salguero
        ts: startedAt + Math.floor(durationSeconds * 0.5) * 1000,
      },
      {
        id: `${DEMO_WALK_ID}-p3`,
        uri: photo3Uri,
        lng: -58.42038,
        lat: -34.60575, // Plaza Almagro
        ts: startedAt + Math.floor(durationSeconds * 0.82) * 1000,
      },
    ];

    for (const p of demoPhotos) {
      await addWalkPhoto({
        id: p.id,
        walk_id: DEMO_WALK_ID,
        photo_uri: p.uri,
        latitude: p.lat,
        longitude: p.lng,
        timestamp: p.ts,
      });
    }
  } catch (e) {
    console.warn('[seedDemoWalkIfNeeded]', e);
  }
}
