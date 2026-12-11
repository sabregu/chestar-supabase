import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  type ImageSourcePropType,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { PawPalsHeader } from '@/components/PawPalsHeader';
import { getCommunityDogImage } from '@/constants/communityImages';
import { useAuth } from '@/context/AuthContext';
import {
  getActiveWalk,
  listCompletedWalks,
  subscribeCommunityChanges,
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
import {
  acceptFriendshipCloud,
  createSocialPostCloud,
  createSocialStoryCloud,
  formatHandle,
  formatRelativeTimeEs,
  listActiveStoriesCloud,
  listFeedPostsCloud,
  listFriendshipsCloud,
  rejectFriendshipCloud,
  searchUsersCloud,
  sendFriendRequestCloud,
  subscribeFriendshipsRealtime,
  syncCompletedWalkToSupabase,
  togglePostLikeCloud,
  type FriendRelation,
  type MediaType,
  type ProfileWithDog,
  type SocialPostFeedItem,
  type SocialStoryFeedItem,
} from '@/services/socialRepository';
import { useAppTheme } from '@/theme/ThemeContext';
import { formatDate, formatDistance, formatDuration } from '@/utils/format';

interface ActiveStoryModalData {
  id: string;
  dogName: string;
  ownerName: string;
  location: string;
  caption: string;
  mediaType: MediaType;
  mediaUrl: string;
  avatarSource: ImageSourcePropType;
}

interface FeedComment {
  id: string;
  author: string;
  text: string;
}

function StoryVideoPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = false;
    p.play();
  });
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />;
}

function FeedVideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return <VideoView player={player} style={styles.mapPreviewImg} contentFit="cover" nativeControls={false} />;
}

