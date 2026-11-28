import * as FileSystem from 'expo-file-system/legacy';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useCallback, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import { COLORS } from '@/constants';
import { getWalk, getWalkPhotos, type WalkPhoto, type WalkWithStats } from '@/db/database';
import {
  hasFacebookAppId,
  InstagramNotInstalledError,
  openInstagramInStore,
  shareVideoToInstagram,
  type InstagramTarget,
} from '@/services/instagram';
import { formatDate, formatDistance, formatDuration, formatTime } from '@/utils/format';

function VideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={false} />;
}

export default function WalkDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [walk, setWalk] = useState<WalkWithStats | null>(null);
  const [photos, setPhotos] = useState<WalkPhoto[]>([]);
  const [videoUri, setVideoUri] = useState<string | null>(null);
  const [target, setTarget] = useState<InstagramTarget>('stories');
  const [sharing, setSharing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const [w, p] = await Promise.all([getWalk(id), getWalkPhotos(id)]);
        setWalk(w);
        setPhotos(p);
        if (w?.video_uri) {
          const info = await FileSystem.getInfoAsync(w.video_uri);
          setVideoUri(info.exists ? w.video_uri : null);
        } else {
          setVideoUri(null);
        }
      })().catch((e) => console.error(e));
    }, [id]),
  );

  const doShare = async (t: InstagramTarget) => {
    if (!videoUri) return;
    setSharing(true);
    try {
      await shareVideoToInstagram(videoUri, t);
    } catch (e) {
      if (e instanceof InstagramNotInstalledError) {
        Alert.alert('Instagram no está instalado', 'Instalá Instagram para compartir tu video.', [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Ir a Play Store', onPress: openInstagramInStore },
        ]);
      } else {
        Alert.alert('No se pudo compartir', e instanceof Error ? e.message : String(e));
      }
    } finally {
      setSharing(false);
    }
  };

  const onShare = () => {
    if (target === 'stories' && !hasFacebookAppId()) {
      Alert.alert(
        'Falta el Facebook App ID',
        'Instagram exige un Facebook App ID para compartir en Historias (EXPO_PUBLIC_FACEBOOK_APP_ID). Podés compartirlo en Feed/Reels mientras tanto.',
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Usar Feed / Reels', onPress: () => { setTarget('feed'); doShare('feed'); } },
        ],
      );
      return;
    }
    doShare(target);
  };

  const goGenerate = () => router.push({ pathname: '/recap/[walkId]', params: { walkId: id } });

  if (!walk) return <View style={styles.container} />;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: formatDate(walk.started_at) }} />

      <View style={styles.stats}>
        <Stat label="Duración" value={formatDuration(walk.duration_seconds)} />
        <Stat label="Distancia" value={formatDistance(walk.distance_meters)} />
        <Stat label="Fotos" value={String(walk.photo_count)} />
      </View>

      {videoUri ? (
        <>
          <View style={styles.videoWrap}>
            <VideoPreview uri={videoUri} />
          </View>

          <View style={styles.segment}>
            {(['stories', 'feed'] as const).map((t) => (
              <Pressable key={t} onPress={() => setTarget(t)} style={[styles.segmentItem, target === t && styles.segmentActive]}>
                <Text style={[styles.segmentText, target === t && styles.segmentTextActive]}>
                  {t === 'stories' ? 'Historias' : 'Feed / Reels'}
                </Text>
              </Pressable>
            ))}
          </View>

          <PrimaryButton big variant="instagram" title="Compartir en Instagram" onPress={onShare} loading={sharing} />
          <Pressable onPress={goGenerate} style={styles.link}>
            <Text style={styles.linkText}>Volver a generar el video</Text>
          </Pressable>
        </>
      ) : (
        <View style={styles.noVideo}>
          <Text style={styles.noVideoEmoji}>🎞️</Text>
          <Text style={styles.noVideoText}>Este paseo todavía no tiene video recap.</Text>
          <PrimaryButton big title="Generar video del paseo" onPress={goGenerate} style={{ alignSelf: 'stretch', marginTop: 16 }} />
        </View>
      )}

      {photos.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>Momentos capturados</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {photos.map((p) => (
              <View key={p.id}>
                <Image source={{ uri: p.photo_uri }} style={styles.thumb} resizeMethod="resize" />
                <Text style={styles.thumbTime}>{formatTime(p.timestamp)}</Text>
              </View>
            ))}
          </ScrollView>
        </>
      )}
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 16, paddingBottom: 40 },
  stats: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  stat: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statValue: { fontSize: 18, fontWeight: '900', color: COLORS.text },
  statLabel: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  videoWrap: {
    width: '78%',
    aspectRatio: 9 / 16,
    alignSelf: 'center',
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#000',
    marginBottom: 16,
  },
  video: { width: '100%', height: '100%' },
  segment: {
    flexDirection: 'row',
    backgroundColor: COLORS.border,
    borderRadius: 14,
    padding: 4,
    marginBottom: 12,
  },
  segmentItem: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  segmentActive: { backgroundColor: COLORS.surface },
  segmentText: { fontWeight: '700', color: COLORS.textMuted },
  segmentTextActive: { color: COLORS.instagram },
  link: { alignItems: 'center', paddingVertical: 14 },
  linkText: { color: COLORS.primaryDark, fontWeight: '700' },
  noVideo: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  noVideoEmoji: { fontSize: 44 },
  noVideoText: { fontSize: 16, color: COLORS.text, marginTop: 8, textAlign: 'center' },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 16, marginBottom: 10 },
  thumb: { width: 96, height: 128, borderRadius: 12, backgroundColor: '#EEE' },
  thumbTime: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center', marginTop: 4 },
});
