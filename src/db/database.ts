import * as SQLite from 'expo-sqlite';

import { DEFAULT_AVATARS, type SelectedAvatars } from '@/constants/avatars';
import type { LngLat } from '@/utils/geo';

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export type WalkStatus = 'active' | 'completed';

export interface Walk {
  id: string;
  started_at: number;
  ended_at: number | null;
  distance_meters: number;
  duration_seconds: number;
  video_uri: string | null;
  matched_route_geojson: string | null;
  status: WalkStatus;
}

export interface WalkWithStats extends Walk {
  photo_count: number;
}

export interface RoutePoint {
  id: number;
  walk_id: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
  elevation?: number;
}

export type WalkEventType = "water" | "pee_poop" | "dog_interaction";

export interface WalkEvent {
  id: string;
  walk_id: string;
  event_type: WalkEventType;
  latitude: number;
  longitude: number;
  note: string;
  timestamp: number;
}

export interface AuthSessionItem {
  id: string;
  device_name: string;
  platform: string;
  location_label: string;
  last_active_label: string;
  is_current: boolean;
}

export interface AccountSecurityState {
  two_factor_enabled: boolean;
  password_last_changed: string;
  password_hash_hint: string;
  sessions: AuthSessionItem[];
}

export interface WalkPhoto {
  id: string;
  walk_id: string;
  photo_uri: string;
  latitude: number;
  longitude: number;
  timestamp: number;
}

export type AvatarStyleId = 'clasico' | 'bandana' | 'deportivo' | 'aventura';

export interface ChesterProfileData {
  dogName: string;
  dogBreedAge: string;
  dogPhotoUri: string;
  dogRating: number;
  bio: string;
  temperaments: string[];
  avatarStyle: AvatarStyleId;
  tutorName: string;
  tutorEmail: string;
  tutorBadge: string;
  tutorLevel: string;
  liveOnMap: boolean;
  dogWeightKg?: string;
  vaccinesUpToDate?: boolean;
  microchipId?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
}

export interface DogReviewItem {
  id: string;
  author: string;
  avatarUri: string;
  rating: number;
  dateLabel: string;
  comment: string;
  isPublic: boolean;
}

export interface PawPalsSettingsData {
  autoPhotosEnabled: boolean;
  photoIntervalLabel: string;
  videoQualityLabel: string;
  liveLocationFriendsOnly: boolean;
  backgroundGpsEnabled: boolean;
  parkFriendAlerts: boolean;
}

export type FriendshipStatus = 'pending' | 'accepted' | 'rejected';

export interface CommunityUserRow {
  id: string;
  name: string;
  handle: string;
  email: string;
  badge: string;
  level: string;
  dog_name: string;
  dog_breed: string;
  dog_age_years: number;
  dog_rating: number;
  dog_photo_uri: string;
  bio: string;
  attributes_json: string;
  avatar_style: AvatarStyleId;
  latitude: number;
  longitude: number;
  location_label: string;
  status_text: string;
  distance_label: string;
  share_live_location: number;
}

export interface CommunityUser extends Omit<CommunityUserRow, 'attributes_json' | 'share_live_location'> {
  attributes: string[];
  share_live_location: boolean;
}

export interface FriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: number;
}

export interface FriendWithRelation {
  user: CommunityUser;
  friendshipId: string;
  status: FriendshipStatus;
  direction: 'incoming' | 'outgoing' | 'accepted';
}

export interface SocialStoryRow {
  id: string;
  user_id: string;
  location_label: string;
  status_label: string;
  badge_type: 'live' | 'park' | 'photo';
  caption: string;
  photo_key: string;
  created_at: number;
}

export interface SocialStoryWithUser extends SocialStoryRow {
  user_name: string;
  user_handle: string;
  dog_name: string;
  dog_breed: string;
}

export interface SocialPostRow {
  id: string;
  user_id: string;
  location_label: string;
  time_label: string;
  body: string;
  route_title: string;
  distance_label: string;
  duration_label: string;
  pace_label: string;
  friends_crossed_label: string;
  photo_key: string;
  likes_count: number;
  liked_by_me: number;
  comments_count: number;
  created_at: number;
}

export interface SocialPostWithUser extends SocialPostRow {
  user_name: string;
  user_handle: string;
  dog_name: string;
  dog_breed: string;
  dog_age_years: number;
}

export interface SocialReviewRow {
  id: string;
  target_user_id: string;
  author_user_id: string;
  author_label: string;
  rating: number;
  date_label: string;
  comment: string;
  is_public: number;
  created_at: number;
}

