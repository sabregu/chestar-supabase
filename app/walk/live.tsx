import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import * as Notifications from 'expo-notifications';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Map3DView, type AvatarRenderState } from '@/components/Map3DView';
import { CHESTAR_LOGO } from '@/components/PawPalsHeader';
import {
  DEFAULT_AVATARS,
  getDogAvatar,
  getHumanAvatar,
  type SelectedAvatars,
} from '@/constants/avatars';
import { CHESTER_PHOTO, getCommunityDogImage } from '@/constants/communityImages';
import demoRouteData from '@/constants/demoRouteData.json';
import { useAuth } from '@/context/AuthContext';
import {
  getActiveWalk,
  getPawPalsSettings,
  getRoutePoints,
  getSelectedAvatars,
  getWalkEvents,
  getWalkPhotos,
  subscribeCommunityChanges,
  type Walk,
  type WalkEvent,
  type WalkEventType,
  type WalkPhoto,
} from '@/db/database';
import {
  apiFinishWalk,
  apiStartWalk,
  apiTrackWalk,
  formatPaceMinKm,
  type WalkLiveState,
} from '@/services/apiContract';
import { DEMO_WALK_ID } from '@/services/demoWalk';
import Mapbox, { MAP_STYLE_URL } from '@/services/mapbox';
import { isPhotoPromptData } from '@/services/notifications';
import {
  promptWindowRemaining,
  readPromptState,
  tickPhotoPrompt,
  type PhotoPromptState,
} from '@/services/photoScheduler';
import {
  syncCompletedWalkToSupabase,
  upsertMyLiveLocation,
} from '@/services/socialRepository';
import { ensureTrackingForActiveWalk, openAppSettings, requestWalkPermissions } from '@/services/tracking';
import { useAppTheme } from '@/theme/ThemeContext';
import { formatDuration } from '@/utils/format';
import { offsetLngLat, type LngLat } from '@/utils/geo';

const DAILY_GOAL_KM = 3.5;

