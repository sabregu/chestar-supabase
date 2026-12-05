import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { PawPalsHeader } from '@/components/PawPalsHeader';
import { getCommunityDogImage } from '@/constants/communityImages';
import {
  acceptFriendship,
  type AvatarStyleId,
  type ChesterProfileData,
  type CommunityUser,
  DEFAULT_CHESTER_PROFILE,
  type FriendWithRelation,
  getActiveCommunityUser,
  getChesterProfile,
  listCompletedWalks,
  listDiscoverableUsers,
  listFriendshipsForUser,
  listReviewsForTargetUser,
  rejectFriendship,
  type SocialReviewRow,
  saveChesterProfile,
  sendFriendRequest,
  subscribeCommunityChanges,
  toggleSocialReviewVisibility,
  updateCommunityUserProfile,
  type WalkWithStats,
} from '@/db/database';
import { apiPatchProfileVisibility } from '@/services/apiContract';
import { seedTestCommunityIfEmpty } from '@/services/socialSeed';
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
  {
    id: 'clasico',
    title: 'Clásico',
    subtitle: 'Sin accesorios',
    icon: 'paw',
  },
  {
    id: 'bandana',
    title: 'Bandana',
    subtitle: 'Pañuelo rojo',
    icon: 'tshirt-crew',
  },
  {
    id: 'deportivo',
    title: 'Deportivo',
    subtitle: 'Arnés reflectante',
    icon: 'soccer',
  },
  {
    id: 'aventura',
    title: 'Aventura',
    subtitle: 'Lentes & capa',
    icon: 'hiking',
  },
];

