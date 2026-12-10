import * as FileSystem from 'expo-file-system/legacy';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import React, { useEffect, useMemo, useState } from 'react';

import {
  resolveGlbModelAsset,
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
  /**
   * Cuando es `true` (ej. Mapa general sin paseo activo), la persona y el perro
   * permanecen quietos en su pose estática (`persona_final.glb` + `perro_final.glb`).
   * Cuando es `false` / omitido (Video Recap 3D y Paseo en Vivo), reproducen los
   * 12 frames horneados de Blender (`ArmatureAction` y `Trote_Cola_Loop`).
   */
  isIdle?: boolean;
}

export interface FriendAvatarRenderState extends AvatarRenderState {
  id: string;
}

export interface Map3DViewProps extends Omit<MapViewProps, 'surfaceView'> {
  /**
   * [Android] Renderiza el mapa en un TextureView (en lugar de GLSurfaceView).
   * OBLIGATORIO para poder capturar los cuadros del mapa en el video recap.
   */
  textureView?: boolean;
  /**
   * Estado del par del usuario activo: 1 Persona 3D + 1 Perro 3D unidos por una correa 3D.
   */
  avatarState?: AvatarRenderState;
  /**
   * Pares Persona 3D + Perro 3D de amigos conectados en vivo (`live_locations`).
   */
  friendAvatars?: FriendAvatarRenderState[];
}

/** Desplazamiento lateral (~1.1 m reales escalados al visor 3D) para que queden a la par sin superponerse */
export const COMPANION_LATERAL_OFFSET_METERS = 1.1;

const HUMAN_IDLE_KEY = 'model-persona-idle-v7';
const DOG_IDLE_KEY = 'model-perro-idle-v7';
const HUMAN_ANIM_KEY_PREFIX = 'model-persona-anim-v7-f';
const DOG_ANIM_KEY_PREFIX = 'model-perro-anim-v7-f';
const TWO_PI = Math.PI * 2;

function phaseToFrameIndex(phaseRad: number, frameCount: number): number {
  if (frameCount <= 1) return 0;
  const normalized = ((phaseRad / TWO_PI) % 1 + 1) % 1;
  return Math.floor(normalized * frameCount) % frameCount;
}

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

function buildCompanionPositionsAndLeash3D(state: AvatarRenderState): {
  humanPosition: LngLat;
  dogPosition: LngLat;
  leashLine: Feature<LineString>;
  leash3DSegments: Array<Feature<Polygon, ExtrudedLeashSegmentProps>>;
} {
  const { position, bearing, stepPhase, dog, isIdle } = state;
  const S = 4.6;
  const humanStride = isIdle ? 0 : Math.sin(stepPhase) * 0.14 * S;
  const dogStride = isIdle ? 0 : Math.cos(stepPhase * 1.4) * 0.18 * S;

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

  const handCoord = offsetLngLat(
    offsetLngLat(humanPos, 0.08 * S, bearing),
    0.34 * S,
    (bearing + 90) % 360,
  );

  const collarCoord = offsetLngLat(dogPos, 0.32 * S, bearing);

  const leashColor = dog.collarColor || '#E11D48';
  const handHeightM = 7.15;
  const collarHeightM = 4.6;

  const segments: Array<Feature<Polygon, ExtrudedLeashSegmentProps>> = [];

  segments.push({
    type: 'Feature',
    properties: {
      color: leashColor,
      base: collarHeightM - 0.28,
      height: collarHeightM + 0.24,
    },
    geometry: orientedBoxPolygon(collarCoord, bearing, 0, 0, 0.56, 1.05),
  });

  const totalDistM = Math.max(
    0.4,
    haversineMeters(handCoord[1], handCoord[0], collarCoord[1], collarCoord[0]),
  );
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
    const sagWave = isIdle ? 0 : Math.sin(stepPhase * 1.4) * 0.1;
    const dynamicSag = (0.72 + sagWave) * 4 * t * (1 - t);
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
      properties: { color: leashColor },
      geometry: { type: 'LineString', coordinates: [handCoord, collarCoord] },
    },
    leash3DSegments: segments,
  };
}

interface CompanionLayerItemProps {
  idPrefix: string;
  state: AvatarRenderState;
  hasAnimFramesLoaded: boolean;
}