// ---------------------------------------------------------------------------
// Suscripción reactiva en memoria para cambios de usuario activo / amistades
// ---------------------------------------------------------------------------

type CommunityListener = () => void;
const communityListeners = new Set<CommunityListener>();

export function subscribeCommunityChanges(listener: CommunityListener): () => void {
  communityListeners.add(listener);
  return () => {
    communityListeners.delete(listener);
  };
}

export function notifyCommunityChanged(): void {
  communityListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  });
}

// ---------------------------------------------------------------------------
// Conexión (singleton compartido entre la UI y la tarea en segundo plano)
// ---------------------------------------------------------------------------

const DB_NAME = 'paseo-recap.db';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS walks (
  id TEXT PRIMARY KEY NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER NULL,
  distance_meters REAL NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  video_uri TEXT NULL,
  matched_route_geojson TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed'))
);

CREATE TABLE IF NOT EXISTS route_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  walk_id TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  accuracy REAL NOT NULL,
  timestamp INTEGER NOT NULL,
  FOREIGN KEY (walk_id) REFERENCES walks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS walk_photos (
  id TEXT PRIMARY KEY NOT NULL,
  walk_id TEXT NOT NULL,
  photo_uri TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  timestamp INTEGER NOT NULL,
  FOREIGN KEY (walk_id) REFERENCES walks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS community_users (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  handle TEXT NOT NULL,
  email TEXT NOT NULL,
  badge TEXT NOT NULL,
  level TEXT NOT NULL,
  dog_name TEXT NOT NULL,
  dog_breed TEXT NOT NULL,
  dog_age_years INTEGER NOT NULL,
  dog_rating REAL NOT NULL,
  dog_photo_uri TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL,
  attributes_json TEXT NOT NULL,
  avatar_style TEXT NOT NULL DEFAULT 'bandana',
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  location_label TEXT NOT NULL,
  status_text TEXT NOT NULL,
  distance_label TEXT NOT NULL,
  share_live_location INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS friendships (
  id TEXT PRIMARY KEY NOT NULL,
  requester_id TEXT NOT NULL,
  addressee_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS social_stories (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  location_label TEXT NOT NULL,
  status_label TEXT NOT NULL,
  badge_type TEXT NOT NULL,
  caption TEXT NOT NULL,
  photo_key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  location_label TEXT NOT NULL,
  time_label TEXT NOT NULL,
  body TEXT NOT NULL,
  route_title TEXT NOT NULL,
  distance_label TEXT NOT NULL,
  duration_label TEXT NOT NULL,
  pace_label TEXT NOT NULL,
  friends_crossed_label TEXT NOT NULL,
  photo_key TEXT NOT NULL,
  likes_count INTEGER NOT NULL DEFAULT 0,
  liked_by_me INTEGER NOT NULL DEFAULT 0,
  comments_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS social_reviews (
  id TEXT PRIMARY KEY NOT NULL,
  target_user_id TEXT NOT NULL,
  author_user_id TEXT NOT NULL,
  author_label TEXT NOT NULL,
  rating INTEGER NOT NULL,
  date_label TEXT NOT NULL,
  comment TEXT NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS walk_events (
  id TEXT PRIMARY KEY NOT NULL,
  walk_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  timestamp INTEGER NOT NULL,
  FOREIGN KEY (walk_id) REFERENCES walks(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_walk_events_walk ON walk_events (walk_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_route_points_walk ON route_points (walk_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_walk_photos_walk ON walk_photos (walk_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_walks_status ON walks (status, started_at);
CREATE INDEX IF NOT EXISTS idx_friendships_users ON friendships (requester_id, addressee_id, status);
CREATE INDEX IF NOT EXISTS idx_social_posts_user ON social_posts (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_social_reviews_target ON social_reviews (target_user_id, created_at);
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(SCHEMA);
      try {
        await db.execAsync(`ALTER TABLE walks ADD COLUMN matched_route_geojson TEXT NULL;`);
      } catch {
        // La columna ya existe
      }
      try {
        await db.execAsync(`ALTER TABLE route_points ADD COLUMN elevation REAL NOT NULL DEFAULT 0;`);
      } catch {
        // La columna elevation ya existe
      }
      try {
        const mig = await db.getFirstAsync<{ value: string }>(
          `SELECT value FROM user_settings WHERE key = 'models_v3_perro_final_migrated'`,
        );
        if (mig?.value !== '1') {
          await db.runAsync(`UPDATE walks SET video_uri = NULL;`);
          await db.runAsync(
            `INSERT INTO user_settings (key, value) VALUES ('selected_avatars', ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
            JSON.stringify({ humanId: 'human-walker', dogId: 'dog-golden' }),
          );
          await db.runAsync(
            `INSERT INTO user_settings (key, value) VALUES ('models_v3_perro_final_migrated', '1')
             ON CONFLICT(key) DO UPDATE SET value = '1'`,
          );
        }
      } catch {
        // Migración opcional
      }
      return db;
    })().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

export function generateId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// ---------------------------------------------------------------------------
// walks
// ---------------------------------------------------------------------------

export async function createWalk(startedAt: number = Date.now()): Promise<Walk> {
  const db = await getDb();
  const walk: Walk = {
    id: generateId(),
    started_at: startedAt,
    ended_at: null,
    distance_meters: 0,
    duration_seconds: 0,
    video_uri: null,
    matched_route_geojson: null,
    status: 'active',
  };
  await db.runAsync(
    `INSERT INTO walks (id, started_at, ended_at, distance_meters, duration_seconds, video_uri, matched_route_geojson, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    walk.id,
    walk.started_at,
    walk.ended_at,
    walk.distance_meters,
    walk.duration_seconds,
    walk.video_uri,
    walk.matched_route_geojson,
    walk.status,
  );
  return walk;
}

export async function getActiveWalk(): Promise<Walk | null> {
  const db = await getDb();
  return db.getFirstAsync<Walk>(
    `SELECT * FROM walks WHERE status = 'active' ORDER BY started_at DESC LIMIT 1`,
  );
}

export async function getWalk(walkId: string): Promise<WalkWithStats | null> {
  const db = await getDb();
  return db.getFirstAsync<WalkWithStats>(
    `SELECT w.*, (SELECT COUNT(*) FROM walk_photos p WHERE p.walk_id = w.id) AS photo_count
     FROM walks w WHERE w.id = ?`,
    walkId,
  );
}

/** Historial cronológico (más reciente primero) de paseos finalizados. */
export async function listCompletedWalks(): Promise<WalkWithStats[]> {
  const db = await getDb();
  return db.getAllAsync<WalkWithStats>(
    `SELECT w.*, (SELECT COUNT(*) FROM walk_photos p WHERE p.walk_id = w.id) AS photo_count
     FROM walks w
     WHERE w.status = 'completed'
     ORDER BY w.started_at DESC`,
  );
}

export async function addWalkDistance(walkId: string, meters: number): Promise<void> {
  if (meters <= 0) return;
  const db = await getDb();
  await db.runAsync(
    `UPDATE walks SET distance_meters = distance_meters + ? WHERE id = ?`,
    meters,
    walkId,
  );
}

export async function completeWalk(walkId: string, endedAt: number = Date.now()): Promise<void> {
  const db = await getDb();
  const walk = await db.getFirstAsync<Walk>(`SELECT * FROM walks WHERE id = ?`, walkId);
  if (!walk) return;
  const duration = Math.max(0, Math.round((endedAt - walk.started_at) / 1000));
  await db.runAsync(
    `UPDATE walks SET ended_at = ?, duration_seconds = ?, status = 'completed' WHERE id = ?`,
    endedAt,
    duration,
    walkId,
  );
}

export async function setWalkVideoUri(walkId: string, videoUri: string | null): Promise<void> {
  const db = await getDb();
  await db.runAsync(`UPDATE walks SET video_uri = ? WHERE id = ?`, videoUri, walkId);
}

export async function getWalkMatchedRoute(walkId: string): Promise<LngLat[] | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ matched_route_geojson: string | null }>(
    `SELECT matched_route_geojson FROM walks WHERE id = ?`,
    walkId,
  );
  if (!row?.matched_route_geojson) return null;
  try {
    const parsed = JSON.parse(row.matched_route_geojson);
    if (Array.isArray(parsed) && parsed.length >= 2) return parsed as LngLat[];
  } catch {
    // JSON inválido
  }
  return null;
}

export async function setWalkMatchedRoute(walkId: string, coords: LngLat[]): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE walks SET matched_route_geojson = ? WHERE id = ?`,
    JSON.stringify(coords),
    walkId,
  );
}

export async function deleteWalk(walkId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM route_points WHERE walk_id = ?`, walkId);
  await db.runAsync(`DELETE FROM walk_photos WHERE walk_id = ?`, walkId);
  await db.runAsync(`DELETE FROM walks WHERE id = ?`, walkId);
}

// ---------------------------------------------------------------------------
// route_points
// ---------------------------------------------------------------------------

export async function addRoutePoint(point: Omit<RoutePoint, 'id'>): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO route_points (walk_id, latitude, longitude, accuracy, timestamp, elevation)
     VALUES (?, ?, ?, ?, ?, ?)`,
    point.walk_id,
    point.latitude,
    point.longitude,
    point.accuracy,
    point.timestamp,
    point.elevation ?? 24.0,
  );
}

export async function addWalkEvent(
  event: Omit<WalkEvent, 'id'> & { id?: string },
): Promise<WalkEvent> {
  const db = await getDb();
  const full: WalkEvent = {
    id: event.id ?? generateId(),
    walk_id: event.walk_id,
    event_type: event.event_type,
    latitude: event.latitude,
    longitude: event.longitude,
    note: event.note ?? '',
    timestamp: event.timestamp ?? Date.now(),
  };
  await db.runAsync(
    `INSERT INTO walk_events (id, walk_id, event_type, latitude, longitude, note, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    full.id,
    full.walk_id,
    full.event_type,
    full.latitude,
    full.longitude,
    full.note,
    full.timestamp,
  );
  return full;
}

export async function getWalkEvents(walkId: string): Promise<WalkEvent[]> {
  const db = await getDb();
  return db.getAllAsync<WalkEvent>(
    `SELECT * FROM walk_events WHERE walk_id = ? ORDER BY timestamp ASC`,
    walkId,
  );
}

export async function getLastRoutePoint(walkId: string): Promise<RoutePoint | null> {
  const db = await getDb();
  return db.getFirstAsync<RoutePoint>(
    `SELECT * FROM route_points WHERE walk_id = ? ORDER BY timestamp DESC, id DESC LIMIT 1`,
    walkId,
  );
}

export async function getRoutePoints(walkId: string): Promise<RoutePoint[]> {
  const db = await getDb();
  return db.getAllAsync<RoutePoint>(
    `SELECT * FROM route_points WHERE walk_id = ? ORDER BY timestamp ASC, id ASC`,
    walkId,
  );
}

// ---------------------------------------------------------------------------
// walk_photos
// ---------------------------------------------------------------------------

export async function addWalkPhoto(photo: WalkPhoto): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO walk_photos (id, walk_id, photo_uri, latitude, longitude, timestamp)
     VALUES (?, ?, ?, ?, ?, ?)`,
    photo.id,
    photo.walk_id,
    photo.photo_uri,
    photo.latitude,
    photo.longitude,
    photo.timestamp,
  );
}

export async function getWalkPhotos(walkId: string): Promise<WalkPhoto[]> {
  const db = await getDb();
  return db.getAllAsync<WalkPhoto>(
    `SELECT * FROM walk_photos WHERE walk_id = ? ORDER BY timestamp ASC`,
    walkId,
  );
}

export async function countWalkPhotos(walkId: string): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM walk_photos WHERE walk_id = ?`,
    walkId,
  );
  return row?.n ?? 0;
}

// ---------------------------------------------------------------------------
// user_settings (Genérico + Avatares + Perfil de Chester + Reseñas + Ajustes)
// ---------------------------------------------------------------------------

export async function getUserSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM user_settings WHERE key = ?`,
      key,
    );
    if (row?.value) {
      return { ...fallback, ...(JSON.parse(row.value) as T) };
    }
  } catch {
    // fallback
  }
  return fallback;
}

export async function setUserSetting<T>(key: string, value: T): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO user_settings (key, value) VALUES (?, ?)`,
    key,
    JSON.stringify(value),
  );
}

const AVATAR_SETTINGS_KEY = 'selected_avatars';

export async function getSelectedAvatars(): Promise<SelectedAvatars> {
  return getUserSetting<SelectedAvatars>(AVATAR_SETTINGS_KEY, DEFAULT_AVATARS);
}

export async function setSelectedAvatars(avatars: SelectedAvatars): Promise<void> {
  await setUserSetting(AVATAR_SETTINGS_KEY, avatars);
}

export const DEFAULT_CHESTER_PROFILE: ChesterProfileData = {
  dogName: 'Chester',
  dogBreedAge: 'Golden Retriever · 3 años',
  dogPhotoUri: '',
  dogRating: 4.9,
  bio: '“Amante de las pelotas de tenis, los charcos de agua en Parque Centenario y saludar a cada cachorro nuevo del barrio.”',
  temperaments: [
    'Súper Amigable',
    'Juguetón',
    'Sociable (machos y hembras)',
    'Tranquilo con niños',
  ],
  avatarStyle: 'bandana',
  tutorName: 'Sebastián',
  tutorEmail: 'seba@pawpals.com.ar',
  tutorBadge: 'Fundador Canino',
  tutorLevel: 'Nivel 14',
  liveOnMap: true,
  dogWeightKg: '28.5 kg',
  vaccinesUpToDate: true,
  microchipId: 'AR-981020000458129',
  emergencyContactName: 'Sebastián Abregú',
  emergencyContactPhone: '+54 9 11 5584-9210',
};

const PROFILE_SETTINGS_KEY = 'chester_profile';

export async function getChesterProfile(): Promise<ChesterProfileData> {
  return getUserSetting<ChesterProfileData>(PROFILE_SETTINGS_KEY, DEFAULT_CHESTER_PROFILE);
}

export async function saveChesterProfile(profile: ChesterProfileData): Promise<void> {
  await setUserSetting(PROFILE_SETTINGS_KEY, profile);
  // Sincronizar también el estilo 3D con selected_avatars para que Map3DView use el .glb correspondiente
  const styleToPair: Record<AvatarStyleId, SelectedAvatars> = {
    clasico: { humanId: 'human-walker', dogId: 'dog-golden' },
    bandana: { humanId: 'human-walker', dogId: 'dog-golden' },
    deportivo: { humanId: 'human-hoodie', dogId: 'dog-husky' },
    aventura: { humanId: 'human-explorer', dogId: 'dog-dachshund' },
  };
  await setSelectedAvatars(styleToPair[profile.avatarStyle] ?? DEFAULT_AVATARS);
}

export const DEFAULT_REVIEWS: DogReviewItem[] = [
  {
    id: 'rev-1',
    author: 'Mariana & Luna',
    avatarUri: '',
    rating: 5,
    dateLabel: 'Hace 2 días',
    comment:
      '“Chester es el perro más educado y dulce del parque. Compartió su pelota con Luna toda la tarde sin ningún problema.”',
    isPublic: true,
  },
  {
    id: 'rev-2',
    author: 'Esteban & Rocco',
    avatarUri: '',
    rating: 5,
    dateLabel: 'Hace 5 días',
    comment:
      '“Gran compañero de caminatas grupales por Caballito y Plaza Almagro. Siempre tiene energía positiva y es súper respetuoso.”',
    isPublic: true,
  },
  {
    id: 'rev-3',
    author: 'Camila & Milo',
    avatarUri: '',
    rating: 5,
    dateLabel: 'Hace 1 semana',
    comment:
      '“Se llevó increíble con Milo aunque Milo sea cachorrón e intenso. Súper paciente y obediente con Sebastián.”',
    isPublic: true,
  },
  {
    id: 'rev-4',
    author: 'Lucas & Simón',
    avatarUri: '',
    rating: 4,
    dateLabel: 'Hace 2 semanas',
    comment:
      '“Muy buena onda en el canil de Parque Centenario, corrieron sin parar media hora.”',
    isPublic: false,
  },
];

const REVIEWS_SETTINGS_KEY = 'chester_reviews';

export async function getDogReviews(): Promise<DogReviewItem[]> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM user_settings WHERE key = ?`,
      REVIEWS_SETTINGS_KEY,
    );
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as DogReviewItem[];
    }
  } catch {
    // fallback
  }
  return DEFAULT_REVIEWS;
}

export async function saveDogReviews(reviews: DogReviewItem[]): Promise<void> {
  await setUserSetting(REVIEWS_SETTINGS_KEY, reviews);
}

export const DEFAULT_PAWPALS_SETTINGS: PawPalsSettingsData = {
  autoPhotosEnabled: true,
  photoIntervalLabel: '3-5 min',
  videoQualityLabel: '1080p 9:16',
  liveLocationFriendsOnly: true,
  backgroundGpsEnabled: true,
  parkFriendAlerts: false,
};

const PAWPALS_SETTINGS_KEY = 'pawpals_settings';

export async function getPawPalsSettings(): Promise<PawPalsSettingsData> {
  return getUserSetting<PawPalsSettingsData>(PAWPALS_SETTINGS_KEY, DEFAULT_PAWPALS_SETTINGS);
}

export async function savePawPalsSettings(settings: PawPalsSettingsData): Promise<void> {
  await setUserSetting(PAWPALS_SETTINGS_KEY, settings);
}

// ---------------------------------------------------------------------------
// Comunidad & Lista de Amigos (Red Social Local de Prueba)
// ---------------------------------------------------------------------------

const ACTIVE_USER_SETTINGS_KEY = 'active_test_user_id';
export const DEFAULT_ACTIVE_USER_ID = 'user_seba';

export function mapCommunityUser(row: CommunityUserRow): CommunityUser {
  let attributes: string[] = [];
  try {
    const parsed = JSON.parse(row.attributes_json);
    if (Array.isArray(parsed)) attributes = parsed.map(String);
  } catch {
    attributes = [];
  }
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    email: row.email,
    badge: row.badge,
    level: row.level,
    dog_name: row.dog_name,
    dog_breed: row.dog_breed,
    dog_age_years: row.dog_age_years,
    dog_rating: row.dog_rating,
    dog_photo_uri: row.dog_photo_uri,
    bio: row.bio,
    attributes,
    avatar_style: (row.avatar_style as AvatarStyleId) || 'bandana',
    latitude: row.latitude,
    longitude: row.longitude,
    location_label: row.location_label,
    status_text: row.status_text,
    distance_label: row.distance_label,
    share_live_location: row.share_live_location === 1,
  };
}

export async function getActiveUserId(): Promise<string> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM user_settings WHERE key = ?`,
      ACTIVE_USER_SETTINGS_KEY,
    );
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      if (typeof parsed === 'string' && parsed.trim().length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_ACTIVE_USER_ID;
}

export async function setActiveUserId(userId: string): Promise<void> {
  await setUserSetting(ACTIVE_USER_SETTINGS_KEY, userId);
  const user = await getCommunityUser(userId);
  if (user) {
    await syncAvatarStyleForUser(user.avatar_style);
  }
  notifyCommunityChanged();
}

async function syncAvatarStyleForUser(style: AvatarStyleId): Promise<void> {
  const styleToPair: Record<AvatarStyleId, SelectedAvatars> = {
    clasico: { humanId: 'human-walker', dogId: 'dog-golden' },
    bandana: { humanId: 'human-walker', dogId: 'dog-golden' },
    deportivo: { humanId: 'human-hoodie', dogId: 'dog-husky' },
    aventura: { humanId: 'human-explorer', dogId: 'dog-dachshund' },
  };
  await setSelectedAvatars(styleToPair[style] ?? DEFAULT_AVATARS);
}

export async function getCommunityUser(userId: string): Promise<CommunityUser | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<CommunityUserRow>(
    `SELECT * FROM community_users WHERE id = ?`,
    userId,
  );
  return row ? mapCommunityUser(row) : null;
}

export async function getActiveCommunityUser(): Promise<CommunityUser> {
  const activeId = await getActiveUserId();
  const found = await getCommunityUser(activeId);
  if (found) return found;
  const fallback = await getCommunityUser(DEFAULT_ACTIVE_USER_ID);
  if (fallback) return fallback;
  return {
    id: DEFAULT_ACTIVE_USER_ID,
    name: 'Sebastián',
    handle: '@seba_abregu',
    email: 'seba@pawpals.com.ar',
    badge: 'Fundador Canino',
    level: 'Nivel 14',
    dog_name: 'Chester',
    dog_breed: 'Golden Retriever',
    dog_age_years: 3,
    dog_rating: 4.9,
    dog_photo_uri: '',
    bio: 'Amante de los paseos largos por el barrio, las plazas y saludar a cada perro que se cruza.',
    attributes: ['Amigable', 'Juguetón', 'Sociable', 'Tranquilo'],
    avatar_style: 'bandana',
    latitude: -34.6085,
    longitude: -58.422,
    location_label: 'Almagro',
    status_text: 'En paseo por Almagro',
    distance_label: 'Tu ubicación',
    share_live_location: true,
  };
}

export async function listAllCommunityUsers(): Promise<CommunityUser[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<CommunityUserRow>(
    `SELECT * FROM community_users ORDER BY CASE id
      WHEN 'user_seba' THEN 1
      WHEN 'user_vale' THEN 2
      WHEN 'user_mateo' THEN 3
      WHEN 'user_cami' THEN 4
      ELSE 5 END`,
  );
  return rows.map(mapCommunityUser);
}

export async function updateCommunityUserProfile(
  userId: string,
  patch: Partial<{
    bio: string;
    attributes: string[];
    dog_photo_uri: string;
    avatar_style: AvatarStyleId;
    share_live_location: boolean;
    latitude: number;
    longitude: number;
  }>,
): Promise<void> {
  const db = await getDb();
  const current = await getCommunityUser(userId);
  if (!current) return;

  const nextBio = patch.bio !== undefined ? patch.bio : current.bio;
  const nextAttrs = patch.attributes !== undefined ? patch.attributes : current.attributes;
  const nextPhoto = patch.dog_photo_uri !== undefined ? patch.dog_photo_uri : current.dog_photo_uri;
  const nextStyle = patch.avatar_style !== undefined ? patch.avatar_style : current.avatar_style;
  const nextShare =
    patch.share_live_location !== undefined
      ? patch.share_live_location
      : current.share_live_location;
  const nextLat = patch.latitude !== undefined ? patch.latitude : current.latitude;
  const nextLng = patch.longitude !== undefined ? patch.longitude : current.longitude;

  await db.runAsync(
    `UPDATE community_users
     SET bio = ?, attributes_json = ?, dog_photo_uri = ?, avatar_style = ?, share_live_location = ?, latitude = ?, longitude = ?
     WHERE id = ?`,
    nextBio,
    JSON.stringify(nextAttrs),
    nextPhoto,
    nextStyle,
    nextShare ? 1 : 0,
    nextLat,
    nextLng,
    userId,
  );

  if (patch.avatar_style) {
    await syncAvatarStyleForUser(patch.avatar_style);
  }
  notifyCommunityChanged();
}

export async function getAcceptedFriendIds(userId: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<FriendshipRow>(
    `SELECT * FROM friendships
     WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)`,
    userId,
    userId,
  );
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.requester_id === userId) ids.add(row.addressee_id);
    if (row.addressee_id === userId) ids.add(row.requester_id);
  }
  return Array.from(ids);
}

