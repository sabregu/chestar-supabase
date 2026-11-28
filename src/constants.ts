// Constantes de negocio centralizadas.

export const LOCATION_TASK_NAME = 'paseo-recap-background-location';

/** Intervalo de muestreo GPS. */
export const LOCATION_INTERVAL_MS = 4000;
/** Filtro anti-ruido: precisión máxima aceptada (m). */
export const MAX_ACCURACY_METERS = 20;
/** Filtro anti-ruido: distancia mínima respecto al último punto válido (m). */
export const MIN_POINT_DISTANCE_METERS = 3;

/** Disparador aleatorio de fotos (segundos). */
export const PHOTO_PROMPT_MIN_SECONDS = 180;
export const PHOTO_PROMPT_MAX_SECONDS = 300;
/** Ventana para abrir la cámara tras sonar la notificación. */
export const PHOTO_PROMPT_EXPIRY_MS = 90_000;
/** Si la cámara se abrió pero nunca se sacó la foto, reprogramar tras este tiempo. */
export const PHOTO_PROMPT_OPENED_TIMEOUT_MS = 5 * 60_000;

export const PHOTO_CHANNEL_ID = 'photo-prompts';

/** Video de salida (9:16). */
export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;
export const VIDEO_FPS = 30;
export const VIDEO_BITRATE = 10_000_000;
/** Duración de la tarjeta de foto en el video. */
export const PHOTO_CARD_SECONDS = 1.5;

export const COLORS = {
  background: '#FFF8F1',
  surface: '#FFFFFF',
  primary: '#FF7A1A',
  primaryDark: '#C9560A',
  text: '#1F1A17',
  textMuted: '#7A6E66',
  border: '#F0E2D4',
  danger: '#D93636',
  instagram: '#D62976',
};