function Companion3DLayers({
  idPrefix,
  state,
  hasAnimFramesLoaded,
}: CompanionLayerItemProps) {
  const geom = useMemo(() => buildCompanionPositionsAndLeash3D(state), [state]);

  const useAnim = !state.isIdle && hasAnimFramesLoaded;
  const hFrameCount = state.human.animationFrames?.length || 1;
  const dFrameCount = state.dog.animationFrames?.length || 1;

  const humanModelId = useAnim
    ? `${HUMAN_ANIM_KEY_PREFIX}${phaseToFrameIndex(state.stepPhase, hFrameCount)}`
    : HUMAN_IDLE_KEY;
  const dogModelId = useAnim
    ? `${DOG_ANIM_KEY_PREFIX}${phaseToFrameIndex(state.stepPhase * 1.25, dFrameCount)}`
    : DOG_IDLE_KEY;

  const humanYaw = Math.round((state.bearing + (state.human.rotationOffset ?? 0) + 360) % 360);
  const dogYaw = Math.round((state.bearing + (state.dog.rotationOffset ?? 0) + 360) % 360);

  const humanShape = useMemo<FeatureCollection<Point>>(
    () => ({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: `${idPrefix}-human-node`,
          properties: { modelId: humanModelId },
          geometry: { type: 'Point', coordinates: geom.humanPosition },
        },
      ],
    }),
    [idPrefix, humanModelId, geom.humanPosition],
  );

  const dogShape = useMemo<FeatureCollection<Point>>(
    () => ({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: `${idPrefix}-dog-node`,
          properties: { modelId: dogModelId },
          geometry: { type: 'Point', coordinates: geom.dogPosition },
        },
      ],
    }),
    [idPrefix, dogModelId, geom.dogPosition],
  );

  const leashLineShape = useMemo<Feature<LineString>>(() => geom.leashLine, [geom.leashLine]);
  const leash3DShape = useMemo<FeatureCollection<Polygon, ExtrudedLeashSegmentProps>>(
    () => ({
      type: 'FeatureCollection',
      features: geom.leash3DSegments,
    }),
    [geom.leash3DSegments],
  );

  const humanRotation = useMemo<number[]>(() => [0, 0, humanYaw], [humanYaw]);
  const dogRotation = useMemo<number[]>(() => [0, 0, dogYaw], [dogYaw]);

  const humanLayerStyle = useMemo(
    () => ({
      modelId: ['get', 'modelId'] as const,
      modelScale: state.human.modelScale ?? [8.8, 8.8, 8.8],
      modelRotation: humanRotation,
      modelOpacity: 1,
    }),
    [state.human.modelScale, humanRotation],
  );

  const dogLayerStyle = useMemo(
    () => ({
      modelId: ['get', 'modelId'] as const,
      modelScale: state.dog.modelScale ?? [10.2, 10.2, 10.2],
      modelRotation: dogRotation,
      modelOpacity: 1,
    }),
    [state.dog.modelScale, dogRotation],
  );

  return (
    <>
      <Mapbox.ShapeSource id={`${idPrefix}-human-glb-source`} shape={humanShape}>
        <Mapbox.ModelLayer
          id={`${idPrefix}-human-glb-layer`}
          style={humanLayerStyle as React.ComponentProps<typeof Mapbox.ModelLayer>['style']}
        />
      </Mapbox.ShapeSource>

      <Mapbox.ShapeSource id={`${idPrefix}-dog-glb-source`} shape={dogShape}>
        <Mapbox.ModelLayer
          id={`${idPrefix}-dog-glb-layer`}
          style={dogLayerStyle as React.ComponentProps<typeof Mapbox.ModelLayer>['style']}
        />
      </Mapbox.ShapeSource>

      <Mapbox.ShapeSource id={`${idPrefix}-leash-line-source`} shape={leashLineShape}>
        <Mapbox.LineLayer
          id={`${idPrefix}-leash-line-layer`}
          style={{
            lineColor: state.dog.collarColor || '#E11D48',
            lineWidth: 2.8,
            lineCap: 'round',
          }}
        />
      </Mapbox.ShapeSource>

      <Mapbox.ShapeSource id={`${idPrefix}-leash-3d-source`} shape={leash3DShape}>
        <Mapbox.FillExtrusionLayer
          id={`${idPrefix}-leash-3d-layer`}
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
  );
}