export async function listFriendshipsForUser(userId: string): Promise<FriendWithRelation[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<FriendshipRow>(
    `SELECT * FROM friendships
     WHERE (requester_id = ? OR addressee_id = ?) AND status IN ('accepted', 'pending')
     ORDER BY created_at DESC`,
    userId,
    userId,
  );
  const allUsers = await listAllCommunityUsers();
  const userById = new Map(allUsers.map((u) => [u.id, u]));

  const results: FriendWithRelation[] = [];
  for (const row of rows) {
    const otherId = row.requester_id === userId ? row.addressee_id : row.requester_id;
    const otherUser = userById.get(otherId);
    if (!otherUser) continue;

    let direction: 'incoming' | 'outgoing' | 'accepted' = 'accepted';
    if (row.status === 'pending') {
      direction = row.addressee_id === userId ? 'incoming' : 'outgoing';
    }
    results.push({
      user: otherUser,
      friendshipId: row.id,
      status: row.status,
      direction,
    });
  }
  return results;
}

export async function listDiscoverableUsers(userId: string): Promise<CommunityUser[]> {
  const allUsers = await listAllCommunityUsers();
  const relations = await listFriendshipsForUser(userId);
  const relatedIds = new Set(relations.map((r) => r.user.id));
  relatedIds.add(userId);
  return allUsers.filter((u) => !relatedIds.has(u.id));
}

