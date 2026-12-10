import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { PawPalsHeader } from '@/components/PawPalsHeader';
import { getCommunityDogImage } from '@/constants/communityImages';
import { useAuth } from '@/context/AuthContext';
import {
  listCompletedWalks,
  subscribeCommunityChanges,
  type AvatarStyleId,
  type WalkWithStats,
} from '@/db/database';
import {
  acceptFriendshipCloud,
  formatHandle,
  formatRelativeTimeEs,
  listDogReviewsCloud,
  listFriendshipsCloud,
  listMyCloudWalks,
  rejectFriendshipCloud,
  searchUsersCloud,
  sendFriendRequestCloud,
  setDogReviewVisibilityCloud,
  subscribeFriendshipsRealtime,
  updateMyDog,
  updateMyProfile,
  uploadDogAvatar,
  type DogReviewRecord,
  type FriendRelation,
  type ProfileWithDog,
} from '@/services/socialRepository';
import { useAppTheme } from '@/theme/ThemeContext';
import { formatDate, formatDistance } from '@/utils/format';

const ALL_TEMPERAMENTS = [
  'Amigable',
  'Juguetón',
  'Sociable',
  'Tranquilo',
  'Sociable con cachorros',
  'Alta energía',
  'Bueno con niños',
  'Tímida',
  'Selectiva',
];

const AVATAR_STYLE_OPTIONS: Array<{
  id: AvatarStyleId;
  title: string;
  subtitle: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
}> = [
  { id: 'clasico', title: 'Clásico', subtitle: 'Sin accesorios', icon: 'paw' },
  { id: 'bandana', title: 'Bandana', subtitle: 'Pañuelo rojo', icon: 'tshirt-crew' },
  { id: 'deportivo', title: 'Deportivo', subtitle: 'Arnés reflectante', icon: 'soccer' },
  { id: 'aventura', title: 'Aventura', subtitle: 'Lentes & capa', icon: 'hiking' },
];

