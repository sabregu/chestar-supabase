/**
 * Capa de servicios alineada al Contrato de API REST v1.
 * Respaldada por SQLite local para funcionar 100% offline-first y en modo demo,
 * respetando los modelos y firmas de endpoints para integración directa con backend:
 *
 * - POST   /api/v1/walks/start
 * - POST   /api/v1/walks/:id/track
 * - POST   /api/v1/walks/:id/finish
 * - GET    /api/v1/map/nearby
 * - GET    /api/v1/places/parks
 * - POST   /api/v1/user/location
 * - PATCH  /api/v1/profile/visibility
 * - GET    /api/v1/account/security
 * - PUT    /api/v1/auth/password
 * - POST   /api/v1/auth/2fa
 * - GET    /api/v1/auth/sessions
 * - DELETE /api/v1/auth/sessions/:id
 */

import {
  addRoutePoint,
  addWalkDistance,
  addWalkEvent,
  DEFAULT_ACCOUNT_SECURITY,
  getAccountSecurityState,
  getActiveCommunityUser,
  getWalk,
  getWalkEvents,
  listVisibleLiveFriendsOnMap,
  saveAccountSecurityState,
  updateCommunityUserProfile,
  type AccountSecurityState,
  type AuthSessionItem,
  type WalkEvent,
  type WalkEventType,
} from '@/db/database';
import { finishWalk, startWalk } from '@/services/tracking';
import { haversineMeters, type LngLat } from '@/utils/geo';

// ---------------------------------------------------------------------------
// Modelos del Contrato de API
// ---------------------------------------------------------------------------

export type WalkLiveState = 'idle' | 'in_progress' | 'paused' | 'completed';

export interface GpsPointPayload {
  lat: number;
  lng: number;
  timestamp: number;
  elevation: number;
  accuracy?: number;
}

export interface WalkEventPayload {
  id?: string;
  type: WalkEventType;
  lat: number;
  lng: number;
  timestamp: number;
  note?: string;
}

export interface StartWalkResponse {
  endpoint: 'POST /api/v1/walks/start';
  walk_id: string;
  status: WalkLiveState;
  started_at: number;
}

export interface TrackWalkRequest {
  gps_points?: GpsPointPayload[];
  events_during_walk?: WalkEventPayload[];
}

export interface TrackWalkResponse {
  endpoint: 'POST /api/v1/walks/:id/track';
  walk_id: string;
  recorded_points: number;
  recorded_events: WalkEvent[];
}

export interface FinishWalkResponse {
  endpoint: 'POST /api/v1/walks/:id/finish';
  walk_id: string;
  status: 'completed';
  distance_km: number;
  duration_seconds: number;
  avg_pace: string;
  calories_burned: number;
  events_during_walk: WalkEvent[];
}

export type MapNearbyFilter = 'parks' | 'amenities' | 'active_dogs';

export interface MapPlacePoi {
  id: string;
  name: string;
  category: 'parks' | 'amenities';
  subtitle: string;
  lat: number;
  lng: number;
  coord: LngLat;
  has_water: boolean;
  has_shade: boolean;
  rating: number;
}

export interface MapNearbyDogPoi {
  id: string;
  user_id: string;
  dog_name: string;
  owner_name: string;
  breed_age: string;
  lat: number;
  lng: number;
  coord: LngLat;
  distance_meters: number;
  location_label: string;
}

export interface MapNearbyResponse {
  endpoint: 'GET /api/v1/map/nearby';
  center: { lat: number; lng: number };
  radius_km: number;
  filter: MapNearbyFilter;
  parks: MapPlacePoi[];
  amenities: MapPlacePoi[];
  active_dogs: MapNearbyDogPoi[];
}

// ---------------------------------------------------------------------------
// Catálogo georreferenciado de Plazas / Parques y Puntos de Sombra/Hidratación
// ---------------------------------------------------------------------------

export const BUENOS_AIRES_PARKS_AND_AMENITIES: MapPlacePoi[] = [
  {
    id: 'poi-plaza-almagro',
    name: 'Plaza Almagro',
    category: 'parks',
    subtitle: 'Canil amplio · Pasto natural y bebederos caninos',
    lat: -34.6062,
    lng: -58.4193,
    coord: [-58.4193, -34.6062],
    has_water: true,
    has_shade: true,
    rating: 4.8,
  },
  {
    id: 'poi-parque-centenario',
    name: 'Parque Centenario',
    category: 'parks',
    subtitle: 'Circuito aeróbico 1.5 km · Arboleda y lago central',
    lat: -34.6065,
    lng: -58.4357,
    coord: [-58.4357, -34.6065],
    has_water: true,
    has_shade: true,
    rating: 4.9,
  },
  {
    id: 'poi-plaza-boedo',
    name: 'Plaza Mariano Boedo',
    category: 'parks',
    subtitle: 'Zona tranquila con senderos peatonales y canil',
    lat: -34.6218,
    lng: -58.4165,
    coord: [-58.4165, -34.6218],
    has_water: true,
    has_shade: true,
    rating: 4.7,
  },
  {
    id: 'poi-water-salguero',
    name: 'Estación de Hidratación & Sombra Salguero',
    category: 'amenities',
    subtitle: 'Bebedero doble + pérgola arbolada para descanso',
    lat: -34.6048,
    lng: -58.4208,
    coord: [-58.4208, -34.6048],
    has_water: true,
    has_shade: true,
    rating: 4.9,
  },
  {
    id: 'poi-water-diaz-velez',
    name: 'Punto Agua & Sombra Av. Díaz Vélez',
    category: 'amenities',
    subtitle: 'Fuente de agua fresca y dispensador de bolsas',
    lat: -34.6058,
    lng: -58.4285,
    coord: [-58.4285, -34.6058],
    has_water: true,
    has_shade: true,
    rating: 4.8,
  },
];

