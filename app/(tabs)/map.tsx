import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { FeatureCollection, Point } from 'geojson';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { useFocusEffect, useNavigation } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  type ImageSourcePropType,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Map3DView,
  type AvatarRenderState,
  type FriendAvatarRenderState,
} from '@/components/Map3DView';
import { PawPalsHeader } from '@/components/PawPalsHeader';
import { PHOTO_CHANNEL_ID } from '@/constants';
import {
  DEFAULT_AVATARS,
  getDogAvatar,
  getHumanAvatar,
  type SelectedAvatars,
} from '@/constants/avatars';
import {
  getCommunityAccentColor,
  getCommunityDogImage,
} from '@/constants/communityImages';
import { useAuth } from '@/context/AuthContext';
import {
  getActiveWalk,
  getSelectedAvatars,
  subscribeCommunityChanges,
} from '@/db/database';
import {
  BUENOS_AIRES_PARKS_AND_AMENITIES,
  type MapNearbyFilter,
  type MapPlacePoi,
} from '@/services/apiContract';
import Mapbox, { MAP_STYLE_URL } from '@/services/mapbox';
import { snapCoordToNearestStreet } from '@/services/mapMatching';
import { ensureNotificationChannel } from '@/services/notifications';
import {
  avatarPresetToPair,
  deleteMyLiveLocation,
  formatHandle,
  listFriendsLiveLocationsCloud,
  subscribeLiveLocationsRealtime,
  updateMyProfile,
  upsertMyLiveLocation,
  type LiveLocationRecord,
} from '@/services/socialRepository';
import { useAppTheme } from '@/theme/ThemeContext';
import { haversineMeters, offsetLngLat, type LngLat } from '@/utils/geo';

const DEFAULT_ALMAGRO_CENTER: LngLat = [-58.421998, -34.608573];

interface FriendPinItem {
  id: string;
  record: LiveLocationRecord;
  dogName: string;
  ownerName: string;
  handle: string;
  breedAge: string;
  distanceMeters: number;
  distanceLabel: string;
  bio: string;
  temperaments: string[];
  accentColor: string;
  imageSource: ImageSourcePropType;
  coord: LngLat;
  heading: number;
  isWalking: boolean;
  avatarPreset: string;
}