export default function PerfilScreen() {
  const { colors } = useAppTheme();
  const { bundle, bundleError, refreshBundle } = useAuth();

  const [friendRelations, setFriendRelations] = useState<FriendRelation[]>([]);
  const [discoverable, setDiscoverable] = useState<ProfileWithDog[]>([]);
  const [friendQuery, setFriendQuery] = useState('');
  const [reviews, setReviews] = useState<DogReviewRecord[]>([]);
  const [walks, setWalks] = useState<WalkWithStats[]>([]);
  const [cloudWalksCount, setCloudWalksCount] = useState(0);
  const [reviewTab, setReviewTab] = useState<'public' | 'hidden'>('public');
  const [refreshing, setRefreshing] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingBio, setSavingBio] = useState(false);
  const [savingFicha, setSavingFicha] = useState(false);

  // Modales de edición
  const [editBioVisible, setEditBioVisible] = useState(false);
  const [draftBio, setDraftBio] = useState('');
  const [draftTemps, setDraftTemps] = useState<string[]>([]);

  const [editFichaVisible, setEditFichaVisible] = useState(false);
  const [draftDogName, setDraftDogName] = useState('');
  const [draftDogBreed, setDraftDogBreed] = useState('');
  const [draftDogAge, setDraftDogAge] = useState('');
  const [draftWeightKg, setDraftWeightKg] = useState('');
  const [draftHasChip, setDraftHasChip] = useState(false);
  const [draftMicrochip, setDraftMicrochip] = useState('');
  const [draftVaccines, setDraftVaccines] = useState(true);
  const [draftEmergencyPhone, setDraftEmergencyPhone] = useState('');

  const loadProfileData = useCallback(
    async (queryText: string = friendQuery) => {
      const freshBundle = await refreshBundle();
      const dogId = freshBundle?.dog?.id;
      const [revs, relations, disc, completedWalks, cloudWalks] = await Promise.all([
        dogId ? listDogReviewsCloud(dogId).catch(() => [] as DogReviewRecord[]) : Promise.resolve([]),
        listFriendshipsCloud().catch(() => [] as FriendRelation[]),
        searchUsersCloud(queryText).catch(() => [] as ProfileWithDog[]),
        listCompletedWalks(),
        listMyCloudWalks().catch(() => []),
      ]);
      setReviews(revs);
      setFriendRelations(relations);
      setDiscoverable(disc);
      setWalks(completedWalks);
      setCloudWalksCount(cloudWalks.length);
    },
    [friendQuery, refreshBundle],
  );

  useFocusEffect(
    useCallback(() => {
      loadProfileData().catch(() => undefined);
    }, [loadProfileData]),
  );

  useEffect(() => {
    return subscribeCommunityChanges(() => {
      loadProfileData().catch(() => undefined);
    });
  }, [loadProfileData]);

  useEffect(() => {
    const userId = bundle?.profile.id;
    if (!userId) return;
    return subscribeFriendshipsRealtime(userId, () => {
      loadProfileData().catch(() => undefined);
    });
  }, [bundle?.profile.id, loadProfileData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await loadProfileData();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSearchUsers = async (text: string) => {
    setFriendQuery(text);
    const res = await searchUsersCloud(text).catch(() => [] as ProfileWithDog[]);
    setDiscoverable(res);
  };

  const resolveDogIdOrAlert = async (): Promise<string | null> => {
    const existingId = bundle?.dog?.id;
    if (existingId) return existingId;
    const fresh = await refreshBundle();
    if (fresh?.dog?.id) return fresh.dog.id;
    Alert.alert(
      'Perfil sin sincronizar',
      bundleError ??
        'No pudimos cargar la ficha de tu perro desde Supabase. Verificá los permisos GRANT en SQL Editor y deslizá hacia abajo para refrescar.',
    );
    return null;
  };

  const handlePickDogPhoto = async () => {
    if (uploadingPhoto) return;
    try {
      const dogId = await resolveDogIdOrAlert();
      if (!dogId) return;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        setUploadingPhoto(true);
        await uploadDogAvatar(dogId, result.assets[0].uri);
        await refreshBundle();
      }
    } catch (e) {
      Alert.alert(
        'No se pudo subir la foto a avatars',
        e instanceof Error ? e.message : String(e),
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const openEditBioModal = () => {
    setDraftBio(bundle?.dog?.bio ?? '');
    setDraftTemps(bundle?.dog?.temperament ?? []);
    setEditBioVisible(true);
  };

  const handleSaveBio = async () => {
    if (savingBio) return;
    setSavingBio(true);
    try {
      const dogId = await resolveDogIdOrAlert();
      if (!dogId) return;
      await updateMyDog(dogId, {
        bio: draftBio.trim(),
        temperament: draftTemps.length > 0 ? draftTemps : ['Amigable'],
      });
      await refreshBundle();
      setEditBioVisible(false);
    } catch (e) {
      Alert.alert('Error al guardar', e instanceof Error ? e.message : String(e));
    } finally {
      setSavingBio(false);
    }
  };

  const openEditFichaModal = () => {
    setDraftDogName(bundle?.dog?.name ?? '');
    setDraftDogBreed(bundle?.dog?.breed ?? '');
    setDraftDogAge(bundle?.dog?.age != null ? String(bundle.dog.age) : '');
    setDraftWeightKg(bundle?.dog?.weight_kg != null ? String(bundle.dog.weight_kg) : '');
    setDraftHasChip(Boolean(bundle?.dog?.has_chip));
    setDraftMicrochip(bundle?.dog?.microchip_id ?? '');
    setDraftVaccines(Boolean(bundle?.dog?.vaccinated));
    setDraftEmergencyPhone(bundle?.profile.emergency_contact ?? '');
    setEditFichaVisible(true);
  };

  const handleSaveFicha = async () => {
    if (savingFicha) return;
    setSavingFicha(true);
    try {
      const dogId = await resolveDogIdOrAlert();
      if (!dogId) return;
      const parsedWeight = Number.parseFloat(draftWeightKg.replace(',', '.'));
      const parsedAge = Number.parseInt(draftDogAge.trim(), 10);
      const chipText = draftMicrochip.trim();
      await Promise.all([
        updateMyDog(dogId, {
          name: draftDogName.trim() || bundle?.dog?.name || 'Mi Perro',
          breed: draftDogBreed.trim() || null,
          age: Number.isFinite(parsedAge) && parsedAge >= 0 ? parsedAge : null,
          weight_kg: Number.isFinite(parsedWeight) && parsedWeight > 0 ? parsedWeight : null,
          vaccinated: draftVaccines,
          has_chip: draftHasChip || chipText.length > 0,
          microchip_id: chipText || null,
        }),
        updateMyProfile({
          emergency_contact: draftEmergencyPhone.trim() || null,
        }),
      ]);
      await refreshBundle();
      setEditFichaVisible(false);
    } catch (e) {
      Alert.alert('Error al guardar ficha', e instanceof Error ? e.message : String(e));
    } finally {
      setSavingFicha(false);
    }
  };

  const toggleDraftTemp = (t: string) => {
    setDraftTemps((prev) =>
      prev.includes(t) ? prev.filter((item) => item !== t) : [...prev, t],
    );
  };

  const handleSelectAvatarStyle = async (styleId: AvatarStyleId) => {
    try {
      const dogId = await resolveDogIdOrAlert();
      if (!dogId) return;
      await updateMyDog(dogId, { avatar_preset: styleId });
      await refreshBundle();
    } catch (e) {
      Alert.alert('Error al cambiar modelo 3D', e instanceof Error ? e.message : String(e));
    }
  };

  const handleToggleReviewVisibility = async (review: DogReviewRecord) => {
    const nextVal = !review.is_visible;
    setReviews((prev) =>
      prev.map((r) => (r.id === review.id ? { ...r, is_visible: nextVal } : r)),
    );
    try {
      await setDogReviewVisibilityCloud(review.id, nextVal);
    } catch (e) {
      Alert.alert('Error al moderar reseña', e instanceof Error ? e.message : String(e));
      loadProfileData().catch(() => undefined);
    }
  };

  const handleToggleLiveOnMap = async (val: boolean) => {
    try {
      await updateMyProfile({ visibility_in_map: val });
      await refreshBundle();
    } catch (e) {
      Alert.alert('Error de privacidad', e instanceof Error ? e.message : String(e));
    }
  };

  const profile = bundle?.profile;
  const dog = bundle?.dog;
  const dogName = dog?.name ?? 'Mi Perro';
  const dogBreedAge = `${dog?.breed || 'Mestizo'}${dog?.age != null ? ` · ${dog.age} años` : ''}`;
  const avgRating =
    reviews.length > 0
      ? reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length
      : 5.0;
  const avatarStyle: AvatarStyleId = dog?.avatar_preset ?? 'bandana';
  const dogPhotoUrl = dog?.photo_url ?? profile?.avatar_url ?? undefined;
  const dogImage = getCommunityDogImage(profile?.id ?? 'chester', dogPhotoUrl);

  const publicReviews = reviews.filter((r) => r.is_visible);
  const hiddenReviews = reviews.filter((r) => !r.is_visible);
  const displayedReviews = reviewTab === 'public' ? publicReviews : hiddenReviews;

  const incomingRequests = friendRelations.filter((r) => r.direction === 'incoming');
  const acceptedFriends = friendRelations.filter((r) => r.status === 'accepted');
  const outgoingRequests = friendRelations.filter((r) => r.direction === 'outgoing');

  const activeStyleMeta =
    AVATAR_STYLE_OPTIONS.find((o) => o.id === avatarStyle) ?? AVATAR_STYLE_OPTIONS[1];
  const totalWalksCount = Math.max(walks.length, cloudWalksCount);
  const weightLabel = dog?.weight_kg != null ? `${dog.weight_kg} kg` : 'Sin definir';
  const vaccinesUpToDate = Boolean(dog?.vaccinated);
  const hasChip = Boolean(dog?.has_chip);
  const microchipId = dog?.microchip_id || (hasChip ? 'Registrado' : 'Sin microchip');
  const emergencyPhone = profile?.emergency_contact || 'Sin definir';
  const liveOnMap = profile?.visibility_in_map ?? true;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <PawPalsHeader
        title="Chestar"
        avatarUri={dogPhotoUrl}
        onSearchPress={() => router.push('/(tabs)/map')}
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
        {/* Banner de error de sincronización si Supabase rechazó la lectura */}
        {bundleError && (
          <Pressable
            onPress={handleRefresh}
            style={[
              styles.card,
              {
                backgroundColor: colors.danger + '1A',
                borderColor: colors.danger + '66',
                flexDirection: 'row',
                alignItems: 'center',
              },
            ]}
          >
            <MaterialCommunityIcons name="alert-circle-outline" size={20} color={colors.danger} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.danger, fontWeight: '800', fontSize: 13 }}>
                Error sincronizando con Supabase
              </Text>
              <Text style={{ color: colors.danger, fontSize: 12, marginTop: 2 }}>
                {bundleError} · Tocá para reintentar
              </Text>
            </View>
          </Pressable>
        )}

        {/* 1. Cabecera del Perro Activo */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.dogHeroRow}>
            <View style={styles.photoWrap}>
              <Image source={dogImage} style={styles.dogPhoto} />
              <Pressable
                accessibilityLabel={`Cambiar foto de ${dogName}`}
                onPress={handlePickDogPhoto}
                style={[styles.cameraBadge, { backgroundColor: colors.primary }]}
              >
                {uploadingPhoto ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <MaterialCommunityIcons name="camera" size={16} color="#FFFFFF" />
                )}
              </Pressable>
            </View>

            <View style={{ flex: 1 }}>
              <View style={styles.dogNameRow}>
                <Text style={[styles.dogName, { color: colors.text }]}>{dogName}</Text>
                <MaterialCommunityIcons name="check-decagram" size={20} color={colors.primary} />
              </View>
              <Text style={[styles.dogBreed, { color: colors.textMuted }]}>{dogBreedAge}</Text>
              <Text
                style={{
                  fontSize: 11.5,
                  color: colors.accentLight,
                  fontWeight: '700',
                  marginTop: 2,
                }}
              >
                Tutor/a: {profile?.name || 'Tutor'} ({formatHandle(profile?.handle ?? '')})
              </Text>

              <View style={styles.metricsRow}>
                <View style={[styles.metricChip, { backgroundColor: colors.surfaceHigh }]}>
                  <Text style={{ fontSize: 12 }}>🐾</Text>
                  <Text style={[styles.metricChipText, { color: colors.text }]}>
                    {totalWalksCount} paseos
                  </Text>
                </View>

                <View style={[styles.metricChip, { backgroundColor: colors.surfaceHigh }]}>
                  <Text style={{ color: '#FBBF24', fontSize: 13 }}>★</Text>
                  <Text style={[styles.metricChipText, { color: colors.text }]}>
                    {avgRating.toFixed(1)}
                  </Text>
                  <Text style={[styles.metricCountSub, { color: colors.textMuted }]}>
                    ({reviews.length} reseñas)
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <Pressable
            onPress={() => router.push('/walk/live')}
            style={[styles.statusStrip, { backgroundColor: colors.surfaceLow }]}
          >
            <View style={styles.statusLeft}>
              <View
                style={[
                  styles.greenDot,
                  { backgroundColor: liveOnMap ? colors.success : colors.textMuted },
                ]}
              />
              <Text style={[styles.statusStripText, { color: colors.text }]}>
                {liveOnMap ? 'Visible en vivo para amigos confirmados' : 'Ubicación en modo privado'}
              </Text>
            </View>
            <Text style={[styles.statusLocationText, { color: colors.accentLight }]}>
              Mapa 3D
            </Text>
          </Pressable>
        </View>

        {/* 1B. Ficha Canina & Salud (Sincronizada con `dogs` y `profiles.emergency_contact`) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={styles.cardTitleGroup}>
              <MaterialCommunityIcons
                name="card-account-details-outline"
                size={20}
                color={colors.primary}
              />
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Ficha Canina & Salud
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Editar ficha canina"
              onPress={openEditFichaModal}
              style={[styles.editCircleBtn, { backgroundColor: colors.surfaceHigh }]}
            >
              <MaterialCommunityIcons name="pencil-outline" size={16} color={colors.textMuted} />
            </Pressable>
          </View>

          <View style={styles.healthSpecsGrid}>
            <View
              style={[
                styles.healthSpecBox,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.healthSpecLabel, { color: colors.textMuted }]}>
                EDAD & PESO
              </Text>
              <Text style={[styles.healthSpecValue, { color: colors.text }]}>
                {dog?.age != null ? `${dog.age} años` : '--'} · {weightLabel}
              </Text>
            </View>

            <View
              style={[
                styles.healthSpecBox,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.healthSpecLabel, { color: colors.textMuted }]}>
                VACUNAS AL DÍA
              </Text>
              <View style={styles.vaccineBadgeRow}>
                <MaterialCommunityIcons
                  name={vaccinesUpToDate ? 'shield-check' : 'shield-alert-outline'}
                  size={15}
                  color={vaccinesUpToDate ? colors.success : colors.warning}
                />
                <Text
                  style={[
                    styles.healthSpecValue,
                    { color: vaccinesUpToDate ? colors.success : colors.warning },
                  ]}
                >
                  {vaccinesUpToDate ? 'Sí · Al día' : 'Pendiente'}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.healthSpecBoxFull,
                { backgroundColor: colors.surfaceLow, borderColor: colors.border },
              ]}
            >
              <View style={styles.chipRowLeft}>
                <MaterialCommunityIcons name="chip" size={18} color={colors.accentLight} />
                <View>
                  <Text style={[styles.healthSpecLabel, { color: colors.textMuted }]}>
                    MICROCHIP IDENTIFICADOR
                  </Text>
                  <Text style={[styles.healthSpecValue, { color: colors.text }]}>
                    {microchipId}
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.verifiedChipPill,
                  {
                    backgroundColor: hasChip ? colors.primaryContainer : colors.surfaceHigh,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.verifiedChipText,
                    { color: hasChip ? colors.accentLight : colors.textMuted },
                  ]}
                >
                  {hasChip ? 'Con chip' : 'Sin chip'}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* 2. Bio & Temperamento */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={styles.cardTitleGroup}>
              <MaterialCommunityIcons name="head-heart-outline" size={20} color={colors.primary} />
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Bio & Temperamento
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Editar bio y temperamento"
              onPress={openEditBioModal}
              style={[styles.editCircleBtn, { backgroundColor: colors.surfaceHigh }]}
            >
              <MaterialCommunityIcons name="pencil-outline" size={16} color={colors.textMuted} />
            </Pressable>
          </View>

          <Text style={[styles.bioText, { color: colors.textMuted }]}>
            {dog?.bio ? `“${dog.bio}”` : 'Tocá el lápiz para agregar una bio de tu perro.'}
          </Text>

          <View style={styles.tempChipsWrap}>
            {(dog?.temperament ?? []).map((temp, idx) => {
              const dotColors = [colors.primary, colors.accentLight, '#E1C0A7', colors.success];
              return (
                <View
                  key={temp}
                  style={[styles.tempPill, { backgroundColor: colors.surfaceHigh }]}
                >
                  <View
                    style={[
                      styles.tempDot,
                      { backgroundColor: dotColors[idx % dotColors.length] },
                    ]}
                  />
                  <Text style={[styles.tempPillText, { color: colors.text }]}>{temp}</Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* 3. Tu Manada — Buscador y Gestión de Amigos (`friendships`) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={styles.cardTitleGroup}>
              <MaterialCommunityIcons
                name="account-group-outline"
                size={20}
                color={colors.primary}
              />
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Tu Manada · Amigos ({acceptedFriends.length})
              </Text>
            </View>
            {incomingRequests.length > 0 && (
              <View style={[styles.liveMapBadge, { backgroundColor: colors.primaryContainer }]}>
                <Text style={[styles.liveMapBadgeText, { color: colors.accentLight }]}>
                  {incomingRequests.length} pendiente
                </Text>
              </View>
            )}
          </View>

          {/* Buscador de usuarios en Supabase (`profiles` + `dogs`) */}
          <View
            style={[
              styles.searchUsersBar,
              { backgroundColor: colors.surfaceLow, borderColor: colors.border },
            ]}
          >
            <MaterialCommunityIcons name="magnify" size={18} color={colors.textMuted} />
            <TextInput
              value={friendQuery}
              onChangeText={handleSearchUsers}
              placeholder="Buscar tutores por nombre, @usuario o perro..."
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              style={[styles.searchUsersInput, { color: colors.text }]}
            />
          </View>

          {/* Solicitudes recibidas */}
          {incomingRequests.map((req) => (
            <View
              key={req.friendshipId}
              style={[
                styles.friendCardRow,
                {
                  backgroundColor: colors.surfaceLow,
                  borderColor: colors.primary,
                  borderWidth: 1.5,
                },
              ]}
            >
              <Image
                source={getCommunityDogImage(
                  req.other.profile.id,
                  req.other.dog?.photo_url ?? req.other.profile.avatar_url,
                )}
                style={styles.friendAvatar}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.friendTitle, { color: colors.text }]}>
                  {req.other.profile.name}
                  {req.other.dog ? ` & ${req.other.dog.name}` : ''}
                </Text>
                <Text style={[styles.friendMeta, { color: colors.accentLight }]}>
                  Solicitud recibida · {formatHandle(req.other.profile.handle)}
                </Text>
              </View>
              <Pressable
                onPress={async () => {
                  await acceptFriendshipCloud(req.friendshipId).catch(() => undefined);
                  loadProfileData().catch(() => undefined);
                }}
                style={[styles.friendBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.friendBtnText}>Aceptar</Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  await rejectFriendshipCloud(req.friendshipId).catch(() => undefined);
                  loadProfileData().catch(() => undefined);
                }}
                style={[styles.friendBtn, { backgroundColor: colors.surfaceHigh }]}
              >
                <MaterialCommunityIcons name="close" size={15} color={colors.textMuted} />
              </Pressable>
            </View>
          ))}

          {/* Amigos confirmados */}
          {acceptedFriends.map((rel) => (
            <View
              key={rel.friendshipId}
              style={[
                styles.friendCardRow,
                {
                  backgroundColor: colors.surfaceLow,
                  borderColor: colors.border,
                  borderWidth: 1,
                },
              ]}
            >
              <Image
                source={getCommunityDogImage(
                  rel.other.profile.id,
                  rel.other.dog?.photo_url ?? rel.other.profile.avatar_url,
                )}
                style={styles.friendAvatar}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.friendTitle, { color: colors.text }]}>
                  {rel.other.profile.name}
                  {rel.other.dog ? ` & ${rel.other.dog.name}` : ''}
                </Text>
                <Text style={[styles.friendMeta, { color: colors.textMuted }]}>
                  {formatHandle(rel.other.profile.handle)}
                  {rel.other.dog?.breed ? ` · ${rel.other.dog.breed}` : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => router.push('/(tabs)/map')}
                style={[styles.friendBtn, { backgroundColor: colors.primarySoft }]}
              >
                <Text style={[styles.friendBtnText, { color: colors.accentLight }]}>Ver en 3D</Text>
              </Pressable>
            </View>
          ))}

          {/* Solicitudes enviadas */}
          {outgoingRequests.map((rel) => (
            <View
              key={rel.friendshipId}
              style={[
                styles.friendCardRow,
                {
                  backgroundColor: colors.surfaceLow,
                  borderColor: colors.border,
                  borderWidth: 1,
                },
              ]}
            >
              <Image
                source={getCommunityDogImage(
                  rel.other.profile.id,
                  rel.other.dog?.photo_url ?? rel.other.profile.avatar_url,
                )}
                style={styles.friendAvatar}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.friendTitle, { color: colors.text }]}>
                  {rel.other.profile.name}
                  {rel.other.dog ? ` & ${rel.other.dog.name}` : ''}
                </Text>
                <Text style={[styles.friendMeta, { color: colors.textMuted }]}>
                  Solicitud enviada · Pendiente
                </Text>
              </View>
            </View>
          ))}

          {/* Resultados del buscador / usuarios sugeridos */}
          {discoverable.slice(0, 6).map((u) => (
            <View
              key={u.profile.id}
              style={[
                styles.friendCardRow,
                {
                  backgroundColor: colors.surfaceLow,
                  borderColor: colors.border,
                  borderWidth: 1,
                },
              ]}
            >
              <Image
                source={getCommunityDogImage(
                  u.profile.id,
                  u.dog?.photo_url ?? u.profile.avatar_url,
                )}
                style={styles.friendAvatar}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.friendTitle, { color: colors.text }]}>
                  {u.profile.name}
                  {u.dog ? ` & ${u.dog.name}` : ''}
                </Text>
                <Text style={[styles.friendMeta, { color: colors.textMuted }]}>
                  {formatHandle(u.profile.handle)}
                  {u.dog?.breed ? ` · ${u.dog.breed}` : ''}
                </Text>
              </View>
              <Pressable
                onPress={async () => {
                  try {
                    await sendFriendRequestCloud(u.profile.id);
                    await loadProfileData();
                  } catch (e) {
                    Alert.alert('Aviso', e instanceof Error ? e.message : String(e));
                  }
                }}
                style={[styles.friendBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.friendBtnText}>+ Agregar</Text>
              </Pressable>
            </View>
          ))}
        </View>

        {/* 4. Avatar en Mapa 3D (`dogs.avatar_preset`) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={{ flex: 1 }}>
              <View style={styles.cardTitleGroup}>
                <MaterialCommunityIcons name="cube-scan" size={20} color={colors.primary} />
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  Avatar en Mapa 3D
                </Text>
              </View>
              <Text style={[styles.cardSub, { color: colors.textMuted }]}>
                Modelo .glb sincronizado en Supabase y Video Recaps 3D
              </Text>
            </View>
            <View style={[styles.liveMapBadge, { backgroundColor: colors.primaryContainer }]}>
              <Text style={[styles.liveMapBadgeText, { color: colors.accentLight }]}>
                {activeStyleMeta.title}
              </Text>
            </View>
          </View>

          <View style={[styles.avatarPreviewBox, { backgroundColor: colors.surfaceLow }]}>
            <View style={styles.avatarPreviewThumb}>
              <Image source={dogImage} style={styles.avatarPreviewImg} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.previewTitleRow}>
                <MaterialCommunityIcons
                  name={activeStyleMeta.icon}
                  size={16}
                  color={colors.primary}
                />
                <Text style={[styles.previewTitle, { color: colors.text }]}>
                  {dogName} · Estilo {activeStyleMeta.title}
                </Text>
              </View>
              <Text style={[styles.previewDesc, { color: colors.textMuted }]}>
                Tus amigos verán este avatar 3D en tiempo real cuando estés activo en el mapa.
              </Text>
            </View>
          </View>

          <View style={styles.avatarGrid}>
            {AVATAR_STYLE_OPTIONS.map((opt) => {
              const active = avatarStyle === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => handleSelectAvatarStyle(opt.id)}
                  style={[
                    styles.avatarOptionBtn,
                    {
                      backgroundColor: active ? colors.primaryContainer : colors.surfaceLow,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.avatarOptionIcon,
                      { backgroundColor: active ? colors.primary : colors.surfaceHigh },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={opt.icon}
                      size={16}
                      color={active ? '#FFFFFF' : colors.accentLight}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.avatarOptionTitle,
                        { color: colors.text, fontWeight: active ? '800' : '700' },
                      ]}
                    >
                      {opt.title}
                    </Text>
                    <Text style={[styles.avatarOptionSub, { color: colors.textMuted }]}>
                      {opt.subtitle}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* 5. Reseñas Moderables (`dog_reviews.is_visible`) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={styles.cardTitleGroup}>
              <MaterialCommunityIcons name="star-circle-outline" size={20} color="#FBBF24" />
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Reseñas de {dogName}
              </Text>
            </View>
            <Text style={[styles.controlLabel, { color: colors.textMuted }]}>
              Moderable por vos
            </Text>
          </View>

          <View style={[styles.reviewTabsBar, { backgroundColor: colors.surfaceLow }]}>
            <Pressable
              onPress={() => setReviewTab('public')}
              style={[
                styles.reviewTabBtn,
                reviewTab === 'public' && { backgroundColor: colors.surfaceHigh },
              ]}
            >
              <Text
                style={[
                  styles.reviewTabText,
                  {
                    color: reviewTab === 'public' ? colors.text : colors.textMuted,
                    fontWeight: reviewTab === 'public' ? '800' : '600',
                  },
                ]}
              >
                Públicas ({publicReviews.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setReviewTab('hidden')}
              style={[
                styles.reviewTabBtn,
                reviewTab === 'hidden' && { backgroundColor: colors.surfaceHigh },
              ]}
            >
              <Text
                style={[
                  styles.reviewTabText,
                  {
                    color: reviewTab === 'hidden' ? colors.text : colors.textMuted,
                    fontWeight: reviewTab === 'hidden' ? '800' : '600',
                  },
                ]}
              >
                Ocultas ({hiddenReviews.length})
              </Text>
            </Pressable>
          </View>

          {displayedReviews.length === 0 ? (
            <Text style={[styles.emptyReviews, { color: colors.textMuted }]}>
              No hay reseñas en esta pestaña. Cuando otros tutores califiquen a {dogName}, vas a
              poder mostrarlas u ocultarlas desde acá.
            </Text>
          ) : (
            displayedReviews.map((rev) => {
              const reviewerName = rev.reviewer
                ? `${rev.reviewer.profile.name}${rev.reviewer.dog ? ` & ${rev.reviewer.dog.name}` : ''}`
                : 'Tutor de Chestar';
              return (
                <View
                  key={rev.id}
                  style={[styles.reviewItem, { backgroundColor: colors.surfaceLow }]}
                >
                  <View style={styles.reviewTop}>
                    <View style={styles.reviewAuthorRow}>
                      <Image
                        source={getCommunityDogImage(
                          rev.reviewer_id,
                          rev.reviewer?.dog?.photo_url ?? rev.reviewer?.profile.avatar_url,
                        )}
                        style={styles.reviewAvatar}
                      />
                      <View>
                        <Text style={[styles.reviewAuthor, { color: colors.text }]}>
                          {reviewerName}
                        </Text>
                        <View style={styles.starsRow}>
                          <Text style={styles.starsText}>{'★'.repeat(rev.rating)}</Text>
                          <Text style={[styles.reviewDate, { color: colors.textMuted }]}>
                            · {formatRelativeTimeEs(rev.created_at)}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <Switch
                      value={rev.is_visible}
                      onValueChange={() => handleToggleReviewVisibility(rev)}
                      trackColor={{ false: colors.surfaceHighest, true: colors.primary }}
                      thumbColor="#FFFFFF"
                    />
                  </View>

                  {!!rev.comment && (
                    <Text style={[styles.reviewComment, { color: colors.textMuted }]}>
                      “{rev.comment}”
                    </Text>
                  )}

                  <View style={styles.reviewFooter}>
                    <View style={styles.visibilityStatus}>
                      <MaterialCommunityIcons
                        name={rev.is_visible ? 'eye-outline' : 'eye-off-outline'}
                        size={14}
                        color={rev.is_visible ? colors.success : colors.warning}
                      />
                      <Text
                        style={[
                          styles.visibilityText,
                          { color: rev.is_visible ? colors.success : colors.warning },
                        ]}
                      >
                        {rev.is_visible
                          ? 'Visible en perfil público'
                          : 'Oculta en perfil público'}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* 6. Historial Rápido de Paseos & Recaps 3D */}
        {walks.length > 0 && (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardTitleGroup}>
                <MaterialCommunityIcons name="video-3d" size={20} color={colors.primary} />
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  Mis Paseos & Video Recaps 3D ({walks.length})
                </Text>
              </View>
            </View>

            {walks.slice(0, 4).map((w) => (
              <Pressable
                key={w.id}
                onPress={() => router.push({ pathname: '/walk/[id]', params: { id: w.id } })}
                style={[styles.walkHistoryRow, { backgroundColor: colors.surfaceLow }]}
              >
                <View
                  style={[styles.walkHistoryIcon, { backgroundColor: colors.primaryContainer }]}
                >
                  <MaterialCommunityIcons name="map-marker-path" size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.walkHistoryDate, { color: colors.text }]}>
                    {formatDate(w.started_at)}
                  </Text>
                  <Text style={[styles.walkHistoryMeta, { color: colors.textMuted }]}>
                    {formatDistance(w.distance_meters)} · {w.photo_count} fotos
                  </Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
              </Pressable>
            ))}
          </View>
        )}

        {/* 7. Cuenta del Tutor y Switch de Visibilidad en Mapa (`profiles.visibility_in_map`) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Pressable
            onPress={() => router.push('/(tabs)/settings')}
            style={[styles.tutorBox, { backgroundColor: colors.surfaceLow }]}
          >
            <View style={styles.tutorLeft}>
              <Image source={dogImage} style={styles.tutorAvatar} />
              <View style={{ flex: 1 }}>
                <View style={styles.tutorNameRow}>
                  <Text style={[styles.tutorName, { color: colors.text }]}>
                    {profile?.name || 'Tutor'}
                  </Text>
                  <View style={[styles.tutorBadge, { backgroundColor: colors.primaryContainer }]}>
                    <Text style={[styles.tutorBadgeText, { color: colors.accentLight }]}>
                      {formatHandle(profile?.handle ?? '')}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.tutorEmail, { color: colors.textMuted }]}>
                  {bundle?.email || 'Cuenta Supabase verificada'}
                </Text>
                <Text style={[styles.tutorPhoneText, { color: colors.accentLight }]}>
                  Emergencias: {emergencyPhone}
                </Text>
              </View>
            </View>
            <View style={[styles.chevronCircle, { backgroundColor: colors.surfaceHigh }]}>
              <MaterialCommunityIcons name="cog-outline" size={18} color={colors.accentLight} />
            </View>
          </Pressable>

          <View style={[styles.privacyBox, { backgroundColor: colors.surfaceLow }]}>
            <View style={styles.privacySwitchRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.privacyTitle, { color: colors.text }]}>
                  Visible en el Mapa 3D
                </Text>
                <Text style={[styles.privacySub, { color: colors.textMuted }]}>
                  Comparte tu posición en tiempo real solo con tus amigos confirmados
                </Text>
              </View>
              <Switch
                value={liveOnMap}
                onValueChange={handleToggleLiveOnMap}
                trackColor={{ false: colors.surfaceHighest, true: colors.primary }}
                thumbColor="#FFFFFF"
              />
            </View>
          </View>

          <Text style={[styles.memberFooter, { color: colors.textMuted }]}>
            Chestar · Sincronizado con Supabase
          </Text>
        </View>
      </ScrollView>

      {/* Modal: Editar Bio & Temperamento */}
      <Modal
        visible={editBioVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEditBioVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Editar Bio & Temperamento de {dogName}
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Biografía</Text>
            <TextInput
              value={draftBio}
              onChangeText={setDraftBio}
              multiline
              placeholder="Contá cómo es tu perro en los paseos..."
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                {
                  height: 82,
                  textAlignVertical: 'top',
                  paddingTop: 10,
                  backgroundColor: colors.surfaceLow,
                  color: colors.text,
                  borderColor: colors.border,
                },
              ]}
            />

            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Temperamento</Text>
            <View style={styles.tempChipsWrap}>
              {ALL_TEMPERAMENTS.map((t) => {
                const active = draftTemps.includes(t);
                return (
                  <Pressable
                    key={t}
                    onPress={() => toggleDraftTemp(t)}
                    style={[
                      styles.tempPill,
                      { backgroundColor: active ? colors.primary : colors.surfaceHigh },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tempPillText,
                        { color: active ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      {t}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setEditBioVisible(false)}
                style={[styles.modalBtn, { backgroundColor: colors.surfaceHigh }]}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>Cancelar</Text>
              </Pressable>
              <Pressable
                disabled={savingBio}
                onPress={handleSaveBio}
                style={[styles.modalBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>
                  {savingBio ? 'Guardando…' : 'Guardar'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal: Editar Ficha Canina & Contacto de Emergencia */}
      <Modal
        visible={editFichaVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEditFichaVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <ScrollView
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end' }}
            keyboardShouldPersistTaps="handled"
          >
            <View
              style={[
                styles.modalSheet,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                Ficha Canina de {dogName}
              </Text>

              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Nombre del perro</Text>
              <TextInput
                value={draftDogName}
                onChangeText={setDraftDogName}
                style={[
                  styles.input,
                  { backgroundColor: colors.surfaceLow, color: colors.text, borderColor: colors.border },
                ]}
              />

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 2 }}>
                  <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Raza</Text>
                  <TextInput
                    value={draftDogBreed}
                    onChangeText={setDraftDogBreed}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surfaceLow,
                        color: colors.text,
                        borderColor: colors.border,
                      },
                    ]}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Edad</Text>
                  <TextInput
                    value={draftDogAge}
                    onChangeText={(txt) => setDraftDogAge(txt.replace(/[^0-9]/g, ''))}
                    keyboardType="number-pad"
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surfaceLow,
                        color: colors.text,
                        borderColor: colors.border,
                      },
                    ]}
                  />
                </View>
              </View>

              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Peso (kg)</Text>
              <TextInput
                value={draftWeightKg}
                onChangeText={setDraftWeightKg}
                keyboardType="decimal-pad"
                placeholder="Ej. 24.5"
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.input,
                  { backgroundColor: colors.surfaceLow, color: colors.text, borderColor: colors.border },
                ]}
              />

              <View style={styles.privacySwitchRow}>
                <Text style={[styles.fieldLabel, { color: colors.text }]}>
                  Tiene microchip identificador
                </Text>
                <Switch
                  value={draftHasChip}
                  onValueChange={setDraftHasChip}
                  trackColor={{ false: colors.surfaceHighest, true: colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {draftHasChip && (
                <>
                  <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
                    Código de Microchip (opcional)
                  </Text>
                  <TextInput
                    value={draftMicrochip}
                    onChangeText={setDraftMicrochip}
                    placeholder="AR-9810..."
                    placeholderTextColor={colors.textMuted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surfaceLow,
                        color: colors.text,
                        borderColor: colors.border,
                      },
                    ]}
                  />
                </>
              )}

              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
                Teléfono de emergencia del tutor
              </Text>
              <TextInput
                value={draftEmergencyPhone}
                onChangeText={setDraftEmergencyPhone}
                keyboardType="phone-pad"
                placeholder="+54 9 11 ..."
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.input,
                  { backgroundColor: colors.surfaceLow, color: colors.text, borderColor: colors.border },
                ]}
              />

              <View style={styles.privacySwitchRow}>
                <Text style={[styles.fieldLabel, { color: colors.text }]}>
                  Vacunas antirrábica y séxtuple al día
                </Text>
                <Switch
                  value={draftVaccines}
                  onValueChange={setDraftVaccines}
                  trackColor={{ false: colors.surfaceHighest, true: colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setEditFichaVisible(false)}
                  style={[styles.modalBtn, { backgroundColor: colors.surfaceHigh }]}
                >
                  <Text style={[styles.modalBtnText, { color: colors.text }]}>Cancelar</Text>
                </Pressable>
                <Pressable
                  disabled={savingFicha}
                  onPress={handleSaveFicha}
                  style={[styles.modalBtn, { backgroundColor: colors.primary }]}
                >
                  <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>
                    {savingFicha ? 'Guardando…' : 'Guardar'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 36, gap: 14 },
  card: {
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    gap: 12,
  },
  dogHeroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  photoWrap: { width: 92, height: 92, position: 'relative' },
  dogPhoto: { width: 92, height: 92, borderRadius: 46 },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  dogNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dogName: { fontSize: 22, fontWeight: '800' },
  dogBreed: { fontSize: 13, marginTop: 2 },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  metricChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
  },
  metricChipText: { fontSize: 12, fontWeight: '800' },
  metricCountSub: { fontSize: 10.5 },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },
  statusLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  greenDot: { width: 9, height: 9, borderRadius: 4.5 },
  statusStripText: { fontSize: 12, fontWeight: '700' },
  statusLocationText: { fontSize: 12, fontWeight: '700' },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cardTitle: { fontSize: 15.5, fontWeight: '800' },
  cardSub: { fontSize: 12, marginTop: 2 },
  editCircleBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchUsersBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 42,
  },
  searchUsersInput: { flex: 1, fontSize: 13.5, fontWeight: '600' },
  healthSpecsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  healthSpecBox: {
    flex: 1,
    minWidth: '46%',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
  },
  healthSpecBoxFull: {
    width: '100%',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  chipRowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  healthSpecLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  healthSpecValue: { fontSize: 13.5, fontWeight: '800' },
  vaccineBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verifiedChipPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  verifiedChipText: { fontSize: 11, fontWeight: '800' },
  bioText: { fontSize: 13.5, lineHeight: 20 },
  tempChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tempPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
  },
  tempDot: { width: 7, height: 7, borderRadius: 3.5 },
  tempPillText: { fontSize: 12, fontWeight: '700' },
  friendCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
  },
  friendAvatar: { width: 42, height: 42, borderRadius: 21 },
  friendTitle: { fontSize: 13.5, fontWeight: '800' },
  friendMeta: { fontSize: 11.5, marginTop: 1 },
  friendBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendBtnText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  liveMapBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  liveMapBadgeText: { fontSize: 11, fontWeight: '800' },
  avatarPreviewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
  },
  avatarPreviewThumb: { width: 60, height: 60, borderRadius: 14, overflow: 'hidden' },
  avatarPreviewImg: { width: '100%', height: '100%' },
  previewTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  previewTitle: { fontSize: 14.5, fontWeight: '800' },
  previewDesc: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  avatarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  avatarOptionBtn: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  avatarOptionIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarOptionTitle: { fontSize: 12.5 },
  avatarOptionSub: { fontSize: 11, marginTop: 1 },
  controlLabel: { fontSize: 11.5, fontWeight: '600' },
  reviewTabsBar: { flexDirection: 'row', padding: 4, borderRadius: 12 },
  reviewTabBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  reviewTabText: { fontSize: 12.5 },
  emptyReviews: { fontSize: 13, textAlign: 'center', paddingVertical: 14 },
  reviewItem: { borderRadius: 16, padding: 14, gap: 8 },
  reviewTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reviewAuthorRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewAvatar: { width: 38, height: 38, borderRadius: 19 },
  reviewAuthor: { fontSize: 14, fontWeight: '800' },
  starsRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  starsText: { color: '#FBBF24', fontSize: 12.5 },
  reviewDate: { fontSize: 11 },
  reviewComment: { fontSize: 13, lineHeight: 19 },
  reviewFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  visibilityStatus: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  visibilityText: { fontSize: 11.5, fontWeight: '700' },
  walkHistoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 14,
  },
  walkHistoryIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  walkHistoryDate: { fontSize: 13.5, fontWeight: '800', textTransform: 'capitalize' },
  walkHistoryMeta: { fontSize: 12, marginTop: 1 },
  tutorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 16,
  },
  tutorLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  tutorAvatar: { width: 46, height: 46, borderRadius: 23 },
  tutorNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tutorName: { fontSize: 14.5, fontWeight: '800' },
  tutorBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  tutorBadgeText: { fontSize: 10.5, fontWeight: '800' },
  tutorEmail: { fontSize: 12, marginTop: 2 },
  tutorPhoneText: { fontSize: 11.5, fontWeight: '700', marginTop: 2 },
  chevronCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyBox: { padding: 14, borderRadius: 16, gap: 12 },
  privacySwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  privacyTitle: { fontSize: 14, fontWeight: '800' },
  privacySub: { fontSize: 12, marginTop: 2 },
  memberFooter: { fontSize: 11, textAlign: 'center', marginTop: 4 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 20,
    borderTopWidth: 1,
    gap: 10,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  fieldLabel: { fontSize: 12, fontWeight: '700' },
  input: {
    height: 44,
    borderRadius: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    fontSize: 14,
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  modalBtn: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnText: { fontSize: 14, fontWeight: '800' },
});