export default function InicioScreen() {
  const { colors } = useAppTheme();
  const { bundle, refreshBundle } = useAuth();

  const [stories, setStories] = useState<SocialStoryFeedItem[]>([]);
  const [posts, setPosts] = useState<SocialPostFeedItem[]>([]);
  const [friendRelations, setFriendRelations] = useState<FriendRelation[]>([]);
  const [discoverable, setDiscoverable] = useState<ProfileWithDog[]>([]);
  const [friendSearchQuery, setFriendSearchQuery] = useState('');
  const [activeWalk, setActiveWalk] = useState<Walk | null>(null);
  const [walks, setWalks] = useState<WalkWithStats[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [uploadingStory, setUploadingStory] = useState(false);
  const [publishingWalkId, setPublishingWalkId] = useState<string | null>(null);

  // Historias, Nueva Publicación y Modales
  const [activeStory, setActiveStory] = useState<ActiveStoryModalData | null>(null);
  const [storyWaved, setStoryWaved] = useState(false);
  const [friendsModalOpen, setFriendsModalOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftPostCaption, setDraftPostCaption] = useState('');
  const [draftPostPark, setDraftPostPark] = useState('');
  const [draftPostPhotoUri, setDraftPostPhotoUri] = useState<string | null>(null);
  const [submittingPost, setSubmittingPost] = useState(false);

  // Interacciones del Feed
  const [feedFilter, setFeedFilter] = useState<'all' | 'friends' | 'recaps'>('all');
  const [walkLikes, setWalkLikes] = useState<Record<string, { count: number; liked: boolean }>>({});
  const [commentsModalPost, setCommentsModalPost] = useState<string | null>(null);
  const [newCommentText, setNewCommentText] = useState('');
  const [commentsByPost, setCommentsByPost] = useState<Record<string, FeedComment[]>>({});

  const loadData = useCallback(
    async (searchText: string = friendSearchQuery) => {
      await seedDemoWalkIfNeeded().catch(() => undefined);
      const [visStories, visPosts, relations, disc, active, completed] = await Promise.all([
        listActiveStoriesCloud().catch(() => [] as SocialStoryFeedItem[]),
        listFeedPostsCloud().catch(() => [] as SocialPostFeedItem[]),
        listFriendshipsCloud().catch(() => [] as FriendRelation[]),
        searchUsersCloud(searchText).catch(() => [] as ProfileWithDog[]),
        getActiveWalk(),
        listCompletedWalks(),
      ]);
      setStories(visStories);
      setPosts(visPosts);
      setFriendRelations(relations);
      setDiscoverable(disc);
      setActiveWalk(active);
      setWalks(completed);
    },
    [friendSearchQuery],
  );

  useFocusEffect(
    useCallback(() => {
      loadData().catch((e) => console.warn(e));
    }, [loadData]),
  );

  useEffect(() => {
    const unsubLocal = subscribeCommunityChanges(() => {
      loadData().catch(() => undefined);
    });
    return unsubLocal;
  }, [loadData]);

  useEffect(() => {
    const userId = bundle?.profile.id;
    if (!userId) return;
    return subscribeFriendshipsRealtime(userId, () => {
      loadData().catch(() => undefined);
    });
  }, [bundle?.profile.id, loadData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshBundle(), loadData()]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSearchFriends = async (text: string) => {
    setFriendSearchQuery(text);
    const results = await searchUsersCloud(text).catch(() => [] as ProfileWithDog[]);
    setDiscoverable(results);
  };

  const uploadPhotoStory = async (fromCamera: boolean) => {
    setUploadingStory(true);
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (perm.status !== 'granted') {
          Alert.alert('Permiso de cámara', 'Habilitá la cámara para sacar una foto para tu historia.');
          return;
        }
      }
      const res = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });

      if (res.canceled || !res.assets[0]?.uri) return;

      const created = await createSocialStoryCloud({
        localMediaUri: res.assets[0].uri,
        mediaType: 'photo',
        parkName: 'Buenos Aires',
      });
      await loadData();
      setStoryWaved(false);
      setActiveStory({
        id: created.id,
        dogName: created.author.dog?.name ?? 'Mi Perro',
        ownerName: created.author.profile.name,
        location: created.park_name ?? 'Buenos Aires',
        caption: `Historia activa por 24 hs con ${created.author.dog?.name ?? 'tu perro'} 🐾`,
        mediaType: created.media_type,
        mediaUrl: created.media_url,
        avatarSource: getCommunityDogImage(
          created.author.profile.id,
          created.author.dog?.photo_url ?? created.author.profile.avatar_url,
        ),
      });
    } catch (e) {
      Alert.alert('No se pudo subir la historia', e instanceof Error ? e.message : String(e));
    } finally {
      setUploadingStory(false);
    }
  };

  const uploadLatestRecapToStory = async (walk: WalkWithStats) => {
    if (!walk.video_uri) {
      router.push({ pathname: '/recap/[walkId]', params: { walkId: walk.id } });
      return;
    }
    setUploadingStory(true);
    try {
      const synced = await syncCompletedWalkToSupabase(walk.id, { localVideoUri: walk.video_uri });
      const created = await createSocialStoryCloud({
        mediaUrl: synced.video_url,
        localMediaUri: synced.video_url ? null : walk.video_uri,
        mediaType: 'recap_video',
        parkName: 'Video Recap 3D',
      });
      await loadData();
      Alert.alert('¡Historia 3D publicada! ✨', 'Tu Video Recap 3D estará visible por 24 horas.');
      setActiveStory({
        id: created.id,
        dogName: created.author.dog?.name ?? 'Mi Perro',
        ownerName: created.author.profile.name,
        location: created.park_name ?? 'Recap 3D',
        caption: `Video Recap 3D · ${synced.distance_km.toFixed(2)} km`,
        mediaType: 'recap_video',
        mediaUrl: created.media_url,
        avatarSource: getCommunityDogImage(
          created.author.profile.id,
          created.author.dog?.photo_url ?? created.author.profile.avatar_url,
        ),
      });
    } catch (e) {
      Alert.alert('No se pudo subir el Video Recap', e instanceof Error ? e.message : String(e));
    } finally {
      setUploadingStory(false);
    }
  };

  const handleMyStoryPress = () => {
    if (uploadingStory) return;
    const latestWalk = walks[0];
    const currentDogName = bundle?.dog?.name ?? 'tu perro';
    Alert.alert(
      'Tu Historia en Chestar (24 hs)',
      `¿Qué querés publicar en tu historia con ${currentDogName}?`,
      [
        {
          text: 'Sacar foto con cámara',
          onPress: () => uploadPhotoStory(true),
        },
        {
          text: 'Elegir foto de galería',
          onPress: () => uploadPhotoStory(false),
        },
        ...(latestWalk
          ? [
              {
                text: latestWalk.video_uri
                  ? 'Subir último Video Recap 3D'
                  : 'Renderizar y subir Video Recap 3D',
                onPress: () => uploadLatestRecapToStory(latestWalk),
              },
            ]
          : []),
        { text: 'Cancelar', style: 'cancel' as const },
      ],
    );
  };

  const handleTogglePostLike = async (post: SocialPostFeedItem) => {
    // Actualización optimista inmediata + persistencia en `post_likes`
    const nextLiked = !post.liked_by_me;
    setPosts((prev) =>
      prev.map((item) =>
        item.id === post.id
          ? {
              ...item,
              liked_by_me: nextLiked,
              likes_count: Math.max(0, item.likes_count + (nextLiked ? 1 : -1)),
            }
          : item,
      ),
    );
    try {
      await togglePostLikeCloud(post.id, post.liked_by_me);
    } catch (e) {
      Alert.alert('Error al guardar like', e instanceof Error ? e.message : String(e));
      loadData().catch(() => undefined);
    }
  };

  const toggleWalkLike = (key: string, defaultCount: number = 1) => {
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
      author: `${bundle?.profile.name || 'Tutor'} & ${bundle?.dog?.name || 'Perro'}`,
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

  const handlePickPostPhoto = async (fromCamera: boolean) => {
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (perm.status !== 'granted') {
          Alert.alert('Permiso de cámara', 'Habilitá la cámara para sacar una foto.');
          return;
        }
      }
      const res = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });

      if (!res.canceled && res.assets[0]?.uri) {
        setDraftPostPhotoUri(res.assets[0].uri);
      }
    } catch (e) {
      Alert.alert('No se pudo cargar la foto', e instanceof Error ? e.message : String(e));
    }
  };

  const handleSubmitNewPost = async () => {
    if (submittingPost) return;
    if (!draftPostCaption.trim() && !draftPostPhotoUri) {
      Alert.alert('Publicación vacía', 'Escribí un texto o agregá una foto antes de publicar.');
      return;
    }
    setSubmittingPost(true);
    try {
      await createSocialPostCloud({
        localMediaUri: draftPostPhotoUri,
        mediaType: 'photo',
        caption: draftPostCaption.trim(),
        parkName: draftPostPark.trim() || 'Buenos Aires',
      });
      setDraftPostCaption('');
      setDraftPostPark('');
      setDraftPostPhotoUri(null);
      setComposerOpen(false);
      await loadData();
    } catch (e) {
      Alert.alert('No se pudo publicar', e instanceof Error ? e.message : String(e));
    } finally {
      setSubmittingPost(false);
    }
  };

  const handlePublishLocalWalkToFeed = async (walk: WalkWithStats) => {
    if (publishingWalkId) return;
    setPublishingWalkId(walk.id);
    try {
      const synced = await syncCompletedWalkToSupabase(walk.id, { localVideoUri: walk.video_uri });
      await createSocialPostCloud({
        walkId: synced.id,
        mediaUrl: synced.video_url ?? synced.photo_urls?.[0] ?? null,
        mediaType: synced.video_url ? 'recap_video' : 'photo',
        caption: `Paseo con ${bundle?.dog?.name ?? 'mi perro'}: ${synced.distance_km.toFixed(2)} km en ${formatDuration(synced.duration_seconds)} 🐾`,
        parkName: 'Buenos Aires',
      });
      await loadData();
      Alert.alert('¡Publicado en el Feed! 🐾', 'Tus amigos ya pueden ver tu paseo.');
    } catch (e) {
      Alert.alert('No se pudo publicar', e instanceof Error ? e.message : String(e));
    } finally {
      setPublishingWalkId(null);
    }
  };

  const incomingRequests = friendRelations.filter((r) => r.direction === 'incoming');
  const acceptedFriends = friendRelations.filter((r) => r.status === 'accepted');
  const outgoingRequests = friendRelations.filter((r) => r.direction === 'outgoing');

  const myUserId = bundle?.profile.id ?? '';
  const firstName = (bundle?.profile.name || 'Tutor').split(' ')[0];
  const dogName = bundle?.dog?.name || 'Chester';
  const myPhotoUrl = bundle?.dog?.photo_url ?? bundle?.profile.avatar_url ?? undefined;
  const myActiveStory = stories.find((s) => s.author_id === myUserId) ?? null;
  const friendStories = stories.filter((s) => s.author_id !== myUserId);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <PawPalsHeader
        title="Chestar"
        avatarUri={myPhotoUrl}
        onSearchPress={() => setFriendsModalOpen(true)}
        onFilterPress={() =>
          setFeedFilter((f) =>
            f === 'all' ? 'friends' : f === 'friends' ? 'recaps' : 'all',
          )
        }
        filterLabel={
          feedFilter === 'all'
            ? 'Todos'
            : feedFilter === 'friends'
              ? 'Feed'
              : 'Recaps 3D'
        }
        filterActive={feedFilter !== 'all'}
        onNotificationsPress={() => setFriendsModalOpen(true)}
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {/* Saludo principal */}
        <View style={styles.greetingRow}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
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
        </View>

        {/* Historias (Tu historia + historias activas 24h de amigos confirmados) */}
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <MaterialCommunityIcons name="access-point" size={18} color={colors.accentLight} />
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Historias de la Manada
            </Text>
          </View>
          <Pressable onPress={() => setFriendsModalOpen(true)}>
            <Text style={[styles.sectionMeta, { color: colors.accentLight }]}>
              {acceptedFriends.length} amigos · Buscar
            </Text>
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.storiesRow, { marginBottom: 18 }]}
        >
          {/* Botón "+ Tu historia" */}
          <Pressable
            onPress={() => {
              if (myActiveStory) {
                Alert.alert('Tu Historia', '¿Querés ver tu historia actual o subir una nueva?', [
                  {
                    text: 'Ver mi historia',
                    onPress: () => {
                      setStoryWaved(false);
                      setActiveStory({
                        id: myActiveStory.id,
                        dogName,
                        ownerName: bundle?.profile.name || 'Vos',
                        location: myActiveStory.park_name || 'Buenos Aires',
                        caption: `Tu historia activa · ${formatRelativeTimeEs(myActiveStory.created_at)}`,
                        mediaType: myActiveStory.media_type,
                        mediaUrl: myActiveStory.media_url,
                        avatarSource: getCommunityDogImage(myUserId || 'chester', myPhotoUrl),
                      });
                    },
                  },
                  { text: 'Subir nueva historia', onPress: handleMyStoryPress },
                  { text: 'Cancelar', style: 'cancel' },
                ]);
              } else {
                handleMyStoryPress();
              }
            }}
            style={styles.storyItem}
          >
            <View
              style={[
                styles.storyRing,
                {
                  borderColor: myActiveStory ? colors.primary : colors.border,
                  backgroundColor: colors.surfaceHigh,
                },
              ]}
            >
              {uploadingStory ? (
                <View style={styles.storyLoadingBox}>
                  <ActivityIndicator size="small" color={colors.primary} />
                </View>
              ) : (
                <Image
                  source={
                    myActiveStory && myActiveStory.media_type === 'photo'
                      ? { uri: myActiveStory.media_url }
                      : getCommunityDogImage(myUserId || 'chester', myPhotoUrl)
                  }
                  style={styles.storyImg}
                />
              )}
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
              Tu historia
            </Text>
            <Text numberOfLines={1} style={[styles.storySub, { color: colors.accentLight }]}>
              {uploadingStory ? 'Subiendo…' : myActiveStory ? 'Activa 24h' : '+ Subir'}
            </Text>
          </Pressable>

          {friendStories.map((st) => {
            const avatarSource = getCommunityDogImage(
              st.author.profile.id,
              st.author.dog?.photo_url ?? st.author.profile.avatar_url,
            );
            const stDogName = st.author.dog?.name ?? st.author.profile.name;
            return (
              <Pressable
                key={st.id}
                onPress={() => {
                  setStoryWaved(false);
                  setActiveStory({
                    id: st.id,
                    dogName: stDogName,
                    ownerName: st.author.profile.name,
                    location: `${st.park_name || 'Buenos Aires'} · ${formatRelativeTimeEs(st.created_at)}`,
                    caption:
                      st.media_type === 'recap_video'
                        ? `Video Recap 3D de ${stDogName} 🎬`
                        : `${stDogName} en ${st.park_name || 'el parque'} 🐾`,
                    mediaType: st.media_type,
                    mediaUrl: st.media_url,
                    avatarSource,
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
                  <Image
                    source={st.media_type === 'photo' ? { uri: st.media_url } : avatarSource}
                    style={styles.storyImg}
                  />
                  <View
                    style={[
                      styles.storyBadge,
                      {
                        borderColor: colors.background,
                        backgroundColor:
                          st.media_type === 'recap_video' ? colors.success : colors.primary,
                      },
                    ]}
                  >
                    {st.media_type === 'recap_video' && (
                      <MaterialCommunityIcons name="play" size={9} color="#FFFFFF" />
                    )}
                  </View>
                </View>
                <Text numberOfLines={1} style={[styles.storyName, { color: colors.text }]}>
                  {stDogName}
                </Text>
                <Text numberOfLines={1} style={[styles.storySub, { color: colors.accentLight }]}>
                  {st.media_type === 'recap_video' ? 'Recap 3D' : formatRelativeTimeEs(st.created_at)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Barra rápida para crear una nueva publicación en el Feed */}
        <View
          style={[
            styles.composerBar,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Image
            source={getCommunityDogImage(myUserId || 'chester', myPhotoUrl)}
            style={styles.composerAvatar}
          />
          <Pressable
            onPress={() => setComposerOpen(true)}
            style={[
              styles.composerInputTrigger,
              { backgroundColor: colors.surfaceLow, borderColor: colors.border },
            ]}
          >
            <Text numberOfLines={1} style={[styles.composerPlaceholder, { color: colors.textMuted }]}>
              ¿Qué estás haciendo hoy con {dogName}?
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Publicar con foto"
            onPress={() => {
              setComposerOpen(true);
              handlePickPostPhoto(false).catch(() => undefined);
            }}
            style={[styles.composerPhotoBtn, { backgroundColor: colors.surfaceHigh }]}
          >
            <MaterialCommunityIcons name="image-plus" size={19} color={colors.accentLight} />
          </Pressable>
          <Pressable
            accessibilityLabel="Crear publicación"
            onPress={() => setComposerOpen(true)}
            style={[styles.composerPublishBtn, { backgroundColor: colors.primary }]}
          >
            <MaterialCommunityIcons name="plus" size={18} color="#FFFFFF" />
          </Pressable>
        </View>

        {/* Solicitudes de amistad pendientes */}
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
                source={getCommunityDogImage(
                  req.other.profile.id,
                  req.other.dog?.photo_url ?? req.other.profile.avatar_url,
                )}
                style={[styles.friendReqAvatar, { borderColor: colors.primary }]}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.friendReqBadge, { color: colors.primary }]}>
                  SOLICITUD DE AMISTAD
                </Text>
                <Text style={[styles.friendReqName, { color: colors.text }]}>
                  {req.other.profile.name}
                  {req.other.dog ? ` & ${req.other.dog.name}` : ''} (
                  {formatHandle(req.other.profile.handle)})
                </Text>
                {req.other.dog && (
                  <Text style={[styles.friendReqMeta, { color: colors.textMuted }]}>
                    {req.other.dog.breed || 'Perro'}
                    {req.other.dog.age != null ? ` · ${req.other.dog.age} años` : ''}
                  </Text>
                )}
              </View>
            </View>
            {!!req.other.dog?.bio && (
              <Text style={[styles.friendReqBio, { color: colors.textMuted }]} numberOfLines={2}>
                “{req.other.dog.bio}”
              </Text>
            )}
            <View style={styles.friendReqActions}>
              <Pressable
                onPress={async () => {
                  try {
                    await acceptFriendshipCloud(req.friendshipId);
                    await loadData();
                    Alert.alert(
                      '¡Nuevo amigo en Tu Manada! 🐾',
                      `Aceptaste a ${req.other.profile.name}. Ahora pueden ver su ubicación en vivo en el Mapa 3D, sus historias y sus publicaciones.`,
                    );
                  } catch (e) {
                    Alert.alert('Error', e instanceof Error ? e.message : String(e));
                  }
                }}
                style={[styles.acceptBtn, { backgroundColor: colors.primary }]}
              >
                <MaterialCommunityIcons name="check" size={16} color="#FFFFFF" />
                <Text style={styles.acceptBtnText}>Aceptar en mi manada</Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  await rejectFriendshipCloud(req.friendshipId).catch(() => undefined);
                  loadData().catch(() => undefined);
                }}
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

        {/* Tarjeta de paseo activo si hay uno en curso */}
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

        {/* Publicaciones del Feed Social en Supabase (`social_posts` + `post_likes`) */}
        {(feedFilter === 'all' || feedFilter === 'friends') && posts.length === 0 && (
          <View
            style={[
              styles.emptyFeedCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <MaterialCommunityIcons name="paw" size={28} color={colors.primary} />
            <Text style={[styles.emptyFeedTitle, { color: colors.text }]}>
              Tu Feed de Chestar está listo
            </Text>
            <Text style={[styles.emptyFeedSub, { color: colors.textMuted }]}>
              Agregá amigos con el botón de la lupa o publicá uno de tus Video Recaps 3D para
              compartirlo con tu manada.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <Pressable
                onPress={() => setComposerOpen(true)}
                style={[styles.emptyFeedBtn, { backgroundColor: colors.primary, marginTop: 0 }]}
              >
                <MaterialCommunityIcons name="pencil-plus-outline" size={16} color="#FFFFFF" />
                <Text style={styles.acceptBtnText}>Crear publicación</Text>
              </Pressable>
              <Pressable
                onPress={() => setFriendsModalOpen(true)}
                style={[
                  styles.emptyFeedBtn,
                  {
                    backgroundColor: colors.surfaceHigh,
                    borderWidth: 1,
                    borderColor: colors.border,
                    marginTop: 0,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="account-search-outline"
                  size={16}
                  color={colors.text}
                />
                <Text style={[styles.acceptBtnText, { color: colors.text }]}>Buscar amigos</Text>
              </Pressable>
            </View>
          </View>
        )}

        {(feedFilter === 'all' || feedFilter === 'friends') &&
          posts.map((post) => {
            const authorAvatar = getCommunityDogImage(
              post.author.profile.id,
              post.author.dog?.photo_url ?? post.author.profile.avatar_url,
            );
            const authorDogName = post.author.dog?.name ?? 'Perro';
            const extraComments = commentsByPost[post.id]?.length ?? 0;
            const isMine = post.author_id === myUserId;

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
                    <Image source={authorAvatar} style={styles.feedAvatar} />
                    <View style={{ flex: 1 }}>
                      <View style={styles.authorNameRow}>
                        <Text style={[styles.authorName, { color: colors.text }]}>
                          {post.author.profile.name} & {authorDogName}
                        </Text>
                        <MaterialCommunityIcons
                          name="check-decagram"
                          size={15}
                          color={colors.accentLight}
                        />
                      </View>
                      <Text style={[styles.postMeta, { color: colors.textMuted }]}>
                        {post.park_name || 'Buenos Aires'} • {formatRelativeTimeEs(post.created_at)}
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
                      {isMine ? 'Vos' : 'Amigo'}
                    </Text>
                  </Pressable>
                </View>

                {!!post.caption && (
                  <Text style={[styles.postBody, { color: colors.text }]}>{post.caption}</Text>
                )}

                {/* Media del post (Foto o Video Recap 3D desde Supabase Storage) */}
                {post.media_url && (
                  <View style={[styles.mapPreviewBox, { backgroundColor: colors.surfaceLow }]}>
                    {post.media_type === 'recap_video' ? (
                      <FeedVideoPreview uri={post.media_url} />
                    ) : (
                      <Image source={{ uri: post.media_url }} style={styles.mapPreviewImg} />
                    )}
                    <View style={styles.routeOverlayBadges}>
                      <View
                        style={[
                          styles.routeBadgePill,
                          { backgroundColor: 'rgba(20,20,26,0.88)' },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={post.media_type === 'recap_video' ? 'video-3d' : 'map-marker'}
                          size={14}
                          color={colors.primary}
                        />
                        <Text style={styles.routeBadgeText}>
                          {post.media_type === 'recap_video'
                            ? 'Video Recap 3D'
                            : post.park_name || 'Paseo Chestar'}
                        </Text>
                      </View>
                      {post.walk?.avg_pace && (
                        <View
                          style={[
                            styles.routeBadgePill,
                            { backgroundColor: 'rgba(20,20,26,0.88)' },
                          ]}
                        >
                          <Text style={[styles.routeBadgeText, { color: colors.accentLight }]}>
                            {post.walk.avg_pace}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                )}

                {/* Métricas del paseo asociado (`walks`) si existe */}
                {post.walk && (
                  <View style={[styles.bentoGrid, { backgroundColor: colors.surfaceLow }]}>
                    <View style={styles.bentoCol}>
                      <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>
                        Distancia
                      </Text>
                      <Text style={[styles.bentoVal, { color: colors.text }]}>
                        {post.walk.distance_km.toFixed(2)} km
                      </Text>
                    </View>
                    <View style={styles.bentoCol}>
                      <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>
                        Duración
                      </Text>
                      <Text style={[styles.bentoVal, { color: colors.text }]}>
                        {formatDuration(post.walk.duration_seconds)}
                      </Text>
                    </View>
                    <View style={styles.bentoCol}>
                      <Text style={[styles.bentoLabel, { color: colors.textMuted }]}>
                        Calorías
                      </Text>
                      <Text style={[styles.bentoVal, { color: colors.accentLight }]}>
                        {post.walk.calories_burned} kcal
                      </Text>
                    </View>
                  </View>
                )}

                {/* Acciones inferiores (Likes persistidos en `post_likes`) */}
                <View style={styles.actionsRow}>
                  <View style={styles.actionsLeft}>
                    <Pressable
                      onPress={() => handleTogglePostLike(post)}
                      style={[
                        styles.actionChip,
                        {
                          backgroundColor: post.liked_by_me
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
                        {extraComments}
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

        {/* Tarjetas de Video Recaps 3D locales (SQLite) con exportación MP4, Instagram y publicación a Supabase */}
        {(feedFilter === 'all' || feedFilter === 'recaps') &&
          walks.map((w, index) => {
            const isDemo = w.id === DEMO_WALK_ID;
            const likeKey = `walk-${w.id}`;
            const defaultLikes = isDemo ? 38 : 4 + index;
            const currentLike = walkLikes[likeKey] ?? { count: defaultLikes, liked: false };
            const isPublishing = publishingWalkId === w.id;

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
                          ? `Recorrido 3D listo · ${DEMO_WALK_TITLE}`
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
                    source={getCommunityDogImage(myUserId || 'chester', myPhotoUrl)}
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
                      disabled={isPublishing}
                      onPress={() => handlePublishLocalWalkToFeed(w)}
                      style={[styles.actionChip, { backgroundColor: colors.surfaceHigh }]}
                    >
                      <MaterialCommunityIcons
                        name="cloud-upload-outline"
                        size={16}
                        color={colors.accentLight}
                      />
                      <Text style={[styles.actionChipText, { color: colors.text }]}>
                        {isPublishing ? 'Publicando…' : 'Publicar'}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        router.push({ pathname: '/walk/[id]', params: { id: w.id } })
                      }
                      style={[styles.actionChip, { backgroundColor: colors.surfaceHigh }]}
                    >
                      <MaterialCommunityIcons
                        name="video-outline"
                        size={16}
                        color={colors.textMuted}
                      />
                      <Text style={[styles.actionChipText, { color: colors.textMuted }]}>
                        {w.video_uri ? 'Ver' : 'Render 3D'}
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

      {/* Modal: Crear Nueva Publicación en el Feed (`social_posts` + `walk-media`) */}
      <Modal
        visible={composerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !submittingPost && setComposerOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View
            style={[
              styles.commentsSheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                maxHeight: '90%',
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <MaterialCommunityIcons name="paw" size={20} color={colors.primary} />
                <Text style={[styles.sheetTitle, { color: colors.text }]}>
                  Nueva publicación
                </Text>
              </View>
              <Pressable
                disabled={submittingPost}
                onPress={() => setComposerOpen(false)}
              >
                <MaterialCommunityIcons name="close" size={22} color={colors.textMuted} />
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: 12 }}
            >
              <TextInput
                value={draftPostCaption}
                onChangeText={setDraftPostCaption}
                multiline
                placeholder={`Contale a la manada cómo estuvo el día con ${dogName}...`}
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.composerTextArea,
                  {
                    backgroundColor: colors.surfaceLow,
                    color: colors.text,
                    borderColor: colors.border,
                  },
                ]}
              />

              {/* Lugar / Parque opcional */}
              <View>
                <Text style={[styles.subHeaderLabel, { color: colors.textMuted }]}>
                  PLAZA O BARRIO (OPCIONAL)
                </Text>
                <View
                  style={[
                    styles.searchUsersBar,
                    { backgroundColor: colors.surfaceLow, borderColor: colors.border },
                  ]}
                >
                  <MaterialCommunityIcons name="map-marker-outline" size={18} color={colors.primary} />
                  <TextInput
                    value={draftPostPark}
                    onChangeText={setDraftPostPark}
                    placeholder="Ej. Plaza Almagro, Parque Centenario..."
                    placeholderTextColor={colors.textMuted}
                    style={[styles.searchUsersInput, { color: colors.text }]}
                  />
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, marginTop: 8 }}
                >
                  {['Plaza Almagro', 'Parque Centenario', 'Plaza Boedo', 'Mi barrio'].map((place) => {
                    const active = draftPostPark === place;
                    return (
                      <Pressable
                        key={place}
                        onPress={() => setDraftPostPark(place)}
                        style={[
                          styles.placeSuggestionChip,
                          {
                            backgroundColor: active ? colors.primaryContainer : colors.surfaceHigh,
                            borderColor: active ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.placeSuggestionText,
                            { color: active ? colors.accentLight : colors.textMuted },
                          ]}
                        >
                          {place}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Foto opcional (Galería o Cámara) */}
              <View>
                <Text style={[styles.subHeaderLabel, { color: colors.textMuted }]}>
                  FOTO (OPCIONAL)
                </Text>
                {draftPostPhotoUri ? (
                  <View style={styles.composerPreviewWrap}>
                    <Image source={{ uri: draftPostPhotoUri }} style={styles.composerPreviewImg} />
                    <Pressable
                      accessibilityLabel="Quitar foto"
                      onPress={() => setDraftPostPhotoUri(null)}
                      style={styles.composerRemovePhotoBtn}
                    >
                      <MaterialCommunityIcons name="close" size={18} color="#FFFFFF" />
                    </Pressable>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <Pressable
                      onPress={() => handlePickPostPhoto(false)}
                      style={[
                        styles.composerPickBtn,
                        { backgroundColor: colors.surfaceLow, borderColor: colors.border },
                      ]}
                    >
                      <MaterialCommunityIcons name="image-outline" size={19} color={colors.primary} />
                      <Text style={[styles.composerPickText, { color: colors.text }]}>
                        Elegir de galería
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => handlePickPostPhoto(true)}
                      style={[
                        styles.composerPickBtn,
                        { backgroundColor: colors.surfaceLow, borderColor: colors.border },
                      ]}
                    >
                      <MaterialCommunityIcons name="camera-outline" size={19} color={colors.accentLight} />
                      <Text style={[styles.composerPickText, { color: colors.text }]}>
                        Sacar foto
                      </Text>
                    </Pressable>
                  </View>
                )}
              </View>

              <Pressable
                disabled={submittingPost}
                onPress={handleSubmitNewPost}
                style={[
                  styles.composerSubmitBtn,
                  {
                    backgroundColor: colors.primary,
                    opacity: submittingPost ? 0.7 : 1,
                  },
                ]}
              >
                {submittingPost ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="send" size={18} color="#FFFFFF" />
                    <Text style={styles.composerSubmitText}>Publicar en el Feed</Text>
                  </>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal: Tu Manada / Buscador de Amigos en Supabase */}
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
                maxHeight: '86%',
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <View>
                <Text style={[styles.sheetTitle, { color: colors.text }]}>
                  Tu Manada · Amigos en Chestar
                </Text>
                <Text style={{ fontSize: 12, color: colors.textMuted }}>
                  {bundle?.profile.name || 'Tutor'} ({formatHandle(bundle?.profile.handle ?? '')})
                </Text>
              </View>
              <Pressable onPress={() => setFriendsModalOpen(false)}>
                <MaterialCommunityIcons name="close" size={22} color={colors.textMuted} />
              </Pressable>
            </View>

            {/* Buscador de usuarios en Supabase */}
            <View
              style={[
                styles.searchUsersBar,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons name="magnify" size={18} color={colors.textMuted} />
              <TextInput
                value={friendSearchQuery}
                onChangeText={handleSearchFriends}
                placeholder="Buscar por nombre, @usuario o perro..."
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                style={[styles.searchUsersInput, { color: colors.text }]}
              />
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
                        source={getCommunityDogImage(
                          req.other.profile.id,
                          req.other.dog?.photo_url ?? req.other.profile.avatar_url,
                        )}
                        style={styles.friendRowAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.friendRowTitle, { color: colors.text }]}>
                          {req.other.profile.name}
                          {req.other.dog ? ` & ${req.other.dog.name}` : ''}
                        </Text>
                        <Text style={[styles.friendRowSub, { color: colors.textMuted }]}>
                          {formatHandle(req.other.profile.handle)}
                        </Text>
                      </View>
                      <Pressable
                        onPress={async () => {
                          await acceptFriendshipCloud(req.friendshipId).catch(() => undefined);
                          loadData().catch(() => undefined);
                        }}
                        style={[styles.smallActionBtn, { backgroundColor: colors.primary }]}
                      >
                        <Text style={styles.smallActionBtnText}>Aceptar</Text>
                      </Pressable>
                      <Pressable
                        onPress={async () => {
                          await rejectFriendshipCloud(req.friendshipId).catch(() => undefined);
                          loadData().catch(() => undefined);
                        }}
                        style={[styles.smallActionBtn, { backgroundColor: colors.surfaceHigh }]}
                      >
                        <MaterialCommunityIcons name="close" size={15} color={colors.textMuted} />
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
                  <Text style={{ color: colors.textMuted, fontSize: 13, paddingVertical: 6 }}>
                    Todavía no tenés amigos confirmados. Buscá tutores abajo para sumar a tu manada.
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
                        source={getCommunityDogImage(
                          rel.other.profile.id,
                          rel.other.dog?.photo_url ?? rel.other.profile.avatar_url,
                        )}
                        style={styles.friendRowAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.friendRowTitle, { color: colors.text }]}>
                          {rel.other.profile.name}
                          {rel.other.dog ? ` & ${rel.other.dog.name}` : ''}
                        </Text>
                        <Text style={[styles.friendRowSub, { color: colors.accentLight }]}>
                          {rel.other.profile.visibility_in_map
                            ? `● Visible en Mapa 3D · ${formatHandle(rel.other.profile.handle)}`
                            : `Ubicación oculta · ${formatHandle(rel.other.profile.handle)}`}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          setFriendsModalOpen(false);
                          router.push('/(tabs)/map');
                        }}
                        style={[styles.smallActionBtn, { backgroundColor: colors.primarySoft }]}
                      >
                        <Text style={[styles.smallActionBtnText, { color: colors.accentLight }]}>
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
                        source={getCommunityDogImage(
                          rel.other.profile.id,
                          rel.other.dog?.photo_url ?? rel.other.profile.avatar_url,
                        )}
                        style={styles.friendRowAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.friendRowTitle, { color: colors.text }]}>
                          {rel.other.profile.name}
                          {rel.other.dog ? ` & ${rel.other.dog.name}` : ''}
                        </Text>
                        <Text style={[styles.friendRowSub, { color: colors.textMuted }]}>
                          Pendiente de confirmación
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {/* Otros usuarios para agregar */}
              <View style={{ marginBottom: 10 }}>
                <Text style={[styles.subHeaderLabel, { color: colors.textMuted }]}>
                  DESCUBRIR EN CHESTAR ({discoverable.length})
                </Text>
                {discoverable.length === 0 ? (
                  <Text style={{ color: colors.textMuted, fontSize: 13, paddingVertical: 6 }}>
                    No se encontraron otros tutores con ese criterio.
                  </Text>
                ) : (
                  discoverable.map((u) => (
                    <View
                      key={u.profile.id}
                      style={[
                        styles.friendRowItem,
                        { backgroundColor: colors.surfaceLow, borderColor: colors.border },
                      ]}
                    >
                      <Image
                        source={getCommunityDogImage(
                          u.profile.id,
                          u.dog?.photo_url ?? u.profile.avatar_url,
                        )}
                        style={styles.friendRowAvatar}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.friendRowTitle, { color: colors.text }]}>
                          {u.profile.name}
                          {u.dog ? ` & ${u.dog.name}` : ''}
                        </Text>
                        <Text style={[styles.friendRowSub, { color: colors.textMuted }]}>
                          {formatHandle(u.profile.handle)}
                          {u.dog?.breed ? ` · ${u.dog.breed}` : ''}
                        </Text>
                      </View>
                      <Pressable
                        onPress={async () => {
                          try {
                            await sendFriendRequestCloud(u.profile.id);
                            await loadData();
                          } catch (e) {
                            Alert.alert('Aviso', e instanceof Error ? e.message : String(e));
                          }
                        }}
                        style={[styles.smallActionBtn, { backgroundColor: colors.primary }]}
                      >
                        <Text style={styles.smallActionBtnText}>+ Agregar</Text>
                      </Pressable>
                    </View>
                  ))
                )}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Visor de Historias a Pantalla Completa (Foto o Video Recap 3D) */}
      <Modal
        visible={!!activeStory}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveStory(null)}
      >
        {activeStory && (
          <View style={styles.storyModalBg}>
            {activeStory.mediaType === 'recap_video' ? (
              <StoryVideoPlayer uri={activeStory.mediaUrl} />
            ) : (
              <Image
                source={{ uri: activeStory.mediaUrl }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
              />
            )}
            <View style={styles.storyModalGradient} />

            <View style={styles.storyTopBar}>
              <View style={styles.storyProgressTrack}>
                <View style={[styles.storyProgressFill, { backgroundColor: colors.primary }]} />
              </View>
              <View style={styles.storyHeaderRow}>
                <View style={styles.storyAuthorInfo}>
                  <Image source={activeStory.avatarSource} style={styles.storySmallAvatar} />
                  <View>
                    <Text style={styles.storyModalTitle}>
                      {activeStory.dogName} & {activeStory.ownerName}
                    </Text>
                    <Text style={styles.storyModalSub}>{activeStory.location}</Text>
                  </View>
                </View>
                <Pressable onPress={() => setActiveStory(null)} style={styles.storyCloseBtn}>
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
                    { backgroundColor: storyWaved ? colors.success : colors.primary },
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

      {/* Modal de Comentarios */}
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
              {(commentsModalPost ? commentsByPost[commentsModalPost] ?? [] : []).map((c) => (
                <View
                  key={c.id}
                  style={[styles.commentItem, { backgroundColor: colors.surfaceLow }]}
                >
                  <Text style={[styles.commentAuthor, { color: colors.accentLight }]}>
                    {c.author}
                  </Text>
                  <Text style={[styles.commentText, { color: colors.text }]}>{c.text}</Text>
                </View>
              ))}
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
  friendReqBanner: {
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 14,
    marginBottom: 16,
    gap: 10,
  },
  friendReqTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  friendReqAvatar: { width: 46, height: 46, borderRadius: 23, borderWidth: 2 },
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
  storyLoadingBox: {
    width: '100%',
    height: '100%',
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyBadge: {
    position: 'absolute',
    bottom: 0,
    right: 2,
    width: 17,
    height: 17,
    borderRadius: 8.5,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyName: { fontSize: 12, fontWeight: '700' },
  storySub: { fontSize: 10.5, marginTop: 1 },
  emptyFeedCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    marginBottom: 16,
    gap: 8,
  },
  emptyFeedTitle: { fontSize: 16, fontWeight: '800' },
  emptyFeedSub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  emptyFeedBtn: {
    marginTop: 6,
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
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
    height: 186,
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  mapPreviewImg: { width: '100%', height: '100%' },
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
  neighborBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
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
  searchUsersBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 42,
  },
  searchUsersInput: { flex: 1, fontSize: 14, fontWeight: '600' },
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
  composerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 16,
  },
  composerAvatar: { width: 38, height: 38, borderRadius: 19 },
  composerInputTrigger: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 13,
    justifyContent: 'center',
  },
  composerPlaceholder: { fontSize: 13, fontWeight: '600' },
  composerPhotoBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerPublishBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerTextArea: {
    minHeight: 104,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    fontSize: 14.5,
    textAlignVertical: 'top',
  },
  placeSuggestionChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
  },
  placeSuggestionText: { fontSize: 12, fontWeight: '700' },
  composerPickBtn: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  composerPickText: { fontSize: 13, fontWeight: '700' },
  composerPreviewWrap: {
    height: 190,
    borderRadius: 16,
    overflow: 'hidden',
    position: 'relative',
  },
  composerPreviewImg: { width: '100%', height: '100%' },
  composerRemovePhotoBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerSubmitBtn: {
    height: 50,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  composerSubmitText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
