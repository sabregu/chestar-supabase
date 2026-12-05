import * as FileSystem from 'expo-file-system/legacy';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import React, { useEffect, useMemo, useState } from 'react';

import {
  type DogAvatarPreset,
  type HumanAvatarPreset,
} from '@/constants/avatars';
import Mapbox, { MAP_STYLE_URL } from '@/services/mapbox';
import { bearingLngLat, haversineMeters, offsetLngLat, type LngLat } from '@/utils/geo';

type MapViewProps = React.ComponentProps<typeof Mapbox.MapView>;

export interface AvatarRenderState {
  position: LngLat;
  bearing: number;
  stepPhase: number;
  human: HumanAvatarPreset;
  dog: DogAvatarPreset;
}

export interface Map3DViewProps extends Omit<MapViewProps, 'surfaceView'> {
  /**
   * [Android] Renderiza el mapa en un TextureView (en lugar de GLSurfaceView).
   * OBLIGATORIO para poder capturar los cuadros del mapa en el video recap.
   */
  textureView?: boolean;
  /**
   * Estado del par: 1 Persona 3D (`human_walker.glb`) + 1 Perro 3D (`perro_final.glb` de Blender)
   * unidos por una correa 3D.
   */
  avatarState?: AvatarRenderState;
}

/** Desplazamiento lateral (~1.1 m reales escalados al visor 3D) para que caminen a la par sin superponerse */
export const COMPANION_LATERAL_OFFSET_METERS = 1.1;

const HUMAN_MODEL_KEY = 'model-persona-final-v5';
const DOG_MODEL_KEY = 'model-perro-final-v5';

let rnmbxCacheCleaned = false;

function orientedBoxPolygon(
  origin: LngLat,
  bearingDeg: number,
  forwardM: number,
  rightM: number,
  lengthM: number,
  widthM: number,
): Polygon {
  const c1 = offsetLngLat(origin, forwardM, bearingDeg);
  const center = offsetLngLat(c1, rightM, (bearingDeg + 90) % 360);

  const halfL = lengthM / 2;
  const halfW = widthM / 2;
  const frontCenter = offsetLngLat(center, halfL, bearingDeg);
  const backCenter = offsetLngLat(center, halfL, (bearingDeg + 180) % 360);

  const fl = offsetLngLat(frontCenter, halfW, (bearingDeg + 270) % 360);
  const fr = offsetLngLat(frontCenter, halfW, (bearingDeg + 90) % 360);
  const br = offsetLngLat(backCenter, halfW, (bearingDeg + 90) % 360);
  const bl = offsetLngLat(backCenter, halfW, (bearingDeg + 270) % 360);

  return {
    type: 'Polygon',
    coordinates: [[fl, fr, br, bl, fl]],
  };
}

interface ExtrudedLeashSegmentProps {
  color: string;
  base: number;
  height: number;
}

/**
 * Calcula las posiciones de la única Persona 3D (human_walker.glb) y el único Perro 3D (perro_final.glb),
 * y construye únicamente la correa 3D suspendida en el aire desde la mano de la persona hasta el collar del perro.
 */
