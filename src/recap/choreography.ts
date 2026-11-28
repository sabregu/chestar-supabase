/**
 * Coreografía determinista del video recap.
 *
 * Se precalcula, cuadro por cuadro, la posición de la cámara sobre la ruta,
 * zoom/pitch/heading y qué tarjeta de foto está visible. El render luego
 * aplica cada cuadro al mapa, espera a que se dibuje y lo envía al encoder,
 * por lo que el MP4 resulta fluido a VIDEO_FPS sin importar cuánto tarde la captura.
 */
import { PHOTO_CARD_SECONDS, VIDEO_FPS } from '@/constants';
import type { RoutePoint, WalkPhoto } from '@/db/database';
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

// --- Parámetros visuales ---------------------------------------------------------
const BASE_ZOOM = 16.4;
const PHOTO_ZOOM = 17.4;
const INTRO_START_ZOOM = 15.0;
const BASE_PITCH = 58; // rango pedido: 50-60°
const PHOTO_PITCH = 52;
const OUTRO_PITCH = 50;
const INTRO_SECONDS = 1.6;
const OUTRO_SECONDS = 3.2;
const METERS_PER_VIDEO_SECOND = 75;
const MIN_TRAVEL_SECONDS = 6;
const MAX_TRAVEL_SECONDS = 22;
const HEADING_SMOOTHING = 0.07; // por cuadro @30fps (~0.5 s de constante de tiempo)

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
  /** Metros recorridos sobre la ruta (para el trazado progresivo). */
  distance: number;
  /** Posición del "paseante" sobre la ruta. */
  head: LngLat;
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
 * Perfil de velocidad trapezoidal: acelera, crucero, desacelera.
 * Devuelve la fracción recorrida (0-1) para el tiempo t de un tramo de duración T.
 */
function trapezoid(t: number, T: number): number {
  if (T <= 0) return 1;
  const r = Math.min(0.9, T * 0.35);
  const vmax = 1 / (T - r);
  if (t <= 0) return 0;
  if (t >= T) return 1;
  if (t < r) return (0.5 * vmax * t * t) / r;
  if (t <= T - r) return 0.5 * vmax * r + vmax * (t - r);
  const rem = T - t;
  return 1 - (0.5 * vmax * rem * rem) / r;
}

// --- Construcción -------------------------------------------------------------------

/** Mantiene alineados los índices coords[i] <-> points[i] (el filtro GPS ya evita duplicados). */
function buildCoords(points: RoutePoint[], photos: WalkPhoto[]): LngLat[] {
  const coords: LngLat[] = points.map((p) => [p.longitude, p.latitude] as LngLat);
  if (coords.length === 0) {
    for (const ph of photos) coords.push([ph.longitude, ph.latitude]);
  }
  if (coords.length === 1) coords.push([coords[0][0], coords[0][1]]);
  return coords;
}

function locateStops(
  coords: LngLat[],
  cum: number[],
  points: RoutePoint[],
  photos: WalkPhoto[],
): PhotoStop[] {
  const sorted = [...photos].sort((a, b) => a.timestamp - b.timestamp);
  const usePoints = points.length > 1;
  let prev = 0;
  return sorted.map((photo, index) => {
    const photoCoord: LngLat = [photo.longitude, photo.latitude];
    let best = 0;
    if (usePoints) {
      // Último punto registrado antes de la foto (su coordenada = último punto válido)
      let idx = 0;
      for (let i = 0; i < points.length; i++) {
        if (points[i].timestamp <= photo.timestamp) idx = i;
        else break;
      }
      best = Math.min(idx, coords.length - 1);
      const nextIdx = Math.min(best + 1, coords.length - 1);
      if (distanceLngLat(coords[nextIdx], photoCoord) < distanceLngLat(coords[best], photoCoord)) best = nextIdx;
    } else {
      let bestD = Infinity;
      coords.forEach((c, i) => {
        const d = distanceLngLat(c, photoCoord);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
    }
    const distance = Math.max(prev, cum[best] ?? 0);
    prev = distance;
    return { photo, index, distance, coord: pointAtDistance(coords, cum, distance) };
  });
}

function buildSegments(totalDistance: number, stops: PhotoStop[]): Segment[] {
  const travelBudget = clamp(totalDistance / METERS_PER_VIDEO_SECOND, MIN_TRAVEL_SECONDS, MAX_TRAVEL_SECONDS);
  const secondsPerMeter = travelBudget / Math.max(totalDistance, 1);
  const travelDuration = (len: number) => Math.max(len > 0.5 ? 0.6 : 0.45, len * secondsPerMeter);

  const segments: Segment[] = [{ kind: 'intro', duration: INTRO_SECONDS }];
  let pos = 0;
  stops.forEach((stop, k) => {
    segments.push({
      kind: 'travel',
      duration: travelDuration(stop.distance - pos),
      from: pos,
      to: stop.distance,
      zoomInEnd: true,
      zoomOutStart: k > 0,
    });
    segments.push({ kind: 'photo', duration: PHOTO_CARD_SECONDS, stop: k });
    pos = stop.distance;
  });
  segments.push({
    kind: 'travel',
    duration: Math.max(totalDistance - pos > 0.5 ? 0.8 : 0.3, (totalDistance - pos) * secondsPerMeter),
    from: pos,
    to: totalDistance,
    zoomInEnd: false,
    zoomOutStart: stops.length > 0,
  });
  segments.push({ kind: 'outro', duration: OUTRO_SECONDS });
  return segments;
}

/** Rumbo de la ruta en d, mirando un tramo hacia atrás/adelante para evitar temblores. */
function rawHeadingAt(coords: LngLat[], cum: number[], d: number, fallback: number): number {
  const a = pointAtDistance(coords, cum, d - 20);
  const b = pointAtDistance(coords, cum, d + 35);
  return distanceLngLat(a, b) > 2 ? bearingLngLat(a, b) : fallback;
}

/** Zoom que encuadra toda la ruta en el viewport (para el plano final). */
function overviewCamera(coords: LngLat[], viewport: { width: number; height: number }) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of coords) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const center: LngLat = [(minX + maxX) / 2, (minY + maxY) / 2];
  const widthM = distanceLngLat([minX, center[1]], [maxX, center[1]]);
  const heightM = distanceLngLat([center[0], minY], [center[0], maxY]);
  const metersPerPx = Math.max(widthM / (viewport.width * 0.75), heightM / (viewport.height * 0.5), 0.05);
  const zoom = Math.log2((40_075_016.686 * Math.cos((center[1] * Math.PI) / 180)) / (512 * metersPerPx));
  return { center, zoom: clamp(zoom, 11, BASE_ZOOM - 0.4) };
}

