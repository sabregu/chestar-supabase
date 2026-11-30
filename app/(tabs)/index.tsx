import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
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

import { PawPalsHeader } from '@/components/PawPalsHeader';
import { getCommunityDogImage } from '@/constants/communityImages';
import {
  acceptFriendship,
  type CommunityUser,
  type FriendWithRelation,
  getActiveCommunityUser,
  getActiveWalk,
  listCompletedWalks,
  listDiscoverableUsers,
  listFriendshipsForUser,
  listVisiblePostsForUser,
  listVisibleStoriesForUser,
  rejectFriendship,
  sendFriendRequest,
  type SocialPostWithUser,
  type SocialStoryWithUser,
  subscribeCommunityChanges,
  toggleSocialPostLike,
  type Walk,
  type WalkWithStats,
} from '@/db/database';
import { DEMO_WALK_ID, DEMO_WALK_TITLE, seedDemoWalkIfNeeded } from '@/services/demoWalk';
import {
  InstagramNotInstalledError,
  openInstagramInStore,
  shareVideoToInstagram,
  VideoFileError,
} from '@/services/instagram';
import { seedTestCommunityIfEmpty } from '@/services/socialSeed';
import { openAppSettings, requestWalkPermissions, startTracking } from '@/services/tracking';
import { useAppTheme } from '@/theme/ThemeContext';
import { formatDate, formatDistance, formatDuration } from '@/utils/format';

interface ActiveStoryModalData {
  id: string;
  dogName: string;
  ownerName: string;
  location: string;
  caption: string;
  imageSource: ImageSourcePropType;
}

interface FeedComment {
  id: string;
  author: string;
  text: string;
}