export async function acceptFriendship(friendshipId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE friendships SET status = 'accepted' WHERE id = ?`,
    friendshipId,
  );
  notifyCommunityChanged();
}

export async function rejectFriendship(friendshipId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM friendships WHERE id = ?`, friendshipId);
  notifyCommunityChanged();
}

export async function sendFriendRequest(requesterId: string, addresseeId: string): Promise<void> {
  const db = await getDb();
  const existing = await db.getFirstAsync<FriendshipRow>(
    `SELECT * FROM friendships
     WHERE (requester_id = ? AND addressee_id = ?)
        OR (requester_id = ? AND addressee_id = ?)`,
    requesterId,
    addresseeId,
    addresseeId,
    requesterId,
  );
  if (existing) {
    await db.runAsync(
      `UPDATE friendships SET requester_id = ?, addressee_id = ?, status = 'pending', created_at = ? WHERE id = ?`,
      requesterId,
      addresseeId,
      Date.now(),
      existing.id,
    );
  } else {
    await db.runAsync(
      `INSERT INTO friendships (id, requester_id, addressee_id, status, created_at)
       VALUES (?, ?, ?, 'pending', ?)`,
      `fr-${requesterId}-${addresseeId}`,
      requesterId,
      addresseeId,
      Date.now(),
    );
  }
  notifyCommunityChanged();
}