export function buildChoreography(
  points: RoutePoint[],
  photos: WalkPhoto[],
  viewport: { width: number; height: number },
  fps: number = VIDEO_FPS,
): Choreography {
  const coords = buildCoords(points, photos);
  if (coords.length === 0) {
    throw new Error('Este paseo no tiene puntos GPS ni fotos para generar el video.');
  }
  const cum = cumulativeDistances(coords);
  const totalDistance = cum[cum.length - 1];
  const stops = locateStops(coords, cum, points, photos);
  const segments = buildSegments(totalDistance, stops);
  const durationSeconds = segments.reduce((s, seg) => s + seg.duration, 0);
  const frameCount = Math.ceil(durationSeconds * fps);
  const overview = overviewCamera(coords, viewport);

  const frames: FrameSpec[] = [];
  let heading = rawHeadingAt(coords, cum, 0, 0);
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
        pitch = lerp(OUTRO_PITCH, BASE_PITCH, u);
        distance = 0;
        break;
      }
      case 'travel': {
        distance = lerp(seg.from, seg.to, trapezoid(st, seg.duration));
        const approach = Math.min(1.0, seg.duration * 0.45);
        const fIn = seg.zoomInEnd ? easeInOut(clamp((st - (seg.duration - approach)) / approach, 0, 1)) : 0;
        const fOut = seg.zoomOutStart ? easeInOut(clamp(1 - st / approach, 0, 1)) : 0;
        const f = Math.max(fIn, fOut);
        zoom = lerp(BASE_ZOOM, PHOTO_ZOOM, f);
        pitch = lerp(BASE_PITCH, PHOTO_PITCH, f);
        break;
      }
      case 'photo': {
        const stop = stops[seg.stop];
        distance = stop.distance;
        revealed = Math.max(revealed, seg.stop + 1);
        activePhoto = seg.stop;
        // Leve "push-in" sobre el pin mientras se muestra la tarjeta.
        zoom = PHOTO_ZOOM + 0.25 * Math.sin(Math.PI * (st / seg.duration));
        pitch = PHOTO_PITCH;
        break;
      }
      case 'outro': {
        distance = totalDistance;
        const u = easeInOut(clamp(st / (seg.duration * 0.7), 0, 1));
        zoom = lerp(BASE_ZOOM, overview.zoom, u);
        pitch = lerp(BASE_PITCH, OUTRO_PITCH, u);
        const end = pointAtDistance(coords, cum, totalDistance);
        center = [lerp(end[0], overview.center[0], u), lerp(end[1], overview.center[1], u)];
        break;
      }
    }

    const head = pointAtDistance(coords, cum, distance);
    if (seg.kind === 'outro') {
      if (st === 0 || frames[frames.length - 1]?.phase !== 'outro') endHeading = heading;
      const u = easeInOut(clamp(st / (seg.duration * 0.7), 0, 1));
      heading = lerpAngle(endHeading, 0, u); // termina mirando al norte
    } else {
      heading = lerpAngle(heading, rawHeadingAt(coords, cum, distance, heading), HEADING_SMOOTHING);
    }

    frames.push({
      phase: seg.kind,
      phaseT: st,
      distance,
      head,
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
    Math.abs(a.center[0] - b.center[0]) > 1e-9 ||
    Math.abs(a.center[1] - b.center[1]) > 1e-9 ||
    a.revealedPhotos !== b.revealedPhotos
  );
}
