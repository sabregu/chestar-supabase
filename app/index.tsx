import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

import { PrimaryButton } from '@/components/PrimaryButton';
import { COLORS } from '@/constants';
import { deleteWalk, getActiveWalk, getWalkPhotos, listCompletedWalks, type Walk, type WalkWithStats } from '@/db/database';
import { openAppSettings, requestWalkPermissions, startWalk } from '@/services/tracking';
import { formatDate, formatDistance, formatDuration, formatTime } from '@/utils/format';

export default function HomeScreen() {
  const [walks, setWalks] = useState<WalkWithStats[]>([]);
  const [activeWalk, setActiveWalk] = useState<Walk | null>(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    const [active, list] = await Promise.all([getActiveWalk(), listCompletedWalks()]);
    setActiveWalk(active);
    setWalks(list);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch((e) => console.error(e));
    }, [load]),
  );

  const onStart = async () => {
    if (activeWalk) {
      router.push('/active-walk');
      return;
    }
    setStarting(true);
    try {
      const permission = await requestWalkPermissions();
      if (!permission.ok) {
        Alert.alert(
          'Permiso necesario',
          permission.reason,
          permission.openSettings
            ? [
                { text: 'Cancelar', style: 'cancel' },
                { text: 'Abrir ajustes', onPress: openAppSettings },
              ]
            : undefined,
        );
        return;
      }
      await startWalk();
      router.push('/active-walk');
    } catch (e) {
      Alert.alert('No se pudo iniciar el paseo', e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  };

  const onDelete = (walk: WalkWithStats) => {
    Alert.alert('Eliminar paseo', `¿Eliminar el paseo del ${formatDate(walk.started_at)}? Se borran sus fotos y video.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          const photos = await getWalkPhotos(walk.id);
          await Promise.all(
            [...photos.map((p) => p.photo_uri), walk.video_uri]
              .filter((u): u is string => !!u)
              .map((uri) => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined)),
          );
          await deleteWalk(walk.id);
          load();
        },
      },
    ]);
  };

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={walks}
      keyExtractor={(w) => w.id}
      ListHeaderComponent={
        <View>
          <View style={styles.hero}>
            <Text style={styles.heroEmoji}>🐕‍🦺</Text>
            <Text style={styles.heroTitle}>{activeWalk ? 'Tenés un paseo en curso' : '¿Salimos a pasear?'}</Text>
            <Text style={styles.heroText}>
              {activeWalk
                ? `Empezó a las ${formatTime(activeWalk.started_at)}. El GPS sigue registrando en segundo plano.`
                : 'Registramos el recorrido y cada 3-5 minutos te avisamos para sacar una foto del momento.'}
            </Text>
            <PrimaryButton
              big
              title={activeWalk ? 'Continuar paseo' : 'Iniciar Paseo'}
              onPress={onStart}
              loading={starting}
              style={styles.startButton}
            />
          </View>
          <Text style={styles.sectionTitle}>Historial</Text>
          {walks.length === 0 && (
            <Text style={styles.empty}>Todavía no hay paseos guardados. ¡El primero te espera! 🦴</Text>
          )}
        </View>
      }
      renderItem={({ item }) => (
        <Pressable
          style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
          onPress={() => router.push({ pathname: '/walk/[id]', params: { id: item.id } })}
          onLongPress={() => onDelete(item)}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardDate}>{formatDate(item.started_at)}</Text>
            <Text style={styles.cardTime}>{formatTime(item.started_at)}</Text>
          </View>
          <View style={styles.stats}>
            <Stat icon="⏱️" value={formatDuration(item.duration_seconds)} />
            <Stat icon="📍" value={formatDistance(item.distance_meters)} />
            <Stat icon="📸" value={`${item.photo_count}`} />
          </View>
          <Text style={[styles.videoBadge, !item.video_uri && styles.videoBadgeMuted]}>
            {item.video_uri ? '🎬 Video listo · ver / compartir en Instagram' : '🎞️ Sin video · tocá para generarlo'}
          </Text>
        </Pressable>
      )}
    />
  );
}

function Stat({ icon, value }: { icon: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statIcon}>{icon}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 16, paddingBottom: 40 },
  hero: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    padding: 20,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  heroEmoji: { fontSize: 44 },
  heroTitle: { fontSize: 24, fontWeight: '900', color: COLORS.text, marginTop: 8 },
  heroText: { fontSize: 15, color: COLORS.textMuted, marginTop: 6, lineHeight: 21 },
  startButton: { marginTop: 18 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginBottom: 10 },
  empty: { color: COLORS.textMuted, fontSize: 15, textAlign: 'center', marginTop: 24 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  cardDate: { fontSize: 16, fontWeight: '800', color: COLORS.text, textTransform: 'capitalize' },
  cardTime: { fontSize: 14, color: COLORS.textMuted },
  stats: { flexDirection: 'row', marginTop: 12, gap: 8 },
  stat: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  statIcon: { fontSize: 16 },
  statValue: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  videoBadge: { marginTop: 12, fontSize: 13, color: COLORS.instagram, fontWeight: '700' },
  videoBadgeMuted: { color: COLORS.textMuted },
});