function formatMetersLabel(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)} km`;
  }
  return `${Math.max(15, Math.round(meters / 10) * 10)} m`;
}

export default function Mapa3DScreen() {
  const { colors } = useAppTheme();
  const { bundle, refreshBundle } = useAuth();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();

  const [liveFriends, setLiveFriends] = useState<LiveLocationRecord[]>([]);
  const [placesPois] = useState<MapPlacePoi[]>(BUENOS_AIRES_PARKS_AND_AMENITIES);
  const [avatars, setAvatars] = useState<SelectedAvatars>(DEFAULT_AVATARS);
  const [userCoord, setUserCoord] = useState<LngLat>(DEFAULT_ALMAGRO_CENTER);
  const [userHeading, setUserHeading] = useState(20);
  const [cameraCenter, setCameraCenter] = useState<LngLat>(DEFAULT_ALMAGRO_CENTER);
  const [cameraZoom, setCameraZoom] = useState(17.3);
  const [cameraPitch] = useState(58);
  const [cameraHeading, setCameraHeading] = useState(20);

  const [heatmapEnabled, setHeatmapEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState<MapNearbyFilter>('parks');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(null);
  const [wavedByDog, setWavedByDog] = useState<Record<string, boolean>>({});
  const [profileModalVisible, setProfileModalVisible] = useState(false);
  const [animPhase, setAnimPhase] = useState(0);

  const hasCenteredOnUserRef = useRef(false);
  const lastUpsertTsRef = useRef(0);
  const visibilityRef = useRef(bundle?.profile.visibility_in_map ?? true);
  visibilityRef.current = bundle?.profile.visibility_in_map ?? true;

  const loadFriendsAndAvatars = useCallback(async () => {
    const [savedAvatars, friendsLocs] = await Promise.all([
      getSelectedAvatars(),
      listFriendsLiveLocationsCloud().catch(() => [] as LiveLocationRecord[]),
    ]);
    setAvatars(savedAvatars);
    setLiveFriends(friendsLocs);
  }, []);

  // Refresco inicial al enfocar la pestaña (sin animar en loop cuando los modelos están quietos)
  useFocusEffect(
    useCallback(() => {
      loadFriendsAndAvatars().catch(() => undefined);
    }, [loadFriendsAndAvatars]),
  );

  // Sólo animar frames si algún amigo conectado está caminando activamente
  const hasWalkingFriend = useMemo(
    () => liveFriends.some((f) => f.is_walking),
    [liveFriends],
  );

  useEffect(() => {
    if (!hasWalkingFriend) return;
    const timer = setInterval(() => {
      setAnimPhase((p) => (p + (Math.PI * 2) / 12) % (Math.PI * 20));
    }, 90);
    return () => clearInterval(timer);
  }, [hasWalkingFriend]);

  // Suscripción local a cambios de perfil/amistades
  useEffect(() => {
    return subscribeCommunityChanges(() => {
      loadFriendsAndAvatars().catch(() => undefined);
    });
  }, [loadFriendsAndAvatars]);

  // Suscripción Realtime por WebSockets (`supabase.channel('live-dogs')`) a `live_locations`
  useEffect(() => {
    const myId = bundle?.profile.id;
    const unsub = subscribeLiveLocationsRealtime((ev) => {
      if (ev.userId === myId) return;

      if (ev.eventType === 'DELETE') {
        setLiveFriends((prev) => prev.filter((item) => item.user_id !== ev.userId));
        return;
      }

      if (ev.lat == null || ev.lng == null) return;

      let needsHydrate = false;
      setLiveFriends((prev) => {
        const idx = prev.findIndex((item) => item.user_id === ev.userId);
        if (idx === -1) {
          needsHydrate = true;
          return prev;
        }
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          lat: ev.lat!,
          lng: ev.lng!,
          heading: ev.heading ?? next[idx].heading,
          is_walking: ev.isWalking ?? next[idx].is_walking,
          updated_at: ev.updatedAt ?? new Date().toISOString(),
        };
        return next;
      });

      if (needsHydrate) {
        loadFriendsAndAvatars().catch(() => undefined);
      }
    });

    return unsub;
  }, [bundle?.profile.id, loadFriendsAndAvatars]);

  // Seguimiento GPS en primer plano y `upsert` a `live_locations` cuando `visibility_in_map` está activo
  useEffect(() => {
    let mounted = true;
    let locSub: Location.LocationSubscription | null = null;

    const pushLocationToCloud = async (lat: number, lng: number, heading: number) => {
      if (!visibilityRef.current) return;
      const nowMs = Date.now();
      if (nowMs - lastUpsertTsRef.current < 4000) return;
      lastUpsertTsRef.current = nowMs;
      const active = await getActiveWalk().catch(() => null);
      await upsertMyLiveLocation({
        lat,
        lng,
        heading,
        isWalking: Boolean(active),
      });
    };

    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        let status = perm.status;
        if (status !== 'granted') {
          const req = await Location.requestForegroundPermissionsAsync();
          status = req.status;
        }
        if (status !== 'granted' || !mounted) return;

        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }).catch(() => null);

        if (current && mounted) {
          const rawCoord: LngLat = [current.coords.longitude, current.coords.latitude];
          const coord = await snapCoordToNearestStreet(rawCoord);
          if (!mounted) return;
          const heading =
            typeof current.coords.heading === 'number' && current.coords.heading >= 0
              ? current.coords.heading
              : 20;
          setUserCoord(coord);
          setUserHeading(heading);
          if (!hasCenteredOnUserRef.current) {
            hasCenteredOnUserRef.current = true;
            setCameraCenter(coord);
          }
          pushLocationToCloud(coord[1], coord[0], heading).catch(() => undefined);
        }

        locSub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 5000,
            distanceInterval: 4,
          },
          (loc) => {
            if (!mounted) return;
            const rawCoord: LngLat = [loc.coords.longitude, loc.coords.latitude];
            const heading =
              typeof loc.coords.heading === 'number' && loc.coords.heading >= 0
                ? loc.coords.heading
                : userHeading;
            snapCoordToNearestStreet(rawCoord)
              .then((coord) => {
                if (!mounted) return;
                setUserCoord(coord);
                setUserHeading(heading);
                pushLocationToCloud(coord[1], coord[0], heading).catch(() => undefined);
              })
              .catch(() => undefined);
          },
        );
      } catch {
        // Fallback silencioso a coordenadas por defecto
      }
    })();

    return () => {
      mounted = false;
      locSub?.remove();
    };
  }, [bundle?.profile.visibility_in_map]);

  useEffect(() => {
    navigation.setOptions({
      tabBarStyle: isFullscreen
        ? { display: 'none' }
        : {
            backgroundColor: colors.tabBarBg,
            borderTopColor: colors.border,
            borderTopWidth: 1,
            height: 68 + insets.bottom,
            paddingTop: 6,
            paddingBottom: Math.max(8, insets.bottom),
          },
    });
  }, [isFullscreen, navigation, colors, insets.bottom]);

  const toggleLiveVisibility = async () => {
    if (!bundle) return;
    const nextVal = !bundle.profile.visibility_in_map;
    try {
      await updateMyProfile({ visibility_in_map: nextVal });
      if (nextVal) {
        lastUpsertTsRef.current = 0;
        const active = await getActiveWalk().catch(() => null);
        await upsertMyLiveLocation({
          lat: userCoord[1],
          lng: userCoord[0],
          heading: userHeading,
          isWalking: Boolean(active),
        });
      } else {
        await deleteMyLiveLocation();
      }
      await refreshBundle();
    } catch (e) {
      console.warn('[map] toggleLiveVisibility error:', e);
    }
  };

  const friendPins = useMemo<FriendPinItem[]>(() => {
    return liveFriends.map((loc) => {
      const coord: LngLat = [loc.lng, loc.lat];
      const distMeters = Math.round(
        haversineMeters(userCoord[1], userCoord[0], coord[1], coord[0]),
      );
      const dog = loc.owner?.dog;
      const profile = loc.owner?.profile;
      const breed = dog?.breed || 'Perro';
      const ageLabel = dog?.age != null ? `${dog.age} años` : '';
      return {
        id: loc.user_id,
        record: loc,
        dogName: dog?.name || 'Perro amigo',
        ownerName: profile?.name || 'Tutor',
        handle: formatHandle(profile?.handle ?? ''),
        breedAge: ageLabel ? `${breed} · ${ageLabel}` : breed,
        distanceMeters: distMeters,
        distanceLabel: formatMetersLabel(distMeters),
        bio: dog?.bio ? `“${dog.bio}”` : 'Paseando en vivo con Chestar 🐾',
        temperaments: dog?.temperament?.length ? dog.temperament : ['Amigable', 'En vivo'],
        accentColor: getCommunityAccentColor(loc.user_id),
        imageSource: getCommunityDogImage(
          loc.user_id,
          dog?.photo_url ?? profile?.avatar_url,
        ),
        coord,
        heading: loc.heading ?? 0,
        isWalking: loc.is_walking,
        avatarPreset: dog?.avatar_preset ?? 'bandana',
      };
    });
  }, [liveFriends, userCoord]);

  const selectedDog = useMemo<FriendPinItem | null>(() => {
    if (!selectedFriendId) return null;
    return friendPins.find((p) => p.id === selectedFriendId) ?? null;
  }, [friendPins, selectedFriendId]);

  const dogsGeoJson = useMemo<FeatureCollection<Point>>(
    () => ({
      type: 'FeatureCollection',
      features: friendPins.map((d) => ({
        type: 'Feature',
        id: d.id,
        properties: {
          id: d.id,
          name: `${d.dogName} · ${d.distanceLabel}`,
          selected: d.id === selectedDog?.id,
          color: d.id === selectedDog?.id ? colors.primary : d.accentColor,
        },
        geometry: {
          type: 'Point',
          coordinates: d.coord,
        },
      })),
    }),
    [friendPins, selectedDog?.id, colors.primary],
  );

  const filteredPlacesGeoJson = useMemo<FeatureCollection<Point>>(() => {
    if (selectedFilter === 'active_dogs') {
      return { type: 'FeatureCollection', features: [] };
    }
    const matching = placesPois.filter((p) => p.category === selectedFilter);
    return {
      type: 'FeatureCollection',
      features: matching.map((p) => ({
        type: 'Feature',
        id: p.id,
        properties: {
          id: p.id,
          name: p.name,
          category: p.category,
          color: p.category === 'parks' ? '#10B981' : '#38BDF8',
        },
        geometry: {
          type: 'Point',
          coordinates: p.coord,
        },
      })),
    };
  }, [placesPois, selectedFilter]);

  const heatmapGeoJson = useMemo<FeatureCollection<Point>>(() => {
    const features: FeatureCollection<Point>['features'] = [];
    const plazaAlmagro: LngLat = [-58.4193, -34.6062];
    const parqueCentenario: LngLat = [-58.4357, -34.6065];

    const hotspots: Array<{ base: LngLat; offsetM: number; bearing: number; weight: number }> = [
      { base: plazaAlmagro, offsetM: 0, bearing: 0, weight: 1.0 },
      { base: plazaAlmagro, offsetM: 35, bearing: 45, weight: 0.92 },
      { base: parqueCentenario, offsetM: 0, bearing: 0, weight: 0.98 },
      { base: parqueCentenario, offsetM: 65, bearing: 90, weight: 0.88 },
      { base: userCoord, offsetM: 0, bearing: 0, weight: 0.72 },
      ...friendPins.map((f) => ({ base: f.coord, offsetM: 0, bearing: 0, weight: 0.9 })),
    ];
    hotspots.forEach((h, idx) => {
      features.push({
        type: 'Feature',
        id: `heat-${idx}`,
        properties: { weight: h.weight },
        geometry: {
          type: 'Point',
          coordinates: offsetLngLat(h.base, h.offsetM, h.bearing),
        },
      });
    });
    return { type: 'FeatureCollection', features };
  }, [userCoord, friendPins]);

  const liveOnMap = bundle?.profile.visibility_in_map ?? true;

  const avatarState = useMemo<AvatarRenderState | undefined>(() => {
    if (!liveOnMap) return undefined;
    return {
      position: userCoord,
      bearing: userHeading || cameraHeading,
      stepPhase: 0,
      isIdle: true,
      human: getHumanAvatar(avatars.humanId),
      dog: getDogAvatar(avatars.dogId),
    };
  }, [liveOnMap, userCoord, userHeading, cameraHeading, avatars]);

  // Modelos 3D `.glb` (Persona + Perro) de cada amigo conectado en tiempo real (`live_locations`)
  const friendAvatars3D = useMemo<FriendAvatarRenderState[]>(() => {
    return friendPins.map((friend, idx) => {
      const pair = avatarPresetToPair(friend.avatarPreset);
      return {
        id: friend.id,
        position: friend.coord,
        bearing: friend.heading || 25,
        stepPhase: friend.isWalking ? animPhase + idx * 0.9 : 0,
        isIdle: !friend.isWalking,
        human: getHumanAvatar(pair.humanId),
        dog: getDogAvatar(pair.dogId),
      };
    });
  }, [friendPins, animPhase]);

  const handleSelectDog = (dog: FriendPinItem) => {
    setSelectedFriendId(dog.id);
    setCameraCenter(dog.coord);
    setCameraZoom(17.1);
  };

  const handleSearchSubmit = () => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    const matchedDog = friendPins.find(
      (d) =>
        d.dogName.toLowerCase().includes(q) ||
        d.ownerName.toLowerCase().includes(q) ||
        d.handle.toLowerCase().includes(q),
    );
    if (matchedDog) {
      handleSelectDog(matchedDog);
      return;
    }
    if (q.includes('centenario')) {
      setCameraCenter([-58.4357, -34.6065]);
    } else if (q.includes('almagro')) {
      setCameraCenter([-58.4193, -34.6062]);
    } else {
      setCameraCenter(userCoord);
    }
  };

  const handleWavePaw = async (dog: FriendPinItem) => {
    const already = !!wavedByDog[dog.id];
    setWavedByDog((prev) => ({ ...prev, [dog.id]: !already }));
    if (!already) {
      try {
        await ensureNotificationChannel();
        await Notifications.scheduleNotificationAsync({
          content: {
            title: `🐾 ¡Saludo enviado a ${dog.dogName}!`,
            body: `${bundle?.dog?.name ?? 'Tu perro'} y ${bundle?.profile.name ?? 'vos'} saludaron a ${dog.dogName}.`,
            sound: 'default',
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: 1,
            repeats: false,
            channelId: PHOTO_CHANNEL_ID,
          },
        });
      } catch {
        // notificación opcional
      }
    }
  };

  const isWaved = selectedDog ? !!wavedByDog[selectedDog.id] : false;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {!isFullscreen && (
        <PawPalsHeader
          title="Chestar"
          avatarUri={bundle?.dog?.photo_url ?? bundle?.profile.avatar_url ?? undefined}
          onSearchPress={handleSearchSubmit}
        />
      )}

      {/* Mapa 3D en tiempo real con modelos .glb del usuario + amigos conectados */}
      <View style={styles.mapFullContainer}>
        <Map3DView
          style={StyleSheet.absoluteFill}
          styleURL={MAP_STYLE_URL}
          textureView={true}
          avatarState={avatarState}
          friendAvatars={friendAvatars3D}
          compassEnabled={false}
          scaleBarEnabled={false}
          logoEnabled
          attributionEnabled={false}
          onPress={() => {
            if (selectedFriendId) setSelectedFriendId(null);
          }}
        >
          <Mapbox.Camera
            centerCoordinate={cameraCenter}
            zoomLevel={cameraZoom}
            pitch={cameraPitch}
            heading={cameraHeading}
            animationMode="easeTo"
            animationDuration={450}
          />

          {/* Capa de Calor */}
          {heatmapEnabled && (
            <Mapbox.ShapeSource id="pawpals-heatmap-source" shape={heatmapGeoJson}>
              <Mapbox.HeatmapLayer
                id="pawpals-heatmap-layer"
                style={{
                  heatmapWeight: ['get', 'weight'],
                  heatmapIntensity: 1.35,
                  heatmapRadius: 42,
                  heatmapOpacity: 0.78,
                  heatmapColor: [
                    'interpolate',
                    ['linear'],
                    ['heatmap-density'],
                    0,
                    'rgba(0, 0, 0, 0)',
                    0.2,
                    'rgba(34, 197, 94, 0.38)',
                    0.45,
                    'rgba(245, 158, 11, 0.58)',
                    0.75,
                    'rgba(255, 118, 59, 0.82)',
                    1,
                    'rgba(239, 35, 60, 0.94)',
                  ],
                }}
              />
            </Mapbox.ShapeSource>
          )}

          {/* Pines de Plazas/Parques y Sombra/Hidratación */}
          <Mapbox.ShapeSource id="pawpals-places-pois-source" shape={filteredPlacesGeoJson}>
            <Mapbox.CircleLayer
              id="pawpals-places-pois-halo"
              style={{
                circleRadius: 15,
                circleColor: ['get', 'color'],
                circleOpacity: 0.25,
              }}
            />
            <Mapbox.CircleLayer
              id="pawpals-places-pois-pin"
              style={{
                circleRadius: 8,
                circleColor: ['get', 'color'],
                circleStrokeColor: '#FFFFFF',
                circleStrokeWidth: 2.5,
              }}
            />
          </Mapbox.ShapeSource>

          {/* Pines interactivos sobre amigos conectados en vivo (`live_locations`) */}
          <Mapbox.ShapeSource
            id="pawpals-nearby-dogs-source"
            shape={dogsGeoJson}
            onPress={(e) => {
              const feat = e.features?.[0];
              const dogId = feat?.properties?.id;
              const found = friendPins.find((d) => d.id === dogId);
              if (found) handleSelectDog(found);
            }}
          >
            <Mapbox.CircleLayer
              id="pawpals-nearby-dogs-halo"
              style={{
                circleRadius: ['case', ['get', 'selected'], 24, 17],
                circleColor: ['get', 'color'],
                circleOpacity: 0.38,
                circlePitchAlignment: 'map',
              }}
            />
            <Mapbox.CircleLayer
              id="pawpals-nearby-dogs-pin"
              style={{
                circleRadius: ['case', ['get', 'selected'], 13, 10],
                circleColor: ['get', 'color'],
                circleStrokeColor: '#FFFFFF',
                circleStrokeWidth: 3,
                circlePitchAlignment: 'map',
              }}
            />
          </Mapbox.ShapeSource>
        </Map3DView>

        {/* Controles Superiores Flotantes */}
        {!isFullscreen && (
          <View style={styles.topFloatingPanel}>
            <View style={styles.searchAndQuickRow}>
              <View
                style={[
                  styles.searchBar,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <MaterialCommunityIcons name="magnify" size={19} color={colors.textMuted} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  onSubmitEditing={handleSearchSubmit}
                  placeholder="Buscar amigos en vivo o plazas..."
                  placeholderTextColor={colors.textMuted}
                  style={[styles.searchInput, { color: colors.text }]}
                />
                <Pressable
                  accessibilityLabel="Centrar en mi ubicación"
                  onPress={() => setCameraCenter(userCoord)}
                >
                  <MaterialCommunityIcons name="crosshairs-gps" size={18} color={colors.primary} />
                </Pressable>
              </View>

              <Pressable
                accessibilityLabel="Alternar Mapa de Calor"
                onPress={() => setHeatmapEnabled((h) => !h)}
                style={[
                  styles.quickCircleBtn,
                  {
                    backgroundColor: heatmapEnabled ? colors.primaryContainer : colors.surface,
                    borderColor: heatmapEnabled ? colors.primary : colors.border,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="fire"
                  size={19}
                  color={heatmapEnabled ? colors.primary : colors.textMuted}
                />
              </Pressable>

              <Pressable
                accessibilityLabel="Alternar visibilidad en vivo"
                onPress={toggleLiveVisibility}
                style={[
                  styles.quickCircleBtn,
                  {
                    backgroundColor: liveOnMap ? colors.primary : colors.surface,
                    borderColor: liveOnMap ? colors.primary : colors.border,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name={liveOnMap ? 'eye' : 'eye-off'}
                  size={18}
                  color={liveOnMap ? '#FFFFFF' : colors.textMuted}
                />
              </Pressable>
            </View>

            {/* Chips de Filtro + amigos conectados en vivo */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipsRow}
            >
              {[
                {
                  id: 'parks' as const,
                  icon: 'pine-tree',
                  label: 'Plazas / Parques',
                  color: '#10B981',
                },
                {
                  id: 'amenities' as const,
                  icon: 'water',
                  label: 'Sombra e Hidratación',
                  color: '#38BDF8',
                },
                {
                  id: 'active_dogs' as const,
                  icon: 'dog-side',
                  label: `En vivo (${friendPins.length})`,
                  color: colors.primary,
                },
              ].map((chip) => {
                const active = selectedFilter === chip.id;
                return (
                  <Pressable
                    key={chip.id}
                    onPress={() => {
                      setSelectedFilter(chip.id);
                      if (chip.id === 'parks') {
                        setCameraCenter([-58.4193, -34.6062]);
                      } else if (chip.id === 'amenities') {
                        setCameraCenter([-58.4208, -34.6048]);
                      }
                    }}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? colors.primary : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={chip.icon as never}
                      size={15}
                      color={active ? '#FFFFFF' : chip.color}
                    />
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: active ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}

              {friendPins.map((d) => {
                const active = d.id === selectedDog?.id;
                return (
                  <Pressable
                    key={d.id}
                    onPress={() => handleSelectDog(d)}
                    style={[
                      styles.filterChip,
                      {
                        backgroundColor: active ? colors.primaryContainer : colors.surface,
                        borderColor: active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Image source={d.imageSource} style={styles.pinChipAvatar} />
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: active ? colors.accentLight : colors.text },
                      ]}
                    >
                      {d.dogName}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Controles flotantes derechos */}
        <View
          style={[
            styles.mapRightControls,
            isFullscreen ? { top: insets.top + 14 } : { top: 108 },
          ]}
        >
          <Pressable
            accessibilityLabel={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            onPress={() => setIsFullscreen((f) => !f)}
            style={[
              styles.mapFloatBtn,
              {
                backgroundColor: isFullscreen ? colors.primary : colors.surface,
                borderColor: isFullscreen ? colors.primary : colors.border,
              },
            ]}
          >
            <MaterialCommunityIcons
              name={isFullscreen ? 'fullscreen-exit' : 'fullscreen'}
              size={20}
              color={isFullscreen ? '#FFFFFF' : colors.text}
            />
          </Pressable>

          <Pressable
            accessibilityLabel="Rotar orientación"
            onPress={() => {
              setCameraCenter(userCoord);
              setCameraHeading((h) => (h + 45) % 360);
            }}
            style={[
              styles.mapFloatBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <MaterialCommunityIcons name="compass-outline" size={20} color={colors.primary} />
          </Pressable>

          <Pressable
            accessibilityLabel="Zoom"
            onPress={() => setCameraZoom((z) => (z > 17.6 ? 15.6 : z + 0.6))}
            style={[
              styles.mapFloatBtn,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <MaterialCommunityIcons name="plus" size={19} color={colors.text} />
          </Pressable>
        </View>

        {/* Ventana flotante del amigo seleccionado */}
        {selectedDog && (
          <View
            style={[
              styles.floatingDogWindow,
              { backgroundColor: colors.surface, borderColor: colors.primary },
            ]}
          >
            <View style={styles.sheetTopRow}>
              <View style={styles.dogHeaderLeft}>
                <View style={styles.dogThumbWrap}>
                  <Image source={selectedDog.imageSource} style={styles.dogThumb} />
                  <View
                    style={[
                      styles.dogOnlineDot,
                      { backgroundColor: colors.success, borderColor: colors.surface },
                    ]}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <View style={styles.dogTitleRow}>
                    <Text style={[styles.dogName, { color: colors.text }]}>
                      {selectedDog.dogName}
                    </Text>
                    <MaterialCommunityIcons name="check-decagram" size={18} color={colors.primary} />
                  </View>
                  <Text style={[styles.dogBreed, { color: colors.textMuted }]}>
                    {selectedDog.breedAge} · {selectedDog.ownerName}
                  </Text>
                  <View style={styles.ratingRow}>
                    <MaterialCommunityIcons
                      name={selectedDog.isWalking ? 'walk' : 'map-marker-radius'}
                      size={14}
                      color={colors.success}
                    />
                    <Text style={[styles.ratingShared, { color: colors.textMuted }]}>
                      {selectedDog.isWalking ? 'En paseo ahora' : 'En vivo'} ·{' '}
                      {selectedDog.distanceLabel}
                    </Text>
                  </View>
                </View>
              </View>

              <Pressable
                accessibilityLabel="Cerrar ventana flotante"
                onPress={() => setSelectedFriendId(null)}
                style={[
                  styles.closeFloatingBtn,
                  { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                ]}
              >
                <MaterialCommunityIcons name="close" size={18} color={colors.textMuted} />
              </Pressable>
            </View>

            <Text numberOfLines={2} style={[styles.dogBio, { color: colors.textMuted }]}>
              {selectedDog.bio}
            </Text>

            <View style={styles.temperamentRow}>
              {selectedDog.temperaments.slice(0, 3).map((temp, idx) => (
                <View
                  key={temp}
                  style={[
                    styles.tempChip,
                    {
                      backgroundColor: idx === 0 ? colors.primaryContainer : colors.surfaceHigh,
                      borderColor: idx === 0 ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.tempChipText,
                      { color: idx === 0 ? colors.accentLight : colors.textMuted },
                    ]}
                  >
                    {temp}
                  </Text>
                </View>
              ))}
            </View>

            <View style={styles.sheetButtonsRow}>
              <Pressable
                onPress={() => handleWavePaw(selectedDog)}
                style={[
                  styles.waveBtn,
                  { backgroundColor: isWaved ? colors.success : colors.primary },
                ]}
              >
                <MaterialCommunityIcons name="paw" size={18} color="#FFFFFF" />
                <Text style={styles.waveBtnText}>
                  {isWaved ? '¡Huellita enviada!' : 'Saludar con huella'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setProfileModalVisible(true)}
                style={[
                  styles.viewProfileBtn,
                  { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                ]}
              >
                <MaterialCommunityIcons name="eye-outline" size={18} color={colors.accentLight} />
                <Text style={[styles.viewProfileText, { color: colors.text }]}>Ver perfil</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* Modal de Ficha Completa del Perro Amigo */}
      <Modal
        visible={profileModalVisible && !!selectedDog}
        transparent
        animationType="slide"
        onRequestClose={() => setProfileModalVisible(false)}
      >
        {selectedDog && (
          <View style={styles.modalBackdrop}>
            <View
              style={[
                styles.friendProfileSheet,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.friendSheetHeader}>
                <Text style={[styles.friendSheetTitle, { color: colors.text }]}>
                  Perfil de {selectedDog.dogName} & {selectedDog.ownerName}
                </Text>
                <Pressable onPress={() => setProfileModalVisible(false)}>
                  <MaterialCommunityIcons name="close" size={24} color={colors.textMuted} />
                </Pressable>
              </View>

              <View style={styles.friendHero}>
                <Image source={selectedDog.imageSource} style={styles.friendAvatarLg} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.dogName, { color: colors.text }]}>
                    {selectedDog.dogName}
                  </Text>
                  <Text style={[styles.dogBreed, { color: colors.textMuted }]}>
                    {selectedDog.breedAge}
                  </Text>
                  <Text style={[styles.friendOwner, { color: colors.accentLight }]}>
                    Tutor/a: {selectedDog.ownerName} ({selectedDog.handle}) ·{' '}
                    {selectedDog.distanceLabel}
                  </Text>
                </View>
              </View>

              <Text style={[styles.dogBio, { color: colors.text }]}>{selectedDog.bio}</Text>

              <View style={styles.temperamentRow}>
                {selectedDog.temperaments.map((t) => (
                  <View
                    key={t}
                    style={[
                      styles.tempChip,
                      { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.tempChipText, { color: colors.text }]}>{t}</Text>
                  </View>
                ))}
              </View>

              <Pressable
                onPress={() => {
                  handleWavePaw(selectedDog);
                  setProfileModalVisible(false);
                }}
                style={[styles.waveBtn, { backgroundColor: colors.primary, marginTop: 8 }]}
              >
                <MaterialCommunityIcons name="paw" size={19} color="#FFFFFF" />
                <Text style={styles.waveBtnText}>
                  Enviar huellita de paseo a {selectedDog.dogName}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  mapFullContainer: { flex: 1, position: 'relative' },
  topFloatingPanel: {
    position: 'absolute',
    top: 10,
    left: 12,
    right: 12,
    gap: 8,
  },
  searchAndQuickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 14,
    borderWidth: 1,
    gap: 8,
    elevation: 4,
  },
  searchInput: { flex: 1, fontSize: 13 },
  quickCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  filterChipsRow: { gap: 8, paddingRight: 10 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 17,
    borderWidth: 1,
    elevation: 3,
  },
  filterChipText: { fontSize: 11.5, fontWeight: '800' },
  pinChipAvatar: { width: 18, height: 18, borderRadius: 9 },
  mapRightControls: {
    position: 'absolute',
    right: 12,
    gap: 8,
  },
  mapFloatBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
  },
  floatingDogWindow: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 14,
    borderRadius: 24,
    padding: 16,
    borderWidth: 1.5,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 10,
  },
  closeFloatingBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  dogHeaderLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dogThumbWrap: { width: 56, height: 56, position: 'relative' },
  dogThumb: { width: 56, height: 56, borderRadius: 16 },
  dogOnlineDot: {
    position: 'absolute',
    bottom: 1,
    right: 1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  dogTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dogName: { fontSize: 19, fontWeight: '800' },
  dogBreed: { fontSize: 12.5, fontWeight: '600', marginTop: 1 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  ratingShared: { fontSize: 11.5 },
  dogBio: { fontSize: 12.5, lineHeight: 18 },
  temperamentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tempChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  tempChipText: { fontSize: 11, fontWeight: '700' },
  sheetButtonsRow: { flexDirection: 'row', gap: 10, paddingTop: 2 },
  waveBtn: {
    flex: 1.25,
    height: 44,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  waveBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  viewProfileBtn: {
    flex: 0.85,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  viewProfileText: { fontSize: 13, fontWeight: '800' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  friendProfileSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    borderTopWidth: 1,
    gap: 14,
  },
  friendSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  friendSheetTitle: { fontSize: 17, fontWeight: '800' },
  friendHero: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  friendAvatarLg: { width: 76, height: 76, borderRadius: 24 },
  friendOwner: { fontSize: 12.5, fontWeight: '700', marginTop: 4 },
});
