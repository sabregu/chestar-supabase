/**
 * Capa de datos relacional conectada a Supabase para Chestar.
 *
 * Centraliza todas las operaciones sobre:
 * - Auth (`signIn`, `signUp`, `signOut`, `updateUser`)
 * - Tablas: `profiles`, `dogs`, `friendships`, `walks`, `social_posts`,
 *   `post_likes`, `social_stories`, `dog_reviews`, `live_locations`
 * - Storage: buckets `avatars`, `walk-media`, `recap-videos`
 * - Realtime: canales `live-dogs` (`live_locations`) y `friendships`
 *
 * El buffer local de GPS y fotos durante el paseo activo sigue residiendo en SQLite
 * (`src/db/database.ts`), y al finalizar/exportar se sincroniza a Supabase desde acá.
 */
import * as FileSystem from 'expo-file-system/legacy';
import type { RealtimeChannel } from '@supabase/supabase-js';

import {
  DEFAULT_AVATARS,
  type SelectedAvatars,
} from '@/constants/avatars';
import {
  getRoutePoints,
  getUserSetting,
  getWalk,
  getWalkEvents,
  getWalkMatchedRoute,
  getWalkPhotos,
  notifyCommunityChanged,
  setSelectedAvatars,
  setUserSetting,
  type AvatarStyleId,
} from '@/db/database';
import { supabase } from '@/lib/supabase';
import { formatPaceMinKm } from '@/services/apiContract';
import type { AccentColorId, ThemeMode } from '@/theme/theme';

// ---------------------------------------------------------------------------
// Tipos relacionales (espejan supabase/schema.sql)
// ---------------------------------------------------------------------------

export interface ProfileRow {
  id: string;
  name: string;
  handle: string;
  avatar_url: string | null;
  emergency_contact: string | null;
  visibility_in_map: boolean;
  theme_mode: ThemeMode;
  accent_color: AccentColorId;
  created_at: string;
}

export interface DogRow {
  id: string;
  owner_id: string;
  name: string;
  breed: string | null;
  age: number | null;
  weight_kg: number | null;
  bio: string | null;
  temperament: string[];
  vaccinated: boolean;
  has_chip: boolean;
  microchip_id?: string | null;
  avatar_preset: AvatarStyleId;
  photo_url: string | null;
  created_at: string;
}

export interface ProfileWithDog {
  profile: ProfileRow;
  dog: DogRow | null;
  email?: string;
}

export type CloudFriendshipStatus = 'pending' | 'accepted' | 'blocked';

export interface FriendshipRecord {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: CloudFriendshipStatus;
  created_at: string;
}

export interface FriendRelation {
  friendshipId: string;
  status: CloudFriendshipStatus;
  direction: 'incoming' | 'outgoing' | 'accepted';
  other: ProfileWithDog;
}

export interface WalkCloudEvent {
  id?: string;
  type: 'water' | 'pee_poop' | 'dog_interaction';
  lat: number;
  lng: number;
  timestamp: number;
  note?: string;
}

export interface WalkCloudRecord {
  id: string;
  user_id: string;
  dog_id: string | null;
  distance_km: number;
  duration_seconds: number;
  avg_pace: string | null;
  calories_burned: number;
  route_geojson: {
    type: 'LineString';
    coordinates: [number, number][];
  } | null;
  events: WalkCloudEvent[];
  video_url: string | null;
  photo_urls?: string[];
  created_at: string;
}

export type MediaType = 'photo' | 'recap_video';

export interface SocialPostFeedItem {
  id: string;
  author_id: string;
  dog_id: string | null;
  walk_id: string | null;
  media_url: string | null;
  media_type: MediaType;
  caption: string | null;
  park_name: string | null;
  created_at: string;
  author: ProfileWithDog;
  walk: WalkCloudRecord | null;
  likes_count: number;
  liked_by_me: boolean;
}

export interface SocialStoryFeedItem {
  id: string;
  author_id: string;
  dog_id: string | null;
  media_url: string;
  media_type: MediaType;
  park_name: string | null;
  expires_at: string;
  created_at: string;
  author: ProfileWithDog;
}

export interface DogReviewRecord {
  id: string;
  dog_id: string;
  reviewer_id: string;
  rating: number;
  comment: string | null;
  is_visible: boolean;
  created_at: string;
  reviewer: ProfileWithDog | null;
}

export interface LiveLocationRecord {
  user_id: string;
  dog_id: string | null;
  lat: number;
  lng: number;
  heading: number;
  is_walking: boolean;
  updated_at: string;
  owner: ProfileWithDog | null;
}

export interface SignUpPayload {
  name: string;
  handle: string;
  email: string;
  password: string;
  dogName: string;
  dogBreed: string;
  dogAge: number;
}

export type StorageBucket = 'avatars' | 'walk-media' | 'recap-videos';

// ---------------------------------------------------------------------------
// Helpers de formato y utilidades
// ---------------------------------------------------------------------------

export function sanitizeHandle(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '');
  return cleaned.slice(0, 30);
}

export function formatHandle(handle: string): string {
  const clean = sanitizeHandle(handle);
  return clean ? `@${clean}` : '@chestar';
}

export function formatRelativeTimeEs(isoDate: string): string {
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return 'Recién';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Recién';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Hace ${hrs} h`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Ayer';
  if (days < 7) return `Hace ${days} días`;
  const weeks = Math.floor(days / 7);
  return weeks === 1 ? 'Hace 1 semana' : `Hace ${weeks} semanas`;
}

export function avatarPresetToPair(preset?: string | null): SelectedAvatars {
  const styleToPair: Record<AvatarStyleId, SelectedAvatars> = {
    clasico: { humanId: 'human-walker', dogId: 'dog-golden' },
    bandana: { humanId: 'human-walker', dogId: 'dog-bulldog' },
    deportivo: { humanId: 'human-hoodie', dogId: 'dog-husky' },
    aventura: { humanId: 'human-explorer', dogId: 'dog-dachshund' },
  };
  if (preset && preset in styleToPair) {
    return styleToPair[preset as AvatarStyleId];
  }
  return DEFAULT_AVATARS;
}