export default function InicioScreen() {
  const { colors } = useAppTheme();
  const [activeUser, setActiveUser] = useState<CommunityUser | null>(null);
  const [stories, setStories] = useState<SocialStoryWithUser[]>([]);
  const [posts, setPosts] = useState<SocialPostWithUser[]>([]);
  const [friendRelations, setFriendRelations] = useState<FriendWithRelation[]>([]);
  const [discoverable, setDiscoverable] = useState<CommunityUser[]>([]);
  const [activeWalk, setActiveWalk] = useState<Walk | null>(null);
  const [walks, setWalks] = useState<WalkWithStats[]>([]);
  const [starting, setStarting] = useState(false);

  // Historias y Modales
  const [myStoryUri, setMyStoryUri] = useState<string | null>(null);
  const [activeStory, setActiveStory] = useState<ActiveStoryModalData | null>(null);
  const [storyWaved, setStoryWaved] = useState(false);
  const [friendsModalOpen, setFriendsModalOpen] = useState(false);

  // Interacciones del Feed
  const [feedFilter, setFeedFilter] = useState<'all' | 'friends' | 'recaps'>('all');
  const [walkLikes, setWalkLikes] = useState<Record<string, { count: number; liked: boolean }>>({});
  const [commentsModalPost, setCommentsModalPost] = useState<string | null>(null);
  const [newCommentText, setNewCommentText] = useState('');
  const [commentsByPost, setCommentsByPost] = useState<Record<string, FeedComment[]>>({
    'post-vale-1': [
      {
        id: 'c1',
        author: 'Mateo Fernández & Rocco',
        text: '¡Qué grande Luna! En 15 min pasamos por Plaza Almagro 🐾',
      },
      {
        id: 'c2',
        author: 'Sebastián & Chester',
        text: 'Tremendo ritmo metieron hoy con el frisbee 👏',
      },
    ],
    'post-mateo-1': [
      {
        id: 'c3',
        author: 'Valentina Rossi & Luna',
        text: 'Hermosa tarde en el lago de Parque Centenario ☀️',
      },
    ],
  });

  const loadData = useCallback(async () => {
    await seedTestCommunityIfEmpty();
    await seedDemoWalkIfNeeded();
    const user = await getActiveCommunityUser();
    const [visStories, visPosts, relations, disc, active, completed] = await Promise.all([
      listVisibleStoriesForUser(user.id),
      listVisiblePostsForUser(user.id),
      listFriendshipsForUser(user.id),
      listDiscoverableUsers(user.id),
      getActiveWalk(),
      listCompletedWalks(),
    ]);
    setActiveUser(user);
    setStories(visStories);
    setPosts(visPosts);
    setFriendRelations(relations);
    setDiscoverable(disc);
    setActiveWalk(active);
    setWalks(completed);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData().catch((e) => console.warn(e));
    }, [loadData]),
  );

  useEffect(() => {
    const unsub = subscribeCommunityChanges(() => {
      loadData().catch(() => undefined);
    });
    return unsub;
  }, [loadData]);

  const handleStartWalk = async () => {
    if (activeWalk) {
      router.push('/walk/live');
      return;
    }
    setStarting(true);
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
      await startTracking();
      router.push('/walk/live');
    } catch (e) {
      Alert.alert('No se pudo iniciar el paseo', e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  };

  const handleMyStoryPress = () => {
    const latestWalk = walks[0];
    const dogName = activeUser?.dog_name ?? 'Chester';
    const ownerName = activeUser?.name ?? 'Sebastián';
    Alert.alert(
      'Tu Historia en PawPals',
      `¿Qué querés sumar a tu historia de hoy con ${dogName}?`,
      [
        {
          text: 'Elegir foto de la galería',
          onPress: async () => {
            const res = await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              quality: 0.85,
            });
            if (!res.canceled && res.assets[0]?.uri) {
              setMyStoryUri(res.assets[0].uri);
              setActiveStory({
                id: 'story-me',
                dogName,
                ownerName,
                location: `${activeUser?.location_label ?? 'Almagro'} · Buenos Aires`,
                caption: `Paseando con ${dogName} por ${activeUser?.location_label ?? 'Almagro'} 🐾`,
                imageSource: { uri: res.assets[0].uri },
              });
            }
          },
        },
        ...(latestWalk
          ? [
              {
                text: 'Ver / Compartir último Video Recap 3D',
                onPress: () =>
                  router.push({ pathname: '/walk/[id]', params: { id: latestWalk.id } }),
              },
            ]
          : []),
        { text: 'Cancelar', style: 'cancel' as const },
      ],
    );
  };

  const toggleWalkLike = (key: string, defaultCount: number = 38) => {
    setWalkLikes((prev) => {
      const current = prev[key] ?? { count: defaultCount, liked: false };
      return {
        ...prev,
        [key]: {
          count: current.liked ? current.count - 1 : current.count + 1,
          liked: !current.liked,
        },
      };
    });
  };

  const handleAddComment = () => {
    if (!commentsModalPost || !newCommentText.trim()) return;
    const item: FeedComment = {
      id: Date.now().toString(),
      author: `${activeUser?.name ?? 'Sebastián'} & ${activeUser?.dog_name ?? 'Chester'}`,
      text: newCommentText.trim(),
    };
    setCommentsByPost((prev) => ({
      ...prev,
      [commentsModalPost]: [...(prev[commentsModalPost] ?? []), item],
    }));
    setNewCommentText('');
  };

  const handleShareWalkToInstagram = async (walk: WalkWithStats) => {
    if (!walk.video_uri) {
      router.push({ pathname: '/recap/[walkId]', params: { walkId: walk.id } });
      return;
    }
    try {
      await shareVideoToInstagram(walk.video_uri);
    } catch (e) {
      if (e instanceof InstagramNotInstalledError) {
        Alert.alert(
          'Instagram no instalado',
          'Instalá Instagram para compartir tu Video Recap 3D.',
          [
            { text: 'Cancelar', style: 'cancel' },
            { text: 'Play Store', onPress: openInstagramInStore },
          ],
        );
      } else if (e instanceof VideoFileError) {
        router.push({ pathname: '/recap/[walkId]', params: { walkId: walk.id } });
      } else {
        Alert.alert('No se pudo compartir', e instanceof Error ? e.message : String(e));
      }
    }
  };

  const incomingRequests = friendRelations.filter((r) => r.direction === 'incoming');
  const acceptedFriends = friendRelations.filter((r) => r.status === 'accepted');
  const outgoingRequests = friendRelations.filter((r) => r.direction === 'outgoing');

  const firstName = (activeUser?.name ?? 'Sebastián').split(' ')[0];
  const dogName = activeUser?.dog_name ?? 'Chester';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <PawPalsHeader
        title="PawPals"
        avatarUri={activeUser?.dog_photo_uri || undefined}
        onSearchPress={() => setFriendsModalOpen(true)}
        onNotificationsPress={() => setFriendsModalOpen(true)}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Saludo contextual + Avatar del perro activo */}
        <View style={styles.greetingRow}>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[styles.greetingTitle, { color: colors.text }]}>
                ¡Hola, {firstName}! 👋
              </Text>
              <Pressable
                onPress={() => setFriendsModalOpen(true)}
                style={[
                  styles.packPillBtn,
                  {
                    backgroundColor: colors.primarySoft,
                    borderColor: colors.primary + '44',
                  },
                ]}
              >
                <MaterialCommunityIcons name="account-group" size={13} color={colors.primary} />
                <Text style={[styles.packPillText, { color: colors.accentLight }]}>
                  {acceptedFriends.length} amigos
                </Text>
                {incomingRequests.length > 0 && (
                  <View style={[styles.reqCountDot, { backgroundColor: colors.primary }]}>
                    <Text style={styles.reqCountDotText}>{incomingRequests.length}</Text>
                  </View>
                )}
              </Pressable>
            </View>
            <Text style={[styles.greetingSub, { color: colors.textMuted }]}>
              {dogName} ({activeUser?.dog_breed ?? 'Golden Retriever'}) está listo para su paseo
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/(tabs)/profile')}
            style={[styles.dogAvatarWrap, { borderColor: colors.primary }]}
          >
            <Image
              source={getCommunityDogImage(
                activeUser?.id ?? 'user_seba',
                activeUser?.dog_photo_uri,
              )}
              style={styles.dogAvatarImg}
            />
            <View
              style={[
                styles.dogAvatarStatus,
                { backgroundColor: colors.primary, borderColor: colors.background },
              ]}
            />
          </Pressable>
        </View>

        {/* Solicitudes de amistad pendientes (ej. Camila Gómez & Kira -> Sebastián & Chester) */}
        {incomingRequests.map((req) => (
          <View
            key={req.friendshipId}
            style={[
              styles.friendReqBanner,
              {
                backgroundColor: colors.surface,
                borderColor: colors.primary,
              },
            ]}
          >
            <View style={styles.friendReqTop}>
              <Image
                source={getCommunityDogImage(req.user.id, req.user.dog_photo_uri)}
                style={[styles.friendReqAvatar, { borderColor: colors.primary }]}
              />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[styles.friendReqBadge, { color: colors.primary }]}>
                    SOLICITUD DE AMISTAD
                  </Text>
                </View>
                <Text style={[styles.friendReqName, { color: colors.text }]}>
                  {req.user.name} & {req.user.dog_name} ({req.user.handle})
                </Text>
                <Text style={[styles.friendReqMeta, { color: colors.textMuted }]}>
                  {req.user.dog_breed} · {req.user.dog_age_years} años · {req.user.location_label}
                </Text>
              </View>
            </View>
            <Text style={[styles.friendReqBio, { color: colors.textMuted }]} numberOfLines={2}>
              “{req.user.bio}”
            </Text>
            <View style={styles.friendReqActions}>
              <Pressable
                onPress={async () => {
                  await acceptFriendship(req.friendshipId);
                  Alert.alert(
                    '¡Nueva amiga en Tu Manada! 🐾',
                    `Aceptaste a ${req.user.name} & ${req.user.dog_name}. Ahora podés ver su ubicación en vivo en el Mapa 3D, sus historias y sus publicaciones en el Feed.`,
                  );
                }}
                style={[styles.acceptBtn, { backgroundColor: colors.primary }]}
              >
                <MaterialCommunityIcons name="check" size={16} color="#FFFFFF" />
                <Text style={styles.acceptBtnText}>Aceptar en mi manada</Text>
              </Pressable>
              <Pressable
                onPress={() => rejectFriendship(req.friendshipId)}
                style={[
                  styles.rejectBtn,
                  { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.rejectBtnText, { color: colors.textMuted }]}>Ignorar</Text>
              </Pressable>
            </View>
          </View>
        ))}

        {/* Estado dinámico: sólo se muestra si hay un paseo activo en curso (sin tarjeta fija de Paseo pendiente) */}
        {activeWalk && (
          <Pressable
            onPress={() => router.push('/walk/live')}
            style={[
              styles.walkCard,
              { backgroundColor: colors.surface, borderColor: colors.primary },
            ]}
          >
            <View style={styles.walkCardBottom}>
              <View style={styles.routeInfo}>
                <View
                  style={[
                    styles.walkIconCircle,
                    { backgroundColor: colors.primaryContainer },
                  ]}
                >
                  <MaterialCommunityIcons name="paw" size={22} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[styles.routeTitle, { color: colors.text }]}>
                    Paseo en vivo con {dogName}
                  </Text>
                  <Text numberOfLines={1} style={[styles.routeMeta, { color: colors.accentLight }]}>
                    {formatDistance(activeWalk.distance_meters)} recorridos · Tocar para abrir telemetría
                  </Text>
                </View>
              </View>
              <View style={[styles.startBtn, { backgroundColor: colors.primary }]}>
                <MaterialCommunityIcons name="arrow-right" size={18} color="#FFFFFF" />
                <Text style={styles.startBtnText}>En vivo</Text>
              </View>
            </View>
          </Pressable>
        )}

        {/* Paseadores & Amigos activos (Carrusel de Historias filtrado por amigos accepted) */}
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <MaterialCommunityIcons name="access-point" size={18} color={colors.accentLight} />
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Paseadores & Amigos activos
            </Text>
          </View>
          <Pressable onPress={() => setFriendsModalOpen(true)}>
            <Text style={[styles.sectionMeta, { color: colors.accentLight }]}>
              {acceptedFriends.length} amigos · Gestionar
            </Text>
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.storiesRow}
        >
          {/* Botón "+ Tu historia" */}
          <Pressable onPress={handleMyStoryPress} style={styles.storyItem}>
            <View
              style={[
                styles.storyRing,
                {
                  borderColor: myStoryUri ? colors.primary : colors.border,
                  backgroundColor: colors.surfaceHigh,
                },
              ]}
            >
              <Image
                source={
                  myStoryUri
                    ? { uri: myStoryUri }
                    : getCommunityDogImage(
                        activeUser?.id ?? 'user_seba',
                        activeUser?.dog_photo_uri,
                      )
                }
                style={styles.storyImg}
              />
              <View
                style={[
                  styles.storyBadge,
                  { backgroundColor: colors.primary, borderColor: colors.background },
                ]}
              >
                <MaterialCommunityIcons name="plus" size={11} color="#FFFFFF" />
              </View>
            </View>
            <Text numberOfLines={1} style={[styles.storyName, { color: colors.text }]}>
              {dogName} (Tú)
            </Text>
            <Text numberOfLines={1} style={[styles.storySub, { color: colors.accentLight }]}>
              {myStoryUri ? 'Activa' : '+ Subir 3D'}
            </Text>
          </Pressable>

          {stories
            .filter((st) => st.user_id !== activeUser?.id)
            .map((st) => {
              const imgSource = getCommunityDogImage(st.user_id);
              return (
                <Pressable
                  key={st.id}
                  onPress={() => {
                    setStoryWaved(false);
                    setActiveStory({
                      id: st.id,
                      dogName: st.dog_name,
                      ownerName: st.user_name,
                      location: st.location_label,
                      caption: st.caption,
                      imageSource: imgSource,
                    });
                  }}
                  style={styles.storyItem}
                >
                  <View
                    style={[
                      styles.storyRing,
                      {
                        borderColor: colors.primary,
                        backgroundColor: colors.surfaceHigh,
                      },
                    ]}
                  >
                    <Image source={imgSource} style={styles.storyImg} />
                    <View
                      style={[
                        styles.storyBadge,
                        {
                          borderColor: colors.background,
                          backgroundColor:
                            st.badge_type === 'live' ? colors.success : colors.primary,
                        },
                      ]}
                    />
                  </View>
                  <Text numberOfLines={1} style={[styles.storyName, { color: colors.text }]}>
                    {st.dog_name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.storySub, { color: colors.accentLight }]}
                  >
                    {st.status_label}
                  </Text>
                </Pressable>
              );
            })}
        </ScrollView>

        {/* Feed de la Manada (Filtrado estrictamente por amigos accepted + usuario activo) */}
        <View style={[styles.sectionHeader, { marginTop: 18 }]}>
          <View style={styles.sectionTitleRow}>
            <MaterialCommunityIcons
              name="view-agenda-outline"
              size={19}
              color={colors.primary}
            />
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Feed de la Manada
            </Text>
          </View>
          <Pressable
            onPress={() =>
              setFeedFilter((f) =>
                f === 'all' ? 'friends' : f === 'friends' ? 'recaps' : 'all',
              )
            }
            style={styles.filterBtn}
          >
            <Text style={[styles.filterText, { color: colors.accentLight }]}>
              {feedFilter === 'all'
                ? 'Amigos + Recaps 3D'
                : feedFilter === 'friends'
                  ? 'Solo Amigos'
                  : 'Solo Recaps 3D'}
            </Text>
            <MaterialCommunityIcons name="tune-variant" size={15} color={colors.accentLight} />
          </Pressable>
        </View>

        {/* Publicaciones de Amigos Confirmados (SQLite social_posts) */}
        {(feedFilter === 'all' || feedFilter === 'friends') &&
          posts.map((post) => {
            const postImg = getCommunityDogImage(post.user_id);
            const extraComments = commentsByPost[post.id]?.length ?? 0;
            return (
              <View
                key={post.id}
                style={[
                  styles.feedCard,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.feedCardHeader}>
                  <View style={styles.feedAuthorRow}>
                    <Image source={postImg} style={styles.feedAvatar} />
                    <View style={{ flex: 1 }}>
                      <View style={styles.authorNameRow}>
                        <Text style={[styles.authorName, { color: colors.text }]}>
                          {post.user_name} & {post.dog_name}
                        </Text>
                        <MaterialCommunityIcons
                          name="check-decagram"
                          size={15}
                          color={colors.accentLight}
                        />
                      </View>
                      <Text style={[styles.postMeta, { color: colors.textMuted }]}>
                        {post.location_label} • {post.time_label}
                      </Text>
                    </View>
                  </View>
                  <Pressable
                    onPress={() => router.push('/(tabs)/map')}
                    hitSlop={8}
                    style={[
                      styles.neighborBadge,
                      { backgroundColor: colors.primaryContainer },
                    ]}
                  >
                    <Text style={[styles.neighborText, { color: colors.accentLight }]}>
                      Amigo
                    </Text>
                  </Pressable>
                </View>

                <Text style={[styles.postBody, { color: colors.text }]}>{post.body}</Text>

                {/* Preview de ruta sobre mapa de Buenos Aires */}
                <Pressable
                  onPress={() => router.push('/(tabs)/map')}
                  style={[styles.mapPreviewBox, { backgroundColor: colors.surfaceLow }]}
                >
                  <Image source={postImg} style={styles.mapPreviewImg} />
                  <View style={styles.mapOverlayDark} />
                  <View style={styles.routeOverlayBadges}>
                    <View
                      style={[
                        styles.routeBadgePill,
                        { backgroundColor: 'rgba(20,20,26,0.88)' },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="map-marker-path"
                        size={14}
                        color={colors.primary}
                      />
                      <Text style={styles.routeBadgeText}>{post.route_title}</Text>
                    </View>
                    <View
                      style={[
                        styles.routeBadgePill,
                        { backgroundColor: 'rgba(20,20,26,0.88)' },
                      ]}
                    >
                      <Text style={[styles.routeBadgeText, { color: colors.accentLight }]}>
                        {post.pace_label}
                      </Text>
                    </View>
                  </View>
                </Pressable>

                {/* Bento de 3 métricas */}
                <View style={[styles.bentoGrid, { backgroundColor: colors.surfaceLow }]}>
                  <View style={styles.bentoCol}>
                    <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>
                      Distancia
                    </Text>
                    <Text style={[styles.bentoVal, { color: colors.text }]}>
                      {post.distance_label}
                    </Text>
                  </View>
                  <View style={styles.bentoCol}>
                    <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>
                      Duración
                    </Text>
                    <Text style={[styles.bentoVal, { color: colors.text }]}>
                      {post.duration_label}
                    </Text>
                  </View>
                  <View style={styles.bentoCol}>
                    <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>
                      Manada
                    </Text>
                    <Text style={[styles.bentoVal, { color: colors.accentLight }]}>
                      {post.friends_crossed_label}
                    </Text>
                  </View>
                </View>

                {/* Acciones inferiores */}
                <View style={styles.actionsRow}>
                  <View style={styles.actionsLeft}>
                    <Pressable
                      onPress={() => toggleSocialPostLike(post.id)}
                      style={[
                        styles.actionChip,
                        {
                          backgroundColor:
                            post.liked_by_me === 1
                              ? colors.primaryContainer
                              : colors.surfaceHigh,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 13 }}>🐾</Text>
                      <Text
                        style={[
                          styles.actionChipText,
                          { color: colors.accentLight, fontWeight: '800' },
                        ]}
                      >
                        {post.likes_count}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => setCommentsModalPost(post.id)}
                      style={[styles.actionChip, { backgroundColor: colors.surfaceHigh }]}
                    >
                      <MaterialCommunityIcons
                        name="chat-outline"
                        size={16}
                        color={colors.textMuted}
                      />
                      <Text style={[styles.actionChipText, { color: colors.textMuted }]}>
                        {post.comments_count + extraComments}
                      </Text>
                    </Pressable>
                  </View>

                  <Pressable
                    onPress={() => router.push('/(tabs)/map')}
                    style={styles.shareIconBtn}
                  >
                    <MaterialCommunityIcons
                      name="map-marker-radius-outline"
                      size={19}
                      color={colors.accentLight}
                    />
                  </Pressable>
                </View>
              </View>
            );
          })}

        {/* Tarjetas de Video Recaps 3D reales guardados en SQLite (incluyendo Salguero 319 <-> Av. Córdoba) */}
        {(feedFilter === 'all' || feedFilter === 'recaps') &&
          walks.map((w, index) => {
            const isDemo = w.id === DEMO_WALK_ID;
            const likeKey = `walk-${w.id}`;
            const defaultLikes = isDemo ? 38 : 14 + index * 3;
            const currentLike = walkLikes[likeKey] ?? { count: defaultLikes, liked: false };

            return (
              <View
                key={w.id}
                style={[
                  styles.feedCard,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.feedCardHeader}>
                  <View style={styles.feedAuthorRow}>
                    <View
                      style={[
                        styles.recapIconCircle,
                        { backgroundColor: colors.primaryContainer },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="video-3d"
                        size={22}
                        color={colors.primary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        numberOfLines={1}
                        style={[styles.authorName, { color: colors.text }]}
                      >
                        {isDemo
                          ? `Video Recap 3D con ${dogName}`
                          : `Paseo 3D con ${dogName} · ${formatDate(w.started_at)}`}
                      </Text>
                      <Text style={[styles.postMeta, { color: colors.textMuted }]}>
                        {isDemo
                          ? `Generado automáticamente · ${DEMO_WALK_TITLE}`
                          : `${formatDistance(w.distance_meters)} · ${formatDuration(w.duration_seconds)} · ${w.photo_count} fotos`}
                      </Text>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.flyoverChip,
                      { backgroundColor: colors.surfaceHigh },
                    ]}
                  >
                    <Text style={[styles.flyoverText, { color: colors.accentLight }]}>
                      3D Flyover
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() =>
                    router.push({ pathname: '/walk/[id]', params: { id: w.id } })
                  }
                  style={styles.videoCardBox}
                >
                  <Image
                    source={getCommunityDogImage(
                      activeUser?.id ?? 'user_seba',
                      activeUser?.dog_photo_uri,
                    )}
                    style={styles.mapPreviewImg}
                  />
                  <View style={styles.videoPlayBackdrop}>
                    <View
                      style={[
                        styles.playButtonCircle,
                        { backgroundColor: colors.primary },
                      ]}
                    >
                      <MaterialCommunityIcons name="play" size={30} color="#FFFFFF" />
                    </View>
                  </View>
                  <View style={styles.durationChip}>
                    <Text style={styles.durationChipText}>0:24 seg</Text>
                  </View>
                </Pressable>

                <View style={styles.actionsRow}>
                  <View style={styles.actionsLeft}>
                    <Pressable
                      onPress={() => toggleWalkLike(likeKey, defaultLikes)}
                      style={[
                        styles.actionChip,
                        {
                          backgroundColor: currentLike.liked
                            ? colors.primaryContainer
                            : colors.surfaceHigh,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 13 }}>🐾</Text>
                      <Text
                        style={[
                          styles.actionChipText,
                          { color: colors.accentLight, fontWeight: '800' },
                        ]}
                      >
                        {currentLike.count}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        router.push({ pathname: '/walk/[id]', params: { id: w.id } })
                      }
                      style={[styles.actionChip, { backgroundColor: colors.surfaceHigh }]}
                    >
                      <MaterialCommunityIcons
                        name="download-outline"
                        size={16}
                        color={colors.textMuted}
                      />
                      <Text style={[styles.actionChipText, { color: colors.textMuted }]}>
                        {w.video_uri ? 'Guardar / Ver' : 'Renderizar 3D'}
                      </Text>
                    </Pressable>
                  </View>

                  <Pressable
                    accessibilityLabel="Compartir en Instagram"
                    onPress={() => handleShareWalkToInstagram(w)}
                    style={styles.shareIconBtn}
                  >
                    <MaterialCommunityIcons
                      name="instagram"
                      size={20}
                      color={colors.accentLight}
                    />
                  </Pressable>
                </View>
              </View>
            );
          })}
      </ScrollView>

      {/* Modal: Tu Manada / Lista de Amigos */}
      <Modal
        visible={friendsModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setFriendsModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.commentsSheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                maxHeight: '84%',
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <View>
                <Text style={[styles.sheetTitle, { color: colors.text }]}>
                  Tu Manada · Lista de Amigos
                </Text>
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  Cuenta activa: {activeUser?.name} & {activeUser?.dog_name}
                </Text>
              </View>
              <Pressable onPress={() => setFriendsModalOpen(false)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textMuted} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Solicitudes entrantes */}
              {incomingRequests.length > 0 && (
                <View style={{ marginBottom: 14 }}>
                  <Text style={[styles.subHeaderLabel, { color: colors.primary }]}>
                    SOLICITUDES PENDIENTES ({incomingRequests.length})
                  </Text>
                  {incomingRequests.map((req) => (
                    <View
                      key={req.friendshipId}
                      style={[
                        styles.friendRowItem,
                        { backgroundColor: colors.surfaceLow, borderColor: colors.primary },
                      ]}
                    >
                      <Image
                        source={getCommunityDogImage(req.user.id, req.user.dog_photo_uri)}
                        style={styles.friendRowAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.friendRowTitle, { color: colors.text }]}>
                          {req.user.name} & {req.user.dog_name}
                        </Text>
                        <Text style={[styles.friendRowSub, { color: colors.textMuted }]}>
                          {req.user.dog_breed} · {req.user.location_label}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => acceptFriendship(req.friendshipId)}
                        style={[styles.smallActionBtn, { backgroundColor: colors.primary }]}
                      >
                        <Text style={styles.smallActionBtnText}>Aceptar</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => rejectFriendship(req.friendshipId)}
                        style={[
                          styles.smallActionBtn,
                          { backgroundColor: colors.surfaceHigh },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name="close"
                          size={15}
                          color={colors.textMuted}
                        />
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}

              {/* Amigos confirmados */}
              <View style={{ marginBottom: 14 }}>
                <Text style={[styles.subHeaderLabel, { color: colors.textMuted }]}>
                  AMIGOS CONFIRMADOS ({acceptedFriends.length})
                </Text>
                {acceptedFriends.length === 0 ? (
                  <Text style={{ color: colors.textMuted, fontSize: 13, paddingVertical: 8 }}>
                    Aún no tenés amigos confirmados en esta cuenta.
                  </Text>
                ) : (
                  acceptedFriends.map((rel) => (
                    <View
                      key={rel.friendshipId}
                      style={[
                        styles.friendRowItem,
                        { backgroundColor: colors.surfaceLow, borderColor: colors.border },
                      ]}
                    >
                      <Image
                        source={getCommunityDogImage(rel.user.id, rel.user.dog_photo_uri)}
                        style={styles.friendRowAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.friendRowTitle, { color: colors.text }]}>
                          {rel.user.name} & {rel.user.dog_name}
                        </Text>
                        <Text style={[styles.friendRowSub, { color: colors.accentLight }]}>
                          {rel.user.share_live_location
                            ? `● En vivo en ${rel.user.location_label}`
                            : 'Ubicación oculta'}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          setFriendsModalOpen(false);
                          router.push('/(tabs)/map');
                        }}
                        style={[
                          styles.smallActionBtn,
                          { backgroundColor: colors.primarySoft },
                        ]}
                      >
                        <Text
                          style={[
                            styles.smallActionBtnText,
                            { color: colors.accentLight },
                          ]}
                        >
                          Mapa 3D
                        </Text>
                      </Pressable>
                    </View>
                  ))
                )}
              </View>

              {/* Solicitudes enviadas */}
              {outgoingRequests.length > 0 && (
                <View style={{ marginBottom: 14 }}>
                  <Text style={[styles.subHeaderLabel, { color: colors.textMuted }]}>
                    SOLICITUDES ENVIADAS ({outgoingRequests.length})
                  </Text>
                  {outgoingRequests.map((rel) => (
                    <View
                      key={rel.friendshipId}
                      style={[
                        styles.friendRowItem,
                        { backgroundColor: colors.surfaceLow, borderColor: colors.border },
                      ]}
                    >
                      <Image
                        source={getCommunityDogImage(rel.user.id, rel.user.dog_photo_uri)}
                        style={styles.friendRowAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.friendRowTitle, { color: colors.text }]}>
                          {rel.user.name} & {rel.user.dog_name}
                        </Text>
                        <Text style={[styles.friendRowSub, { color: colors.textMuted }]}>
                          Pendiente de confirmación
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {/* Otros vecinos para agregar */}
              {discoverable.length > 0 && (
                <View style={{ marginBottom: 10 }}>
                  <Text style={[styles.subHeaderLabel, { color: colors.textMuted }]}>
                    VECINOS EN TU BARRIO ({discoverable.length})
                  </Text>
                  {discoverable.map((u) => (
                    <View
                      key={u.id}
                      style={[
                        styles.friendRowItem,
                        { backgroundColor: colors.surfaceLow, borderColor: colors.border },
                      ]}
                    >
                      <Image
                        source={getCommunityDogImage(u.id, u.dog_photo_uri)}
                        style={styles.friendRowAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.friendRowTitle, { color: colors.text }]}>
                          {u.name} & {u.dog_name}
                        </Text>
                        <Text style={[styles.friendRowSub, { color: colors.textMuted }]}>
                          {u.dog_breed} · {u.location_label}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          if (activeUser) {
                            sendFriendRequest(activeUser.id, u.id);
                          }
                        }}
                        style={[styles.smallActionBtn, { backgroundColor: colors.primary }]}
                      >
                        <Text style={styles.smallActionBtnText}>+ Agregar</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Visor de Historias a Pantalla Completa */}
      <Modal
        visible={!!activeStory}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveStory(null)}
      >
        {activeStory && (
          <View style={styles.storyModalBg}>
            <Image
              source={activeStory.imageSource}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
            <View style={styles.storyModalGradient} />

            <View style={styles.storyTopBar}>
              <View style={styles.storyProgressTrack}>
                <View
                  style={[
                    styles.storyProgressFill,
                    { backgroundColor: colors.primary },
                  ]}
                />
              </View>
              <View style={styles.storyHeaderRow}>
                <View style={styles.storyAuthorInfo}>
                  <Image
                    source={activeStory.imageSource}
                    style={styles.storySmallAvatar}
                  />
                  <View>
                    <Text style={styles.storyModalTitle}>
                      {activeStory.dogName} & {activeStory.ownerName}
                    </Text>
                    <Text style={styles.storyModalSub}>{activeStory.location}</Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => setActiveStory(null)}
                  style={styles.storyCloseBtn}
                >
                  <MaterialCommunityIcons name="close" size={24} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>

            <View style={styles.storyBottomBar}>
              <Text style={styles.storyCaption}>{activeStory.caption}</Text>
              <View style={styles.storyActionsRow}>
                <Pressable
                  onPress={() => setStoryWaved((w) => !w)}
                  style={[
                    styles.storyWaveBtn,
                    {
                      backgroundColor: storyWaved ? colors.success : colors.primary,
                    },
                  ]}
                >
                  <MaterialCommunityIcons name="paw" size={18} color="#FFFFFF" />
                  <Text style={styles.storyWaveText}>
                    {storyWaved
                      ? `¡Huellita enviada a ${activeStory.dogName}!`
                      : `Saludar a ${activeStory.dogName} con huella`}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setActiveStory(null);
                    router.push('/(tabs)/map');
                  }}
                  style={styles.storyMapBtn}
                >
                  <MaterialCommunityIcons name="compass" size={20} color="#FFFFFF" />
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>

      {/* Modal de Comentarios de la Manada */}
      <Modal
        visible={!!commentsModalPost}
        transparent
        animationType="slide"
        onRequestClose={() => setCommentsModalPost(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.commentsSheet,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>
                Comentarios de la Manada
              </Text>
              <Pressable onPress={() => setCommentsModalPost(null)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textMuted} />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 240 }}>
              {(commentsModalPost ? commentsByPost[commentsModalPost] ?? [] : []).map(
                (c) => (
                  <View
                    key={c.id}
                    style={[
                      styles.commentItem,
                      { backgroundColor: colors.surfaceLow },
                    ]}
                  >
                    <Text style={[styles.commentAuthor, { color: colors.accentLight }]}>
                      {c.author}
                    </Text>
                    <Text style={[styles.commentText, { color: colors.text }]}>
                      {c.text}
                    </Text>
                  </View>
                ),
              )}
            </ScrollView>

            <View style={styles.commentInputRow}>
              <TextInput
                value={newCommentText}
                onChangeText={setNewCommentText}
                placeholder="Escribí un mensaje para la manada..."
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.commentInput,
                  {
                    backgroundColor: colors.surfaceLow,
                    color: colors.text,
                    borderColor: colors.border,
                  },
                ]}
              />
              <Pressable
                onPress={handleAddComment}
                style={[styles.sendBtn, { backgroundColor: colors.primary }]}
              >
                <MaterialCommunityIcons name="send" size={18} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 36 },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  greetingTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  greetingSub: { fontSize: 13, marginTop: 3 },
  packPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  packPillText: { fontSize: 11, fontWeight: '800' },
  reqCountDot: {
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  reqCountDotText: { color: '#FFFFFF', fontSize: 10, fontWeight: '900' },
  dogAvatarWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    position: 'relative',
  },
  dogAvatarImg: { width: '100%', height: '100%', borderRadius: 22 },
  dogAvatarStatus: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  friendReqBanner: {
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 14,
    marginBottom: 16,
    gap: 10,
  },
  friendReqTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  friendReqAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
  },
  friendReqBadge: { fontSize: 10, fontWeight: '900', letterSpacing: 0.6 },
  friendReqName: { fontSize: 14.5, fontWeight: '800', marginTop: 1 },
  friendReqMeta: { fontSize: 12, marginTop: 1 },
  friendReqBio: { fontSize: 12.5, fontStyle: 'italic', lineHeight: 17 },
  friendReqActions: { flexDirection: 'row', gap: 8 },
  acceptBtn: {
    flex: 1,
    height: 38,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  acceptBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  rejectBtn: {
    paddingHorizontal: 14,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectBtnText: { fontSize: 12.5, fontWeight: '700' },
  walkCard: {
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    marginBottom: 20,
  },
  walkCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  pendingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  pendingDot: { width: 7, height: 7, borderRadius: 3.5 },
  pendingText: { fontSize: 11.5, fontWeight: '700' },
  etaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  etaText: { fontSize: 11.5, fontWeight: '600' },
  walkCardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  routeInfo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  walkIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeTitle: { fontSize: 14.5, fontWeight: '800' },
  routeMeta: { fontSize: 12, marginTop: 2 },
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
  },
  startBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionTitle: { fontSize: 15.5, fontWeight: '800' },
  sectionMeta: { fontSize: 12, fontWeight: '700' },
  storiesRow: { gap: 14, paddingRight: 8 },
  storyItem: { alignItems: 'center', width: 74 },
  storyRing: {
    width: 66,
    height: 66,
    borderRadius: 33,
    borderWidth: 2.5,
    padding: 2,
    position: 'relative',
    marginBottom: 6,
  },
  storyImg: { width: '100%', height: '100%', borderRadius: 30 },
  storyBadge: {
    position: 'absolute',
    bottom: 0,
    right: 2,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyName: { fontSize: 12, fontWeight: '700' },
  storySub: { fontSize: 10.5, marginTop: 1 },
  filterBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  filterText: { fontSize: 12, fontWeight: '700' },
  feedCard: {
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    marginBottom: 16,
    gap: 11,
  },
  feedCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  feedAuthorRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  feedAvatar: { width: 40, height: 40, borderRadius: 20 },
  authorNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  authorName: { fontSize: 14.5, fontWeight: '800' },
  postMeta: { fontSize: 12, marginTop: 1 },
  postBody: { fontSize: 13.5, lineHeight: 19 },
  mapPreviewBox: {
    height: 168,
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  mapPreviewImg: { width: '100%', height: '100%' },
  mapOverlayDark: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10,12,16,0.25)',
  },
  routeOverlayBadges: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  routeBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  routeBadgeText: { color: '#F0F0F4', fontSize: 11, fontWeight: '700' },
  bentoGrid: {
    flexDirection: 'row',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  bentoCol: { flex: 1, alignItems: 'center' },
  bentoLabel: { fontSize: 11 },
  bentoVal: { fontSize: 14, fontWeight: '800', marginTop: 2 },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  actionsLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
  },
  actionChipText: { fontSize: 12.5, fontWeight: '700' },
  shareIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  neighborBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  neighborText: { fontSize: 10.5, fontWeight: '800' },
  recapIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flyoverChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  flyoverText: { fontSize: 11, fontWeight: '800' },
  videoCardBox: {
    height: 172,
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  videoPlayBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10,10,16,0.38)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButtonCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  durationChip: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(14,14,18,0.85)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  durationChipText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  subHeaderLabel: {
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  friendRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
  },
  friendRowAvatar: { width: 42, height: 42, borderRadius: 21 },
  friendRowTitle: { fontSize: 13.5, fontWeight: '800' },
  friendRowSub: { fontSize: 11.5, marginTop: 1 },
  smallActionBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallActionBtnText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  storyModalBg: { flex: 1, backgroundColor: '#000', justifyContent: 'space-between' },
  storyModalGradient: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.32)',
  },
  storyTopBar: { paddingTop: 48, paddingHorizontal: 16 },
  storyProgressTrack: {
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.35)',
    overflow: 'hidden',
    marginBottom: 14,
  },
  storyProgressFill: { width: '75%', height: '100%' },
  storyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  storyAuthorInfo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  storySmallAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  storyModalTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  storyModalSub: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  storyCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyBottomBar: { padding: 20, paddingBottom: 42, gap: 14 },
  storyCaption: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowRadius: 8,
  },
  storyActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  storyWaveBtn: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  storyWaveText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  storyMapBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  commentsSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 18,
    borderTopWidth: 1,
    gap: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: { fontSize: 16, fontWeight: '800' },
  commentItem: { padding: 10, borderRadius: 12, marginBottom: 8 },
  commentAuthor: { fontSize: 12, fontWeight: '800' },
  commentText: { fontSize: 13.5, marginTop: 2 },
  commentInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  commentInput: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 14,
    borderWidth: 1,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
