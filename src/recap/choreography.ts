/**
 * Coreografía determinista del video recap (formato Instagram Story: 18 a 28 segundos).
 *
 * - Ajusta la duración total objetivo entre 18s (paseos cortos) y 28s (paseos largos),
 *   garantizando siempre al menos 12s de desplazamiento continuo de cámara.
 * - Calcula dinámicamente la velocidad de avance por frame (30 fps) sobre la ruta
 *   ajustada a calles y espacios verdes.
 * - Mantiene pitch entre 56° y 60° y zoom cercano sobre los modelos 3D (Persona + Perro con correa).
 * - En el cierre (outro), hace un zoom cercano a los modelos 3D con una vista orbital de 360°.
 */
import { PHOTO_CARD_SECONDS, VIDEO_FPS } from '@/constants';
import type { RoutePoint, WalkPhoto } from '@/db/database';
import { projectPhotosOntoRoute } from '@/services/mapMatching';
import {
  bearingLngLat,
  clamp,
  cumulativeDistances,
  distanceLngLat,
  lerp,
  lerpAngle,
  pointAtDistance,
  type LngLat,
} from '@/utils/geo';

// --- Parámetros visuales (zoom cercano a los modelos 3D + cierre 360°) -----------
const BASE_ZOOM = 18.25;
const PHOTO_ZOOM = 18.75;
const INTRO_START_ZOOM = 17.35;
const OUTRO_CLOSEUP_ZOOM = 19.15;
const BASE_PITCH = 58;
const PHOTO_PITCH = 57;
const OUTRO_PITCH = 60;

const INTRO_SECONDS = 1.4;
const OUTRO_SECONDS = 4.0;
const MIN_STORY_TOTAL_SECONDS = 18;
const MAX_STORY_TOTAL_SECONDS = 28;
const MIN_CONTINUOUS_TRAVEL_SECONDS = 12;

const CAMERA_HEADING_SMOOTHING = 0.055;
const AVATAR_HEADING_SMOOTHING = 0.18;

export interface PhotoStop {
  photo: WalkPhoto;
  index: number;
  distance: number;
  coord: LngLat;
}

export type FramePhase = 'intro' | 'travel' | 'photo' | 'outro';

export interface FrameSpec {
  phase: FramePhase;
  /** Segundos transcurridos dentro de la fase actual. */
  phaseT: number;
  /** Metros recorridos sobre la ruta ajustada (para el trazado progresivo). */
  distance: number;
  /** Posición actual del avatar (Persona + Perro) sobre la punta de la polilínea. */
  head: LngLat;
  /** Rumbo (bearing 0-360°) del segmento actual para orientar el avatar 3D. */
  avatarBearing: number;
  /** Fase de caminata (radianes) para animar el paso del avatar 3D. */
  stepPhase: number;
  center: LngLat;
  zoom: number;
  pitch: number;
  heading: number;
  /** Cantidad de pines de foto ya revelados. */
  revealedPhotos: number;
  /** Índice de la foto cuya tarjeta está visible (o null). */
  activePhoto: number | null;
}

export interface Choreography {
  coords: LngLat[];
  cum: number[];
  totalDistance: number;
  stops: PhotoStop[];
  frames: FrameSpec[];
  fps: number;
  durationSeconds: number;
}

type Segment =
  | { kind: 'intro'; duration: number }
  | { kind: 'travel'; duration: number; from: number; to: number; zoomInEnd: boolean; zoomOutStart: boolean }
  | { kind: 'photo'; duration: number; stop: number }
  | { kind: 'outro'; duration: number };

// --- Curvas -------------------------------------------------------------------------
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Perfil de velocidad suave: desacelera gradualmente al llegar a una foto y
 * mantiene velocidad constante y pausada durante el recorrido.
 */
function smoothTravelProgress(t: number, T: number): number {
  if (T <= 0) return 1;
  const r = Math.min(0.65, T * 0.25);
  const vmax = 1 / Math.max(0.001, T - r);
  if (t <= 0) return 0;
  if (t >= T) return 1;
  if (t < r) return (0.5 * vmax * t * t) / r;
  if (t <= T - r) return 0.5 * vmax * r + vmax * (t - r);
  const rem = T - t;
  return 1 - (0.5 * vmax * rem * rem) / r;
}

function fallbackCoordsFromPoints(points: RoutePoint[], photos: WalkPhoto[]): LngLat[] {
  const coords: LngLat[] = points.map((p) => [p.longitude, p.latitude] as LngLat);
  if (coords.length === 0) {
    for (const ph of photos) coords.push([ph.longitude, ph.latitude]);
  }
  if (coords.length === 1) coords.push([coords[0][0] + 0.0001, coords[0][1] + 0.0001]);
  return coords;
}

/**
 * Calcula los segmentos de tiempo apuntando siempre a 18–28 segundos totales
 * (estándar de Instagram Stories) y garantizando al menos 12s de avance continuo.
 */
