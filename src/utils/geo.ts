export type LngLat = [number, number];

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Distancia Haversine en metros. */
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function distanceLngLat(a: LngLat, b: LngLat): number {
  return haversineMeters(a[1], a[0], b[1], b[0]);
}

/** Rumbo inicial (0-360°) de a hacia b. */
export function bearingLngLat(a: LngLat, b: LngLat): number {
  const φ1 = toRad(a[1]);
  const φ2 = toRad(b[1]);
  const Δλ = toRad(b[0] - a[0]);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Desplaza una coordenada [lng, lat] `distanceMeters` en la dirección `bearingDeg` (0° = norte, 90° = este). */
export function offsetLngLat(origin: LngLat, distanceMeters: number, bearingDeg: number): LngLat {
  const brng = toRad(bearingDeg);
  const latRad = toRad(origin[1]);
  const dLat = (distanceMeters * Math.cos(brng)) / EARTH_RADIUS_M;
  const dLon = (distanceMeters * Math.sin(brng)) / (EARTH_RADIUS_M * Math.max(0.1, Math.cos(latRad)));
  return [origin[0] + toDeg(dLon), origin[1] + toDeg(dLat)];
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Interpolación angular por el camino más corto. */
export function lerpAngle(a: number, b: number, t: number): number {
  const diff = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

/** Distancias acumuladas a lo largo de una polilínea. */
export function cumulativeDistances(coords: LngLat[]): number[] {
  const cum = new Array<number>(coords.length).fill(0);
  for (let i = 1; i < coords.length; i++) {
    cum[i] = cum[i - 1] + distanceLngLat(coords[i - 1], coords[i]);
  }
  return cum;
}

/** Índice del segmento [i, i+1] que contiene la distancia d (búsqueda binaria). */
function segmentIndex(cum: number[], d: number): number {
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Punto sobre la polilínea a la distancia d (metros desde el inicio). */
export function pointAtDistance(coords: LngLat[], cum: number[], d: number): LngLat {
  if (coords.length === 0) return [0, 0];
  if (coords.length === 1 || d <= 0) return coords[0];
  const total = cum[cum.length - 1];
  if (d >= total) return coords[coords.length - 1];
  const i = segmentIndex(cum, d);
  const segLen = cum[i + 1] - cum[i];
  const t = segLen > 0 ? (d - cum[i]) / segLen : 0;
  return [lerp(coords[i][0], coords[i + 1][0], t), lerp(coords[i][1], coords[i + 1][1], t)];
}

/** Sub-polilínea desde el inicio hasta la distancia d (para el trazado progresivo). */
export function partialLine(coords: LngLat[], cum: number[], d: number): LngLat[] {
  if (coords.length < 2) return coords.slice();
  const total = cum[cum.length - 1];
  if (d >= total) return coords.slice();
  if (d <= 0) return [coords[0], coords[0]];
  const i = segmentIndex(cum, d);
  const out = coords.slice(0, i + 1);
  out.push(pointAtDistance(coords, cum, d));
  return out;
}

/**
 * Suavizado geométrico Chaikin (corner-cutting) para usar como fallback offline
 * cuando Mapbox Map Matching no está disponible.
 */
export function smoothPolyline(coords: LngLat[], iterations: number = 2): LngLat[] {
  if (coords.length < 3) return coords.slice();
  let current = coords.slice();
  for (let it = 0; it < iterations; it++) {
    const next: LngLat[] = [current[0]];
    for (let i = 0; i < current.length - 1; i++) {
      const a = current[i];
      const b = current[i + 1];
      if (distanceLngLat(a, b) < 2) {
        next.push(b);
        continue;
      }
      const q: LngLat = [0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]];
      const r: LngLat = [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]];
      next.push(q, r);
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}

/**
 * Proyecta un punto `target` sobre el segmento más cercano de la polilínea (a partir
 * de `minAlongDistance` para preservar el orden cronológico del paseo).
 */
export function projectPointOnPolyline(
  coords: LngLat[],
  cum: number[],
  target: LngLat,
  minAlongDistance: number = 0,
): { distance: number; coord: LngLat } {
  if (coords.length === 0) return { distance: 0, coord: target };
  if (coords.length === 1) return { distance: 0, coord: coords[0] };

  const cosLat = Math.max(0.1, Math.cos(toRad(target[1])));
  let bestDistToLine = Infinity;
  let bestAlong = Math.max(0, minAlongDistance);
  let bestCoord: LngLat = pointAtDistance(coords, cum, bestAlong);

  for (let i = 0; i < coords.length - 1; i++) {
    const segStart = cum[i];
    const segEnd = cum[i + 1];
    if (segEnd < minAlongDistance - 15) continue;

    const a = coords[i];
    const b = coords[i + 1];
    const dx = (b[0] - a[0]) * cosLat;
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 1e-14) {
      const px = (target[0] - a[0]) * cosLat;
      const py = target[1] - a[1];
      t = clamp((px * dx + py * dy) / lenSq, 0, 1);
    }
    const along = lerp(segStart, segEnd, t);
    if (along < minAlongDistance - 5) continue;

    const proj: LngLat = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
    // Pequeña penalización por salto largo para no saltar a la vuelta en rutas ida y vuelta
    const jumpPenalty = Math.max(0, along - minAlongDistance) * 0.04;
    const score = distanceLngLat(proj, target) + jumpPenalty;

    if (score < bestDistToLine) {
      bestDistToLine = score;
      bestAlong = Math.max(minAlongDistance, along);
      bestCoord = pointAtDistance(coords, cum, bestAlong);
    }
  }

  return { distance: bestAlong, coord: bestCoord };
}