export async function listVisibleStoriesForUser(userId: string): Promise<SocialStoryWithUser[]> {
  const db = await getDb();
  const friendIds = await getAcceptedFriendIds(userId);
  const allowedIds = [userId, ...friendIds];
  const placeholders = allowedIds.map(() => '?').join(', ');

  return db.getAllAsync<SocialStoryWithUser>(
    `SELECT s.*, u.name AS user_name, u.handle AS user_handle, u.dog_name AS dog_name, u.dog_breed AS dog_breed
     FROM social_stories s
     JOIN community_users u ON u.id = s.user_id
     WHERE s.user_id IN (${placeholders})
     ORDER BY CASE WHEN s.user_id = ? THEN 0 ELSE 1 END, s.created_at DESC`,
    ...allowedIds,
    userId,
  );
}

export async function listVisiblePostsForUser(userId: string): Promise<SocialPostWithUser[]> {
  const db = await getDb();
  const friendIds = await getAcceptedFriendIds(userId);
  const allowedIds = [userId, ...friendIds];
  const placeholders = allowedIds.map(() => '?').join(', ');

  return db.getAllAsync<SocialPostWithUser>(
    `SELECT p.*, u.name AS user_name, u.handle AS user_handle, u.dog_name AS dog_name, u.dog_breed AS dog_breed, u.dog_age_years AS dog_age_years
     FROM social_posts p
     JOIN community_users u ON u.id = p.user_id
     WHERE p.user_id IN (${placeholders})
     ORDER BY p.created_at DESC`,
    ...allowedIds,
  );
}