// ---------------------------------------------------------------------------
// Endpoints de Paseo (/api/v1/walks/*)
// ---------------------------------------------------------------------------

export function formatPaceMinKm(distanceKm: number, durationSeconds: number): string {
  if (distanceKm <= 0.03 || durationSeconds <= 0) {
    return "11'30''";
  }
  const paceMinPerKm = durationSeconds / 60 / distanceKm;
  const clamped = Math.min(29, Math.max(4, paceMinPerKm));
  const mins = Math.floor(clamped);
  const secs = Math.round((clamped - mins) * 60) % 60;
  return `${mins}'${String(secs).padStart(2, '0')}''`;
}

/** POST /api/v1/walks/start */
export async function apiStartWalk(): Promise<StartWalkResponse> {
  const walk = await startWalk();
  return {
    endpoint: 'POST /api/v1/walks/start',
    walk_id: walk.id,
    status: 'in_progress',
    started_at: walk.started_at,
  };
}

/** POST /api/v1/walks/:id/track */
export async function apiTrackWalk(
  walkId: string,
  payload: TrackWalkRequest,
): Promise<TrackWalkResponse> {
  let recordedPoints = 0;
  if (payload.gps_points && payload.gps_points.length > 0) {
    for (const pt of payload.gps_points) {
      await addRoutePoint({
        walk_id: walkId,
        latitude: pt.lat,
        longitude: pt.lng,
        accuracy: pt.accuracy ?? 5.0,
        timestamp: pt.timestamp,
        elevation: pt.elevation,
      });
      recordedPoints += 1;
    }
    if (payload.gps_points.length >= 2) {
      let addedMeters = 0;
      for (let i = 1; i < payload.gps_points.length; i++) {
        const a = payload.gps_points[i - 1];
        const b = payload.gps_points[i];
        addedMeters += haversineMeters(a.lat, a.lng, b.lat, b.lng);
      }
      if (addedMeters > 0) {
        await addWalkDistance(walkId, addedMeters);
      }
    }
  }

  const recordedEvents: WalkEvent[] = [];
  if (payload.events_during_walk && payload.events_during_walk.length > 0) {
    for (const ev of payload.events_during_walk) {
      const saved = await addWalkEvent({
        id: ev.id,
        walk_id: walkId,
        event_type: ev.type,
        latitude: ev.lat,
        longitude: ev.lng,
        note: ev.note ?? '',
        timestamp: ev.timestamp,
      });
      recordedEvents.push(saved);
    }
  }

  return {
    endpoint: 'POST /api/v1/walks/:id/track',
    walk_id: walkId,
    recorded_points: recordedPoints,
    recorded_events: recordedEvents,
  };
}

/** POST /api/v1/walks/:id/finish */
export async function apiFinishWalk(walkId: string): Promise<FinishWalkResponse> {
  await finishWalk(walkId);
  const [walk, events] = await Promise.all([getWalk(walkId), getWalkEvents(walkId)]);
  const distanceKm = Number(((walk?.distance_meters ?? 0) / 1000).toFixed(2));
  const durationSeconds = walk?.duration_seconds ?? 0;
  const avgPace = formatPaceMinKm(distanceKm, durationSeconds);
  const caloriesBurned = Math.max(12, Math.round(distanceKm * 62));

  return {
    endpoint: 'POST /api/v1/walks/:id/finish',
    walk_id: walkId,
    status: 'completed',
    distance_km: distanceKm,
    duration_seconds: durationSeconds,
    avg_pace: avgPace,
    calories_burned: caloriesBurned,
    events_during_walk: events,
  };
}

// ---------------------------------------------------------------------------
// Endpoints de Mapa y Ubicación (/api/v1/map/*, /api/v1/places/parks, /api/v1/user/location)
// ---------------------------------------------------------------------------

/** GET /api/v1/places/parks */
export async function apiGetParks(): Promise<MapPlacePoi[]> {
  return BUENOS_AIRES_PARKS_AND_AMENITIES.filter((p) => p.category === 'parks');
}

