import * as FileSystem from 'expo-file-system/legacy';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import { RecapStage } from '@/components/RecapStage';
import { COLORS } from '@/constants';
import {
  DEFAULT_AVATARS,
  getDogAvatar,
  getHumanAvatar,
  type SelectedAvatars,
} from '@/constants/avatars';
import {
  getRoutePoints,
  getSelectedAvatars,
  getWalk,
  getWalkPhotos,
  type WalkPhoto,
  type WalkWithStats,
} from '@/db/database';
import { buildChoreography, type Choreography } from '@/recap/choreography';
import {
  InstagramNotInstalledError,
  openInstagramInStore,
  shareVideoToInstagram,
  VideoFileError,
} from '@/services/instagram';
import { resolveMatchedWalkRoute } from '@/services/mapMatching';
import { useAppTheme } from '@/theme/ThemeContext';
import { formatDate, formatDistance, formatDuration, formatTime } from '@/utils/format';

function VideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={false} />;
}

/**
 * Previsualización 3D interactiva en vivo usando exactamente el mismo `RecapStage` (`Map3DView`)
 * con edificios 3D, iluminación 3D y los modelos `.glb` de Persona + Perro avanzando por la ruta.
 */
function Live3DStagePreview({
  choreography,
  walk,
  avatars,
  width,
  height,
}: {
  choreography: Choreography;
  walk: WalkWithStats;
  avatars: SelectedAvatars;
  width: number;
  height: number;
}) {
  const [frameIdx, setFrameIdx] = useState(0);

  useEffect(() => {
    const total = choreography.frames.length;
    if (total <= 1) return;
    const interval = setInterval(() => {
      setFrameIdx((prev) => (prev + 2) % total);
    }, 66);
    return () => clearInterval(interval);
  }, [choreography]);

  const frame = choreography.frames[Math.min(frameIdx, choreography.frames.length - 1)];
  const humanAvatar = getHumanAvatar(avatars.humanId);
  const dogAvatar = getDogAvatar(avatars.dogId);

  return (
    <RecapStage
      width={width}
      height={height}
      choreography={choreography}
      frame={frame}
      humanAvatar={humanAvatar}
      dogAvatar={dogAvatar}
      walkStartedAt={walk.started_at}
      walkDurationSeconds={walk.duration_seconds}
    />
  );
}

export default function WalkDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useAppTheme();
  const window = useWindowDimensions();
  const stageWidth = Math.floor((window.width - 32) * 0.82);
  const stageHeight = Math.floor((stageWidth * 16) / 9);

  const [walk, setWalk] = useState<WalkWithStats | null>(null);
  const [photos, setPhotos] = useState<WalkPhoto[]>([]);
  const [choreo, setChoreo] = useState<Choreography | null>(null);
  const [avatars, setAvatars] = useState<SelectedAvatars>(DEFAULT_AVATARS);
  const [videoUri, setVideoUri] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const [w, pts, phs, savedAvatars] = await Promise.all([
          getWalk(id),
          getRoutePoints(id),
          getWalkPhotos(id),
          getSelectedAvatars(),
        ]);
        if (!alive || !w) return;
        setWalk(w);
        setPhotos(phs);
        setAvatars(savedAvatars);

        if (w.video_uri) {
          const info = await FileSystem.getInfoAsync(w.video_uri);
          if (alive) setVideoUri(info.exists ? w.video_uri : null);
        } else {
          setVideoUri(null);
        }

        const matchedCoords = await resolveMatchedWalkRoute(id, pts, phs);
        if (!alive) return;
        const c = buildChoreography(pts, phs, { width: stageWidth, height: stageHeight }, matchedCoords);
        setChoreo(c);
      })().catch((e) => console.error(e));
      return () => {
        alive = false;
      };
    }, [id, stageWidth, stageHeight]),
  );

  const goGenerate = () => router.push({ pathname: '/recap/[walkId]', params: { walkId: id } });

  const onShare = async () => {
    if (!videoUri) {
      // Si aún no se exportó el MP4 desde el mapa 3D, ir directo al renderizador 3D
      goGenerate();
      return;
    }
    setSharing(true);
    try {
      await shareVideoToInstagram(videoUri);
    } catch (e) {
      if (e instanceof InstagramNotInstalledError) {
        Alert.alert('Instagram no está instalado', 'Instalá Instagram en tu teléfono para compartir el video.', [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Ir a Play Store', onPress: openInstagramInStore },
        ]);
      } else if (e instanceof VideoFileError) {
        Alert.alert('Error con el archivo de video', e.message);
      } else {
        Alert.alert('No se pudo compartir en Instagram', e instanceof Error ? e.message : String(e));
      }
    } finally {
      setSharing(false);
    }
  };

  if (!walk) return <View style={[styles.container, { backgroundColor: colors.background }]} />;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      <Stack.Screen options={{ title: formatDate(walk.started_at) }} />

      <View style={styles.stats}>
        <Stat label="Duración" value={formatDuration(walk.duration_seconds)} colors={colors} />
        <Stat label="Distancia" value={formatDistance(walk.distance_meters)} colors={colors} />
        <Stat label="Fotos" value={String(walk.photo_count)} colors={colors} />
      </View>

      <View style={[styles.videoWrap, { width: stageWidth, height: stageHeight }]}>
        {videoUri ? (
          <VideoPreview uri={videoUri} />
        ) : choreo ? (
          <Live3DStagePreview
            choreography={choreo}
            walk={walk}
            avatars={avatars}
            width={stageWidth}
            height={stageHeight}
          />
        ) : null}
      </View>

      <PrimaryButton
        big
        variant="instagram"
        title="Compartir en Instagram"
        onPress={onShare}
        loading={sharing}
        style={{ backgroundColor: colors.primary }}
      />
      <Pressable onPress={goGenerate} style={styles.link}>
        <Text style={[styles.linkText, { color: colors.accentLight }]}>
          {videoUri ? 'Volver a generar el video en 3D' : 'Exportar MP4 3D con el avatar actual'}
        </Text>
      </Pressable>

      {photos.length > 0 && (
        <>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Momentos capturados</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {photos.map((p) => (
              <View key={p.id}>
                <Image source={{ uri: p.photo_uri }} style={styles.thumb} resizeMethod="resize" />
                <Text style={[styles.thumbTime, { color: colors.textMuted }]}>{formatTime(p.timestamp)}</Text>
              </View>
            ))}
          </ScrollView>
        </>
      )}
    </ScrollView>
  );
}

function Stat({
  label,
  value,
  colors,
}: {
  label: string;
  value: string;
  colors: { surface: string; border: string; text: string; textMuted: string };
}) {
  return (
    <View style={[styles.stat, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.statValue, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: colors.textMuted }]}>{label}</Text>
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
    alignSelf: 'center',
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: '#000',
    marginBottom: 16,
  },
  video: { width: '100%', height: '100%' },
  link: { alignItems: 'center', paddingVertical: 14 },
  linkText: { color: COLORS.primaryDark, fontWeight: '700' },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 16, marginBottom: 10 },
  thumb: { width: 96, height: 128, borderRadius: 12, backgroundColor: '#EEE' },
  thumbTime: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center', marginTop: 4 },
});
