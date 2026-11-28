import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import React, { memo, useMemo } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { Map3DView } from '@/components/Map3DView';
import { COLORS, PHOTO_CARD_SECONDS } from '@/constants';
import type { Choreography, FrameSpec } from '@/recap/choreography';
import Mapbox, { MAP_STYLE_URL } from '@/services/mapbox';
import { formatDate, formatDistance, formatDurationShort, formatTime } from '@/utils/format';
import { clamp, partialLine } from '@/utils/geo';

export interface RecapStageProps {
  width: number;
  height: number;
  choreography: Choreography;
  frame: FrameSpec;
  walkStartedAt: number;
  walkDurationSeconds: number;
  stageRef: React.RefObject<View | null>;
  onMapLoaded: () => void;
  onMapIdle: () => void;
}

const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

/** Estilo animado de la tarjeta, 100% derivado del cuadro (render determinista). */
function cardAnimation(t: number) {
  const fade = 0.25;
  const inT = clamp(t / fade, 0, 1);
  const outT = clamp((PHOTO_CARD_SECONDS - t) / fade, 0, 1);
  const opacity = Math.min(inT, outT);
  const scale = t < fade ? 0.8 + 0.2 * easeOutBack(inT) : 0.92 + 0.08 * outT;
  const translateY = (1 - Math.min(inT, outT)) * 24;
  return { opacity, transform: [{ translateY }, { scale }] };
}

/**
 * Escenario 9:16 que se captura cuadro a cuadro: mapa 3D (TextureView) + overlays.
 * Todo lo que deba aparecer en el video tiene que estar DENTRO de este View.
 */