const EVENT_META: Record<
  WalkEventType,
  { label: string; shortLabel: string; color: string; icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'] }
> = {
  water: {
    label: 'Hidratación (Agua)',
    shortLabel: 'Agua',
    color: '#38BDF8',
    icon: 'cup-water',
  },
  pee_poop: {
    label: 'Pipí / Popó',
    shortLabel: 'Pipí / Popó',
    color: '#F59E0B',
    icon: 'emoticon-poop',
  },
  dog_interaction: {
    label: 'Interacción con otro perro',
    shortLabel: 'Otro perro',
    color: '#10B981',
    icon: 'dog-side',
  },
};

export default function LiveWalkScreen() {
  const { colors } = useAppTheme();
  const { bundle } = useAuth();
  const [walk, setWalk] = useState<Walk | null>(null);
  const [walkState, setWalkState] = useState<WalkLiveState>('idle');
  const [walkPhotos, setWalkPhotos] = useState<WalkPhoto[]>([]);
  const [eventsDuringWalk, setEventsDuringWalk] = useState<WalkEvent[]>([]);
  const [routeCoords, setRouteCoords] = useState<LngLat[]>(
    (demoRouteData.matchedCoords as LngLat[]) ?? [],
  );
  const [selectedAvatars, setSelectedAvatars] = useState<SelectedAvatars>(DEFAULT_AVATARS);
  const [now, setNow] = useState(Date.now());
  const [animPhase, setAnimPhase] = useState(0);
  const [prompt, setPrompt] = useState<PhotoPromptState | null>(null);
  const [autoPhotosOn, setAutoPhotosOn] = useState(true);
  const [busy, setBusy] = useState(false);

  const walkIdRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const [active, settings, avatars] = await Promise.all([
      getActiveWalk(),
      getPawPalsSettings(),
      getSelectedAvatars(),
    ]);
    setSelectedAvatars(avatars);
    setAutoPhotosOn(settings.autoPhotosEnabled);

    walkIdRef.current = active?.id ?? null;
    setWalk(active);

    if (active) {
      setWalkState((prev) => (prev === 'paused' ? 'paused' : 'in_progress'));
      const [pts, photos, promptState, evs] = await Promise.all([
        getRoutePoints(active.id),
        getWalkPhotos(active.id),
        readPromptState(),
        getWalkEvents(active.id),
      ]);
      setWalkPhotos(photos);
      setPrompt(promptState);
      setEventsDuringWalk(evs);
      if (pts.length >= 2) {
        setRouteCoords(pts.map((p) => [p.longitude, p.latitude]));
        const latest = pts[pts.length - 1];
        if (bundle?.profile.visibility_in_map) {
          upsertMyLiveLocation({
            lat: latest.latitude,
            lng: latest.longitude,
            heading: 0,
            isWalking: true,
          }).catch(() => undefined);
        }
      } else {
        setRouteCoords((demoRouteData.matchedCoords as LngLat[]) ?? []);
      }
    } else {
      const [demoPhotos, demoEvents] = await Promise.all([
        getWalkPhotos(DEMO_WALK_ID),
        getWalkEvents(DEMO_WALK_ID),
      ]);
      setWalkPhotos(demoPhotos);
      setEventsDuringWalk(demoEvents);
      setPrompt(null);
      setWalkState((prev) => (prev === 'completed' ? 'completed' : 'idle'));
      setRouteCoords((demoRouteData.matchedCoords as LngLat[]) ?? []);
    }
  }, [bundle?.profile.visibility_in_map]);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(() => undefined);
      ensureTrackingForActiveWalk().catch(() => undefined);
      const timer = setInterval(() => {
        setAnimPhase((p) => (p + (Math.PI * 2) / 12) % (Math.PI * 20));
      }, 85);
      return () => clearInterval(timer);
    }, [refresh]),
  );

  useEffect(() => {
    const unsub = subscribeCommunityChanges(() => {
      refresh().catch(() => undefined);
    });
    return unsub;
  }, [refresh]);

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => {
      if (walkIdRef.current && autoPhotosOn && walkState === 'in_progress') {
        tickPhotoPrompt(walkIdRef.current).catch(() => undefined);
      }
      refresh().catch(() => undefined);
    }, 2500);
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh().catch(() => undefined);
    });
    const received = Notifications.addNotificationReceivedListener((n) => {
      if (isPhotoPromptData(n.request.content.data)) refresh().catch(() => undefined);
    });
    return () => {
      clearInterval(clock);
      clearInterval(poll);
      appState.remove();
      received.remove();
    };
  }, [refresh, autoPhotosOn, walkState]);

  const handleStartWalk = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const perm = await requestWalkPermissions();
      if (!perm.ok) {
        Alert.alert(
          'Permisos requeridos',
          perm.reason,
          perm.openSettings
            ? [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Abrir Ajustes', onPress: openAppSettings },
              ]
            : undefined,
        );
        return;
      }
      await apiStartWalk();
      setWalkState('in_progress');
      await refresh();
    } catch (e) {
      Alert.alert(
        'No se pudo iniciar el paseo',
        e instanceof Error ? e.message : 'Verificá el GPS del dispositivo.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePause = () => {
    setWalkState((prev) => (prev === 'paused' ? 'in_progress' : 'paused'));
  };

  const handleFinishWalk = () => {
    if (!walk) {
      router.push({ pathname: '/recap/[walkId]', params: { walkId: DEMO_WALK_ID } });
      return;
    }
    const dogName = bundle?.dog?.name ?? 'Chester';
    Alert.alert(
      'Finalizar Paseo en Vivo',
      `¿Terminar el paseo con ${dogName} y generar el Video Recap 3D (9:16)?`,
      [
        { text: 'Seguir paseando', style: 'cancel' },
        {
          text: 'Finalizar y crear Video 3D',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              const finishedId = walk.id;
              await apiFinishWalk(finishedId);
              if (bundle?.profile.visibility_in_map && routeCoords.length > 0) {
                const lastPt = routeCoords[routeCoords.length - 1];
                upsertMyLiveLocation({
                  lat: lastPt[1],
                  lng: lastPt[0],
                  heading: 0,
                  isWalking: false,
                }).catch(() => undefined);
              }
              syncCompletedWalkToSupabase(finishedId).catch((err) =>
                console.warn('[live] sync walk error:', err),
              );
              setWalkState('completed');
              await refresh();
              router.replace({ pathname: '/recap/[walkId]', params: { walkId: finishedId } });
            } catch (e) {
              Alert.alert('Error', e instanceof Error ? e.message : String(e));
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  const handleOpenCamera = async (fromPrompt: boolean = false) => {
    const targetWalkId = walk?.id ?? DEMO_WALK_ID;
    router.push({
      pathname: '/camera',
      params:
        fromPrompt && prompt && walk
          ? { walkId: walk.id, promptId: prompt.promptId }
          : { walkId: targetWalkId },
    });
  };

  const avatarCoord: LngLat = useMemo(() => {
    if (routeCoords.length > 0) {
      return routeCoords[Math.min(routeCoords.length - 1, Math.floor(routeCoords.length * 0.58))];
    }
    return [-58.422, -34.6085];
  }, [routeCoords]);

  const handleLogEventDuringWalk = async (type: WalkEventType) => {
    const targetWalkId = walk?.id ?? DEMO_WALK_ID;
    const jitter = (eventsDuringWalk.length % 5) * 14 + 10;
    const bearingOffset = type === 'water' ? 45 : type === 'pee_poop' ? 135 : 250;
    const pinCoord = offsetLngLat(avatarCoord, jitter, bearingOffset);
    const nowTs = Date.now();
    const meta = EVENT_META[type];

    const res = await apiTrackWalk(targetWalkId, {
      gps_points: [
        {
          lat: pinCoord[1],
          lng: pinCoord[0],
          timestamp: nowTs,
          elevation: 25.4,
        },
      ],
      events_during_walk: [
        {
          type,
          lat: pinCoord[1],
          lng: pinCoord[0],
          timestamp: nowTs,
          note: meta.label,
        },
      ],
    });
    if (res.recorded_events.length > 0) {
      setEventsDuringWalk((prev) => [...prev, ...res.recorded_events]);
    }
  };

  const dogName = bundle?.dog?.name ?? 'Chester';
  const dogBreed = bundle?.dog?.breed ?? 'Golden Retriever';
  const locationLabel = 'Buenos Aires';

  // Métricas en vivo tipadas según el contrato: distance_km, duration_seconds, avg_pace, calories_burned
  const duration_seconds: number = walk
    ? Math.max(1, Math.floor((now - walk.started_at) / 1000))
    : 28 * 60 + 42;
  const distance_km: number = Number(
    (walk ? Math.max(0.08, walk.distance_meters / 1000) : 2.45).toFixed(2),
  );
  const avg_pace: string = formatPaceMinKm(distance_km, duration_seconds);
  const calories_burned: number = Math.round(distance_km * 62);
  const goalProgress = Math.min(1, distance_km / DAILY_GOAL_KM);
  const windowLeft = walk ? promptWindowRemaining(prompt, now) : null;

  const avatarState: AvatarRenderState = useMemo(
    () => ({
      position: avatarCoord,
      bearing: 32,
      stepPhase: walkState === 'paused' ? 0 : animPhase,
      human: getHumanAvatar(selectedAvatars.humanId),
      dog: getDogAvatar(selectedAvatars.dogId),
    }),
    [avatarCoord, walkState, animPhase, selectedAvatars],
  );

  const routeLineGeoJson: Feature<LineString> = useMemo(
    () => ({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates:
          routeCoords.length >= 2
            ? routeCoords
            : [
                [-58.422, -34.6085],
                [-58.4193, -34.6062],
              ],
      },
    }),
    [routeCoords],
  );

  const eventsGeoJson: FeatureCollection<Point> = useMemo(
    () => ({
      type: 'FeatureCollection',
      features: eventsDuringWalk.map((ev) => ({
        type: 'Feature',
        id: ev.id,
        properties: {
          id: ev.id,
          event_type: ev.event_type,
          color: EVENT_META[ev.event_type]?.color ?? '#FF763B',
          label: EVENT_META[ev.event_type]?.shortLabel ?? ev.event_type,
        },
        geometry: {
          type: 'Point',
          coordinates: [ev.longitude, ev.latitude],
        },
      })),
    }),
    [eventsDuringWalk],
  );

  const waterCount = eventsDuringWalk.filter((e) => e.event_type === 'water').length;
  const peePoopCount = eventsDuringWalk.filter((e) => e.event_type === 'pee_poop').length;
  const dogInteractionCount = eventsDuringWalk.filter(
    (e) => e.event_type === 'dog_interaction',
  ).length;

  const statusLabel: Record<WalkLiveState, string> = {
    idle: `LISTO PARA SALIR • ${locationLabel}`,
    in_progress: `EN PROGRESO • ${locationLabel}`,
    paused: `PAUSADO • ${locationLabel}`,
    completed: `COMPLETADO • ${locationLabel}`,
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom']}>
      {/* Top Bar de Paseo en Vivo */}
      <View
        style={[
          styles.topBar,
          { backgroundColor: colors.background, borderBottomColor: colors.border },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
          <Pressable
            accessibilityLabel="Volver"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
            style={[styles.iconCircle, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <MaterialCommunityIcons name="arrow-left" size={20} color={colors.text} />
          </Pressable>

          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              overflow: 'hidden',
              backgroundColor: '#F6C344',
              borderWidth: 1,
              borderColor: colors.primary + '55',
            }}
          >
            <Image source={CHESTAR_LOGO} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
          </View>

          <View style={{ flex: 1 }}>
            <Text style={[styles.appTitle, { color: colors.text }]}>Chestar</Text>
            <Text numberOfLines={1} style={[styles.appSubtitle, { color: colors.textMuted }]}>
              {dogName} ({dogBreed}) · Paseo en Vivo
            </Text>
          </View>
        </View>

        <Pressable
          accessibilityLabel="Capturar foto"
          onPress={() => handleOpenCamera(false)}
          style={[
            styles.iconCircle,
            { backgroundColor: colors.primaryContainer, borderColor: colors.primary },
          ]}
        >
          <MaterialCommunityIcons name="camera-plus-outline" size={20} color={colors.primary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Alerta de foto espontánea (3-5 min) */}
        {windowLeft !== null && (
          <Pressable
            onPress={() => handleOpenCamera(true)}
            style={[
              styles.promptBanner,
              { backgroundColor: colors.primaryContainer, borderColor: colors.primary },
            ]}
          >
            <MaterialCommunityIcons name="camera-burst" size={24} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.promptBannerTitle, { color: colors.primary }]}>
                ¡Foto espontánea con {dogName}! ({windowLeft}s)
              </Text>
              <Text style={[styles.promptBannerSub, { color: colors.text }]}>
                Tocá para sumar esta captura al Video Recap 3D
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.primary} />
          </Pressable>
        )}

        {/* HUD de Estado ("idle" | "in_progress" | "paused" | "completed") */}
        <View style={[styles.hudCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.hudTopRow}>
            <View
              style={[
                styles.liveCapsule,
                {
                  backgroundColor:
                    walkState === 'in_progress'
                      ? 'rgba(16,185,129,0.14)'
                      : colors.primaryContainer,
                  borderColor:
                    walkState === 'in_progress' ? '#10B981' : colors.primary,
                },
              ]}
            >
              <View
                style={[
                  styles.livePulseDot,
                  {
                    backgroundColor:
                      walkState === 'in_progress' ? '#10B981' : colors.primary,
                  },
                ]}
              />
              <Text
                style={[
                  styles.liveCapsuleText,
                  {
                    color:
                      walkState === 'in_progress' ? '#34D399' : colors.accentLight,
                  },
                ]}
              >
                {statusLabel[walkState]}
              </Text>
            </View>

            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[styles.hudMicroLabel, { color: colors.textMuted }]}>
                duration_seconds ({duration_seconds}s)
              </Text>
              <Text style={[styles.hudTimerText, { color: colors.text }]}>
                {formatDuration(duration_seconds)}
              </Text>
            </View>
          </View>

          <View style={[styles.hudDivider, { backgroundColor: colors.border }]} />

          <View style={styles.hudDogRow}>
            <View style={styles.hudDogLeft}>
              <Image
                source={getCommunityDogImage(
                  bundle?.profile.id ?? 'chester',
                  bundle?.dog?.photo_url ?? bundle?.profile.avatar_url,
                )}
                style={[styles.hudDogAvatar, { borderColor: colors.primary }]}
              />
              <View>
                <Text style={[styles.hudDogName, { color: colors.text }]}>
                  {bundle?.profile.name || 'Tutor'} & {dogName}
                </Text>
                <Text style={[styles.hudDogMood, { color: colors.textMuted }]}>
                  Avatar 3D animado persona_final.glb + Chester a la par (~1.1 m)
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Bento de 4 Métricas en Vivo: distance_km, duration_seconds, avg_pace, calories_burned */}
        <View style={styles.bentoGrid}>
          <View style={[styles.bentoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.bentoCardHeader}>
              <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>Distancia</Text>
              <MaterialCommunityIcons name="map-marker-distance" size={18} color={colors.primary} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
              <Text style={[styles.bentoBigVal, { color: colors.text }]}>
                {distance_km.toFixed(2)}
              </Text>
              <Text style={[styles.bentoUnit, { color: colors.primary }]}>km</Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: colors.surfaceHigh }]}>
              <View
                style={[
                  styles.progressFill,
                  { backgroundColor: colors.primary, width: `${Math.round(goalProgress * 100)}%` },
                ]}
              />
            </View>
          </View>

          <View style={[styles.bentoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.bentoCardHeader}>
              <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>Ritmo promedio</Text>
              <MaterialCommunityIcons name="speedometer" size={18} color={colors.accentLight} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
              <Text style={[styles.bentoBigVal, { color: colors.text }]}>{avg_pace}</Text>
              <Text style={[styles.bentoUnit, { color: colors.accentLight }]}>min/km</Text>
            </View>
            <Text style={[styles.bentoSubText, { color: colors.textMuted }]}>
              Elevación GPS: 25.4 m s.n.m.
            </Text>
          </View>

          <View style={[styles.bentoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.bentoCardHeader}>
              <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>Calorías</Text>
              <MaterialCommunityIcons name="fire" size={18} color={colors.primary} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
              <Text style={[styles.bentoBigVal, { color: colors.text }]}>{calories_burned}</Text>
              <Text style={[styles.bentoUnit, { color: colors.primary }]}>kcal</Text>
            </View>
            <Text style={[styles.bentoSubText, { color: colors.textMuted }]}>
              Estimación combinada paseo
            </Text>
          </View>

          <View style={[styles.bentoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.bentoCardHeader}>
              <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>Eventos en ruta</Text>
              <MaterialCommunityIcons name="map-marker-star" size={18} color="#38BDF8" />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
              <Text style={[styles.bentoBigVal, { color: colors.text }]}>
                {eventsDuringWalk.length}
              </Text>
              <Text style={[styles.bentoUnit, { color: '#38BDF8' }]}>pines</Text>
            </View>
            <Text style={[styles.bentoSubText, { color: colors.textMuted }]}>
              { photosSummary(walkPhotos.length) }
            </Text>
          </View>
        </View>

        {/* Mapa 3D en Vivo con Polilínea, Avatares 3D y Pines de events_during_walk */}
        <View style={[styles.mapCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.mapViewportWrap}>
            <Map3DView
              style={StyleSheet.absoluteFill}
              styleURL={MAP_STYLE_URL}
              textureView={true}
              avatarState={avatarState}
              compassEnabled={false}
              scaleBarEnabled={false}
              logoEnabled={false}
              attributionEnabled={false}
            >
              <Mapbox.Camera
                centerCoordinate={avatarCoord}
                zoomLevel={17.85}
                pitch={58}
                heading={28}
                animationMode="easeTo"
                animationDuration={350}
              />

              <Mapbox.ShapeSource id="live-walk-route-src" shape={routeLineGeoJson}>
                <Mapbox.LineLayer
                  id="live-walk-route-glow"
                  style={{
                    lineColor: colors.primary,
                    lineWidth: 9,
                    lineOpacity: 0.28,
                    lineCap: 'round',
                    lineJoin: 'round',
                  }}
                />
                <Mapbox.LineLayer
                  id="live-walk-route-core"
                  style={{
                    lineColor: colors.primary,
                    lineWidth: 4.5,
                    lineCap: 'round',
                    lineJoin: 'round',
                  }}
                />
              </Mapbox.ShapeSource>

              {/* Pines de eventos geolocalizados (Agua, Pipí/Popó, Interacción canina) */}
              <Mapbox.ShapeSource id="live-walk-events-src" shape={eventsGeoJson}>
                <Mapbox.CircleLayer
                  id="live-walk-events-halo"
                  style={{
                    circleRadius: 14,
                    circleColor: ['get', 'color'],
                    circleOpacity: 0.32,
                  }}
                />
                <Mapbox.CircleLayer
                  id="live-walk-events-pin"
                  style={{
                    circleRadius: 8,
                    circleColor: ['get', 'color'],
                    circleStrokeColor: '#FFFFFF',
                    circleStrokeWidth: 2.5,
                  }}
                />
              </Mapbox.ShapeSource>
            </Map3DView>
          </View>

          {/* Botones Rápidos de Eventos durante el Paseo (events_during_walk) */}
          <View style={[styles.eventSection, { borderTopColor: colors.border }]}>
            <Text style={[styles.eventTitle, { color: colors.text }]}>
              Registrar parada geolocalizada en el mapa:
            </Text>
            <View style={styles.eventButtonsRow}>
              <Pressable
                onPress={() => handleLogEventDuringWalk('water')}
                style={[
                  styles.eventChip,
                  { backgroundColor: colors.surfaceHigh, borderColor: '#38BDF8' },
                ]}
              >
                <MaterialCommunityIcons name="cup-water" size={16} color="#38BDF8" />
                <Text style={[styles.eventChipText, { color: colors.text }]}>
                  Agua ({waterCount})
                </Text>
              </Pressable>

              <Pressable
                onPress={() => handleLogEventDuringWalk('pee_poop')}
                style={[
                  styles.eventChip,
                  { backgroundColor: colors.surfaceHigh, borderColor: '#F59E0B' },
                ]}
              >
                <MaterialCommunityIcons name="emoticon-poop" size={16} color="#F59E0B" />
                <Text style={[styles.eventChipText, { color: colors.text }]}>
                  Pipí / Popó ({peePoopCount})
                </Text>
              </Pressable>

              <Pressable
                onPress={() => handleLogEventDuringWalk('dog_interaction')}
                style={[
                  styles.eventChip,
                  { backgroundColor: colors.surfaceHigh, borderColor: '#10B981' },
                ]}
              >
                <MaterialCommunityIcons name="dog-side" size={16} color="#10B981" />
                <Text style={[styles.eventChipText, { color: colors.text }]}>
                  Otro perro ({dogInteractionCount})
                </Text>
              </Pressable>
            </View>
          </View>
        </View>

        {/* Tira de fotos tomadas en el paseo */}
        <View style={[styles.photosCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.photosHeader}>
            <Text style={[styles.photosTitle, { color: colors.text }]}>
              Capturas del recorrido ({Math.max(1, walkPhotos.length)})
            </Text>
            <Pressable onPress={() => handleOpenCamera(false)}>
              <Text style={[styles.photosAction, { color: colors.primary }]}>+ Sacar foto</Text>
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {(walkPhotos.length > 0 ? walkPhotos : [null]).map((ph, idx) => (
              <Pressable
                key={ph?.id ?? `demo-ph-${idx}`}
                onPress={() => handleOpenCamera(false)}
                style={[styles.photoThumbWrap, { borderColor: colors.border }]}
              >
                <Image
                  source={ph?.photo_uri ? { uri: ph.photo_uri } : CHESTER_PHOTO}
                  style={styles.photoThumb}
                />
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {/* Controles Principales de Paseo */}
        <View style={styles.controlsRow}>
          {!walk ? (
            <Pressable
              disabled={busy}
              onPress={handleStartWalk}
              style={[styles.primaryActionBtn, { backgroundColor: colors.primary, flex: 1 }]}
            >
              <MaterialCommunityIcons name="play-circle" size={22} color="#FFFFFF" />
              <Text style={styles.primaryActionText}>
                {busy ? 'Iniciando GPS…' : 'Iniciar Paseo GPS en Vivo'}
              </Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={handleTogglePause}
              style={[
                styles.secondaryActionBtn,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons
                name={walkState === 'paused' ? 'play' : 'pause'}
                size={20}
                color={colors.text}
              />
              <Text style={[styles.secondaryActionText, { color: colors.text }]}>
                {walkState === 'paused' ? 'Reanudar' : 'Pausar'}
              </Text>
            </Pressable>
          )}

          <Pressable
            disabled={busy}
            onPress={handleFinishWalk}
            style={[
              styles.primaryActionBtn,
              {
                backgroundColor: walk ? colors.danger : colors.surfaceHigh,
                borderColor: walk ? colors.danger : colors.primary,
                borderWidth: 1,
                flex: 1.3,
              },
            ]}
          >
            <MaterialCommunityIcons name="movie-open-star" size={20} color="#FFFFFF" />
            <Text style={styles.primaryActionText}>
              {walk ? 'Finalizar + Video 3D' : 'Generar Video Recap 3D'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function photosSummary(count: number): string {
  return `${count} ${count === 1 ? 'foto' : 'fotos'} geolocalizadas`;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    height: 60,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    gap: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appTitle: { fontSize: 17, fontWeight: '900' },
  appSubtitle: { fontSize: 11.5, fontWeight: '600' },
  scrollContent: { padding: 14, paddingBottom: 36, gap: 12 },
  promptBanner: {
    borderRadius: 18,
    padding: 14,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  promptBannerTitle: { fontSize: 14, fontWeight: '900' },
  promptBannerSub: { fontSize: 12, marginTop: 2 },
  hudCard: {
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    gap: 12,
  },
  hudTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  liveCapsule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  livePulseDot: { width: 8, height: 8, borderRadius: 4 },
  liveCapsuleText: { fontSize: 11, fontWeight: '900', letterSpacing: 0.4 },
  hudMicroLabel: { fontSize: 10.5, fontWeight: '600' },
  hudTimerText: { fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  hudDivider: { height: 1 },
  hudDogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hudDogLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  hudDogAvatar: { width: 42, height: 42, borderRadius: 21, borderWidth: 2 },
  hudDogName: { fontSize: 14.5, fontWeight: '800' },
  hudDogMood: { fontSize: 11.5, marginTop: 2 },
  bentoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  bentoCard: {
    width: '48.3%',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    gap: 6,
  },
  bentoCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bentoLabel: { fontSize: 12, fontWeight: '700' },
  bentoBigVal: { fontSize: 24, fontWeight: '900' },
  bentoUnit: { fontSize: 12, fontWeight: '800' },
  bentoSubText: { fontSize: 11, fontWeight: '600' },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 4,
  },
  progressFill: { height: '100%', borderRadius: 3 },
  mapCard: {
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
  },
  mapViewportWrap: {
    height: 290,
    position: 'relative',
  },
  eventSection: {
    padding: 12,
    borderTopWidth: 1,
    gap: 8,
  },
  eventTitle: { fontSize: 12, fontWeight: '800' },
  eventButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  eventChip: {
    flex: 1,
    minWidth: 96,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  eventChipText: { fontSize: 11.5, fontWeight: '800' },
  photosCard: {
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    gap: 10,
  },
  photosHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  photosTitle: { fontSize: 13.5, fontWeight: '800' },
  photosAction: { fontSize: 12.5, fontWeight: '800' },
  photoThumbWrap: {
    width: 78,
    height: 78,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
  },
  photoThumb: { width: '100%', height: '100%' },
  controlsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  primaryActionBtn: {
    height: 54,
    borderRadius: 27,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryActionText: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  secondaryActionBtn: {
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
  },
  secondaryActionText: { fontSize: 13.5, fontWeight: '800' },
});
