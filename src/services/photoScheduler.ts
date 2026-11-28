/**
 * Disparador aleatorio de fotos (3 a 5 minutos) con regla de expiración de 90 s.
 *
 * El estado se persiste en un JSON en documentDirectory para compartirlo entre
 * la UI y la tarea headless de ubicación (que corre cada ~4 s y actúa como
 * "reloj" confiable en segundo plano para aplicar la expiración).
 */
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';

import {
  PHOTO_CHANNEL_ID,
  PHOTO_PROMPT_EXPIRY_MS,
  PHOTO_PROMPT_MAX_SECONDS,
  PHOTO_PROMPT_MIN_SECONDS,
  PHOTO_PROMPT_OPENED_TIMEOUT_MS,
} from '@/constants';
import { ensureNotificationChannel, type PhotoPromptData } from '@/services/notifications';

export interface PhotoPromptState {
  walkId: string;
  promptId: string;
  /** Momento en que se programó. */
  scheduledAt: number;
  /** Momento estimado en que suena la notificación. */
  fireAt: number;
  status: 'scheduled' | 'opened';
  openedAt?: number;
}

const STATE_FILE = `${FileSystem.documentDirectory}photo-prompt-state.json`;

/** Tiempo aleatorio entre 180 y 300 segundos (ambos inclusive). */
export function randomPhotoDelaySeconds(): number {
  return (
    Math.floor(Math.random() * (PHOTO_PROMPT_MAX_SECONDS - PHOTO_PROMPT_MIN_SECONDS + 1)) +
    PHOTO_PROMPT_MIN_SECONDS
  );
}

// --- Serialización: evita carreras entre la tarea headless y la UI -----------
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

// --- Persistencia ------------------------------------------------------------
export async function readPromptState(): Promise<PhotoPromptState | null> {
  try {
    const info = await FileSystem.getInfoAsync(STATE_FILE);
    if (!info.exists) return null;
    return JSON.parse(await FileSystem.readAsStringAsync(STATE_FILE)) as PhotoPromptState;
  } catch {
    return null;
  }
}

async function writePromptState(state: PhotoPromptState | null): Promise<void> {
  if (state) {
    await FileSystem.writeAsStringAsync(STATE_FILE, JSON.stringify(state));
  } else {
    await FileSystem.deleteAsync(STATE_FILE, { idempotent: true });
  }
}

async function cancelPrompt(state: PhotoPromptState | null): Promise<void> {
  if (!state) return;
  await Notifications.cancelScheduledNotificationAsync(state.promptId).catch(() => undefined);
  await Notifications.dismissNotificationAsync(state.promptId).catch(() => undefined);
}

async function scheduleNextInternal(walkId: string): Promise<PhotoPromptState> {
  await cancelPrompt(await readPromptState());
  await ensureNotificationChannel();

  const seconds = randomPhotoDelaySeconds();
  const now = Date.now();
  const promptId = `photo-${walkId}-${now.toString(36)}`;
  const data: PhotoPromptData = { type: 'photo-prompt', walkId, promptId };

  await Notifications.scheduleNotificationAsync({
    identifier: promptId,
    content: {
      title: '📸 ¡Momento de la foto!',
      body: 'Tenés 90 segundos para capturar este instante del paseo. Tocá para abrir la cámara.',
      data,
      sound: 'default',
      priority: Notifications.AndroidNotificationPriority.MAX,
      color: '#FF7A1A',
      autoDismiss: true,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds,
      repeats: false,
      channelId: PHOTO_CHANNEL_ID,
    },
  });

  const state: PhotoPromptState = {
    walkId,
    promptId,
    scheduledAt: now,
    fireAt: now + seconds * 1000,
    status: 'scheduled',
  };
  await writePromptState(state);
  return state;
}

// --- API pública ---------------------------------------------------------------

/** Programa el siguiente aviso aleatorio (cancela el anterior si existía). */
export function scheduleNextPhotoPrompt(walkId: string): Promise<PhotoPromptState> {
  return serialized(() => scheduleNextInternal(walkId));
}

/**
 * Llamar al abrir la cámara desde la notificación.
 * Devuelve `expired: true` si el turno ya había vencido (o era un aviso viejo).
 */
export function markPromptOpened(walkId: string, promptId: string): Promise<{ expired: boolean }> {
  return serialized(async () => {
    const state = await readPromptState();
    const now = Date.now();
    if (!state || state.walkId !== walkId || state.promptId !== promptId) {
      return { expired: true };
    }
    if (state.status === 'scheduled' && now > state.fireAt + PHOTO_PROMPT_EXPIRY_MS) {
      return { expired: true };
    }
    await writePromptState({ ...state, status: 'opened', openedAt: now });
    await Notifications.dismissNotificationAsync(promptId).catch(() => undefined);
    return { expired: false };
  });
}

/** Foto capturada: arranca un nuevo intervalo aleatorio de 3-5 min. */
export function onPhotoCaptured(walkId: string): Promise<PhotoPromptState> {
  return scheduleNextPhotoPrompt(walkId);
}

/** La cámara (abierta desde un aviso) se cerró sin sacar foto. */
export function onCameraDismissedWithoutPhoto(walkId: string, promptId: string): Promise<void> {
  return serialized(async () => {
    const state = await readPromptState();
    if (state && state.walkId === walkId && state.promptId === promptId && state.status === 'opened') {
      await scheduleNextInternal(walkId);
    }
  });
}

/**
 * "Reloj" del disparador. Se invoca desde la tarea de ubicación (cada ~4 s,
 * incluso con la app en segundo plano) y desde la pantalla de paseo activo.
 *
 * Regla de expiración: si pasaron 90 s desde que sonó la notificación y la
 * cámara no se abrió, se expira el turno y se programa el siguiente.
 */
export function tickPhotoPrompt(activeWalkId: string, now: number = Date.now()): Promise<void> {
  return serialized(async () => {
    const state = await readPromptState();
    if (!state || state.walkId !== activeWalkId) {
      // Sin aviso pendiente para el paseo activo (p.ej. reinicio): programar uno.
      await scheduleNextInternal(activeWalkId);
      return;
    }
    if (state.status === 'scheduled' && now > state.fireAt + PHOTO_PROMPT_EXPIRY_MS) {
      await scheduleNextInternal(activeWalkId); // cancela/descarta el anterior
      return;
    }
    if (
      state.status === 'opened' &&
      state.openedAt !== undefined &&
      now > state.openedAt + PHOTO_PROMPT_OPENED_TIMEOUT_MS
    ) {
      await scheduleNextInternal(activeWalkId);
    }
  });
}

/** Al finalizar el paseo: cancela todo aviso pendiente. */
export function cancelPhotoPrompts(): Promise<void> {
  return serialized(async () => {
    await cancelPrompt(await readPromptState());
    await writePromptState(null);
  });
}

/** Segundos restantes de la ventana de 90 s si el aviso ya sonó (para la UI). */
export function promptWindowRemaining(state: PhotoPromptState | null, now = Date.now()): number | null {
  if (!state || state.status !== 'scheduled') return null;
  if (now < state.fireAt) return null;
  const remaining = state.fireAt + PHOTO_PROMPT_EXPIRY_MS - now;
  return remaining > 0 ? Math.ceil(remaining / 1000) : null;
}
