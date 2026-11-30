import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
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
  type AccountSecurityState,
  type CommunityUser,
  DEFAULT_ACCOUNT_SECURITY,
  DEFAULT_PAWPALS_SETTINGS,
  getActiveCommunityUser,
  getActiveWalk,
  getPawPalsSettings,
  listAllCommunityUsers,
  listCompletedWalks,
  type PawPalsSettingsData,
  savePawPalsSettings,
  setActiveUserId,
  setWalkVideoUri,
  subscribeCommunityChanges,
} from '@/db/database';
import {
  apiDeleteAuthSession,
  apiGetAccountSecurity,
  apiPostAuth2FA,
  apiPutAuthPassword,
} from '@/services/apiContract';
import { cancelPhotoPrompts, scheduleNextPhotoPrompt } from '@/services/photoScheduler';
import { resetTestCommunity, seedTestCommunityIfEmpty } from '@/services/socialSeed';
import {
  ACCENT_PRESETS,
  type AccentColorId,
  type ThemeMode,
  useAppTheme,
} from '@/theme/ThemeContext';

async function getDirectorySizeBytes(dirUri: string): Promise<number> {
  try {
    const info = await FileSystem.getInfoAsync(dirUri);
    if (!info.exists) return 0;
    const files = await FileSystem.readDirectoryAsync(dirUri);
    let total = 0;
    for (const name of files) {
      const childUri = `${dirUri.endsWith('/') ? dirUri : `${dirUri}/`}${name}`;
      const childInfo = await FileSystem.getInfoAsync(childUri);
      if (childInfo.exists) {
        if (childInfo.isDirectory) {
          total += await getDirectorySizeBytes(childUri);
        } else if (typeof childInfo.size === 'number') {
          total += childInfo.size;
        }
      }
    }
    return total;
  } catch {
    return 0;
  }
}

