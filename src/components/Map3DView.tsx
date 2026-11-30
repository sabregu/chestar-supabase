import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import React, { useEffect, useMemo, useState } from 'react';

import {
  resolveAvatarGlbUri,
  type DogAvatarPreset,
  type HumanAvatarPreset,
} from '@/constants/avatars';
import Mapbox, { MAP_STYLE_URL } from '@/services/mapbox';
import { offsetLngLat, type LngLat } from '@/utils/geo';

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
   * Estado del par Persona (`human_walker.glb`) + Perro 3D caminando a la par (~1.1 m lateral).
   */
  avatarState?: AvatarRenderState;
}

/** Desplazamiento lateral estándar (~1.1 m reales escalados al visor 3D) para que caminen a la par sin superponerse */
export const COMPANION_LATERAL_OFFSET_METERS = 1.1;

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

interface ExtrudedPartProps {
  color: string;
  base: number;
  height: number;
}

function buildAvatar3DExtrusions(state: AvatarRenderState): {
  parts: FeatureCollection<Polygon, ExtrudedPartProps>;
  leash: Feature<LineString>;
  humanPosition: LngLat;
  dogPosition: LngLat;
} {
  const { position, bearing, stepPhase, human, dog } = state;
  const S = 3.2;
  const stride = Math.sin(stepPhase) * 0.35 * S;
  const wag = Math.sin(stepPhase * 1.8) * 0.22 * S;

  // Desplazamiento lateral de ~1.1 m (escalado con el factor visual del mapa 3D) para caminar a la par
  const lateralSeparation = COMPANION_LATERAL_OFFSET_METERS * S;
  const humanPos = offsetLngLat(position, -lateralSeparation * 0.45, (bearing + 90) % 360);
  const dogPos = offsetLngLat(
    offsetLngLat(position, 0.35 * S, bearing),
    lateralSeparation * 0.55,
    (bearing + 90) % 360,
  );

  const features: Array<Feature<Polygon, ExtrudedPartProps>> = [];
  const addPart = (
    orig: LngLat,
    brng: number,
    fwd: number,
    right: number,
    len: number,
    wid: number,
    base: number,
    height: number,
    color: string,
  ) => {
    features.push({
      type: 'Feature',
      properties: { color, base, height },
      geometry: orientedBoxPolygon(orig, brng, fwd, right, len, wid),
    });
  };

  // --- PERSONA 3D (Paleta human_walker.glb: Zapatillas #23252A, Pantalón #6E5D38, Musculosa #3B66B8, Piel #E6C596, Cabello #1E1E24) ---
  const shoeColor = human.shoeColor ?? '#23252A';
  addPart(humanPos, bearing, stride + 0.04 * S, -0.18 * S, 0.32 * S, 0.22 * S, 0, 0.14 * S, shoeColor);
  addPart(humanPos, bearing, -stride + 0.04 * S, 0.18 * S, 0.32 * S, 0.22 * S, 0, 0.14 * S, shoeColor);
  addPart(humanPos, bearing, stride, -0.18 * S, 0.28 * S, 0.22 * S, 0.14 * S, 0.90 * S, human.pantsColor);
  addPart(humanPos, bearing, -stride, 0.18 * S, 0.28 * S, 0.22 * S, 0.14 * S, 0.90 * S, human.pantsColor);
  addPart(humanPos, bearing, 0, 0, 0.42 * S, 0.62 * S, 0.90 * S, 1.43 * S, human.shirtColor);
  // Brazos descubiertos en tono piel (~15° separados del torso)
  addPart(humanPos, bearing, -stride * 0.6, -0.44 * S, 0.22 * S, 0.20 * S, 0.84 * S, 1.40 * S, human.skinColor);
  addPart(humanPos, bearing, stride * 0.6, 0.44 * S, 0.22 * S, 0.20 * S, 0.84 * S, 1.40 * S, human.skinColor);
  // Cabeza y cuello en tono piel (#E6C596) + Cabello corto (#1E1E24)
  addPart(humanPos, bearing, 0, 0, 0.36 * S, 0.36 * S, 1.43 * S, 1.68 * S, human.skinColor);
  addPart(humanPos, bearing, -0.02 * S, 0, 0.39 * S, 0.39 * S, 1.64 * S, 1.75 * S, human.hairColor);

  // --- PERRO 3D (Chester caminando a la par a ~1.1 m lateral) ---
  const dL = 0.92 * S * dog.bodyLengthRatio;
  const dH = 0.54 * S * dog.bodyHeightRatio;
  const dogStride = Math.cos(stepPhase * 1.4) * 0.20 * S;

  addPart(dogPos, bearing, dL * 0.34 + dogStride, -0.15 * S, 0.17 * S, 0.15 * S, 0, dH * 0.65, dog.coatColor);
  addPart(dogPos, bearing, dL * 0.34 - dogStride, 0.15 * S, 0.17 * S, 0.15 * S, 0, dH * 0.65, dog.coatColor);
  addPart(dogPos, bearing, -dL * 0.34 - dogStride, -0.15 * S, 0.17 * S, 0.15 * S, 0, dH * 0.65, dog.coatColor);
  addPart(dogPos, bearing, -dL * 0.34 + dogStride, 0.15 * S, 0.17 * S, 0.15 * S, 0, dH * 0.65, dog.coatColor);
  addPart(dogPos, bearing, 0, 0, dL, 0.44 * S, dH * 0.55, dH * 1.25, dog.coatColor);
  addPart(dogPos, bearing, dL * 0.36, 0, 0.16 * S, 0.48 * S, dH * 1.05, dH * 1.32, dog.collarColor);
  addPart(dogPos, bearing, dL * 0.48, 0, 0.38 * S, 0.38 * S, dH * 1.15, dH * 1.72, dog.accentColor);
  addPart(dogPos, bearing, dL * 0.72, 0, 0.22 * S, 0.22 * S, dH * 1.22, dH * 1.52, dog.accentColor);
  addPart(dogPos, bearing, -dL * 0.54, wag, 0.22 * S, 0.14 * S, dH * 1.18, dH * 1.65, dog.coatColor);

  const handCoord = offsetLngLat(
    offsetLngLat(humanPos, 0.12 * S, bearing),
    0.42 * S,
    (bearing + 90) % 360,
  );
  const collarCoord = offsetLngLat(dogPos, dL * 0.32, bearing);

  return {
    parts: { type: 'FeatureCollection', features },
    leash: {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [handCoord, collarCoord] },
    },
    humanPosition: humanPos,
    dogPosition: dogPos,
  };
}