export const Map3DView = React.forwardRef<Mapbox.MapView, Map3DViewProps>(function Map3DView(
  { textureView = true, styleURL = MAP_STYLE_URL, avatarState, friendAvatars, children, ...props },
  ref,
) {
  const [cacheReady, setCacheReady] = useState(rnmbxCacheCleaned);
  const [resolvedModels, setResolvedModels] = useState<Record<string, string | number> | null>(
    null,
  );
  const [hasAnimFramesLoaded, setHasAnimFramesLoaded] = useState(false);

  useEffect(() => {
    if (rnmbxCacheCleaned) return;
    rnmbxCacheCleaned = true;
    const dir = `${FileSystem.cacheDirectory ?? ''}rnmbx-models`;
    FileSystem.deleteAsync(dir, { idempotent: true })
      .catch(() => undefined)
      .finally(() => setCacheReady(true));
  }, []);

  const allCompanions = useMemo<Array<{ idPrefix: string; state: AvatarRenderState }>>(() => {
    const list: Array<{ idPrefix: string; state: AvatarRenderState }> = [];
    if (avatarState) {
      list.push({ idPrefix: 'avatar', state: avatarState });
    }
    if (friendAvatars && friendAvatars.length > 0) {
      for (const f of friendAvatars) {
        const safeId = f.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'friend';
        list.push({ idPrefix: `friend-${safeId}`, state: f });
      }
    }
    return list;
  }, [avatarState, friendAvatars]);

  const refCompanion = allCompanions[0]?.state;
  const humanPreset = refCompanion?.human;
  const dogPreset = refCompanion?.dog;
  const needsAnimations = allCompanions.some((c) => !c.state.isIdle);

  // Resuelve los .glb a rutas `file:///.../*.glb` válidas para Mapbox v11 (también en Metro Dev Client)
  useEffect(() => {
    if (!cacheReady || !humanPreset || !dogPreset) return;
    let alive = true;

    (async () => {
      try {
        const [idleHumanUri, idleDogUri] = await Promise.all([
          resolveGlbModelAsset(humanPreset.modelAsset, 'persona_final.glb'),
          resolveGlbModelAsset(dogPreset.modelAsset, 'perro_final.glb'),
        ]);

        const baseMap: Record<string, string | number> = {
          [HUMAN_IDLE_KEY]: idleHumanUri,
          [DOG_IDLE_KEY]: idleDogUri,
        };

        if (!needsAnimations) {
          if (alive) {
            setResolvedModels(baseMap);
            setHasAnimFramesLoaded(false);
          }
          return;
        }

        // Mostrar primero los modelos base y cargar los 12 frames de animación de Blender
        if (alive) {
          setResolvedModels(baseMap);
        }

        const humanFrames = humanPreset.animationFrames?.length
          ? humanPreset.animationFrames
          : [humanPreset.modelAsset];
        const dogFrames = dogPreset.animationFrames?.length
          ? dogPreset.animationFrames
          : [dogPreset.modelAsset];

        const [resolvedHumanFrames, resolvedDogFrames] = await Promise.all([
          Promise.all(
            humanFrames.map((asset, idx) =>
              resolveGlbModelAsset(asset, `persona_f${String(idx).padStart(2, '0')}.glb`),
            ),
          ),
          Promise.all(
            dogFrames.map((asset, idx) =>
              resolveGlbModelAsset(asset, `perro_f${String(idx).padStart(2, '0')}.glb`),
            ),
          ),
        ]);

        const fullMap: Record<string, string | number> = { ...baseMap };
        resolvedHumanFrames.forEach((uri, idx) => {
          fullMap[`${HUMAN_ANIM_KEY_PREFIX}${idx}`] = uri;
        });
        resolvedDogFrames.forEach((uri, idx) => {
          fullMap[`${DOG_ANIM_KEY_PREFIX}${idx}`] = uri;
        });

        if (alive) {
          setResolvedModels(fullMap);
          setHasAnimFramesLoaded(true);
        }
      } catch (e) {
        console.warn('[Map3DView] error resolviendo modelos .glb:', e);
      }
    })();

    return () => {
      alive = false;
    };
  }, [cacheReady, humanPreset, dogPreset, needsAnimations]);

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

      {allCompanions.length > 0 && resolvedModels && (
        <>
          <Mapbox.Models models={resolvedModels} />

          {allCompanions.map((item) => (
            <Companion3DLayers
              key={item.idPrefix}
              idPrefix={item.idPrefix}
              state={item.state}
              hasAnimFramesLoaded={hasAnimFramesLoaded}
            />
          ))}
        </>
      )}
    </Mapbox.MapView>
  );
});
