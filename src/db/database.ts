import * as SQLite from 'expo-sqlite';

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
}

export interface WalkPhoto {
  id: string;
  walk_id: string;
  photo_uri: string;
  latitude: number;
  longitude: number;
  timestamp: number;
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

CREATE INDEX IF NOT EXISTS idx_route_points_walk ON route_points (walk_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_walk_photos_walk ON walk_photos (walk_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_walks_status ON walks (status, started_at);
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(SCHEMA);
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
    status: 'active',
  };
  await db.runAsync(
    `INSERT INTO walks (id, started_at, ended_at, distance_meters, duration_seconds, video_uri, status)
     VALUES (?, ?, NULL, 0, 0, NULL, 'active')`,
    walk.id,
    walk.started_at,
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
    `INSERT INTO route_points (walk_id, latitude, longitude, accuracy, timestamp)
     VALUES (?, ?, ?, ?, ?)`,
    point.walk_id,
    point.latitude,
    point.longitude,
    point.accuracy,
    point.timestamp,
  );
}

/** Última coordenada GPS válida (ya filtrada) del paseo. */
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