function formatStorageSize(bytes: number): string {
  if (bytes <= 0) return '0.0 MB ocupados en el dispositivo';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024))} KB ocupados en el dispositivo`;
  return `${mb.toFixed(1)} MB ocupados en el dispositivo`;
}

export default function AjustesScreen() {
  const {
    themeMode,
    accentColor,
    colors,
    setThemeMode,
    setAccentColor,
  } = useAppTheme();

  const [activeUser, setActiveUser] = useState<CommunityUser | null>(null);
  const [allUsers, setAllUsers] = useState<CommunityUser[]>([]);
  const [settings, setSettings] = useState<PawPalsSettingsData>(DEFAULT_PAWPALS_SETTINGS);
  const [securityState, setSecurityState] = useState<AccountSecurityState>(
    DEFAULT_ACCOUNT_SECURITY,
  );
  const [cacheBytes, setCacheBytes] = useState(0);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheCleanedFlag, setCacheCleanedFlag] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  // Modal: Cambiar contraseña (PUT /api/v1/auth/password)
  const [passwordModalVisible, setPasswordModalVisible] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const measureCache = useCallback(async () => {
    const docDir = FileSystem.documentDirectory ?? '';
    const cacheDir = FileSystem.cacheDirectory ?? '';
    const [videosSize, photosSize, modelsSize, tempCacheSize] = await Promise.all([
      getDirectorySizeBytes(`${docDir}videos/`),
      getDirectorySizeBytes(`${docDir}photos/`),
      getDirectorySizeBytes(`${docDir}models/`),
      getDirectorySizeBytes(cacheDir),
    ]);
    setCacheBytes(videosSize + photosSize + modelsSize + tempCacheSize);
  }, []);

  const loadSettings = useCallback(async () => {
    await seedTestCommunityIfEmpty();
    const [user, users, saved, sec] = await Promise.all([
      getActiveCommunityUser(),
      listAllCommunityUsers(),
      getPawPalsSettings(),
      apiGetAccountSecurity(),
    ]);
    setActiveUser(user);
    setAllUsers(users);
    setSettings(saved);
    setSecurityState(sec);
    await measureCache();
  }, [measureCache]);

  useFocusEffect(
    useCallback(() => {
      loadSettings().catch(() => undefined);
    }, [loadSettings]),
  );

  useEffect(() => {
    const unsub = subscribeCommunityChanges(() => {
      loadSettings().catch(() => undefined);
    });
    return unsub;
  }, [loadSettings]);

  const handleSwitchTestUser = async (userId: string) => {
    await setActiveUserId(userId);
  };

  const handleResetDemoCommunity = () => {
    Alert.alert(
      'Reiniciar datos demo',
      '¿Querés restaurar los 4 perfiles de prueba (Sebastián & Chester, Valentina & Luna, Mateo & Rocco y la solicitud pendiente de Camila & Kira) a su estado inicial?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Reiniciar demo',
          style: 'destructive',
          onPress: async () => {
            setResettingDemo(true);
            try {
              await resetTestCommunity();
              Alert.alert(
                'Datos demo restaurados',
                'La comunidad de prueba volvió al estado inicial con Sebastián & Chester activo y la solicitud pendiente de Camila & Kira.',
              );
            } finally {
              setResettingDemo(false);
            }
          },
        },
      ],
    );
  };

  const updateSetting = async <K extends keyof PawPalsSettingsData>(
    key: K,
    val: PawPalsSettingsData[K],
  ) => {
    const next = { ...settings, [key]: val };
    setSettings(next);
    await savePawPalsSettings(next);

    if (key === 'autoPhotosEnabled') {
      const active = await getActiveWalk();
      if (!val) {
        await cancelPhotoPrompts();
      } else if (active) {
        await scheduleNextPhotoPrompt(active.id);
      }
    }
  };

  const handleUpdatePassword = async () => {
    if (savingPassword) return;
    setSavingPassword(true);
    try {
      const res = await apiPutAuthPassword({
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setPasswordModalVisible(false);
      setSecurityState(res.state);
      Alert.alert('Contraseña actualizada', res.message);
    } catch (err) {
      Alert.alert(
        'Revisá los datos',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setSavingPassword(false);
    }
  };

  const handleToggle2FA = async (enabled: boolean) => {
    const res = await apiPostAuth2FA({ enabled });
    setSecurityState(res.state);
  };

  const handleRevokeSession = async (sessionId: string, deviceName: string) => {
    Alert.alert(
      'Cerrar sesión remota',
      `¿Querés revocar el acceso en "${deviceName}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Revocar acceso',
          style: 'destructive',
          onPress: async () => {
            const res = await apiDeleteAuthSession(sessionId);
            setSecurityState((prev) => ({
              ...prev,
              sessions: res.sessions,
            }));
          },
        },
      ],
    );
  };

  const handleClearCache = async () => {
    setClearingCache(true);
    try {
      const docDir = FileSystem.documentDirectory ?? '';
      const cacheDir = FileSystem.cacheDirectory ?? '';
      await FileSystem.deleteAsync(`${docDir}videos/`, { idempotent: true }).catch(() => undefined);
      await FileSystem.deleteAsync(`${cacheDir}paseo-recap-share.mp4`, { idempotent: true }).catch(
        () => undefined,
      );
      const walks = await listCompletedWalks();
      for (const w of walks) {
        if (w.video_uri) {
          await setWalkVideoUri(w.id, null);
        }
      }
      await measureCache();
      setCacheCleanedFlag(true);
      setTimeout(() => setCacheCleanedFlag(false), 2200);
    } finally {
      setClearingCache(false);
    }
  };

  const handleLogoutPress = () => {
    if (!confirmLogout) {
      setConfirmLogout(true);
      setTimeout(() => setConfirmLogout(false), 3500);
      return;
    }
    setConfirmLogout(false);
    Alert.alert(
      'Sesión local activa',
      `PawPals funciona 100% offline-first en tu dispositivo para ${activeUser?.name ?? 'Sebastián'} & ${activeUser?.dog_name ?? 'Chester'}. Podés alternar entre las 4 cuentas de prueba arriba.`,
    );
  };

  const accentOrder: AccentColorId[] = ['orange', 'crimson', 'purple'];
  const modeOptions: Array<{
    id: ThemeMode;
    label: string;
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  }> = [
    { id: 'dark', label: 'Oscuro', icon: 'moon-waning-crescent' },
    { id: 'light', label: 'Claro', icon: 'white-balance-sunny' },
    { id: 'system', label: 'Sistema', icon: 'theme-light-dark' },
  ];

  const dogName = activeUser?.dog_name ?? 'Chester';
  const tutorName = activeUser?.name ?? 'Sebastián';
  const passwordDateStr = securityState.password_last_changed || 'Hace 14 días';

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <PawPalsHeader
        title="Ajustes"
        subtitle="PawPals Buenos Aires"
        avatarUri={activeUser?.dog_photo_uri || undefined}
        onSearchPress={() => router.push('/(tabs)/map')}
      />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* 1. Tarjeta de Perfil Rápido y Saludo Humano */}
        <View
          style={[
            styles.profileBanner,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.bannerLeft}>
            <View
              style={[
                styles.bannerAvatarRing,
                { borderColor: colors.primary },
              ]}
            >
              <Image
                source={getCommunityDogImage(
                  activeUser?.id ?? 'user_seba',
                  activeUser?.dog_photo_uri,
                )}
                style={styles.bannerAvatar}
              />
              <View
                style={[
                  styles.starBadge,
                  { backgroundColor: colors.primary, borderColor: colors.surface },
                ]}
              >
                <MaterialCommunityIcons name="star" size={11} color="#FFFFFF" />
              </View>
            </View>

            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={1}
                style={[styles.bannerName, { color: colors.text }]}
              >
                {tutorName} & {dogName}
              </Text>
              <View style={styles.bannerBadgesRow}>
                <View
                  style={[
                    styles.founderChip,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="check-decagram"
                    size={12}
                    color="#FFFFFF"
                  />
                  <Text style={styles.founderChipText}>
                    {activeUser?.badge ?? 'Fundador Canino'}
                  </Text>
                </View>

                <View
                  style={[
                    styles.levelChip,
                    {
                      backgroundColor: colors.surfaceHigh,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.levelChipText, { color: colors.accentLight }]}>
                    {activeUser?.level ?? 'Nivel 14'}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <Pressable
            onPress={() => router.push('/(tabs)/profile')}
            style={[
              styles.bannerEditBtn,
              { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
            ]}
          >
            <MaterialCommunityIcons
              name="pencil-outline"
              size={18}
              color={colors.accentLight}
            />
          </Pressable>
        </View>

        {/* 1B. Selector "Cuenta de Prueba Activa" (4 usuarios + Reiniciar datos demo) */}
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.surface, borderColor: colors.primary },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View
              style={[
                styles.sectionIconBox,
                { backgroundColor: colors.primarySoft, borderColor: colors.primary + '55' },
              ]}
            >
              <MaterialCommunityIcons
                name="account-switch"
                size={21}
                color={colors.primary}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Cuenta de Prueba Activa
              </Text>
              <Text style={[styles.sectionSub, { color: colors.textMuted }]}>
                Simulá la red social y solicitudes de amistad desde cada usuario
              </Text>
            </View>
          </View>

          <View style={styles.testAccountsGrid}>
            {allUsers.map((u) => {
              const isSelected = u.id === activeUser?.id;
              const shortName = u.name.split(' ')[0];
              return (
                <Pressable
                  key={u.id}
                  onPress={() => handleSwitchTestUser(u.id)}
                  style={[
                    styles.testAccountChip,
                    {
                      backgroundColor: isSelected
                        ? colors.primaryContainer
                        : colors.surfaceHigh,
                      borderColor: isSelected ? colors.primary : colors.border,
                      borderWidth: isSelected ? 2 : 1,
                    },
                  ]}
                >
                  <Image
                    source={getCommunityDogImage(u.id, u.dog_photo_uri)}
                    style={styles.testAccountAvatar}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.testAccountTitle,
                        { color: colors.text, fontWeight: isSelected ? '900' : '700' },
                      ]}
                    >
                      {shortName} & {u.dog_name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.testAccountSub,
                        { color: isSelected ? colors.accentLight : colors.textMuted },
                      ]}
                    >
                      {isSelected ? '● Cuenta activa' : u.location_label}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            disabled={resettingDemo}
            onPress={handleResetDemoCommunity}
            style={[
              styles.resetDemoBtn,
              {
                backgroundColor: colors.surfaceHigh,
                borderColor: colors.border,
              },
            ]}
          >
            <MaterialCommunityIcons
              name="restore"
              size={18}
              color={colors.accentLight}
            />
            <Text style={[styles.resetDemoBtnText, { color: colors.accentLight }]}>
              {resettingDemo ? 'Restaurando datos demo…' : 'Reiniciar datos demo'}
            </Text>
          </Pressable>
        </View>

        {/* 2. Apariencia & Estilo (Material You Nocturne Canine) */}
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View
              style={[
                styles.sectionIconBox,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons
                name="palette"
                size={20}
                color={colors.accentLight}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Apariencia & Estilo
              </Text>
              <Text style={[styles.sectionSub, { color: colors.textMuted }]}>
                Nocturne Canine (Material You / M3)
              </Text>
            </View>
          </View>

          {/* Segmented Control: dark | light | system */}
          <View
            style={[
              styles.modeSegmented,
              { backgroundColor: colors.surfaceLow, borderColor: colors.border },
            ]}
          >
            {modeOptions.map((opt) => {
              const active = themeMode === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setThemeMode(opt.id)}
                  style={[
                    styles.modeBtn,
                    active && {
                      backgroundColor: colors.surfaceHigh,
                      borderColor: colors.primary,
                      borderWidth: 1,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={opt.icon}
                    size={16}
                    color={active ? colors.accentLight : colors.textMuted}
                  />
                  <Text
                    style={[
                      styles.modeBtnText,
                      {
                        color: active ? colors.accentLight : colors.textMuted,
                        fontWeight: active ? '800' : '600',
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Tono cromático de la app (orange #FF763B | crimson #EF233C | purple #9D4EDD) */}
          <View style={styles.paletteHeaderRow}>
            <Text style={[styles.paletteLabel, { color: colors.text }]}>
              Acento cromático en tiempo real
            </Text>
            <View
              style={[
                styles.materialYouBadge,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
              ]}
            >
              <Text
                style={[styles.materialYouText, { color: colors.accentLight }]}
              >
                Material You
              </Text>
            </View>
          </View>

          <View style={styles.palettesGrid}>
            {accentOrder.map((id) => {
              const preset = ACCENT_PRESETS[id];
              const active = accentColor === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => setAccentColor(id)}
                  style={[
                    styles.paletteCard,
                    {
                      backgroundColor: colors.surfaceHigh,
                      borderColor: active ? preset.primary : colors.border,
                      borderWidth: active ? 2 : 1,
                    },
                  ]}
                >
                  {active && (
                    <View
                      style={[
                        styles.paletteCheck,
                        { backgroundColor: preset.primary },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="check"
                        size={12}
                        color="#FFFFFF"
                      />
                    </View>
                  )}

                  <View
                    style={[
                      styles.swatchOuter,
                      {
                        backgroundColor: colors.surface,
                        borderColor: active ? preset.primary : colors.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.swatchInner,
                        { backgroundColor: preset.primary },
                      ]}
                    >
                      <View
                        style={[
                          styles.swatchHighlight,
                          { backgroundColor: preset.accentLight },
                        ]}
                      />
                    </View>
                  </View>

                  <Text
                    numberOfLines={1}
                    style={[
                      styles.paletteName,
                      {
                        color: colors.text,
                        fontWeight: active ? '800' : '700',
                      },
                    ]}
                  >
                    {preset.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.paletteSub,
                      {
                        color: active ? preset.accentLight : colors.textMuted,
                        fontWeight: active ? '800' : '500',
                      },
                    ]}
                  >
                    {active ? preset.primary : preset.subtitle}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* 3. Seguridad y Contraseña (Desacoplado de /profile -> centralizado en /settings) */}
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View
              style={[
                styles.sectionIconBox,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons
                name="shield-lock-outline"
                size={20}
                color={colors.accentLight}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Seguridad y contraseña
              </Text>
              <Text style={[styles.sectionSub, { color: colors.textMuted }]}>
                Credenciales de cuenta, 2FA y sesiones activas
              </Text>
            </View>
          </View>

          {/* Cambiar contraseña */}
          <Pressable
            onPress={() => setPasswordModalVisible(true)}
            style={[
              styles.settingInnerCard,
              { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.settingItemTitle, { color: colors.text }]}>
                Cambiar contraseña
              </Text>
              <Text style={[styles.settingItemSub, { color: colors.textMuted }]}>
                Última actualización: {passwordDateStr}
              </Text>
            </View>
            <View
              style={[
                styles.actionPillBtn,
                { backgroundColor: colors.primaryContainer },
              ]}
            >
              <MaterialCommunityIcons
                name="key-change"
                size={15}
                color={colors.accentLight}
              />
              <Text style={[styles.actionPillText, { color: colors.accentLight }]}>
                Actualizar
              </Text>
            </View>
          </Pressable>

          {/* Autenticación de Dos Factores (2FA) */}
          <View
            style={[
              styles.settingInnerCard,
              { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.settingItemTitle, { color: colors.text }]}>
                Autenticación en dos pasos (2FA)
              </Text>
              <Text style={[styles.settingItemSub, { color: colors.textMuted }]}>
                {securityState.two_factor_enabled
                  ? 'Activa · Código TOTP requerido al iniciar sesión en un nuevo dispositivo.'
                  : 'Desactivada · Activá 2FA para proteger tu cuenta y ubicación.'}
              </Text>
            </View>
            <Switch
              value={securityState.two_factor_enabled}
              onValueChange={handleToggle2FA}
              trackColor={{
                false: colors.surfaceHighest,
                true: colors.primary,
              }}
              thumbColor="#FFFFFF"
            />
          </View>

          {/* Dispositivos y Sesiones Activas */}
          <View
            style={[
              styles.sessionsBox,
              { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
            ]}
          >
            <View style={styles.sessionsHeaderRow}>
              <Text style={[styles.settingItemTitle, { color: colors.text }]}>
                Dispositivos y sesiones activas ({securityState.sessions.length})
              </Text>
              <View
                style={[
                  styles.materialYouBadge,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.materialYouText, { color: colors.accentLight }]}>
                   Protegido
                </Text>
              </View>
            </View>

            {securityState.sessions.map((sess) => (
              <View
                key={sess.id}
                style={[
                  styles.sessionRow,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View
                  style={[
                    styles.sessionIconWrap,
                    {
                      backgroundColor: sess.is_current
                        ? colors.primaryContainer
                        : colors.surfaceHigh,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={sess.platform.includes('Android') ? 'cellphone-check' : 'laptop'}
                    size={18}
                    color={sess.is_current ? colors.primary : colors.textMuted}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <View style={styles.sessionTitleRow}>
                    <Text
                      numberOfLines={1}
                      style={[styles.sessionDeviceTitle, { color: colors.text }]}
                    >
                      {sess.device_name}
                    </Text>
                    {sess.is_current && (
                      <View
                        style={[
                          styles.currentSessionBadge,
                          { backgroundColor: colors.success + '22' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.currentSessionBadgeText,
                            { color: colors.success },
                          ]}
                        >
                          Este equipo
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text style={[styles.sessionMetaText, { color: colors.textMuted }]}>
                    {sess.location_label} · {sess.last_active_label}
                  </Text>
                </View>

                {!sess.is_current && (
                  <Pressable
                    onPress={() => handleRevokeSession(sess.id, sess.device_name)}
                    style={[
                      styles.revokeSessionBtn,
                      { backgroundColor: colors.danger + '22', borderColor: colors.danger },
                    ]}
                  >
                    <Text style={[styles.revokeSessionText, { color: colors.danger }]}>
                      Cerrar
                    </Text>
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        </View>

        {/* 4. Paseos & Fotos Automáticas */}
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View
              style={[
                styles.sectionIconBox,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons
                name="camera"
                size={20}
                color={colors.accentLight}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Paseos & Fotos Automáticas
              </Text>
              <Text style={[styles.sectionSub, { color: colors.textMuted }]}>
                Capturá recuerdos clave sin sacar el celu ({settings.photoIntervalLabel})
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.settingInnerCard,
              { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.settingItemTitle, { color: colors.text }]}>
                Fotos automáticas durante el paseo
              </Text>
              <Text style={[styles.settingItemSub, { color: colors.textMuted }]}>
                Guardamos momentos espontáneos cada {settings.photoIntervalLabel} mientras caminás con {dogName}.
              </Text>
            </View>
            <Switch
              value={settings.autoPhotosEnabled}
              onValueChange={(v) => updateSetting('autoPhotosEnabled', v)}
              trackColor={{
                false: colors.surfaceHighest,
                true: colors.primary,
              }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View
            style={[
              styles.recapQualityBox,
              { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
            ]}
          >
            <View style={styles.recapQualityHeader}>
              <View style={styles.recapQualityLeft}>
                <View
                  style={[
                    styles.miniIconCircle,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="video"
                    size={15}
                    color={colors.accentLight}
                  />
                </View>
                <Text style={[styles.settingItemTitle, { color: colors.text }]}>
                  Video Recap 3D
                </Text>
              </View>

              <View
                style={[
                  styles.materialYouBadge,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text
                  style={[styles.materialYouText, { color: colors.accentLight }]}
                >
                  9:16 Reels / Instagram ({settings.videoQualityLabel})
                </Text>
              </View>
            </View>

            <Text style={[styles.settingItemSub, { color: colors.textMuted }]}>
              Exportá el mapa 3D recorrido en 1080p (18–28s) con los momentos clave y fotos del paseo pegadas sobre la ruta peatonal ajustada.
            </Text>
          </View>
        </View>

        {/* 5. Privacidad & Manada */}
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <View
              style={[
                styles.sectionIconBox,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons
                name="shield-check"
                size={20}
                color={colors.accentLight}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>
                Privacidad & Manada
              </Text>
              <Text style={[styles.sectionSub, { color: colors.textMuted }]}>
                Control total sobre tus datos de GPS
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.privacyListGroup,
              { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
            ]}
          >
            <View
              style={[
                styles.privacyRowItem,
                { borderBottomColor: colors.border, borderBottomWidth: 1 },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.settingItemTitle, { color: colors.text }]}>
                  Ubicación en vivo sólo con amigos
                </Text>
                <Text style={[styles.settingItemSub, { color: colors.textMuted }]}>
                  Sólo tus amigos con estado Aceptado en Tu Manada pueden ver tu ubicación en el Mapa 3D.
                </Text>
              </View>
              <Switch
                value={settings.liveLocationFriendsOnly}
                onValueChange={(v) => updateSetting('liveLocationFriendsOnly', v)}
                trackColor={{
                  false: colors.surfaceHighest,
                  true: colors.primary,
                }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View
              style={[
                styles.privacyRowItem,
                { borderBottomColor: colors.border, borderBottomWidth: 1 },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.settingItemTitle, { color: colors.text }]}>
                  GPS activo en segundo plano
                </Text>
                <Text style={[styles.settingItemSub, { color: colors.textMuted }]}>
                  Continúa trazando el paseo 3D aunque apagues la pantalla de tu celu.
                </Text>
              </View>
              <Switch
                value={settings.backgroundGpsEnabled}
                onValueChange={(v) => updateSetting('backgroundGpsEnabled', v)}
                trackColor={{
                  false: colors.surfaceHighest,
                  true: colors.primary,
                }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.privacyRowItem}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.settingItemTitle, { color: colors.text }]}>
                  Alertas de amigos en el parque
                </Text>
                <Text style={[styles.settingItemSub, { color: colors.textMuted }]}>
                  Te avisamos cuando un perro de tu manada empiece su caminata cerca.
                </Text>
              </View>
              <Switch
                value={settings.parkFriendAlerts}
                onValueChange={(v) => updateSetting('parkFriendAlerts', v)}
                trackColor={{
                  false: colors.surfaceHighest,
                  true: colors.primary,
                }}
                thumbColor="#FFFFFF"
              />
            </View>
          </View>
        </View>

        {/* 6. Caché de rutas 3D guardadas */}
        <View
          style={[
            styles.cacheCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.cacheLeft}>
            <View
              style={[
                styles.cacheIconCircle,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons
                name="cached"
                size={20}
                color={colors.accentLight}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.settingItemTitle, { color: colors.text }]}>
                Caché de rutas 3D guardadas
              </Text>
              <Text style={[styles.settingItemSub, { color: colors.textMuted }]}>
                {formatStorageSize(cacheBytes)}
              </Text>
            </View>
          </View>

          <Pressable
            disabled={clearingCache}
            onPress={handleClearCache}
            style={[
              styles.clearCacheBtn,
              {
                backgroundColor: cacheCleanedFlag
                  ? colors.primary
                  : colors.surfaceHigh,
                borderColor: cacheCleanedFlag ? colors.primary : colors.border,
              },
            ]}
          >
            <Text
              style={[
                styles.clearCacheText,
                { color: cacheCleanedFlag ? '#FFFFFF' : colors.accentLight },
              ]}
            >
              {cacheCleanedFlag ? '¡Limpio!' : clearingCache ? '...' : 'Vaciar'}
            </Text>
          </Pressable>
        </View>

        {/* 7. Botón Cerrar Sesión + Footer de Versión */}
        <View style={styles.footerSection}>
          <Pressable
            onPress={handleLogoutPress}
            style={[
              styles.logoutBtn,
              { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
            ]}
          >
            <MaterialCommunityIcons
              name={confirmLogout ? 'check-circle-outline' : 'logout'}
              size={18}
              color={colors.accentLight}
            />
            <Text style={[styles.logoutText, { color: colors.accentLight }]}>
              {confirmLogout
                ? `¿Confirmás salir, ${tutorName}?`
                : 'Cerrar Sesión'}
            </Text>
          </Pressable>

          <Text style={[styles.versionTitle, { color: colors.textMuted }]}>
            PawPals v2.5.0 Nocturne Canine M3
          </Text>
          <Text style={[styles.versionSub, { color: colors.textMuted }]}>
            Hecho con ❤️ para perros de Buenos Aires
          </Text>
        </View>
      </ScrollView>

      {/* Modal: Cambiar contraseña (PUT /api/v1/auth/password) */}
      <Modal
        visible={passwordModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPasswordModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              Cambiar contraseña de cuenta
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
              Contraseña actual
            </Text>
            <TextInput
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry
              placeholder="••••••••"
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

            <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
              Nueva contraseña (mínimo 8 caracteres)
            </Text>
            <TextInput
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              placeholder="Nueva clave segura"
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

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setPasswordModalVisible(false)}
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
                disabled={savingPassword}
                onPress={handleUpdatePassword}
                style={[styles.modalBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={[styles.modalBtnText, { color: '#FFFFFF' }]}>
                  {savingPassword ? 'Guardando…' : 'Actualizar'}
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
  scroll: { padding: 16, paddingBottom: 38, gap: 16 },
  profileBanner: {
    borderRadius: 24,
    padding: 15,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  bannerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  bannerAvatarRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    padding: 2,
    position: 'relative',
  },
  bannerAvatar: { width: '100%', height: '100%', borderRadius: 29 },
  starBadge: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerName: { fontSize: 17, fontWeight: '800' },
  bannerBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 5,
  },
  founderChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 12,
  },
  founderChipText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  levelChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
  levelChipText: { fontSize: 11, fontWeight: '700' },
  bannerEditBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionCard: {
    borderRadius: 26,
    padding: 18,
    borderWidth: 1,
    gap: 14,
  },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionIconBox: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  sectionSub: { fontSize: 12, marginTop: 1 },
  testAccountsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  testAccountChip: {
    width: '48%',
    borderRadius: 16,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  testAccountAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  testAccountTitle: { fontSize: 12.5 },
  testAccountSub: { fontSize: 10.5, fontWeight: '700', marginTop: 1 },
  resetDemoBtn: {
    height: 44,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  resetDemoBtnText: { fontSize: 13, fontWeight: '800' },
  modeSegmented: {
    flexDirection: 'row',
    padding: 5,
    borderRadius: 26,
    borderWidth: 1,
    gap: 6,
  },
  modeBtn: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  modeBtnText: { fontSize: 12 },
  paletteHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  paletteLabel: { fontSize: 12.5, fontWeight: '700' },
  materialYouBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
  },
  materialYouText: { fontSize: 10.5, fontWeight: '700' },
  palettesGrid: { flexDirection: 'row', gap: 10 },
  paletteCard: {
    flex: 1,
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    position: 'relative',
  },
  paletteCheck: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchOuter: {
    width: 48,
    height: 48,
    borderRadius: 24,
    padding: 4,
    borderWidth: 1,
    marginBottom: 8,
  },
  swatchInner: {
    flex: 1,
    borderRadius: 20,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
  },
  swatchHighlight: {
    width: 22,
    height: 22,
    borderRadius: 11,
    opacity: 0.75,
  },
  paletteName: { fontSize: 12 },
  paletteSub: { fontSize: 10, marginTop: 2 },
  settingInnerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  settingItemTitle: { fontSize: 13.5, fontWeight: '700' },
  settingItemSub: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  actionPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
  },
  actionPillText: {
    fontSize: 12,
    fontWeight: '800',
  },
  sessionsBox: {
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    gap: 10,
  },
  sessionsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  sessionIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sessionDeviceTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  currentSessionBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  currentSessionBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  sessionMetaText: {
    fontSize: 11.5,
    marginTop: 2,
  },
  revokeSessionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  revokeSessionText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  recapQualityBox: {
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    gap: 8,
  },
  recapQualityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  recapQualityLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  miniIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyListGroup: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  privacyRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 14,
  },
  cacheCard: {
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cacheLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  cacheIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearCacheBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
  },
  clearCacheText: { fontSize: 12, fontWeight: '800' },
  footerSection: { alignItems: 'center', gap: 8, paddingTop: 4 },
  logoutBtn: {
    width: '100%',
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 6,
  },
  logoutText: { fontSize: 14, fontWeight: '800' },
  versionTitle: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.3 },
  versionSub: { fontSize: 12 },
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