export default function PerfilScreen() {
  const { colors } = useAppTheme();
  const [activeUser, setActiveUser] = useState<CommunityUser | null>(null);
  const [chesterMeta, setChesterMeta] = useState<ChesterProfileData>(
    DEFAULT_CHESTER_PROFILE,
  );
  const [friendRelations, setFriendRelations] = useState<FriendWithRelation[]>([]);
  const [discoverable, setDiscoverable] = useState<CommunityUser[]>([]);
  const [reviews, setReviews] = useState<SocialReviewRow[]>([]);
  const [walks, setWalks] = useState<WalkWithStats[]>([]);
  const [reviewTab, setReviewTab] = useState<'public' | 'hidden'>('public');

  // Modales de edición
  const [editBioVisible, setEditBioVisible] = useState(false);
  const [draftBio, setDraftBio] = useState('');
  const [draftTemps, setDraftTemps] = useState<string[]>([]);
  const [editFichaVisible, setEditFichaVisible] = useState(false);
  const [draftWeightKg, setDraftWeightKg] = useState('28.5');
  const [draftMicrochip, setDraftMicrochip] = useState('AR-981020000458129');
  const [draftVaccines, setDraftVaccines] = useState(true);
  const [draftEmergencyPhone, setDraftEmergencyPhone] = useState('+54 9 11 5584-9210');

  const loadProfileData = useCallback(async () => {
    await seedTestCommunityIfEmpty();
    const [user, savedChester] = await Promise.all([
      getActiveCommunityUser(),
      getChesterProfile(),
    ]);
    const [revs, relations, disc, completedWalks] = await Promise.all([
      listReviewsForTargetUser(user.id),
      listFriendshipsForUser(user.id),
      listDiscoverableUsers(user.id),
      listCompletedWalks(),
    ]);
    setActiveUser(user);
    setChesterMeta(savedChester);
    setReviews(revs);
    setFriendRelations(relations);
    setDiscoverable(disc);
    setWalks(completedWalks);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadProfileData().catch(() => undefined);
    }, [loadProfileData]),
  );

  useEffect(() => {
    const unsub = subscribeCommunityChanges(() => {
      loadProfileData().catch(() => undefined);
    });
    return unsub;
  }, [loadProfileData]);

  const handlePickDogPhoto = async () => {
    if (!activeUser) return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]?.uri) {
        await updateCommunityUserProfile(activeUser.id, {
          dog_photo_uri: result.assets[0].uri,
        });
      }
    } catch (e) {
      Alert.alert(
        'No se pudo actualizar la foto',
        e instanceof Error ? e.message : String(e),
      );
    }
  };

  const openEditBioModal = () => {
    if (!activeUser) return;
    setDraftBio(activeUser.bio);
    setDraftTemps(activeUser.attributes);
    setEditBioVisible(true);
  };

  const handleSaveBio = async () => {
    if (!activeUser) return;
    await updateCommunityUserProfile(activeUser.id, {
      bio: draftBio.trim() || activeUser.bio,
      attributes: draftTemps.length > 0 ? draftTemps : ['Amigable'],
    });
    setEditBioVisible(false);
  };

  const openEditFichaModal = () => {
    setDraftWeightKg(String(chesterMeta.dogWeightKg ?? 28.5));
    setDraftMicrochip(chesterMeta.microchipId ?? 'AR-981020000458129');
    setDraftVaccines(chesterMeta.vaccinesUpToDate ?? true);
    setDraftEmergencyPhone(chesterMeta.emergencyContactPhone ?? '+54 9 11 5584-9210');
    setEditFichaVisible(true);
  };

  const handleSaveFicha = async () => {
    const parsedWeight = Number.parseFloat(draftWeightKg.replace(',', '.'));
    const next: ChesterProfileData = {
      ...chesterMeta,
      dogWeightKg:
        Number.isFinite(parsedWeight) && parsedWeight > 0
          ? parsedWeight.toFixed(1)
          : '28.5',
      microchipId: draftMicrochip.trim() || 'AR-981020000458129',
      vaccinesUpToDate: draftVaccines,
      emergencyContactPhone: draftEmergencyPhone.trim() || '+54 9 11 5584-9210',
    };
    setChesterMeta(next);
    await saveChesterProfile(next);
    setEditFichaVisible(false);
  };

  const toggleDraftTemp = (t: string) => {
    setDraftTemps((prev) =>
      prev.includes(t) ? prev.filter((item) => item !== t) : [...prev, t],
    );
  };

  const handleSelectAvatarStyle = async (styleId: AvatarStyleId) => {
    if (!activeUser) return;
    await updateCommunityUserProfile(activeUser.id, { avatar_style: styleId });
  };

  const handleToggleReviewVisibility = async (reviewId: string) => {
    await toggleSocialReviewVisibility(reviewId);
  };

  const handleToggleLiveOnMap = async (val: boolean) => {
    await apiPatchProfileVisibility({ visibility_in_map: val });
  };

  const dogName = activeUser?.dog_name ?? 'Chester';
  const dogBreedAge = `${activeUser?.dog_breed ?? 'Golden Retriever'} · ${activeUser?.dog_age_years ?? 3} años`;
  const dogRating = activeUser?.dog_rating ?? 4.9;
  const avatarStyle = activeUser?.avatar_style ?? 'bandana';
  const dogImage = getCommunityDogImage(
    activeUser?.id ?? 'user_seba',
    activeUser?.dog_photo_uri,
  );

  const publicReviews = reviews.filter((r) => r.is_public === 1);
  const hiddenReviews = reviews.filter((r) => r.is_public === 0);
  const displayedReviews = reviewTab === 'public' ? publicReviews : hiddenReviews;

  const incomingRequests = friendRelations.filter((r) => r.direction === 'incoming');
  const acceptedFriends = friendRelations.filter((r) => r.status === 'accepted');
  const outgoingRequests = friendRelations.filter((r) => r.direction === 'outgoing');

  const activeStyleMeta =
    AVATAR_STYLE_OPTIONS.find((o) => o.id === avatarStyle) ?? AVATAR_STYLE_OPTIONS[1];
  const totalWalksCount = 33 + walks.length;
  const weightKg = chesterMeta.dogWeightKg ?? 28.5;
  const vaccinesUpToDate = chesterMeta.vaccinesUpToDate ?? true;
  const microchipId = chesterMeta.microchipId ?? 'AR-981020000458129';
  const emergencyPhone = chesterMeta.emergencyContactPhone ?? '+54 9 11 5584-9210';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <PawPalsHeader
        title="Chestar"
        avatarUri={activeUser?.dog_photo_uri || undefined}
        onSearchPress={() => router.push('/(tabs)/map')}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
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
                <MaterialCommunityIcons name="camera" size={16} color="#FFFFFF" />
              </Pressable>
            </View>

            <View style={{ flex: 1 }}>
              <View style={styles.dogNameRow}>
                <Text style={[styles.dogName, { color: colors.text }]}>{dogName}</Text>
                <MaterialCommunityIcons
                  name="check-decagram"
                  size={20}
                  color={colors.primary}
                />
              </View>
              <Text style={[styles.dogBreed, { color: colors.textMuted }]}>
                {dogBreedAge}
              </Text>
              <Text
                style={{
                  fontSize: 11.5,
                  color: colors.accentLight,
                  fontWeight: '700',
                  marginTop: 2,
                }}
              >
                Tutor/a: {activeUser?.name ?? 'Sebastián'} ({activeUser?.handle ?? '@seba_abregu'})
              </Text>

              <View style={styles.metricsRow}>
                <View
                  style={[
                    styles.metricChip,
                    { backgroundColor: colors.surfaceHigh },
                  ]}
                >
                  <Text style={{ fontSize: 12 }}>🐾</Text>
                  <Text style={[styles.metricChipText, { color: colors.text }]}>
                    {totalWalksCount} paseos
                  </Text>
                </View>

                <View
                  style={[
                    styles.metricChip,
                    { backgroundColor: colors.surfaceHigh },
                  ]}
                >
                  <Text style={{ color: '#FBBF24', fontSize: 13 }}>★</Text>
                  <Text style={[styles.metricChipText, { color: colors.text }]}>
                    {dogRating.toFixed(1)}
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
                  {
                    backgroundColor: activeUser?.share_live_location
                      ? colors.success
                      : colors.textMuted,
                  },
                ]}
              />
              <Text style={[styles.statusStripText, { color: colors.text }]}>
                {activeUser?.share_live_location
                  ? 'En vivo para amigos confirmados'
                  : 'Ubicación en modo privado'}
              </Text>
            </View>
            <Text style={[styles.statusLocationText, { color: colors.accentLight }]}>
              {activeUser?.location_label ?? 'Almagro'}
            </Text>
          </Pressable>
        </View>

        {/* 1B. Ficha Pública Canina (Raza, Edad, Peso, Vacunas al día, Chip) */}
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
              <MaterialCommunityIcons
                name="pencil-outline"
                size={16}
                color={colors.textMuted}
              />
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
                {activeUser?.dog_age_years ?? 3} años · {weightKg} kg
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
                <MaterialCommunityIcons
                  name="chip"
                  size={18}
                  color={colors.accentLight}
                />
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
                  { backgroundColor: colors.primaryContainer },
                ]}
              >
                <Text style={[styles.verifiedChipText, { color: colors.accentLight }]}>
                  Verificado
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
              <MaterialCommunityIcons
                name="head-heart-outline"
                size={20}
                color={colors.primary}
              />
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Bio & Temperamento
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Editar bio y temperamento"
              onPress={openEditBioModal}
              style={[styles.editCircleBtn, { backgroundColor: colors.surfaceHigh }]}
            >
              <MaterialCommunityIcons
                name="pencil-outline"
                size={16}
                color={colors.textMuted}
              />
            </Pressable>
          </View>

          <Text style={[styles.bioText, { color: colors.textMuted }]}>
            “{activeUser?.bio}”
          </Text>

          <View style={styles.tempChipsWrap}>
            {(activeUser?.attributes ?? []).map((temp, idx) => {
              const dotColors = [
                colors.primary,
                colors.accentLight,
                '#E1C0A7',
                colors.success,
              ];
              return (
                <View
                  key={temp}
                  style={[
                    styles.tempPill,
                    { backgroundColor: colors.surfaceHigh },
                  ]}
                >
                  <View
                    style={[
                      styles.tempDot,
                      { backgroundColor: dotColors[idx % dotColors.length] },
                    ]}
                  />
                  <Text style={[styles.tempPillText, { color: colors.text }]}>
                    {temp}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* 3. Tu Manada / Lista de Amigos (accepted + pending) */}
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
              <View
                style={[
                  styles.liveMapBadge,
                  { backgroundColor: colors.primaryContainer },
                ]}
              >
                <Text style={[styles.liveMapBadgeText, { color: colors.accentLight }]}>
                  {incomingRequests.length} solicitud pendiente
                </Text>
              </View>
            )}
          </View>

          {/* Solicitudes recibidas (pending incoming) */}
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
                source={getCommunityDogImage(req.user.id, req.user.dog_photo_uri)}
                style={styles.friendAvatar}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.friendTitle, { color: colors.text }]}>
                  {req.user.name} & {req.user.dog_name}
                </Text>
                <Text style={[styles.friendMeta, { color: colors.accentLight }]}>
                  Solicitud recibida · {req.user.dog_breed} ({req.user.location_label})
                </Text>
              </View>
              <Pressable
                onPress={() => acceptFriendship(req.friendshipId)}
                style={[styles.friendBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.friendBtnText}>Aceptar</Text>
              </Pressable>
              <Pressable
                onPress={() => rejectFriendship(req.friendshipId)}
                style={[
                  styles.friendBtn,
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
                source={getCommunityDogImage(rel.user.id, rel.user.dog_photo_uri)}
                style={styles.friendAvatar}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.friendTitle, { color: colors.text }]}>
                  {rel.user.name} & {rel.user.dog_name}
                </Text>
                <Text style={[styles.friendMeta, { color: colors.textMuted }]}>
                  {rel.user.dog_breed} · {rel.user.location_label}
                </Text>
              </View>
              <Pressable
                onPress={() => router.push('/(tabs)/map')}
                style={[
                  styles.friendBtn,
                  { backgroundColor: colors.primarySoft },
                ]}
              >
                <Text style={[styles.friendBtnText, { color: colors.accentLight }]}>
                  Ver en 3D
                </Text>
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
                source={getCommunityDogImage(rel.user.id, rel.user.dog_photo_uri)}
                style={styles.friendAvatar}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.friendTitle, { color: colors.text }]}>
                  {rel.user.name} & {rel.user.dog_name}
                </Text>
                <Text style={[styles.friendMeta, { color: colors.textMuted }]}>
                  Solicitud enviada · Pendiente
                </Text>
              </View>
            </View>
          ))}

          {/* Vecinos sugeridos */}
          {discoverable.map((u) => (
            <View
              key={u.id}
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
                source={getCommunityDogImage(u.id, u.dog_photo_uri)}
                style={styles.friendAvatar}
              />
              <View style={{ flex: 1 }}>
                <Text style={[styles.friendTitle, { color: colors.text }]}>
                  {u.name} & {u.dog_name}
                </Text>
                <Text style={[styles.friendMeta, { color: colors.textMuted }]}>
                  Sugerencia en {u.location_label}
                </Text>
              </View>
              <Pressable
                onPress={() => activeUser && sendFriendRequest(activeUser.id, u.id)}
                style={[styles.friendBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.friendBtnText}>+ Agregar</Text>
              </Pressable>
            </View>
          ))}
        </View>

        {/* 4. Avatar en Mapa 3D */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={{ flex: 1 }}>
              <View style={styles.cardTitleGroup}>
                <MaterialCommunityIcons
                  name="cube-scan"
                  size={20}
                  color={colors.primary}
                />
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  Avatar en Mapa 3D
                </Text>
              </View>
              <Text style={[styles.cardSub, { color: colors.textMuted }]}>
                Traje visual visible en las rondas en vivo y Video Recaps
              </Text>
            </View>

            <View
              style={[
                styles.liveMapBadge,
                { backgroundColor: colors.primaryContainer },
              ]}
            >
              <View
                style={[styles.tempDot, { backgroundColor: colors.primary }]}
              />
              <Text style={[styles.liveMapBadgeText, { color: colors.accentLight }]}>
                En vivo en mapa
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.avatarPreviewBox,
              { backgroundColor: colors.surfaceLow },
            ]}
          >
            <View
              style={[
                styles.avatarPreviewThumb,
                { backgroundColor: colors.surfaceHighest },
              ]}
            >
              <Image source={dogImage} style={styles.avatarPreviewImg} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.previewTitleRow}>
                <Text style={[styles.previewTitle, { color: colors.text }]}>
                  {dogName} · {activeStyleMeta.title} + Humano 3D
                </Text>
                <MaterialCommunityIcons
                  name="check-circle"
                  size={16}
                  color={colors.accentLight}
                />
              </View>
              <Text style={[styles.previewDesc, { color: colors.textMuted }]}>
                Modelos 3D animados .glb (Chester + persona_final.glb a la par) activos en Buenos Aires.
              </Text>
            </View>
          </View>

          <View style={styles.avatarGrid}>
            {AVATAR_STYLE_OPTIONS.map((opt) => {
              const selected = avatarStyle === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => handleSelectAvatarStyle(opt.id)}
                  style={[
                    styles.avatarOptionBtn,
                    {
                      backgroundColor: selected
                        ? colors.primaryContainer
                        : colors.surfaceHigh,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.avatarOptionIcon,
                      {
                        backgroundColor: selected
                          ? colors.primary
                          : colors.surfaceLow,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={opt.icon}
                      size={16}
                      color={selected ? '#FFFFFF' : colors.textMuted}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.avatarOptionTitle,
                        { color: colors.text, fontWeight: selected ? '800' : '700' },
                      ]}
                    >
                      {opt.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.avatarOptionSub,
                        {
                          color: selected ? colors.accentLight : colors.textMuted,
                          fontWeight: selected ? '700' : '500',
                        },
                      ]}
                    >
                      {selected ? 'Activo' : opt.subtitle}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* 5. Moderación de Reseñas (SQLite social_reviews) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardHeaderRow}>
            <View style={styles.cardTitleGroup}>
              <MaterialCommunityIcons
                name="message-star-outline"
                size={20}
                color={colors.primary}
              />
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Moderación de Reseñas de {dogName}
              </Text>
            </View>
            <Text style={[styles.controlLabel, { color: colors.textMuted }]}>
              Control del tutor
            </Text>
          </View>

          <View
            style={[
              styles.reviewTabsBar,
              { backgroundColor: colors.surfaceLow },
            ]}
          >
            <Pressable
              onPress={() => setReviewTab('public')}
              style={[
                styles.reviewTabBtn,
                reviewTab === 'public' && {
                  backgroundColor: colors.surfaceHigh,
                },
              ]}
            >
              <Text
                style={[
                  styles.reviewTabText,
                  {
                    color:
                      reviewTab === 'public' ? colors.text : colors.textMuted,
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
                reviewTab === 'hidden' && {
                  backgroundColor: colors.surfaceHigh,
                },
              ]}
            >
              <Text
                style={[
                  styles.reviewTabText,
                  {
                    color:
                      reviewTab === 'hidden' ? colors.text : colors.textMuted,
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
              No hay reseñas en esta pestaña. Usá el switch de cada reseña para
              mostrarla u ocultarla del perfil público de {dogName}.
            </Text>
          ) : (
            displayedReviews.map((rev) => {
              const isPublic = rev.is_public === 1;
              return (
                <View
                  key={rev.id}
                  style={[
                    styles.reviewItem,
                    { backgroundColor: colors.surfaceLow },
                  ]}
                >
                  <View style={styles.reviewTop}>
                    <View style={styles.reviewAuthorRow}>
                      <Image
                        source={getCommunityDogImage(rev.author_user_id)}
                        style={styles.reviewAvatar}
                      />
                      <View>
                        <Text style={[styles.reviewAuthor, { color: colors.text }]}>
                          {rev.author_label}
                        </Text>
                        <View style={styles.starsRow}>
                          <Text style={styles.starsText}>
                            {'★'.repeat(rev.rating)}
                          </Text>
                          <Text
                            style={[styles.reviewDate, { color: colors.textMuted }]}
                          >
                            · {rev.date_label}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <Switch
                      value={isPublic}
                      onValueChange={() => handleToggleReviewVisibility(rev.id)}
                      trackColor={{
                        false: colors.surfaceHighest,
                        true: colors.primary,
                      }}
                      thumbColor="#FFFFFF"
                    />
                  </View>

                  <Text style={[styles.reviewComment, { color: colors.textMuted }]}>
                    “{rev.comment}”
                  </Text>

                  <View style={styles.reviewFooter}>
                    <View style={styles.visibilityStatus}>
                      <MaterialCommunityIcons
                        name={isPublic ? 'eye-outline' : 'eye-off-outline'}
                        size={14}
                        color={isPublic ? colors.success : colors.warning}
                      />
                      <Text
                        style={[
                          styles.visibilityText,
                          { color: isPublic ? colors.success : colors.warning },
                        ]}
                      >
                        {isPublic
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

        {/* 6. Historial Rápido de Paseos Reales & Recaps 3D en SQLite */}
        {walks.length > 0 && (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardTitleGroup}>
                <MaterialCommunityIcons
                  name="movie-open-play-outline"
                  size={20}
                  color={colors.primary}
                />
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  Mis Paseos & Video Recaps 3D ({walks.length})
                </Text>
              </View>
            </View>

            {walks.slice(0, 4).map((w) => (
              <Pressable
                key={w.id}
                onPress={() =>
                  router.push({ pathname: '/walk/[id]', params: { id: w.id } })
                }
                style={[
                  styles.walkHistoryRow,
                  { backgroundColor: colors.surfaceLow },
                ]}
              >
                <View
                  style={[
                    styles.walkHistoryIcon,
                    { backgroundColor: colors.primaryContainer },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="map-marker-path"
                    size={18}
                    color={colors.primary}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.walkHistoryDate, { color: colors.text }]}>
                    {formatDate(w.started_at)}
                  </Text>
                  <Text
                    style={[styles.walkHistoryMeta, { color: colors.textMuted }]}
                  >
                    {formatDistance(w.distance_meters)} · {w.photo_count} fotos
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={20}
                  color={colors.accentLight}
                />
              </Pressable>
            ))}
          </View>
        )}

        {/* 7. Tutor Responsable & Contacto de Emergencia (Sin Configuración de Contraseña) */}
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cardTitleGroup}>
            <MaterialCommunityIcons
              name="account-heart-outline"
              size={20}
              color={colors.primary}
            />
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              Tutor Responsable & Contacto
            </Text>
          </View>

          <Pressable
            onPress={() => router.push('/(tabs)/settings')}
            style={[styles.tutorBox, { backgroundColor: colors.surfaceLow }]}
          >
            <View style={styles.tutorLeft}>
              <Image source={dogImage} style={styles.tutorAvatar} />
              <View style={{ flex: 1 }}>
                <View style={styles.tutorNameRow}>
                  <Text
                    numberOfLines={1}
                    style={[styles.tutorName, { color: colors.text }]}
                  >
                    {activeUser?.name ?? 'Sebastián'}
                  </Text>
                  <View
                    style={[
                      styles.tutorBadge,
                      { backgroundColor: colors.primaryContainer },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tutorBadgeText,
                        { color: colors.accentLight },
                      ]}
                    >
                      {activeUser?.badge ?? 'Tutor'}
                    </Text>
                  </View>
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.tutorEmail, { color: colors.textMuted }]}
                >
                  {activeUser?.email ?? 'seba@pawpals.com.ar'}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.tutorPhoneText, { color: colors.accentLight }]}
                >
                  Emergencias: {emergencyPhone}
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.chevronCircle,
                { backgroundColor: colors.surfaceHigh },
              ]}
            >
              <MaterialCommunityIcons
                name="cog-outline"
                size={18}
                color={colors.primary}
              />
            </View>
          </Pressable>

          <View
            style={[
              styles.privacyBox,
              { backgroundColor: colors.surfaceLow },
            ]}
          >
            <View style={styles.privacySwitchRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.privacyTitle, { color: colors.text }]}>
                  Visibilidad en Mapa 3D (visibility_in_map)
                </Text>
                <Text style={[styles.privacySub, { color: colors.textMuted }]}>
                  Compartir ubicación en vivo con amigos al pasear con {dogName}
                </Text>
              </View>
              <Switch
                value={activeUser?.share_live_location ?? true}
                onValueChange={handleToggleLiveOnMap}
                trackColor={{
                  false: colors.surfaceHighest,
                  true: colors.primary,
                }}
                thumbColor="#FFFFFF"
              />
            </View>
          </View>

          <Text style={[styles.memberFooter, { color: colors.textMuted }]}>
            Chestar Buenos Aires • {activeUser?.level ?? 'Nivel 14'}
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

            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
              Biografía
            </Text>
            <TextInput
              value={draftBio}
              onChangeText={setDraftBio}
              multiline
              style={[
                styles.input,
                {
                  height: 82,
                  textAlignVertical: 'top',
                  backgroundColor: colors.surfaceLow,
                  color: colors.text,
                  borderColor: colors.border,
                },
              ]}
            />

            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
              Temperamento
            </Text>
            <View style={styles.tempChipsWrap}>
              {ALL_TEMPERAMENTS.map((t) => {
                const active = draftTemps.includes(t);
                return (
                  <Pressable
                    key={t}
                    onPress={() => toggleDraftTemp(t)}
                    style={[
                      styles.tempPill,
                      {
                        backgroundColor: active
                          ? colors.primary
                          : colors.surfaceHigh,
                      },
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
                style={[
                  styles.modalBtn,
                  { backgroundColor: colors.surfaceHigh },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>
                  Cancelar
                </Text>
              </Pressable>
              <Pressable
                onPress={handleSaveBio}
                style={[styles.modalBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>
                  Guardar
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
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Ficha Canina de {dogName}
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
              Peso (kg)
            </Text>
            <TextInput
              value={draftWeightKg}
              onChangeText={setDraftWeightKg}
              keyboardType="decimal-pad"
              style={[
                styles.input,
                {
                  backgroundColor: colors.surfaceLow,
                  color: colors.text,
                  borderColor: colors.border,
                },
              ]}
            />

            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
              Código de Microchip
            </Text>
            <TextInput
              value={draftMicrochip}
              onChangeText={setDraftMicrochip}
              style={[
                styles.input,
                {
                  backgroundColor: colors.surfaceLow,
                  color: colors.text,
                  borderColor: colors.border,
                },
              ]}
            />

            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
              Teléfono de emergencia del tutor
            </Text>
            <TextInput
              value={draftEmergencyPhone}
              onChangeText={setDraftEmergencyPhone}
              keyboardType="phone-pad"
              style={[
                styles.input,
                {
                  backgroundColor: colors.surfaceLow,
                  color: colors.text,
                  borderColor: colors.border,
                },
              ]}
            />

            <View style={styles.privacySwitchRow}>
              <Text style={[styles.fieldLabel, { color: colors.text }]}>
                Vacunas antirrábica y séxtuple al día
              </Text>
              <Switch
                value={draftVaccines}
                onValueChange={setDraftVaccines}
                trackColor={{
                  false: colors.surfaceHighest,
                  true: colors.primary,
                }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setEditFichaVisible(false)}
                style={[
                  styles.modalBtn,
                  { backgroundColor: colors.surfaceHigh },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>
                  Cancelar
                </Text>
              </Pressable>
              <Pressable
                onPress={handleSaveFicha}
                style={[styles.modalBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>
                  Guardar
                </Text>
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
  healthSpecsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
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
  chipRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  healthSpecLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  healthSpecValue: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  vaccineBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  verifiedChipPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  verifiedChipText: {
    fontSize: 11,
    fontWeight: '800',
  },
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
  avatarPreviewThumb: {
    width: 60,
    height: 60,
    borderRadius: 14,
    overflow: 'hidden',
  },
  avatarPreviewImg: { width: '100%', height: '100%' },
  previewTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  previewTitle: { fontSize: 14.5, fontWeight: '800' },
  previewDesc: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  avatarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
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
  reviewTabsBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 12,
  },
  reviewTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
  },
  reviewTabText: { fontSize: 12.5 },
  emptyReviews: { fontSize: 13, textAlign: 'center', paddingVertical: 14 },
  reviewItem: {
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  reviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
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
  privacyBox: {
    padding: 14,
    borderRadius: 16,
    gap: 12,
  },
  privacySwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  privacyTitle: { fontSize: 14, fontWeight: '800' },
  privacySub: { fontSize: 12, marginTop: 2 },
  memberFooter: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 4,
  },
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
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  modalBtn: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnText: { fontSize: 14, fontWeight: '800' },
});
