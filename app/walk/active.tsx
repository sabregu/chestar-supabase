import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  countWalkPhotos,
  getActiveWalk,
  getPawPalsSettings,
  type Walk,
} from '@/db/database';
import { isPhotoPromptData } from '@/services/notifications';
import {
  promptWindowRemaining,
  readPromptState,
  tickPhotoPrompt,
  type PhotoPromptState,
} from '@/services/photoScheduler';
import { ensureTrackingForActiveWalk, finishWalk } from '@/services/tracking';
import { useAppTheme } from '@/theme/ThemeContext';
import { formatDistance, formatDuration } from '@/utils/format';

export default function ActiveWalkScreen() {
  const { colors } = useAppTheme();
  const [walk, setWalk] = useState<Walk | null>(null);
  const [photoCount, setPhotoCount] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [prompt, setPrompt] = useState<PhotoPromptState | null>(null);
  const [autoPhotosOn, setAutoPhotosOn] = useState(true);
  const [finishing, setFinishing] = useState(false);
  const walkIdRef = useRef<string | null>(null);
  const finishingRef = useRef(false);

  const refresh = useCallback(async () => {
    const active = await getActiveWalk();
    if (!active) {
      if (!finishingRef.current) router.replace('/(tabs)');
      return;
    }
    walkIdRef.current = active.id;
    setWalk(active);
    const [count, state, settings] = await Promise.all([
      countWalkPhotos(active.id),
      readPromptState(),
      getPawPalsSettings(),
    ]);
    setPhotoCount(count);
    setPrompt(state);
    setAutoPhotosOn(settings.autoPhotosEnabled);
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
      ensureTrackingForActiveWalk().catch((e) => console.warn(e));
    }, [refresh]),
  );

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => {
      if (walkIdRef.current && autoPhotosOn) {
        tickPhotoPrompt(walkIdRef.current).catch(() => undefined);
      }
      refresh().catch(() => undefined);
    }, 2000);
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    const received = Notifications.addNotificationReceivedListener((n) => {
      if (isPhotoPromptData(n.request.content.data)) refresh();
    });
    return () => {
      clearInterval(clock);
      clearInterval(poll);
      appState.remove();
      received.remove();
    };
  }, [refresh, autoPhotosOn]);

  const onFinish = () => {
    if (!walk) return;
    Alert.alert('Finalizar paseo', '¿Terminar el paseo con Chester y generar el Video Recap 3D?', [
      { text: 'Seguir paseando', style: 'cancel' },
      {
        text: 'Finalizar y crear 3D',
        style: 'destructive',
        onPress: async () => {
          finishingRef.current = true;
          setFinishing(true);
          try {
            await finishWalk(walk.id);
            router.replace({ pathname: '/recap/[walkId]', params: { walkId: walk.id } });
          } catch (e) {
            finishingRef.current = false;
            setFinishing(false);
            Alert.alert('Error', e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);
  };

  const openCamera = (fromPrompt: boolean) => {
    if (!walk) return;
    router.push({
      pathname: '/camera',
      params: fromPrompt && prompt ? { walkId: walk.id, promptId: prompt.promptId } : { walkId: walk.id },
    });
  };

  if (!walk) return <View style={[styles.container, { backgroundColor: colors.background }]} />;

  const elapsed = (now - walk.started_at) / 1000;
  const windowLeft = promptWindowRemaining(prompt, now);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.timerCard, { backgroundColor: colors.primary }]}>
        <View style={styles.liveTag}>
          <View style={styles.liveDot} />
          <Text style={styles.liveTagText}>GPS ACTIVO CON CHESTER</Text>
        </View>
        <Text style={styles.timer}>{formatDuration(elapsed)}</Text>
        <Text style={styles.timerSub}>Muestreo cada 4 s · Filtro anti-ruido activo</Text>
      </View>

      <View style={styles.row}>
        <View style={[styles.metric, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <MaterialCommunityIcons name="map-marker-distance" size={22} color={colors.primary} />
          <Text style={[styles.metricValue, { color: colors.text }]}>{formatDistance(walk.distance_meters)}</Text>
          <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Distancia</Text>
        </View>
        <View style={[styles.metric, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <MaterialCommunityIcons name="camera-iris" size={22} color={colors.accentLight} />
          <Text style={[styles.metricValue, { color: colors.text }]}>{photoCount}</Text>
          <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Fotos tomadas</Text>
        </View>
      </View>

      {windowLeft !== null ? (
        <View style={[styles.promptCard, { backgroundColor: colors.surfaceHigh, borderColor: colors.primary }]}>
          <Text style={[styles.promptTitle, { color: colors.primary }]}>📸 ¡Momento espontáneo con Chester!</Text>
          <Text style={[styles.promptText, { color: colors.text }]}>
            Quedan {windowLeft} s antes de que expire este turno.
          </Text>
          <Pressable
            onPress={() => openCamera(true)}
            style={[styles.primaryBtn, { backgroundColor: colors.primary, marginTop: 12 }]}
          >
            <MaterialCommunityIcons name="camera" size={20} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>Abrir cámara ahora</Text>
          </Pressable>
        </View>
      ) : (
        <View style={[styles.infoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <MaterialCommunityIcons name="bell-ring-outline" size={22} color={colors.primary} />
          <Text style={[styles.infoText, { color: colors.textMuted }]}>
            {autoPhotosOn
              ? 'Notificaciones aleatorias activas cada 3 a 5 minutos. Podés bloquear la pantalla: el Foreground Service sigue trazando el recorrido.'
              : 'Fotos automáticas desactivadas en Ajustes. Podés sacar fotos manuales con el botón de abajo.'}
          </Text>
        </View>
      )}

      <View style={{ flex: 1 }} />

      <Pressable
        onPress={() => openCamera(false)}
        style={[styles.secondaryBtn, { backgroundColor: colors.surfaceHigh, borderColor: colors.border }]}
      >
        <MaterialCommunityIcons name="camera-plus-outline" size={20} color={colors.text} />
        <Text style={[styles.secondaryBtnText, { color: colors.text }]}>Capturar foto del paseo</Text>
      </Pressable>

      <Pressable
        disabled={finishing}
        onPress={onFinish}
        style={[
          styles.finishBtn,
          { backgroundColor: colors.danger, opacity: finishing ? 0.6 : 1 },
        ]}
      >
        <MaterialCommunityIcons name="stop-circle-outline" size={22} color="#FFFFFF" />
        <Text style={styles.finishBtnText}>
          {finishing ? 'Finalizando…' : 'Finalizar Paseo y Crear Video 3D'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, paddingBottom: 32 },
  timerCard: {
    borderRadius: 28,
    paddingVertical: 26,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  liveTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.22)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 6,
  },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#4ADE80' },
  liveTagText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  timer: { color: '#FFF', fontSize: 60, fontWeight: '900', fontVariant: ['tabular-nums'] },
  timerSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '600', marginTop: 4 },
  row: { flexDirection: 'row', gap: 12, marginTop: 14 },
  metric: {
    flex: 1,
    borderRadius: 22,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    gap: 4,
  },
  metricValue: { fontSize: 26, fontWeight: '900' },
  metricLabel: { fontSize: 12, fontWeight: '600' },
  promptCard: {
    marginTop: 16,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1.5,
  },
  promptTitle: { fontSize: 17, fontWeight: '900' },
  promptText: { fontSize: 14, marginTop: 4 },
  infoCard: {
    marginTop: 16,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  infoText: { flex: 1, fontSize: 13, lineHeight: 19 },
  primaryBtn: {
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  secondaryBtn: {
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: { fontSize: 15, fontWeight: '700' },
  finishBtn: {
    height: 58,
    borderRadius: 29,
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  finishBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
});