function buildCompanionPositionsAndLeash3D(state: AvatarRenderState): {
  humanPosition: LngLat;
  dogPosition: LngLat;
  leashLine: Feature<LineString>;
  leash3DSegments: FeatureCollection<Polygon, ExtrudedLeashSegmentProps>;
} {
  const { position, bearing, stepPhase, dog } = state;
  const S = 4.6;
  const humanStride = Math.sin(stepPhase) * 0.14 * S;
  const dogStride = Math.cos(stepPhase * 1.4) * 0.18 * S;

  // Separación lateral entre la única persona (izquierda) y el único perro (derecha, levemente adelantado)
  const lateralSeparation = COMPANION_LATERAL_OFFSET_METERS * S;
  const humanPos = offsetLngLat(
    offsetLngLat(position, humanStride * 0.35, bearing),
    -lateralSeparation * 0.45,
    (bearing + 90) % 360,
  );
  const dogPos = offsetLngLat(
    offsetLngLat(position, 0.42 * S + dogStride * 0.4, bearing),
    lateralSeparation * 0.55,
    (bearing + 90) % 360,
  );

  // Coordenada exacta de la mano derecha de human_walker.glb (altura visual ~7.15 m con scale 8.8)
  const handCoord = offsetLngLat(
    offsetLngLat(humanPos, 0.08 * S, bearing),
    0.34 * S,
    (bearing + 90) % 360,
  );

  // Coordenada exacta del cuello/collar delantero de perro_final.glb (altura visual ~4.6 m con scale 10.2)
  const collarCoord = offsetLngLat(dogPos, 0.32 * S, bearing);

  const leashColor = dog.collarColor || '#E11D48';
  const handHeightM = 7.15;
  const collarHeightM = 4.6;

  const segments: Array<Feature<Polygon, ExtrudedLeashSegmentProps>> = [];

  // Collar 3D en el cuello del perro donde engancha la correa
  segments.push({
    type: 'Feature',
    properties: {
      color: leashColor,
      base: collarHeightM - 0.28,
      height: collarHeightM + 0.24,
    },
    geometry: orientedBoxPolygon(collarCoord, bearing, 0, 0, 0.56, 1.05),
  });

  // Correa 3D suspendida en catenaria desde la mano de la persona hasta el cuello del perro
  const totalDistM = Math.max(0.4, haversineMeters(handCoord[1], handCoord[0], collarCoord[1], collarCoord[0]));
  const leashBearing = bearingLngLat(handCoord, collarCoord);
  const numSteps = 14;
  const segLen = (totalDistM / numSteps) * 1.15;

  for (let i = 0; i < numSteps; i++) {
    const t = (i + 0.5) / numSteps;
    const segCenter: LngLat = [
      handCoord[0] + (collarCoord[0] - handCoord[0]) * t,
      handCoord[1] + (collarCoord[1] - handCoord[1]) * t,
    ];
    const linearZ = handHeightM * (1 - t) + collarHeightM * t;
    // Curva catenaria natural de la correa con leve balanceo al caminar
    const dynamicSag = (0.72 + Math.sin(stepPhase * 1.4) * 0.1) * 4 * t * (1 - t);
    const zMid = linearZ - dynamicSag;

    segments.push({
      type: 'Feature',
      properties: {
        color: leashColor,
        base: Math.max(0.5, zMid - 0.18),
        height: zMid + 0.18,
      },
      geometry: orientedBoxPolygon(segCenter, leashBearing, 0, 0, segLen, 0.24),
    });
  }

  return {
    humanPosition: humanPos,
    dogPosition: dogPos,
    leashLine: {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [handCoord, collarCoord] },
    },
    leash3DSegments: {
      type: 'FeatureCollection',
      features: segments,
    },
  };
}