export async function syncAvatarPresetToLocal(preset?: string | null): Promise<void> {
  await setSelectedAvatars(avatarPresetToPair(preset));
}

function normalizeAvatarPreset(val?: string | null): AvatarStyleId {
  if (val === 'clasico' || val === 'bandana' || val === 'deportivo' || val === 'aventura') {
    return val;
  }
  return 'bandana';
}

function mapProfileRow(raw: Record<string, unknown>): ProfileRow {
  return {
    id: String(raw.id),
    name: String(raw.name ?? ''),
    handle: String(raw.handle ?? ''),
    avatar_url: (raw.avatar_url as string | null) ?? null,
    emergency_contact: (raw.emergency_contact as string | null) ?? null,
    visibility_in_map: raw.visibility_in_map !== false,
    theme_mode:
      raw.theme_mode === 'light' || raw.theme_mode === 'system' ? raw.theme_mode : 'dark',
    accent_color:
      raw.accent_color === 'crimson' || raw.accent_color === 'purple'
        ? raw.accent_color
        : 'orange',
    created_at: String(raw.created_at ?? new Date().toISOString()),
  };
}

function mapDogRow(raw: Record<string, unknown>): DogRow {
  const tempRaw = raw.temperament;
  const temperament = Array.isArray(tempRaw) ? tempRaw.map(String) : [];
  return {
    id: String(raw.id),
    owner_id: String(raw.owner_id),
    name: String(raw.name ?? 'Mi Perro'),
    breed: (raw.breed as string | null) ?? null,
    age: raw.age != null ? Number(raw.age) : null,
    weight_kg: raw.weight_kg != null ? Number(raw.weight_kg) : null,
    bio: (raw.bio as string | null) ?? null,
    temperament,
    vaccinated: Boolean(raw.vaccinated),
    has_chip: Boolean(raw.has_chip),
    microchip_id: (raw.microchip_id as string | null) ?? null,
    avatar_preset: normalizeAvatarPreset(raw.avatar_preset as string | null),
    photo_url: (raw.photo_url as string | null) ?? null,
    created_at: String(raw.created_at ?? new Date().toISOString()),
  };
}

// Decodificador Base64 -> Uint8Array puro JS (sin depender de Buffer en RN)
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Uint8Array(256);
for (let i = 0; i < B64_CHARS.length; i++) {
  B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/[\r\n=]/g, '');
  const byteLength = Math.floor((clean.length * 3) / 4);
  const bytes = new Uint8Array(byteLength);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const e1 = B64_LOOKUP[clean.charCodeAt(i)];
    const e2 = B64_LOOKUP[clean.charCodeAt(i + 1)];
    const e3 = i + 2 < clean.length ? B64_LOOKUP[clean.charCodeAt(i + 2)] : 0;
    const e4 = i + 3 < clean.length ? B64_LOOKUP[clean.charCodeAt(i + 3)] : 0;
    bytes[p++] = (e1 << 2) | (e2 >> 4);
    if (p < byteLength) bytes[p++] = ((e2 & 15) << 4) | (e3 >> 2);
    if (p < byteLength) bytes[p++] = ((e3 & 3) << 6) | e4;
  }
  return bytes;
}

function guessContentTypeAndExt(
  uri: string,
  fallbackType: 'image' | 'video',
): { contentType: string; ext: string } {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.png')) return { contentType: 'image/png', ext: 'png' };
  if (lower.endsWith('.webp')) return { contentType: 'image/webp', ext: 'webp' };
  if (lower.endsWith('.mp4')) return { contentType: 'video/mp4', ext: 'mp4' };
  if (lower.endsWith('.mov')) return { contentType: 'video/quicktime', ext: 'mov' };
  if (fallbackType === 'video') return { contentType: 'video/mp4', ext: 'mp4' };
  return { contentType: 'image/jpeg', ext: 'jpg' };
}

/**
 * Sube un archivo local (`file://` o `content://`) al bucket indicado de Supabase Storage
 * bajo la carpeta `<userId>/<fileName>` (compatible con las políticas RLS de Storage).
 */