export async function toggleSocialPostLike(postId: string): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ likes_count: number; liked_by_me: number }>(
    `SELECT likes_count, liked_by_me FROM social_posts WHERE id = ?`,
    postId,
  );
  if (!row) return;
  const nextLiked = row.liked_by_me === 1 ? 0 : 1;
  const nextCount = Math.max(0, row.likes_count + (nextLiked === 1 ? 1 : -1));
  await db.runAsync(
    `UPDATE social_posts SET liked_by_me = ?, likes_count = ? WHERE id = ?`,
    nextLiked,
    nextCount,
    postId,
  );
  notifyCommunityChanged();
}

export async function listVisibleLiveFriendsOnMap(userId: string): Promise<CommunityUser[]> {
  const db = await getDb();
  const friendIds = await getAcceptedFriendIds(userId);
  if (friendIds.length === 0) return [];
  const placeholders = friendIds.map(() => '?').join(', ');
  const rows = await db.getAllAsync<CommunityUserRow>(
    `SELECT * FROM community_users
     WHERE id IN (${placeholders}) AND share_live_location = 1`,
    ...friendIds,
  );
  return rows.map(mapCommunityUser);
}

export async function listReviewsForTargetUser(targetUserId: string): Promise<SocialReviewRow[]> {
  const db = await getDb();
  return db.getAllAsync<SocialReviewRow>(
    `SELECT * FROM social_reviews
     WHERE target_user_id = ?
     ORDER BY created_at DESC`,
    targetUserId,
  );
}