export const Map3DView = React.forwardRef<Mapbox.MapView, Map3DViewProps>(function Map3DView(
  { textureView = true, styleURL = MAP_STYLE_URL, avatarState, children, ...props },
  ref,
) {
  const [resolvedGlbUris, setResolvedGlbUris] = useState<{
    humanUri: string | number;
    dogUri: string | number;
  } | null>(null);

  const humanPreset = avatarState?.human;
  const dogPreset = avatarState?.dog;

  useEffect(() => {
    let alive = true;
    if (!humanPreset || !dogPreset) return;
    Promise.all([resolveAvatarGlbUri(humanPreset), resolveAvatarGlbUri(dogPreset)])
      .then(([humanUri, dogUri]) => {
        if (alive) setResolvedGlbUris({ humanUri, dogUri });
      })
      .catch(() => {
        if (alive) {
          setResolvedGlbUris({
            humanUri: humanPreset.modelAsset,
            dogUri: dogPreset.modelAsset,
          });
        }
      });
    return () => {
      alive = false;
    };
  }, [humanPreset, dogPreset]);

  const modelsMap = useMemo<Record<string, string | number> | null>(() => {
    if (!humanPreset || !dogPreset) return null;
    return {
      [humanPreset.id]: resolvedGlbUris?.humanUri ?? humanPreset.modelAsset,
      [dogPreset.id]: resolvedGlbUris?.dogUri ?? dogPreset.modelAsset,
    };
  }, [humanPreset, dogPreset, resolvedGlbUris]);

  const avatarGeometry = useMemo(
    () => (avatarState ? buildAvatar3DExtrusions(avatarState) : null),
    [avatarState],
  );

  const glbPoints = useMemo<FeatureCollection<Point>>(() => {
    if (!avatarState || !avatarGeometry) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'avatar-human-node',
          properties: { kind: 'human', modelId: avatarState.human.id },
          geometry: { type: 'Point', coordinates: avatarGeometry.humanPosition },
        },
        {
          type: 'Feature',
          id: 'avatar-dog-node',
          properties: { kind: 'dog', modelId: avatarState.dog.id },
          geometry: { type: 'Point', coordinates: avatarGeometry.dogPosition },
        },
      ],
    };
  }, [avatarState, avatarGeometry]);

  const modelRotation = useMemo<number[]>(
    () => [0, 0, avatarState ? Math.round(avatarState.bearing) : 0],
    [avatarState],
  );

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

      {avatarState && modelsMap && avatarGeometry && (
        <>
          <Mapbox.Models models={modelsMap} />

          <Mapbox.ShapeSource id="avatar-glb-source" shape={glbPoints}>
            <Mapbox.ModelLayer
              id="avatar-human-glb-layer"
              filter={['==', ['get', 'kind'], 'human']}
              style={{
                modelId: avatarState.human.id,
                modelScale: avatarState.human.modelScale,
                modelRotation,
                modelOpacity: 1,
              }}
            />
            <Mapbox.ModelLayer
              id="avatar-dog-glb-layer"
              filter={['==', ['get', 'kind'], 'dog']}
              style={{
                modelId: avatarState.dog.id,
                modelScale: avatarState.dog.modelScale,
                modelRotation,
                modelOpacity: 1,
              }}
            />
          </Mapbox.ShapeSource>

          <Mapbox.ShapeSource id="avatar-leash-source" shape={avatarGeometry.leash}>
            <Mapbox.LineLayer
              id="avatar-leash-layer"
              style={{
                lineColor: avatarState.dog.collarColor,
                lineWidth: 2.5,
                lineCap: 'round',
              }}
            />
          </Mapbox.ShapeSource>

          <Mapbox.ShapeSource id="avatar-3d-extrusions-source" shape={avatarGeometry.parts}>
            <Mapbox.FillExtrusionLayer
              id="avatar-3d-extrusions-layer"
              minZoomLevel={12}
              maxZoomLevel={22}
              style={{
                fillExtrusionColor: ['get', 'color'],
                fillExtrusionBase: ['get', 'base'],
                fillExtrusionHeight: ['get', 'height'],
                fillExtrusionOpacity: 0.96,
              }}
            />
          </Mapbox.ShapeSource>
        </>
      )}
    </Mapbox.MapView>
  );
});