export async function uploadFileToStorage(params: {
  bucket: StorageBucket;
  localUri: string;
  filePrefix: string;
  kind: 'image' | 'video';
}): Promise<string> {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error('Debés iniciar sesión para subir archivos.');
  }

  // Si ya es una URL remota (por ej. ya subida a Supabase), devolverla directamente.
  if (params.localUri.startsWith('http://') || params.localUri.startsWith('https://')) {
    return params.localUri;
  }

  const { contentType, ext } = guessContentTypeAndExt(params.localUri, params.kind);
  const base64 = await FileSystem.readAsStringAsync(params.localUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = base64ToUint8Array(base64);
  const uniqueName = `${params.filePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const storagePath = `${user.id}/${uniqueName}`;

  const { error: uploadError } = await supabase.storage
    .from(params.bucket)
    .upload(storagePath, bytes, {
      contentType,
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`Error al subir a ${params.bucket}: ${uploadError.message}`);
  }

  const { data } = supabase.storage.from(params.bucket).getPublicUrl(storagePath);
  return data.publicUrl;
}

// ---------------------------------------------------------------------------
// Autenticación
// ---------------------------------------------------------------------------

export async function signInWithEmail(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function signUpWithProfileAndDog(payload: SignUpPayload): Promise<{
  userId: string;
  needsEmailConfirmation: boolean;
}> {
  const cleanHandle = sanitizeHandle(payload.handle);
  if (cleanHandle.length < 2) {
    throw new Error('Elegí un @usuario válido (mínimo 2 letras o números).');
  }

  // Verificar disponibilidad de handle antes de crear el usuario (si la RPC existe).
  try {
    const { data: available, error: rpcErr } = await supabase.rpc('is_handle_available', {
      p_handle: cleanHandle,
    });
    if (!rpcErr && available === false) {
      throw new Error(`El @${cleanHandle} ya está en uso. Probá con otro.`);
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes('ya está en uso')) {
      throw e;
    }
  }

  const { data, error } = await supabase.auth.signUp({
    email: payload.email.trim().toLowerCase(),
    password: payload.password,
    options: {
      data: {
        name: payload.name.trim(),
        handle: cleanHandle,
        dog_name: payload.dogName.trim(),
        dog_breed: payload.dogBreed.trim(),
        dog_age: String(payload.dogAge),
      },
    },
  });

  if (error) throw error;
  if (!data.user) {
    throw new Error('No se pudo crear la cuenta en Supabase.');
  }

  // Si la sesión ya quedó activa (sin confirmación de email obligatoria),
  // aseguramos los registros en `profiles` y `dogs` por si el trigger aún no corrió.
  if (data.session) {
    const userId = data.user.id;
    await supabase
      .from('profiles')
      .upsert(
        {
          id: userId,
          name: payload.name.trim(),
          handle: cleanHandle,
        },
        { onConflict: 'id' },
      );

    const { data: existingDogs } = await supabase
      .from('dogs')
      .select('id')
      .eq('owner_id', userId)
      .limit(1);

    if (!existingDogs || existingDogs.length === 0) {
      await supabase.from('dogs').insert({
        owner_id: userId,
        name: payload.dogName.trim(),
        breed: payload.dogBreed.trim() || null,
        age: Number.isFinite(payload.dogAge) ? payload.dogAge : null,
        bio: `¡Hola! Soy ${payload.dogName.trim()}, listo para pasear con Chestar.`,
        temperament: ['Amigable', 'Juguetón'],
        avatar_preset: 'bandana',
      });
    }
  }

  return {
    userId: data.user.id,
    needsEmailConfirmation: !data.session,
  };
}

export async function signOutUser(): Promise<void> {
  try {
    await deleteMyLiveLocation();
  } catch {
    // best effort
  }
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function updateAuthPassword(newPassword: string): Promise<void> {
  if (newPassword.trim().length < 6) {
    throw new Error('La nueva contraseña debe tener al menos 6 caracteres.');
  }
  const { error } = await supabase.auth.updateUser({ password: newPassword.trim() });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Perfiles y Perros (profiles & dogs)
// ---------------------------------------------------------------------------

async function hydrateProfilesWithDogs(userIds: string[]): Promise<Map<string, ProfileWithDog>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, ProfileWithDog>();
  if (uniqueIds.length === 0) return map;

  const [{ data: profilesData }, { data: dogsData }] = await Promise.all([
    supabase.from('profiles').select('*').in('id', uniqueIds),
    supabase
      .from('dogs')
      .select('*')
      .in('owner_id', uniqueIds)
      .order('created_at', { ascending: true }),
  ]);

  const primaryDogByOwner = new Map<string, DogRow>();
  for (const rawDog of (dogsData ?? []) as Record<string, unknown>[]) {
    const dog = mapDogRow(rawDog);
    if (!primaryDogByOwner.has(dog.owner_id)) {
      primaryDogByOwner.set(dog.owner_id, dog);
    }
  }

  for (const rawProf of (profilesData ?? []) as Record<string, unknown>[]) {
    const profile = mapProfileRow(rawProf);
    map.set(profile.id, {
      profile,
      dog: primaryDogByOwner.get(profile.id) ?? null,
    });
  }

  return map;
}

export async function getCurrentUserBundle(): Promise<ProfileWithDog | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user ?? (await supabase.auth.getUser()).data.user;
  if (!user) return null;

  let { data: profData, error: profErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (profErr) {
    throw new Error(`No se pudo leer tu perfil en Supabase: ${profErr.message}`);
  }

  // Si el usuario existe en auth pero aún no tiene fila en `profiles`, la creamos.
  if (!profData) {
    const meta = (user.user_metadata ?? {}) as Record<string, string | undefined>;
    const baseHandle =
      sanitizeHandle(meta.handle ?? (user.email?.split('@')[0] ?? 'tutor')) ||
      `tutor${user.id.slice(0, 6)}`;
    const { data: inserted, error: insertProfErr } = await supabase
      .from('profiles')
      .upsert(
        {
          id: user.id,
          name: meta.name?.trim() || user.email?.split('@')[0] || 'Tutor',
          handle: baseHandle,
        },
        { onConflict: 'id' },
      )
      .select('*')
      .single();
    if (insertProfErr) {
      throw new Error(`No se pudo crear tu perfil en Supabase: ${insertProfErr.message}`);
    }
    profData = inserted;
  }

  if (!profData) return null;

  let { data: dogsData, error: dogsErr } = await supabase
    .from('dogs')
    .select('*')
    .eq('owner_id', user.id)
    .order('created_at', { ascending: true })
    .limit(1);

  if (dogsErr) {
    throw new Error(`No se pudo leer tu perro en Supabase: ${dogsErr.message}`);
  }

  if (!dogsData || dogsData.length === 0) {
    const meta = (user.user_metadata ?? {}) as Record<string, string | undefined>;
    const dogName = meta.dog_name?.trim() || 'Mi Perro';
    const dogBreed = meta.dog_breed?.trim() || 'Mestizo';
    const dogAge = meta.dog_age ? Number.parseInt(meta.dog_age, 10) : 2;
    const { data: createdDog, error: createDogErr } = await supabase
      .from('dogs')
      .insert({
        owner_id: user.id,
        name: dogName,
        breed: dogBreed,
        age: Number.isFinite(dogAge) ? dogAge : 2,
        bio: `Listo para explorar plazas y parques con Chestar.`,
        temperament: ['Amigable', 'Juguetón'],
        avatar_preset: 'bandana',
      })
      .select('*')
      .single();
    if (createDogErr) {
      throw new Error(`No se pudo crear la ficha de tu perro: ${createDogErr.message}`);
    }
    if (createdDog) {
      dogsData = [createdDog];
    }
  }

  const profile = mapProfileRow(profData as Record<string, unknown>);
  const dog =
    dogsData && dogsData[0] ? mapDogRow(dogsData[0] as Record<string, unknown>) : null;

  if (dog?.avatar_preset) {
    syncAvatarPresetToLocal(dog.avatar_preset).catch(() => undefined);
  }

  return {
    profile,
    dog,
    email: user.email ?? '',
  };
}

export async function updateMyProfile(
  patch: Partial<{
    name: string;
    handle: string;
    avatar_url: string | null;
    emergency_contact: string | null;
    visibility_in_map: boolean;
    theme_mode: ThemeMode;
    accent_color: AccentColorId;
  }>,
): Promise<ProfileRow | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const cleanPatch: Record<string, unknown> = { ...patch };
  if (typeof patch.handle === 'string') {
    cleanPatch.handle = sanitizeHandle(patch.handle);
  }

  const { data, error } = await supabase
    .from('profiles')
    .update(cleanPatch)
    .eq('id', user.id)
    .select('*')
    .single();

  if (error) throw error;

  if (patch.visibility_in_map === false) {
    await deleteMyLiveLocation().catch(() => undefined);
  }

  notifyCommunityChanged();
  return mapProfileRow(data as Record<string, unknown>);
}

export async function updateMyDog(
  dogId: string,
  patch: Partial<{
    name: string;
    breed: string | null;
    age: number | null;
    weight_kg: number | null;
    bio: string | null;
    temperament: string[];
    vaccinated: boolean;
    has_chip: boolean;
    microchip_id: string | null;
    avatar_preset: AvatarStyleId;
    photo_url: string | null;
  }>,
): Promise<DogRow> {
  const { data, error } = await supabase
    .from('dogs')
    .update(patch)
    .eq('id', dogId)
    .select('*')
    .single();

  if (error) throw error;

  if (patch.avatar_preset) {
    await syncAvatarPresetToLocal(patch.avatar_preset);
  }
  notifyCommunityChanged();
  return mapDogRow(data as Record<string, unknown>);
}

export async function uploadDogAvatar(dogId: string, localUri: string): Promise<string> {
  const publicUrl = await uploadFileToStorage({
    bucket: 'avatars',
    localUri,
    filePrefix: `dog-${dogId}`,
    kind: 'image',
  });

  await Promise.all([
    updateMyDog(dogId, { photo_url: publicUrl }),
    updateMyProfile({ avatar_url: publicUrl }),
  ]);

  return publicUrl;
}

// ---------------------------------------------------------------------------
// Amistades y Buscador de Usuarios (friendships)
// ---------------------------------------------------------------------------

export async function getAcceptedFriendIdsCloud(userId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('friendships')
    .select('requester_id, addressee_id')
    .eq('status', 'accepted')
    .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);

  if (error || !data) return [];
  const ids = new Set<string>();
  for (const row of data) {
    if (row.requester_id === userId) ids.add(row.addressee_id);
    if (row.addressee_id === userId) ids.add(row.requester_id);
  }
  return Array.from(ids);
}

export async function listFriendshipsCloud(): Promise<FriendRelation[]> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from('friendships')
    .select('*')
    .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`)
    .in('status', ['pending', 'accepted'])
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  const otherIds = data.map((row) =>
    row.requester_id === user.id ? row.addressee_id : row.requester_id,
  );
  const profilesMap = await hydrateProfilesWithDogs(otherIds);

  const relations: FriendRelation[] = [];
  for (const row of data as FriendshipRecord[]) {
    const otherId = row.requester_id === user.id ? row.addressee_id : row.requester_id;
    const other = profilesMap.get(otherId);
    if (!other) continue;
    let direction: 'incoming' | 'outgoing' | 'accepted' = 'accepted';
    if (row.status === 'pending') {
      direction = row.addressee_id === user.id ? 'incoming' : 'outgoing';
    }
    relations.push({
      friendshipId: row.id,
      status: row.status,
      direction,
      other,
    });
  }
  return relations;
}