function RecapStageBase({
  width,
  height,
  choreography,
  frame,
  walkStartedAt,
  walkDurationSeconds,
  stageRef,
  onMapLoaded,
  onMapIdle,
}: RecapStageProps) {
  const { coords, cum, stops, totalDistance } = choreography;
  const s = width / 360; // escala tipográfica relativa al escenario

  const progressLine = useMemo<Feature<LineString>>(
    () => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: partialLine(coords, cum, frame.distance) },
    }),
    [coords, cum, frame.distance],
  );

  const pins = useMemo<FeatureCollection<Point>>(
    () => ({
      type: 'FeatureCollection',
      features: stops.slice(0, frame.revealedPhotos).map((stop) => ({
        type: 'Feature',
        id: stop.photo.id,
        properties: { active: frame.activePhoto === stop.index },
        geometry: { type: 'Point', coordinates: stop.coord },
      })),
    }),
    [stops, frame.revealedPhotos, frame.activePhoto],
  );

  const walker = useMemo<Feature<Point>>(
    () => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: frame.head } }),
    [frame.head],
  );

  // Se montan solo la tarjeta activa y las 2 próximas (precarga de imagen).
  const mountedCards = stops.filter(
    (stop) =>
      stop.index === frame.activePhoto ||
      (stop.index >= frame.revealedPhotos && stop.index < frame.revealedPhotos + 2),
  );

  const introOpacity = frame.phase === 'intro' ? 1 : frame.phase === 'travel' && frame.revealedPhotos === 0 ? clamp(1 - frame.phaseT / 0.6, 0, 1) : 0;
  const outroOpacity = frame.phase === 'outro' ? clamp((frame.phaseT - 0.4) / 0.5, 0, 1) : 0;

  return (
    <View ref={stageRef} collapsable={false} style={{ width, height, overflow: 'hidden' }}>
      <Map3DView
        style={StyleSheet.absoluteFill}
        styleURL={MAP_STYLE_URL}
        // TextureView obligatorio en Android: permite capturar los cuadros del mapa.
        textureView={true}
        compassEnabled={false}
        scaleBarEnabled={false}
        logoEnabled
        logoPosition={{ bottom: 6 * s, left: 6 * s }}
        attributionEnabled
        attributionPosition={{ bottom: 6 * s, right: 6 * s }}
        scrollEnabled={false}
        zoomEnabled={false}
        pitchEnabled={false}
        rotateEnabled={false}
        onDidFinishLoadingMap={onMapLoaded}
        onMapIdle={onMapIdle}
      >
        <Mapbox.Camera
          centerCoordinate={frame.center}
          zoomLevel={frame.zoom}
          pitch={frame.pitch}
          heading={frame.heading}
          animationMode="none"
          animationDuration={0}
        />

        {/* Edificios 3D extruidos desde la capa "building" del estilo Streets */}
        <Mapbox.FillExtrusionLayer
          id="recap-3d-buildings"
          sourceID="composite"
          sourceLayerID="building"
          filter={['==', ['get', 'extrude'], 'true']}
          minZoomLevel={14}
          maxZoomLevel={22}
          style={{
            fillExtrusionColor: '#E8DED2',
            fillExtrusionHeight: ['interpolate', ['linear'], ['zoom'], 14, 0, 15.2, ['get', 'height']],
            fillExtrusionBase: ['interpolate', ['linear'], ['zoom'], 14, 0, 15.2, ['get', 'min_height']],
            fillExtrusionOpacity: 0.9,
          }}
        />

        {/* Trazado dibujándose en tiempo real */}
        <Mapbox.ShapeSource id="recap-progress" shape={progressLine}>
          <Mapbox.LineLayer
            id="recap-progress-glow"
            style={{ lineColor: COLORS.primary, lineWidth: 14, lineOpacity: 0.25, lineBlur: 6, lineCap: 'round', lineJoin: 'round' }}
          />
          <Mapbox.LineLayer
            id="recap-progress-casing"
            style={{ lineColor: '#FFFFFF', lineWidth: 8, lineCap: 'round', lineJoin: 'round' }}
          />
          <Mapbox.LineLayer
            id="recap-progress-line"
            style={{ lineColor: COLORS.primary, lineWidth: 5, lineCap: 'round', lineJoin: 'round' }}
          />
        </Mapbox.ShapeSource>

        {/* Pines de fotos ya alcanzadas */}
        <Mapbox.ShapeSource id="recap-photo-pins" shape={pins}>
          <Mapbox.CircleLayer
            id="recap-photo-pins-halo"
            style={{
              circleRadius: ['case', ['get', 'active'], 16, 11],
              circleColor: '#FFFFFF',
              circlePitchAlignment: 'map',
            }}
          />
          <Mapbox.CircleLayer
            id="recap-photo-pins-dot"
            style={{
              circleRadius: ['case', ['get', 'active'], 11, 7],
              circleColor: '#D62976',
              circlePitchAlignment: 'map',
            }}
          />
        </Mapbox.ShapeSource>

        {/* Paseante */}
        <Mapbox.ShapeSource id="recap-walker" shape={walker}>
          <Mapbox.CircleLayer
            id="recap-walker-halo"
            style={{ circleRadius: 18, circleColor: COLORS.primary, circleOpacity: 0.28, circlePitchAlignment: 'map' }}
          />
          <Mapbox.CircleLayer
            id="recap-walker-dot"
            style={{
              circleRadius: 7,
              circleColor: '#FFFFFF',
              circleStrokeColor: COLORS.primary,
              circleStrokeWidth: 3,
              circlePitchAlignment: 'map',
            }}
          />
        </Mapbox.ShapeSource>
      </Map3DView>

      {/* ---------- Overlays (también se capturan) ---------- */}
      <View pointerEvents="none" style={[styles.header, { top: 18 * s, left: 16 * s, right: 16 * s }]}>
        <View style={[styles.badge, { paddingHorizontal: 12 * s, paddingVertical: 6 * s, borderRadius: 14 * s }]}>
          <Text style={[styles.badgeTitle, { fontSize: 15 * s }]}>🐾 Paseo del día</Text>
          <Text style={[styles.badgeSubtitle, { fontSize: 11 * s }]}>{formatDate(walkStartedAt)}</Text>
        </View>
        <View style={[styles.badge, { paddingHorizontal: 10 * s, paddingVertical: 6 * s, borderRadius: 14 * s }]}>
          <Text style={[styles.badgeTitle, { fontSize: 15 * s }]}>{formatDistance(frame.distance)}</Text>
          <Text style={[styles.badgeSubtitle, { fontSize: 11 * s }]}>
            📸 {frame.revealedPhotos}/{stops.length}
          </Text>
        </View>
      </View>

      {introOpacity > 0 && (
        <View pointerEvents="none" style={[styles.centerOverlay, { opacity: introOpacity }]}>
          <Text style={[styles.introText, { fontSize: 30 * s }]}>¡A pasear! 🐕</Text>
        </View>
      )}

      {mountedCards.map((stop) => {
        const visible = stop.index === frame.activePhoto;
        const anim = visible ? cardAnimation(frame.phaseT) : { opacity: 0 };
        return (
          <View
            key={stop.photo.id}
            pointerEvents="none"
            style={[styles.cardWrap, { top: height * 0.13, paddingHorizontal: width * 0.14 }, anim]}
          >
            <View style={[styles.card, { padding: 8 * s, borderRadius: 18 * s }]}>
              <Image
                source={{ uri: stop.photo.photo_uri }}
                resizeMethod="resize"
                style={{ width: '100%', aspectRatio: 3 / 4, borderRadius: 12 * s, backgroundColor: '#EEE' }}
              />
              <View style={[styles.cardFooter, { marginTop: 8 * s }]}>
                <Text style={[styles.cardTime, { fontSize: 16 * s }]}>🕒 {formatTime(stop.photo.timestamp)}</Text>
                <Text style={[styles.cardIndex, { fontSize: 13 * s }]}>
                  Foto {stop.index + 1} de {stops.length}
                </Text>
              </View>
            </View>
          </View>
        );
      })}

      {outroOpacity > 0 && (
        <View pointerEvents="none" style={[styles.outro, { bottom: 48 * s, left: 20 * s, right: 20 * s, opacity: outroOpacity, padding: 16 * s, borderRadius: 20 * s }]}>
          <Text style={[styles.outroTitle, { fontSize: 20 * s }]}>¡Paseo completado! 🐶</Text>
          <View style={[styles.outroStats, { marginTop: 10 * s }]}>
            <Stat label="Distancia" value={formatDistance(totalDistance)} s={s} />
            <Stat label="Duración" value={formatDurationShort(walkDurationSeconds)} s={s} />
            <Stat label="Fotos" value={String(stops.length)} s={s} />
          </View>
        </View>
      )}
    </View>
  );
}

function Stat({ label, value, s }: { label: string; value: string; s: number }) {
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <Text style={{ fontSize: 20 * s, fontWeight: '800', color: COLORS.text }}>{value}</Text>
      <Text style={{ fontSize: 11 * s, color: COLORS.textMuted, marginTop: 2 * s }}>{label}</Text>
    </View>
  );
}

export const RecapStage = memo(RecapStageBase);

const styles = StyleSheet.create({
  header: { position: 'absolute', flexDirection: 'row', justifyContent: 'space-between' },
  badge: { backgroundColor: 'rgba(255,255,255,0.92)' },
  badgeTitle: { fontWeight: '800', color: COLORS.text },
  badgeSubtitle: { color: COLORS.textMuted, marginTop: 1 },
  centerOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  introText: {
    fontWeight: '900',
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  cardWrap: { position: 'absolute', left: 0, right: 0 },
  card: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTime: { fontWeight: '800', color: COLORS.text },
  cardIndex: { color: COLORS.textMuted, fontWeight: '600' },
  outro: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.95)', elevation: 8 },
  outroTitle: { fontWeight: '900', color: COLORS.text, textAlign: 'center' },
  outroStats: { flexDirection: 'row' },
});