export const Map3DView = React.forwardRef<Mapbox.MapView, Map3DViewProps>(function Map3DView(
  { textureView = true, styleURL = MAP_STYLE_URL, avatarState, children, ...props },
  ref,
) {
  const [cacheReady, setCacheReady] = useState(rnmbxCacheCleaned);

  useEffect(() => {
    if (rnmbxCacheCleaned) return;
    rnmbxCacheCleaned = true;
    const dir = `${FileSystem.cacheDirectory ?? ''}rnmbx-models`;
    FileSystem.deleteAsync(dir, { idempotent: true })
      .catch(() => undefined)
      .finally(() => setCacheReady(true));
  }, []);

  const humanPreset = avatarState?.human;
  const dogPreset = avatarState?.dog;

  const modelsMap = useMemo<Record<string, number> | null>(() => {
    if (!humanPreset || !dogPreset || !cacheReady) return null;
    return {
      [HUMAN_MODEL_KEY]: humanPreset.modelAsset,
      [DOG_MODEL_KEY]: dogPreset.modelAsset,
    };
  }, [humanPreset, dogPreset, cacheReady]);

  const companionGeometry = useMemo(
    () => (avatarState ? buildCompanionPositionsAndLeash3D(avatarState) : null),
    [avatarState],
  );

  // Dos ShapeSource independientes porque RNMBXModelLayer en Android no implementa updateFilter;
  // así garantizamos exactamente 1 sola persona 3D y 1 solo perro 3D de Blender.
  const humanGlbShape = useMemo<FeatureCollection<Point>>(() => {
    if (!avatarState || !companionGeometry) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'avatar-single-human-node',
          properties: {},
          geometry: { type: 'Point', coordinates: companionGeometry.humanPosition },
        },
      ],
    };
  }, [avatarState, companionGeometry]);

  const dogGlbShape = useMemo<FeatureCollection<Point>>(() => {
    if (!avatarState || !companionGeometry) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'avatar-single-dog-node',
          properties: {},
          geometry: { type: 'Point', coordinates: companionGeometry.dogPosition },
        },
      ],
    };
  }, [avatarState, companionGeometry]);

  const humanRotation = useMemo<number[]>(() => {
    if (!avatarState) return [0, 0, 0];
    const sway = Math.sin(avatarState.stepPhase) * 2.2;
    const yaw = (avatarState.bearing + (avatarState.human.rotationOffset ?? 0) + 360) % 360;
    return [0, Math.round(sway * 10) / 10, Math.round(yaw)];
  }, [avatarState]);

  const dogRotation = useMemo<number[]>(() => {
    if (!avatarState) return [0, 0, 0];
    const trotPitch = Math.sin(avatarState.stepPhase * 1.6) * 3.8;
    const trotRoll = Math.cos(avatarState.stepPhase * 1.6) * 2.2;
    const yaw = (avatarState.bearing + (avatarState.dog.rotationOffset ?? 0) + 360) % 360;
    return [
      Math.round(trotPitch * 10) / 10,
      Math.round(trotRoll * 10) / 10,
      Math.round(yaw),
    ];
  }, [avatarState]);

  return (
    <Mapbox.MapView ref={ref} {...props} styleURL={styleURL} surfaceView={!textureView}>
      <Mapbox.Light
        style={{
          anchor: 'viewport',
          position: [1.5, 210, 45],
          intensity: 0.65,
        }}
      />

      {children}

      {avatarState && modelsMap && companionGeometry && (
        <>
          <Mapbox.Models models={modelsMap} />

          {/* 1. Única Persona 3D (human_walker.glb) */}
          <Mapbox.ShapeSource id="avatar-human-glb-source" shape={humanGlbShape}>
            <Mapbox.ModelLayer
              id="avatar-human-glb-layer"
              style={{
                modelId: HUMAN_MODEL_KEY,
                modelScale: avatarState.human.modelScale,
                modelRotation: humanRotation,
                modelOpacity: 1,
              }}
            />
          </Mapbox.ShapeSource>

          {/* 2. Único Perro 3D de Blender (perro_final.glb orientado hacia adelante) */}
          <Mapbox.ShapeSource id="avatar-dog-glb-source" shape={dogGlbShape}>
            <Mapbox.ModelLayer
              id="avatar-dog-glb-layer"
              style={{
                modelId: DOG_MODEL_KEY,
                modelScale: avatarState.dog.modelScale,
                modelRotation: dogRotation,
                modelOpacity: 1,
              }}
            />
          </Mapbox.ShapeSource>

          {/* 3. Correa 3D suspendida entre la mano de la persona y el collar del perro */}
          <Mapbox.ShapeSource id="avatar-leash-line-source" shape={companionGeometry.leashLine}>
            <Mapbox.LineLayer
              id="avatar-leash-line-layer"
              style={{
                lineColor: avatarState.dog.collarColor || '#E11D48',
                lineWidth: 2.8,
                lineCap: 'round',
              }}
            />
          </Mapbox.ShapeSource>

          <Mapbox.ShapeSource id="avatar-leash-3d-source" shape={companionGeometry.leash3DSegments}>
            <Mapbox.FillExtrusionLayer
              id="avatar-leash-3d-layer"
              minZoomLevel={12}
              maxZoomLevel={22}
              style={{
                fillExtrusionColor: ['get', 'color'],
                fillExtrusionBase: ['get', 'base'],
                fillExtrusionHeight: ['get', 'height'],
                fillExtrusionOpacity: 0.98,
              }}
            />
          </Mapbox.ShapeSource>
        </>
      )}
    </Mapbox.MapView>
  );
});