/** GET /api/v1/map/nearby */
export async function apiGetMapNearby(params: {
  lat: number;
  lng: number;
  radius_km?: number;
  filter?: MapNearbyFilter;
}): Promise<MapNearbyResponse> {
  const radiusKm = params.radius_km ?? 3.5;
  const filter = params.filter ?? 'parks';
  const activeUser = await getActiveCommunityUser();
  const visibleFriends = await listVisibleLiveFriendsOnMap(activeUser.id);

  const parks = BUENOS_AIRES_PARKS_AND_AMENITIES.filter((p) => p.category === 'parks');
  const amenities = BUENOS_AIRES_PARKS_AND_AMENITIES.filter((p) => p.category === 'amenities');
  const activeDogs: MapNearbyDogPoi[] = visibleFriends.map((f) => {
    const dist = Math.round(haversineMeters(params.lat, params.lng, f.latitude, f.longitude));
    return {
      id: f.id,
      user_id: f.id,
      dog_name: f.dog_name,
      owner_name: f.name,
      breed_age: `${f.dog_breed} · ${f.dog_age_years} años`,
      lat: f.latitude,
      lng: f.longitude,
      coord: [f.longitude, f.latitude],
      distance_meters: dist,
      location_label: f.location_label,
    };
  });

  return {
    endpoint: 'GET /api/v1/map/nearby',
    center: { lat: params.lat, lng: params.lng },
    radius_km: radiusKm,
    filter,
    parks,
    amenities,
    active_dogs: activeDogs,
  };
}

/** POST /api/v1/user/location */
export async function apiPostUserLocation(payload: {
  lat: number;
  lng: number;
}): Promise<{ endpoint: 'POST /api/v1/user/location'; updated: boolean }> {
  const user = await getActiveCommunityUser();
  await updateCommunityUserProfile(user.id, {
    latitude: payload.lat,
    longitude: payload.lng,
  });
  return {
    endpoint: 'POST /api/v1/user/location',
    updated: true,
  };
}

/** PATCH /api/v1/profile/visibility */
export async function apiPatchProfileVisibility(payload: {
  visibility_in_map: boolean;
}): Promise<{ endpoint: 'PATCH /api/v1/profile/visibility'; visibility_in_map: boolean }> {
  const user = await getActiveCommunityUser();
  await updateCommunityUserProfile(user.id, {
    share_live_location: payload.visibility_in_map,
  });
  return {
    endpoint: 'PATCH /api/v1/profile/visibility',
    visibility_in_map: payload.visibility_in_map,
  };
}

// ---------------------------------------------------------------------------
// Endpoints de Seguridad y Autenticación (/api/v1/account/security, /api/v1/auth/*)
// ---------------------------------------------------------------------------

/** GET /api/v1/account/security */
export async function apiGetAccountSecurity(): Promise<AccountSecurityState> {
  return getAccountSecurityState();
}

/** PUT /api/v1/auth/password */
export async function apiPutAuthPassword(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string; state: AccountSecurityState }> {
  if (!payload.currentPassword.trim()) {
    throw new Error('Ingresá tu contraseña actual.');
  }
  if (payload.newPassword.trim().length < 6) {
    throw new Error('La nueva contraseña debe tener al menos 6 caracteres.');
  }
  const current = await getAccountSecurityState();
  const next: AccountSecurityState = {
    ...current,
    password_last_changed: 'Actualizada recién',
    password_hash_hint: `len:${payload.newPassword.trim().length}`,
  };
  await saveAccountSecurityState(next);
  return {
    ok: true,
    message: 'Contraseña actualizada correctamente.',
    state: next,
  };
}

/** POST /api/v1/auth/2fa */
export async function apiPostAuth2FA(payload: {
  enabled: boolean;
}): Promise<{ ok: boolean; two_factor_enabled: boolean; state: AccountSecurityState }> {
  const current = await getAccountSecurityState();
  const next: AccountSecurityState = {
    ...current,
    two_factor_enabled: payload.enabled,
  };
  await saveAccountSecurityState(next);
  return {
    ok: true,
    two_factor_enabled: next.two_factor_enabled,
    state: next,
  };
}

/** GET /api/v1/auth/sessions */
export async function apiGetAuthSessions(): Promise<AuthSessionItem[]> {
  const current = await getAccountSecurityState();
  return current.sessions;
}

/** DELETE /api/v1/auth/sessions/:id */
export async function apiDeleteAuthSession(
  sessionId: string,
): Promise<{ ok: boolean; sessions: AuthSessionItem[] }> {
  const current = await getAccountSecurityState();
  const filtered = current.sessions.filter((s) => s.is_current || s.id !== sessionId);
  const next: AccountSecurityState = {
    ...current,
    sessions: filtered.length > 0 ? filtered : DEFAULT_ACCOUNT_SECURITY.sessions.slice(0, 1),
  };
  await saveAccountSecurityState(next);
  return {
    ok: true,
    sessions: next.sessions,
  };
}
