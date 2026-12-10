/**
 * Servicio de ajuste de ruta a la red peatonal (Mapbox Map Matching API - `walking`).
 *
 * - Ajusta `route_points` a veredas, calles y senderos peatonales dentro de plazas/parques
 *   evitando que la polilínea atraviese edificios o manzanas.
 * - Divide rutas de > 100 puntos en bloques con solapamiento de 2 puntos.
 * - Persiste el resultado en SQLite (`walks.matched_route_geojson`) para no repetir llamadas.
 * - Si no hay internet o la API falla, aplica suavizado geométrico local (`smoothPolyline`).
 */
import {
  getWalkMatchedRoute,
  setWalkMatchedRoute,
  type RoutePoint,
  type WalkPhoto,
} from '@/db/database';
import {
  cumulativeDistances,
  distanceLngLat,
  haversineMeters,
  projectPointOnPolyline,
  smoothPolyline,
  type LngLat,
} from '@/utils/geo';

const MAPBOX_MATCHING_BASE = 'https://api.mapbox.com/matching/v5/mapbox/walking';
const MAX_POINTS_PER_REQUEST = 100;
const CHUNK_OVERLAP = 2;
const MATCH_RADIUS_METERS = 25;

interface MapMatchingResponse {
  code?: string;
  matchings?: Array<{
    confidence?: number;
    geometry?: {
      type: 'LineString';
      coordinates: LngLat[];
    };
  }>;
}

function deduplicateConsecutive(coords: LngLat[]): LngLat[] {
  const out: LngLat[] = [];
  for (const c of coords) {
    const prev = out[out.length - 1];
    if (!prev || distanceLngLat(prev, c) > 0.3) {
      out.push(c);
    }
  }
  return out;
}

/** Divide un array de coordenadas en bloques de hasta 100 puntos con solapamiento de 2 puntos. */
export function splitIntoOverlappingChunks(coords: LngLat[]): LngLat[][] {
  if (coords.length <= MAX_POINTS_PER_REQUEST) return [coords];
  const chunks: LngLat[][] = [];
  const step = MAX_POINTS_PER_REQUEST - CHUNK_OVERLAP;
  for (let start = 0; start < coords.length; start += step) {
    const slice = coords.slice(start, start + MAX_POINTS_PER_REQUEST);
    if (slice.length >= 2) {
      chunks.push(slice);
    }
    if (start + MAX_POINTS_PER_REQUEST >= coords.length) break;
  }
  return chunks;
}

async function matchChunkWithMapbox(chunk: LngLat[], token: string): Promise<LngLat[] | null> {
  if (chunk.length < 2) return chunk;
  const coordinatesParam = chunk.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
  const radiusesParam = chunk.map(() => String(MATCH_RADIUS_METERS)).join(';');

  const url =
    `${MAPBOX_MATCHING_BASE}/${coordinatesParam}.json` +
    `?geometries=geojson&overview=full&tidy=true` +
    `&radiuses=${encodeURIComponent(radiusesParam)}` +
    `&access_token=${encodeURIComponent(token)}`;

  const response = await fetch(url);
  if (!response.ok) return null;

  const data = (await response.json()) as MapMatchingResponse;
  if (data.code !== 'Ok' || !data.matchings?.length) return null;

  // Unir todos los sub-matchings devueltos para el bloque
  const combined: LngLat[] = [];
  for (const m of data.matchings) {
    if (m.geometry?.coordinates?.length) {
      combined.push(...m.geometry.coordinates);
    }
  }
  return combined.length >= 2 ? deduplicateConsecutive(combined) : null;
}

/**
 * Obtiene la ruta ajustada a calles y espacios verdes para un paseo:
 * 1) Si ya está cacheada en SQLite (`matched_route_geojson`), la devuelve inmediatamente.
 * 2) Si no, consulta Mapbox Map Matching (`walking`, `radiuses=25`, `tidy=true`, `overview=full`).
 * 3) Si falla o no hay internet, devuelve los `route_points` originales suavizados (`smoothPolyline`).
 */