function buildSegments(totalDistance: number, stops: PhotoStop[]): Segment[] {
  const numPhotos = stops.length;
  const photoPauseTotal = numPhotos * PHOTO_CARD_SECONDS;

  // Escala suavemente entre 18s (paseos cortos) y 28s (paseos largos / con varias fotos)
  const distanceFactor = clamp(totalDistance / 2200, 0, 1);
  const baseTarget = lerp(MIN_STORY_TOTAL_SECONDS, MAX_STORY_TOTAL_SECONDS - 2, distanceFactor);
  const targetTotalSeconds = clamp(
    baseTarget + Math.min(4.5, photoPauseTotal * 0.5),
    MIN_STORY_TOTAL_SECONDS,
    MAX_STORY_TOTAL_SECONDS,
  );

  // Garantizar siempre al menos 12 segundos de desplazamiento continuo de cámara
  const availableForTravel = targetTotalSeconds - INTRO_SECONDS - OUTRO_SECONDS - photoPauseTotal;
  const travelBudget = Math.max(MIN_CONTINUOUS_TRAVEL_SECONDS, availableForTravel);

  const safeDistance = Math.max(totalDistance, 1);
  const secondsPerMeter = travelBudget / safeDistance;

  // Distribuir el presupuesto de viaje proporcionalmente a la longitud de cada tramo
  const rawSpans: Array<{ from: number; to: number; zoomInEnd: boolean; zoomOutStart: boolean; stopAfter: number | null }> = [];
  let pos = 0;
  stops.forEach((stop, k) => {
    rawSpans.push({
      from: pos,
      to: stop.distance,
      zoomInEnd: true,
      zoomOutStart: k > 0,
      stopAfter: k,
    });
    pos = stop.distance;
  });
  rawSpans.push({
    from: pos,
    to: totalDistance,
    zoomInEnd: false,
    zoomOutStart: stops.length > 0,
    stopAfter: null,
  });

  const minSegDuration = 0.7;
  const rawDurations = rawSpans.map((sp) => Math.max(minSegDuration, (sp.to - sp.from) * secondsPerMeter));
  const rawSum = rawDurations.reduce((a, b) => a + b, 0);
  const scale = rawSum > 0 ? travelBudget / rawSum : 1;

  const segments: Segment[] = [{ kind: 'intro', duration: INTRO_SECONDS }];
  rawSpans.forEach((sp, idx) => {
    segments.push({
      kind: 'travel',
      duration: rawDurations[idx] * scale,
      from: sp.from,
      to: sp.to,
      zoomInEnd: sp.zoomInEnd,
      zoomOutStart: sp.zoomOutStart,
    });
    if (sp.stopAfter !== null) {
      segments.push({ kind: 'photo', duration: PHOTO_CARD_SECONDS, stop: sp.stopAfter });
    }
  });
  segments.push({ kind: 'outro', duration: OUTRO_SECONDS });
  return segments;
}

/** Rumbo amplio para la cámara (evita giros bruscos). */
function cameraHeadingAt(coords: LngLat[], cum: number[], d: number, fallback: number): number {
  const a = pointAtDistance(coords, cum, d - 18);
  const b = pointAtDistance(coords, cum, d + 32);
  return distanceLngLat(a, b) > 1.5 ? bearingLngLat(a, b) : fallback;
}

/** Rumbo exacto del segmento local para orientar el avatar 3D (Persona + Perro). */
function segmentBearingAt(coords: LngLat[], cum: number[], d: number, fallback: number): number {
  const a = pointAtDistance(coords, cum, Math.max(0, d - 3));
  const b = pointAtDistance(coords, cum, Math.min(cum[cum.length - 1], d + 6));
  return distanceLngLat(a, b) > 0.3 ? bearingLngLat(a, b) : fallback;
}