export async function searchUsersCloud(query: string = ''): Promise<ProfileWithDog[]> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const q = query.trim().replace(/^@/, '');
  const { data: existingRels } = await supabase
    .from('friendships')
    .select('requester_id, addressee_id')
    .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`);

  const excludedIds = new Set<string>([user.id]);
  for (const rel of existingRels ?? []) {
    excludedIds.add(rel.requester_id);
    excludedIds.add(rel.addressee_id);
  }

  let matchedUserIds: string[] = [];
  if (q.length > 0) {
    const pattern = `%${q}%`;
    const [{ data: byProfile }, { data: byDog }] = await Promise.all([
      supabase
        .from('profiles')
        .select('id')
        .or(`name.ilike.${pattern},handle.ilike.${pattern}`)
        .limit(25),
      supabase
        .from('dogs')
        .select('owner_id')
        .or(`name.ilike.${pattern},breed.ilike.${pattern}`)
        .limit(25),
    ]);
    const idSet = new Set<string>();
    for (const r of byProfile ?? []) idSet.add(String(r.id));
    for (const r of byDog ?? []) idSet.add(String(r.owner_id));
    matchedUserIds = Array.from(idSet).filter((id) => !excludedIds.has(id));
  } else {
    const { data: recentProfiles } = await supabase
      .from('profiles')
      .select('id')
      .order('created_at', { ascending: false })
      .limit(25);
    matchedUserIds = (recentProfiles ?? [])
      .map((r) => String(r.id))
      .filter((id) => !excludedIds.has(id));
  }

  const hydrated = await hydrateProfilesWithDogs(matchedUserIds);
  return matchedUserIds
    .map((id) => hydrated.get(id))
    .filter((item): item is ProfileWithDog => Boolean(item));
}

export async function sendFriendRequestCloud(addresseeId: string): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Sesión no iniciada.');

  const { error } = await supabase.from('friendships').insert({
    requester_id: user.id,
    addressee_id: addresseeId,
    status: 'pending',
  });
  if (error) {
    if (error.code === '23505') {
      throw new Error('Ya existe una solicitud o amistad con esta persona.');
    }
    throw error;
  }
  notifyCommunityChanged();
}

export async function acceptFriendshipCloud(friendshipId: string): Promise<void> {
  const { error } = await supabase
    .from('friendships')
    .update({ status: 'accepted' })
    .eq('id', friendshipId);
  if (error) throw error;
  notifyCommunityChanged();
}

export async function rejectFriendshipCloud(friendshipId: string): Promise<void> {
  const { error } = await supabase.from('friendships').delete().eq('id', friendshipId);
  if (error) throw error;
  notifyCommunityChanged();
}

let realtimeChannelSeq = 0;

export function subscribeFriendshipsRealtime(
  userId: string,
  onChange: () => void,
): () => void {
  const topic = `friendships-${userId}-${++realtimeChannelSeq}`;
  const channel: RealtimeChannel = supabase
    .channel(topic)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'friendships' },
      (payload) => {
        const nextRow = payload.new as Partial<FriendshipRecord> | null;
        const oldRow = payload.old as Partial<FriendshipRecord> | null;
        if (
          nextRow?.requester_id === userId ||
          nextRow?.addressee_id === userId ||
          oldRow?.requester_id === userId ||
          oldRow?.addressee_id === userId
        ) {
          onChange();
        }
      },
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel).catch(() => undefined);
  };
}

// ---------------------------------------------------------------------------
// Paseos (walks): sincronización SQLite -> Supabase + Storage
// ---------------------------------------------------------------------------

const WALK_SYNC_MAP_KEY = 'supabase_walk_sync_map_v1';

interface WalkSyncMeta {
  cloudWalkId: string;
  videoUrl: string | null;
  photoUrls: string[];
}

export async function getSyncedWalkMeta(localWalkId: string): Promise<WalkSyncMeta | null> {
  const map = await getUserSetting<Record<string, WalkSyncMeta>>(WALK_SYNC_MAP_KEY, {});
  return map[localWalkId] ?? null;
}

async function saveSyncedWalkMeta(localWalkId: string, meta: WalkSyncMeta): Promise<void> {
  const map = await getUserSetting<Record<string, WalkSyncMeta>>(WALK_SYNC_MAP_KEY, {});
  await setUserSetting(WALK_SYNC_MAP_KEY, { ...map, [localWalkId]: meta });
}

/**
 * Sube fotos locales al bucket `walk-media`, el MP4 3D al bucket `recap-videos`
 * y guarda/actualiza el registro relacional en `public.walks`.
 */
export async function syncCompletedWalkToSupabase(
  localWalkId: string,
  options?: { localVideoUri?: string | null },
): Promise<WalkCloudRecord> {
  const bundle = await getCurrentUserBundle();
  if (!bundle) {
    throw new Error('Iniciá sesión para guardar tu paseo en la nube.');
  }

  const [walk, points, matchedCoords, photos, events] = await Promise.all([
    getWalk(localWalkId),
    getRoutePoints(localWalkId),
    getWalkMatchedRoute(localWalkId),
    getWalkPhotos(localWalkId),
    getWalkEvents(localWalkId),
  ]);

  if (!walk) {
    throw new Error('No se encontró el paseo local en SQLite.');
  }

  const existingMeta = await getSyncedWalkMeta(localWalkId);

  // 1. Subir fotos del paseo a `walk-media` (si aún no se subieron)
  const photoUrls: string[] = [...(existingMeta?.photoUrls ?? [])];
  if (photoUrls.length === 0 && photos.length > 0) {
    for (const p of photos) {
      try {
        const url = await uploadFileToStorage({
          bucket: 'walk-media',
          localUri: p.photo_uri,
          filePrefix: `walk-${localWalkId}-photo`,
          kind: 'image',
        });
        photoUrls.push(url);
      } catch (e) {
        console.warn('[syncWalk] foto omitida:', e);
      }
    }
  }

  // 2. Subir video MP4 3D a `recap-videos` (si hay archivo local)
  let videoUrl: string | null = existingMeta?.videoUrl ?? null;
  const candidateVideo = options?.localVideoUri ?? walk.video_uri;
  if (candidateVideo && !videoUrl) {
    videoUrl = await uploadFileToStorage({
      bucket: 'recap-videos',
      localUri: candidateVideo,
      filePrefix: `recap-${localWalkId}`,
      kind: 'video',
    });
  }

  const distanceKm = Number((walk.distance_meters / 1000).toFixed(3));
  const durationSeconds = Math.max(0, walk.duration_seconds);
  const avgPace = formatPaceMinKm(distanceKm, durationSeconds);
  const caloriesBurned = Math.max(12, Math.round(distanceKm * 62));

  const coords: [number, number][] =
    matchedCoords && matchedCoords.length >= 2
      ? matchedCoords
      : points.map((pt) => [pt.longitude, pt.latitude]);

  const routeGeoJson =
    coords.length >= 2 ? { type: 'LineString' as const, coordinates: coords } : null;

  const eventsJson: WalkCloudEvent[] = events.map((ev) => ({
    id: ev.id,
    type: ev.event_type,
    lat: ev.latitude,
    lng: ev.longitude,
    timestamp: ev.timestamp,
    note: ev.note,
  }));

  const rowPayload = {
    user_id: bundle.profile.id,
    dog_id: bundle.dog?.id ?? null,
    distance_km: distanceKm,
    duration_seconds: durationSeconds,
    avg_pace: avgPace,
    calories_burned: caloriesBurned,
    route_geojson: routeGeoJson,
    events: eventsJson,
    video_url: videoUrl,
    photo_urls: photoUrls,
  };

  let savedRow: Record<string, unknown>;
  if (existingMeta?.cloudWalkId) {
    const { data, error } = await supabase
      .from('walks')
      .update(rowPayload)
      .eq('id', existingMeta.cloudWalkId)
      .select('*')
      .single();
    if (error) {
      // Si el registro fue borrado en remoto, insertar de nuevo
      const { data: inserted, error: insErr } = await supabase
        .from('walks')
        .insert(rowPayload)
        .select('*')
        .single();
      if (insErr) throw insErr;
      savedRow = inserted as Record<string, unknown>;
    } else {
      savedRow = data as Record<string, unknown>;
    }
  } else {
    const { data, error } = await supabase
      .from('walks')
      .insert(rowPayload)
      .select('*')
      .single();
    if (error) throw error;
    savedRow = data as Record<string, unknown>;
  }

  const record: WalkCloudRecord = {
    id: String(savedRow.id),
    user_id: String(savedRow.user_id),
    dog_id: (savedRow.dog_id as string | null) ?? null,
    distance_km: Number(savedRow.distance_km ?? 0),
    duration_seconds: Number(savedRow.duration_seconds ?? 0),
    avg_pace: (savedRow.avg_pace as string | null) ?? null,
    calories_burned: Number(savedRow.calories_burned ?? 0),
    route_geojson: (savedRow.route_geojson as WalkCloudRecord['route_geojson']) ?? null,
    events: Array.isArray(savedRow.events) ? (savedRow.events as WalkCloudEvent[]) : [],
    video_url: (savedRow.video_url as string | null) ?? null,
    photo_urls: Array.isArray(savedRow.photo_urls) ? (savedRow.photo_urls as string[]) : [],
    created_at: String(savedRow.created_at ?? new Date().toISOString()),
  };

  await saveSyncedWalkMeta(localWalkId, {
    cloudWalkId: record.id,
    videoUrl: record.video_url,
    photoUrls: record.photo_urls ?? [],
  });

  notifyCommunityChanged();
  return record;
}

export async function listMyCloudWalks(): Promise<WalkCloudRecord[]> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from('walks')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(30);

  if (error || !data) return [];
  return data.map((row) => ({
    id: String(row.id),
    user_id: String(row.user_id),
    dog_id: (row.dog_id as string | null) ?? null,
    distance_km: Number(row.distance_km ?? 0),
    duration_seconds: Number(row.duration_seconds ?? 0),
    avg_pace: (row.avg_pace as string | null) ?? null,
    calories_burned: Number(row.calories_burned ?? 0),
    route_geojson: (row.route_geojson as WalkCloudRecord['route_geojson']) ?? null,
    events: Array.isArray(row.events) ? (row.events as WalkCloudEvent[]) : [],
    video_url: (row.video_url as string | null) ?? null,
    photo_urls: Array.isArray(row.photo_urls) ? (row.photo_urls as string[]) : [],
    created_at: String(row.created_at ?? new Date().toISOString()),
  }));
}

// ---------------------------------------------------------------------------
// Feed Social (`social_posts` & `post_likes`)
// ---------------------------------------------------------------------------

export async function listFeedPostsCloud(): Promise<SocialPostFeedItem[]> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const friendIds = await getAcceptedFriendIdsCloud(user.id);
  const allowedAuthorIds = [user.id, ...friendIds];

  const { data: postsData, error } = await supabase
    .from('social_posts')
    .select('*')
    .in('author_id', allowedAuthorIds)
    .order('created_at', { ascending: false })
    .limit(40);

  if (error || !postsData || postsData.length === 0) return [];

  const postIds = postsData.map((p) => String(p.id));
  const authorIds = postsData.map((p) => String(p.author_id));
  const walkIds = postsData
    .map((p) => p.walk_id as string | null)
    .filter((id): id is string => Boolean(id));

  const [authorsMap, likesRes, walksRes] = await Promise.all([
    hydrateProfilesWithDogs(authorIds),
    supabase.from('post_likes').select('post_id, user_id').in('post_id', postIds),
    walkIds.length > 0
      ? supabase.from('walks').select('*').in('id', walkIds)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
  ]);

  const likesCountMap = new Map<string, number>();
  const likedByMeSet = new Set<string>();
  for (const l of likesRes.data ?? []) {
    const pid = String(l.post_id);
    likesCountMap.set(pid, (likesCountMap.get(pid) ?? 0) + 1);
    if (l.user_id === user.id) likedByMeSet.add(pid);
  }

  const walkMap = new Map<string, WalkCloudRecord>();
  for (const w of (walksRes.data ?? []) as Record<string, unknown>[]) {
    walkMap.set(String(w.id), {
      id: String(w.id),
      user_id: String(w.user_id),
      dog_id: (w.dog_id as string | null) ?? null,
      distance_km: Number(w.distance_km ?? 0),
      duration_seconds: Number(w.duration_seconds ?? 0),
      avg_pace: (w.avg_pace as string | null) ?? null,
      calories_burned: Number(w.calories_burned ?? 0),
      route_geojson: (w.route_geojson as WalkCloudRecord['route_geojson']) ?? null,
      events: Array.isArray(w.events) ? (w.events as WalkCloudEvent[]) : [],
      video_url: (w.video_url as string | null) ?? null,
      photo_urls: Array.isArray(w.photo_urls) ? (w.photo_urls as string[]) : [],
      created_at: String(w.created_at ?? new Date().toISOString()),
    });
  }

  const items: SocialPostFeedItem[] = [];
  for (const row of postsData) {
    const author = authorsMap.get(String(row.author_id));
    if (!author) continue;
    const id = String(row.id);
    items.push({
      id,
      author_id: String(row.author_id),
      dog_id: (row.dog_id as string | null) ?? null,
      walk_id: (row.walk_id as string | null) ?? null,
      media_url: (row.media_url as string | null) ?? null,
      media_type: row.media_type === 'recap_video' ? 'recap_video' : 'photo',
      caption: (row.caption as string | null) ?? null,
      park_name: (row.park_name as string | null) ?? null,
      created_at: String(row.created_at ?? new Date().toISOString()),
      author,
      walk: row.walk_id ? walkMap.get(String(row.walk_id)) ?? null : null,
      likes_count: likesCountMap.get(id) ?? 0,
      liked_by_me: likedByMeSet.has(id),
    });
  }
  return items;
}

export async function createSocialPostCloud(params: {
  walkId?: string | null;
  localMediaUri?: string | null;
  mediaUrl?: string | null;
  mediaType: MediaType;
  caption: string;
  parkName?: string | null;
}): Promise<void> {
  const bundle = await getCurrentUserBundle();
  if (!bundle) throw new Error('Iniciá sesión para publicar.');

  let finalMediaUrl = params.mediaUrl ?? null;
  if (!finalMediaUrl && params.localMediaUri) {
    finalMediaUrl = await uploadFileToStorage({
      bucket: params.mediaType === 'recap_video' ? 'recap-videos' : 'walk-media',
      localUri: params.localMediaUri,
      filePrefix: params.mediaType === 'recap_video' ? 'post-recap' : 'post-photo',
      kind: params.mediaType === 'recap_video' ? 'video' : 'image',
    });
  }

  const { error } = await supabase.from('social_posts').insert({
    author_id: bundle.profile.id,
    dog_id: bundle.dog?.id ?? null,
    walk_id: params.walkId ?? null,
    media_url: finalMediaUrl,
    media_type: params.mediaType,
    caption: params.caption.trim(),
    park_name: params.parkName?.trim() || 'Buenos Aires',
  });
  if (error) throw error;
  notifyCommunityChanged();
}

export async function togglePostLikeCloud(postId: string, currentlyLiked: boolean): Promise<boolean> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Sesión no iniciada.');

  if (currentlyLiked) {
    const { error } = await supabase
      .from('post_likes')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', user.id);
    if (error) throw error;
    notifyCommunityChanged();
    return false;
  } else {
    const { error } = await supabase
      .from('post_likes')
      .upsert({ post_id: postId, user_id: user.id }, { onConflict: 'post_id,user_id' });
    if (error) throw error;
    notifyCommunityChanged();
    return true;
  }
}

// ---------------------------------------------------------------------------
// Historias 24 hs (`social_stories`)
// ---------------------------------------------------------------------------

export async function listActiveStoriesCloud(): Promise<SocialStoryFeedItem[]> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const friendIds = await getAcceptedFriendIdsCloud(user.id);
  const allowedAuthorIds = [user.id, ...friendIds];
  const nowIso = new Date().toISOString();

  const { data: storiesData, error } = await supabase
    .from('social_stories')
    .select('*')
    .in('author_id', allowedAuthorIds)
    .gt('expires_at', nowIso)
    .order('created_at', { ascending: false })
    .limit(40);

  if (error || !storiesData || storiesData.length === 0) return [];

  const authorsMap = await hydrateProfilesWithDogs(storiesData.map((s) => String(s.author_id)));
  const items: SocialStoryFeedItem[] = [];
  for (const row of storiesData) {
    const author = authorsMap.get(String(row.author_id));
    if (!author) continue;
    items.push({
      id: String(row.id),
      author_id: String(row.author_id),
      dog_id: (row.dog_id as string | null) ?? null,
      media_url: String(row.media_url),
      media_type: row.media_type === 'recap_video' ? 'recap_video' : 'photo',
      park_name: (row.park_name as string | null) ?? null,
      expires_at: String(row.expires_at),
      created_at: String(row.created_at ?? new Date().toISOString()),
      author,
    });
  }

  // Mostrar primero las historias propias
  items.sort((a, b) => {
    if (a.author_id === user.id && b.author_id !== user.id) return -1;
    if (b.author_id === user.id && a.author_id !== user.id) return 1;
    return Date.parse(b.created_at) - Date.parse(a.created_at);
  });

  return items;
}

export async function createSocialStoryCloud(params: {
  localMediaUri?: string | null;
  mediaUrl?: string | null;
  mediaType: MediaType;
  parkName?: string | null;
}): Promise<SocialStoryFeedItem> {
  const bundle = await getCurrentUserBundle();
  if (!bundle) throw new Error('Iniciá sesión para subir tu historia.');

  let finalMediaUrl = params.mediaUrl ?? null;
  if (!finalMediaUrl && params.localMediaUri) {
    finalMediaUrl = await uploadFileToStorage({
      bucket: params.mediaType === 'recap_video' ? 'recap-videos' : 'walk-media',
      localUri: params.localMediaUri,
      filePrefix: params.mediaType === 'recap_video' ? 'story-recap' : 'story-photo',
      kind: params.mediaType === 'recap_video' ? 'video' : 'image',
    });
  }

  if (!finalMediaUrl) {
    throw new Error('Falta la foto o video para subir a la historia.');
  }

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('social_stories')
    .insert({
      author_id: bundle.profile.id,
      dog_id: bundle.dog?.id ?? null,
      media_url: finalMediaUrl,
      media_type: params.mediaType,
      park_name: params.parkName?.trim() || 'Almagro · Buenos Aires',
      expires_at: expiresAt,
    })
    .select('*')
    .single();

  if (error) throw error;
  notifyCommunityChanged();

  return {
    id: String(data.id),
    author_id: String(data.author_id),
    dog_id: (data.dog_id as string | null) ?? null,
    media_url: String(data.media_url),
    media_type: data.media_type === 'recap_video' ? 'recap_video' : 'photo',
    park_name: (data.park_name as string | null) ?? null,
    expires_at: String(data.expires_at),
    created_at: String(data.created_at ?? new Date().toISOString()),
    author: bundle,
  };
}

// ---------------------------------------------------------------------------
// Reseñas Moderables (`dog_reviews`)
// ---------------------------------------------------------------------------

export async function listDogReviewsCloud(dogId: string): Promise<DogReviewRecord[]> {
  const { data, error } = await supabase
    .from('dog_reviews')
    .select('*')
    .eq('dog_id', dogId)
    .order('created_at', { ascending: false });

  if (error || !data || data.length === 0) return [];

  const reviewersMap = await hydrateProfilesWithDogs(data.map((r) => String(r.reviewer_id)));
  return data.map((row) => ({
    id: String(row.id),
    dog_id: String(row.dog_id),
    reviewer_id: String(row.reviewer_id),
    rating: Number(row.rating ?? 5),
    comment: (row.comment as string | null) ?? null,
    is_visible: Boolean(row.is_visible),
    created_at: String(row.created_at ?? new Date().toISOString()),
    reviewer: reviewersMap.get(String(row.reviewer_id)) ?? null,
  }));
}

export async function setDogReviewVisibilityCloud(
  reviewId: string,
  isVisible: boolean,
): Promise<void> {
  const { error } = await supabase
    .from('dog_reviews')
    .update({ is_visible: isVisible })
    .eq('id', reviewId);
  if (error) throw error;
  notifyCommunityChanged();
}

export async function createDogReviewCloud(params: {
  dogId: string;
  rating: number;
  comment: string;
}): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Sesión no iniciada.');

  const { error } = await supabase.from('dog_reviews').insert({
    dog_id: params.dogId,
    reviewer_id: user.id,
    rating: Math.min(5, Math.max(1, Math.round(params.rating))),
    comment: params.comment.trim(),
    is_visible: true,
  });
  if (error) throw error;
  notifyCommunityChanged();
}

// ---------------------------------------------------------------------------
// Ubicación en Tiempo Real en el Mapa 3D (`live_locations` + Realtime)
// ---------------------------------------------------------------------------

export async function upsertMyLiveLocation(params: {
  lat: number;
  lng: number;
  heading?: number;
  isWalking?: boolean;
}): Promise<void> {
  const bundle = await getCurrentUserBundle();
  if (!bundle || !bundle.profile.visibility_in_map) return;

  const { error } = await supabase.from('live_locations').upsert(
    {
      user_id: bundle.profile.id,
      dog_id: bundle.dog?.id ?? null,
      lat: params.lat,
      lng: params.lng,
      heading: params.heading ?? 0,
      is_walking: Boolean(params.isWalking),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) {
    console.warn('[live_locations] upsert error:', error.message);
  }
}

export async function deleteMyLiveLocation(): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('live_locations').delete().eq('user_id', user.id);
}

export async function listFriendsLiveLocationsCloud(): Promise<LiveLocationRecord[]> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const friendIds = await getAcceptedFriendIdsCloud(user.id);
  if (friendIds.length === 0) return [];

  const { data, error } = await supabase
    .from('live_locations')
    .select('*')
    .in('user_id', friendIds);

  if (error || !data || data.length === 0) return [];

  const ownersMap = await hydrateProfilesWithDogs(data.map((r) => String(r.user_id)));
  return data
    .map((row) => {
      const owner = ownersMap.get(String(row.user_id)) ?? null;
      if (owner && !owner.profile.visibility_in_map) return null;
      return {
        user_id: String(row.user_id),
        dog_id: (row.dog_id as string | null) ?? null,
        lat: Number(row.lat),
        lng: Number(row.lng),
        heading: Number(row.heading ?? 0),
        is_walking: Boolean(row.is_walking),
        updated_at: String(row.updated_at ?? new Date().toISOString()),
        owner,
      };
    })
    .filter((item): item is LiveLocationRecord => Boolean(item));
}

export interface LiveLocationRealtimePayload {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  userId: string;
  lat?: number;
  lng?: number;
  heading?: number;
  isWalking?: boolean;
  dogId?: string | null;
  updatedAt?: string;
}

const liveDogsListeners = new Set<(event: LiveLocationRealtimePayload) => void>();
let liveDogsChannel: RealtimeChannel | null = null;

/**
 * Suscripción por WebSockets (`supabase.channel('live-dogs')`) a cambios en `live_locations`.
 * Reutiliza de forma segura un único canal compartido para evitar el error
 * "cannot add postgres_changes callbacks after subscribe()".
 */
export function subscribeLiveLocationsRealtime(
  onEvent: (event: LiveLocationRealtimePayload) => void,
): () => void {
  liveDogsListeners.add(onEvent);

  if (!liveDogsChannel) {
    liveDogsChannel = supabase
      .channel('live-dogs')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'live_locations' },
        (payload) => {
          const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
          const row = (eventType === 'DELETE' ? payload.old : payload.new) as Record<
            string,
            unknown
          > | null;
          if (!row?.user_id) return;
          const event: LiveLocationRealtimePayload = {
            eventType,
            userId: String(row.user_id),
            dogId: (row.dog_id as string | null) ?? null,
            lat: row.lat != null ? Number(row.lat) : undefined,
            lng: row.lng != null ? Number(row.lng) : undefined,
            heading: row.heading != null ? Number(row.heading) : 0,
            isWalking: Boolean(row.is_walking),
            updatedAt: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
          };
          liveDogsListeners.forEach((listener) => {
            try {
              listener(event);
            } catch {
              // ignore listener errors
            }
          });
        },
      )
      .subscribe();
  }

  return () => {
    liveDogsListeners.delete(onEvent);
    if (liveDogsListeners.size === 0 && liveDogsChannel) {
      const ch = liveDogsChannel;
      liveDogsChannel = null;
      supabase.removeChannel(ch).catch(() => undefined);
    }
  };
}