export async function toggleSocialReviewVisibility(reviewId: string): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ is_public: number }>(
    `SELECT is_public FROM social_reviews WHERE id = ?`,
    reviewId,
  );
  if (!row) return;
  const nextVal = row.is_public === 1 ? 0 : 1;
  await db.runAsync(
    `UPDATE social_reviews SET is_public = ? WHERE id = ?`,
    nextVal,
    reviewId,
  );
  notifyCommunityChanged();
}

// ---------------------------------------------------------------------------
// Seguridad de cuenta (Contraseña, 2FA y Sesiones activas)
// ---------------------------------------------------------------------------

const ACCOUNT_SECURITY_KEY = 'pawpals_account_security_v1';

export const DEFAULT_ACCOUNT_SECURITY: AccountSecurityState = {
  two_factor_enabled: false,
  password_last_changed: 'Hace 14 días',
  password_hash_hint: 'pawpals2026',
  sessions: [
    {
      id: 'sess-android-main',
      device_name: 'Android 14 · Pixel / Galaxy (Este dispositivo)',
      platform: 'Android APK · PawPals Nocturne',
      location_label: 'Almagro, Buenos Aires',
      last_active_label: 'Activo ahora',
      is_current: true,
    },
    {
      id: 'sess-web-chrome',
      device_name: 'Chrome en Linux Desktop',
      platform: 'Web Dashboard · Mapbox 3D',
      location_label: 'Caballito, Buenos Aires',
      last_active_label: 'Hace 2 horas',
      is_current: false,
    },
    {
      id: 'sess-tablet-ipad',
      device_name: 'Galaxy Tab S9',
      platform: 'Android Tablet',
      location_label: 'Palermo, Buenos Aires',
      last_active_label: 'Hace 3 días',
      is_current: false,
    },
  ],
};

export async function getAccountSecurityState(): Promise<AccountSecurityState> {
  return getUserSetting<AccountSecurityState>(ACCOUNT_SECURITY_KEY, DEFAULT_ACCOUNT_SECURITY);
}

export async function saveAccountSecurityState(state: AccountSecurityState): Promise<void> {
  await setUserSetting(ACCOUNT_SECURITY_KEY, state);
}