export function buildChoreography(
  points: RoutePoint[],
  photos: WalkPhoto[],
  _viewport: { width: number; height: number },
  matchedCoords?: LngLat[] | null,
  fps: number = VIDEO_FPS,
): Choreography {
  const coords =
    matchedCoords && matchedCoords.length >= 2
      ? matchedCoords
      : fallbackCoordsFromPoints(points, photos);

  if (coords.length === 0) {
    throw new Error('Este paseo no tiene puntos GPS ni fotos para generar el video.');
  }

  const cum = cumulativeDistances(coords);
  const totalDistance = cum[cum.length - 1];
  const stops: PhotoStop[] = projectPhotosOntoRoute(coords, cum, photos);
  const segments = buildSegments(totalDistance, stops);
  const durationSeconds = segments.reduce((s, seg) => s + seg.duration, 0);
  const frameCount = Math.ceil(durationSeconds * fps);

  const frames: FrameSpec[] = [];
  let heading = cameraHeadingAt(coords, cum, 0, 0);
  let avatarBearing = segmentBearingAt(coords, cum, 0, heading);
  let segIdx = 0;
  let segStart = 0;
  let revealed = 0;
  let endHeading = heading;

  for (let f = 0; f < frameCount; f++) {
    const t = f / fps;
    while (segIdx < segments.length - 1 && t >= segStart + segments[segIdx].duration) {
      segStart += segments[segIdx].duration;
      segIdx++;
    }
    const seg = segments[segIdx];
    const st = Math.min(t - segStart, seg.duration);

    let distance = 0;
    let zoom = BASE_ZOOM;
    let pitch = BASE_PITCH;
    let activePhoto: number | null = null;
    let center: LngLat | null = null;

    switch (seg.kind) {
      case 'intro': {
        const u = easeInOut(st / seg.duration);
        zoom = lerp(INTRO_START_ZOOM, BASE_ZOOM, u);
        pitch = lerp(55, BASE_PITCH, u);
        distance = 0;
        break;
      }
      case 'travel': {
        distance = lerp(seg.from, seg.to, smoothTravelProgress(st, seg.duration));
        const approach = Math.min(1.1, seg.duration * 0.4);
        const fIn = seg.zoomInEnd ? easeInOut(clamp((st - (seg.duration - approach)) / approach, 0, 1)) : 0;
        const fOut = seg.zoomOutStart ? easeInOut(clamp(1 - st / approach, 0, 1)) : 0;
        const factor = Math.max(fIn, fOut);
        zoom = lerp(BASE_ZOOM, PHOTO_ZOOM, factor);
        pitch = lerp(BASE_PITCH, PHOTO_PITCH, factor);
        break;
      }
      case 'photo': {
        const stop = stops[seg.stop];
        distance = stop.distance;
        revealed = Math.max(revealed, seg.stop + 1);
        activePhoto = seg.stop;
        zoom = PHOTO_ZOOM + 0.18 * Math.sin(Math.PI * (st / seg.duration));
        pitch = PHOTO_PITCH;
        break;
      }
      case 'outro': {
        // Cierre con zoom cercano sobre los modelos 3D y rotación orbital de 360°
        distance = totalDistance;
        const uZoom = easeInOut(clamp(st / (seg.duration * 0.25), 0, 1));
        zoom = lerp(BASE_ZOOM, OUTRO_CLOSEUP_ZOOM, uZoom);
        pitch = lerp(BASE_PITCH, OUTRO_PITCH, uZoom);
        center = pointAtDistance(coords, cum, totalDistance);
        break;
      }
    }

    const head = pointAtDistance(coords, cum, distance);
    const targetAvatarBearing = segmentBearingAt(coords, cum, distance, avatarBearing);
    avatarBearing = lerpAngle(avatarBearing, targetAvatarBearing, AVATAR_HEADING_SMOOTHING);

    if (seg.kind === 'outro') {
      if (st === 0 || frames[frames.length - 1]?.phase !== 'outro') endHeading = heading;
      const orbitProgress = easeInOut(clamp(st / seg.duration, 0, 1));
      // Vista 360° completa alrededor de la persona 3D y el perro 3D con correa
      heading = (endHeading + orbitProgress * 360) % 360;
    } else {
      heading = lerpAngle(heading, cameraHeadingAt(coords, cum, distance, heading), CAMERA_HEADING_SMOOTHING);
    }

    // Fase continua en radianes (2*PI = 1 ciclo completo de ArmatureAction / Trote_Cola_Loop)
    const stepPhase =
      seg.kind === 'travel'
        ? t * Math.PI * 2 * 1.15
        : seg.kind === 'outro'
          ? t * Math.PI * 2 * 0.85
          : seg.kind === 'intro'
            ? t * Math.PI * 2 * 0.75
            : t * Math.PI * 2 * 0.45;

    frames.push({
      phase: seg.kind,
      phaseT: st,
      distance,
      head,
      avatarBearing,
      stepPhase,
      center: center ?? head,
      zoom,
      pitch,
      heading,
      revealedPhotos: revealed,
      activePhoto,
    });
  }

  return { coords, cum, totalDistance, stops, frames, fps, durationSeconds };
}

/** ¿Cambió algo que obligue al mapa a redibujar? */
export function cameraChanged(a: FrameSpec | null, b: FrameSpec): boolean {
  if (!a) return true;
  return (
    Math.abs(a.distance - b.distance) > 0.01 ||
    Math.abs(a.zoom - b.zoom) > 1e-4 ||
    Math.abs(a.pitch - b.pitch) > 1e-3 ||
    Math.abs(a.heading - b.heading) > 1e-3 ||
    Math.abs(a.avatarBearing - b.avatarBearing) > 0.2 ||
    Math.abs(a.stepPhase - b.stepPhase) > 0.15 ||
    Math.abs(a.center[0] - b.center[0]) > 1e-9 ||
    Math.abs(a.center[1] - b.center[1]) > 1e-9 ||
    a.revealedPhotos !== b.revealedPhotos
  );
}