export async function resolveMatchedWalkRoute(
  walkId: string,
  points: RoutePoint[],
  photos: WalkPhoto[],
): Promise<LngLat[]> {
  const cached = await getWalkMatchedRoute(walkId);
  if (cached && cached.length >= 2) {
    return cached;
  }

  const rawCoords: LngLat[] = deduplicateConsecutive(
    points.map((p) => [p.longitude, p.latitude] as LngLat),
  );
  if (rawCoords.length === 0) {
    for (const ph of photos) rawCoords.push([ph.longitude, ph.latitude]);
  }
  if (rawCoords.length === 1) {
    return [rawCoords[0], rawCoords[0]];
  }
  if (rawCoords.length === 0) {
    return [];
  }

  const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '';
  if (token.startsWith('pk.')) {
    try {
      const chunks = splitIntoOverlappingChunks(rawCoords);
      const matchedAll: LngLat[] = [];
      let allSucceeded = true;

      for (const chunk of chunks) {
        const matchedChunk = await matchChunkWithMapbox(chunk, token);
        if (!matchedChunk || matchedChunk.length < 2) {
          allSucceeded = false;
          break;
        }
        matchedAll.push(...matchedChunk);
      }

      const cleaned = deduplicateConsecutive(matchedAll);
      if (allSucceeded && cleaned.length >= 2) {
        await setWalkMatchedRoute(walkId, cleaned);
        return cleaned;
      }
    } catch {
      // Sin conexión o timeout -> fallback automático a ruta suavizada
    }
  }

  // Fallback offline: puntos originales suavizados
  return smoothPolyline(rawCoords, 2);
}

/**
 * Proyecta cada foto de `walk_photos` al punto más cercano sobre la ruta ajustada,
 * garantizando que las paradas de foto coincidan exactamente con la traza dibujada.
 */
export function projectPhotosOntoRoute(
  routeCoords: LngLat[],
  routeCum: number[],
  photos: WalkPhoto[],
): Array<{ photo: WalkPhoto; index: number; distance: number; coord: LngLat }> {
  const sorted = [...photos].sort((a, b) => a.timestamp - b.timestamp);
  let minAlong = 0;

  return sorted.map((photo, index) => {
    const target: LngLat = [photo.longitude, photo.latitude];
    const projected = projectPointOnPolyline(routeCoords, routeCum, target, minAlong);
    minAlong = projected.distance;
    return {
      photo,
      index,
      distance: projected.distance,
      coord: projected.coord,
    };
  });
}

let lastSnapCache: { raw: LngLat; snapped: LngLat } | null = null;

/**
 * Ajusta una coordenada GPS (por ejemplo dentro de un edificio/casa) a la calle o
 * vereda peatonal transitable más cercana usando Mapbox Directions (`walking`),
 * evitando que el avatar 3D quede oculto dentro de un edificio extruido.
 */
export async function snapCoordToNearestStreet(raw: LngLat): Promise<LngLat> {
  if (
    lastSnapCache &&
    haversineMeters(raw[1], raw[0], lastSnapCache.raw[1], lastSnapCache.raw[0]) < 6
  ) {
    return lastSnapCache.snapped;
  }

  const token = (process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '').trim();
  if (!token.startsWith('pk.')) {
    return raw;
  }

  try {
    const lng = raw[0];
    const lat = raw[1];
    const url =
      `https://api.mapbox.com/directions/v5/mapbox/walking/` +
      `${lng.toFixed(6)},${lat.toFixed(6)};${(lng + 0.00001).toFixed(6)},${(lat + 0.00001).toFixed(6)}` +
      `?access_token=${encodeURIComponent(token)}`;

    const res = await fetch(url);
    if (!res.ok) return raw;
    const json = (await res.json()) as {
      waypoints?: Array<{ location?: [number, number] }>;
    };
    const loc = json.waypoints?.[0]?.location;
    if (Array.isArray(loc) && loc.length === 2) {
      const snapped: LngLat = [loc[0], loc[1]];
      const dist = haversineMeters(raw[1], raw[0], snapped[1], snapped[0]);
      // Sólo aplicar snap si la calle más cercana está dentro de 150 m
      if (dist <= 150) {
        lastSnapCache = { raw, snapped };
        return snapped;
      }
    }
  } catch {
    // Fallback offline a la coordenada original
  }
  return raw;
}
