import * as Notifications from 'expo-notifications';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import { COLORS } from '@/constants';
import { countWalkPhotos, getActiveWalk, type Walk } from '@/db/database';
import { isPhotoPromptData } from '@/services/notifications';
import {
  promptWindowRemaining,
  readPromptState,
  tickPhotoPrompt,
  type PhotoPromptState,
} from '@/services/photoScheduler';
import { ensureTrackingForActiveWalk, finishWalk } from '@/services/tracking';
import { formatDistance, formatDuration } from '@/utils/format';

export default function ActiveWalkScreen() {
  const [walk, setWalk] = useState<Walk | null>(null);
  const [photoCount, setPhotoCount] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [prompt, setPrompt] = useState<PhotoPromptState | null>(null);
  const [finishing, setFinishing] = useState(false);
  const walkIdRef = useRef<string | null>(null);
  const finishingRef = useRef(false);

  const refresh = useCallback(async () => {
    const active = await getActiveWalk();
    if (!active) {
      if (!finishingRef.current) router.replace('/');
      return;
    }
    walkIdRef.current = active.id;
    setWalk(active);
    const [count, state] = await Promise.all([countWalkPhotos(active.id), readPromptState()]);
    setPhotoCount(count);
    setPrompt(state);
  }, []);

  // Al enfocar: refrescar y re-asegurar el foreground service (por si Android mató la app).
  useFocusEffect(
    useCallback(() => {
      refresh();
      ensureTrackingForActiveWalk().catch((e) => console.warn(e));
    }, [refresh]),
  );

  // Cronómetro (1 s) + lectura de distancia/fotos desde SQLite (2 s) + reloj del disparador.
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => {
      if (walkIdRef.current) tickPhotoPrompt(walkIdRef.current).catch(() => undefined);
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
  }, [refresh]);

  const onFinish = () => {
    if (!walk) return;
    Alert.alert('Finalizar paseo', '¿Terminar el paseo y generar el video recap?', [
      { text: 'Seguir paseando', style: 'cancel' },
      {
        text: 'Finalizar',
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

  if (!walk) return <View style={styles.container} />;

  const elapsed = (now - walk.started_at) / 1000;
  const windowLeft = promptWindowRemaining(prompt, now);

  return (
    <View style={styles.container}>
      <View style={styles.timerCard}>
        <Text style={styles.timerLabel}>Tiempo</Text>
        <Text style={styles.timer}>{formatDuration(elapsed)}</Text>
      </View>

      <View style={styles.row}>
        <View style={styles.metric}>
          <Text style={styles.metricValue}>{formatDistance(walk.distance_meters)}</Text>
          <Text style={styles.metricLabel}>Distancia</Text>
        </View>
        <View style={styles.metric}>
          <Text style={styles.metricValue}>{photoCount}</Text>
          <Text style={styles.metricLabel}>Fotos</Text>
        </View>
      </View>

      {windowLeft !== null ? (
        <View style={styles.promptCard}>
          <Text style={styles.promptTitle}>📸 ¡Momento de la foto!</Text>
          <Text style={styles.promptText}>Quedan {windowLeft} s antes de que expire este turno.</Text>
          <PrimaryButton title="Abrir cámara" variant="instagram" onPress={() => openCamera(true)} style={{ marginTop: 12 }} />
        </View>
      ) : (
        <View style={styles.infoCard}>
          <Text style={styles.infoText}>
            🔔 Te vamos a avisar en un momento sorpresa (cada 3 a 5 min) para que captures el paseo. Podés bloquear la
            pantalla: el GPS sigue funcionando.
          </Text>
        </View>
      )}

      <View style={{ flex: 1 }} />

      <PrimaryButton title="📷 Foto extra" variant="secondary" onPress={() => openCamera(false)} />
      <PrimaryButton
        big
        title="Finalizar paseo"
        variant="danger"
        onPress={onFinish}
        loading={finishing}
        style={{ marginTop: 12 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background, padding: 16, paddingBottom: 32 },
  timerCard: {
    backgroundColor: COLORS.primary,
    borderRadius: 28,
    paddingVertical: 28,
    alignItems: 'center',
  },
  timerLabel: { color: 'rgba(255,255,255,0.85)', fontSize: 15, fontWeight: '700' },
  timer: { color: '#FFF', fontSize: 64, fontWeight: '900', fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', gap: 12, marginTop: 12 },
  metric: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  metricValue: { fontSize: 28, fontWeight: '900', color: COLORS.text },
  metricLabel: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },
  promptCard: {
    marginTop: 16,
    backgroundColor: '#FFF0F6',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1.5,
    borderColor: COLORS.instagram,
  },
  promptTitle: { fontSize: 18, fontWeight: '900', color: COLORS.instagram },
  promptText: { fontSize: 15, color: COLORS.text, marginTop: 4 },
  infoCard: { marginTop: 16, backgroundColor: COLORS.surface, borderRadius: 20, padding: 16 },
  infoText: { fontSize: 14, color: COLORS.textMuted, lineHeight: 20 },
});
