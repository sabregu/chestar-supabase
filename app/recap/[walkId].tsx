/**
 * RecapGeneratorScreen
 *
 * 1) Ajusta la ruta a calles y senderos peatonales de plazas con Mapbox Map Matching (`walking`).
 * 2) Calcula la coreografía de 18 a 28 segundos (estándar Instagram Story) con el par
 *    Persona + Perro 3D seleccionado.
 * 3) Reproduce cuadro por cuadro sobre el mapa 3D (TextureView) y codifica con MediaCodec +
 *    MediaMuxer a un MP4 H.264 1080x1920 (9:16).
 */
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  findNodeHandle,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import LocalVideoEncoder from '../../modules/local-video-encoder';
import { PrimaryButton } from '@/components/PrimaryButton';
import { RecapStage } from '@/components/RecapStage';
import { COLORS, VIDEO_BITRATE, VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from '@/constants';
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
  setWalkVideoUri,
  type WalkWithStats,
} from '@/db/database';
import { buildChoreography, cameraChanged, type Choreography, type FrameSpec } from '@/recap/choreography';
import {
  InstagramNotInstalledError,
  openInstagramInStore,
  shareVideoToInstagram,
  VideoFileError,
} from '@/services/instagram';
import { resolveMatchedWalkRoute } from '@/services/mapMatching';
import { MAPBOX_TOKEN_CONFIGURED } from '@/services/mapbox';
import {
  createSocialPostCloud,
  createSocialStoryCloud,
  syncCompletedWalkToSupabase,
  type WalkCloudRecord,
} from '@/services/socialRepository';

const VIDEOS_DIR = `${FileSystem.documentDirectory}videos/`;
const KEEP_AWAKE_TAG = 'recap-render';
const PANEL_HEIGHT = 232;

type Phase = 'loading' | 'matching-route' | 'waiting-map' | 'rendering' | 'finishing' | 'ready' | 'error';

class RenderCancelled extends Error {}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function LoopPreview({ uri, width, height }: { uri: string; width: number; height: number }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return <VideoView player={player} style={{ width, height }} contentFit="contain" nativeControls={false} />;
}

export default function RecapGeneratorScreen() {
  const { walkId } = useLocalSearchParams<{ walkId: string }>();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();

  const stage = useMemo(() => {
    const maxH = window.height - insets.top - insets.bottom - PANEL_HEIGHT;
    const width = Math.floor(Math.min(window.width, (maxH * 9) / 16));
    return { width, height: Math.floor((width * 16) / 9) };
  }, [window.width, window.height, insets.top, insets.bottom]);

  const [walk, setWalk] = useState<WalkWithStats | null>(null);
  const [choreo, setChoreo] = useState<Choreography | null>(null);
  const [selectedAvatars, setSelectedAvatarsState] = useState<SelectedAvatars>(DEFAULT_AVATARS);
  const [frameIndex, setFrameIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>('loading');
  const [progress, setProgress] = useState(0);
  const [eta, setEta] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [generatedVideoUri, setGeneratedVideoUri] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [cloudWalk, setCloudWalk] = useState<WalkCloudRecord | null>(null);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [publishingPost, setPublishingPost] = useState(false);
  const [publishingStory, setPublishingStory] = useState(false);

  const stageRef = useRef<View | null>(null);
  const idleWaiters = useRef<Array<() => void>>([]);
  const mapLoaded = useRef(false);
  const lastFrame = useRef<FrameSpec | null>(null);
  const cancelRef = useRef(false);
  const runningRef = useRef(false);

  // --- Carga de datos, Map Matching peatonal y coreografía (18-28s) --------------
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (!MAPBOX_TOKEN_CONFIGURED) throw new Error('Falta EXPO_PUBLIC_MAPBOX_TOKEN (token público pk.* de Mapbox) en .env');
        if (!LocalVideoEncoder.isAvailable()) throw new Error('El codificador nativo de video no está disponible en este build.');
        const [w, points, photos, avatars] = await Promise.all([
          getWalk(walkId),
          getRoutePoints(walkId),
          getWalkPhotos(walkId),
          getSelectedAvatars(),
        ]);
        if (!w) throw new Error('No se encontró el paseo.');
        if (!alive) return;
        setWalk(w);
        setSelectedAvatarsState(avatars);
        setPhase('matching-route');

        const matchedCoords = await resolveMatchedWalkRoute(walkId, points, photos);
        const c = buildChoreography(points, photos, stage, matchedCoords);
        if (!alive) return;
        setChoreo(c);
        setPhase('waiting-map');
      } catch (e) {
        if (!alive) return;
        setError(e instanceof Error ? e.message : String(e));
        setPhase('error');
      }
    })();
    return () => {
      alive = false;
    };
  }, [walkId, stage]);

  // --- Sincronización con el render del mapa --------------------------------------
  const onMapIdle = useCallback(() => {
    const waiters = idleWaiters.current;
    idleWaiters.current = [];
    waiters.forEach((w) => w());
  }, []);

  const onMapLoaded = useCallback(() => {
    mapLoaded.current = true;
  }, []);

  const waitForIdle = (timeoutMs: number) =>
    new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      idleWaiters.current.push(finish);
      setTimeout(finish, timeoutMs);
    });

  const applyFrame = async (c: Choreography, i: number, idleTimeout: number) => {
    const next = c.frames[i];
    const changed = cameraChanged(lastFrame.current, next);
    const idle = changed ? waitForIdle(idleTimeout) : null;
    lastFrame.current = next;
    setFrameIndex(i);
    await nextFrame();
    if (idle) await idle;
    await nextFrame();
    await nextFrame();
  };

  // --- Render + codificación -----------------------------------------------------
  const render = useCallback(async () => {
    if (!choreo || !walk || runningRef.current) return;
    runningRef.current = true;
    cancelRef.current = false;
    setPhase('rendering');
    setProgress(0);
    setEta(null);
    await activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);

    try {
      const loadStart = Date.now();
      while (!mapLoaded.current) {
        if (Date.now() - loadStart > 20_000) throw new Error('El mapa no terminó de cargar. ¿Hay conexión a internet para los tiles?');
        if (cancelRef.current) throw new RenderCancelled();
        await delay(100);
      }
      lastFrame.current = null;
      await applyFrame(choreo, 0, 5000);
      await delay(1200);

      const viewTag = findNodeHandle(stageRef.current);
      if (!viewTag) throw new Error('No se pudo obtener la vista del escenario.');

      await FileSystem.makeDirectoryAsync(VIDEOS_DIR, { intermediates: true }).catch(() => undefined);
      const outputPath = `${VIDEOS_DIR}${walk.id}-${Date.now()}.mp4`;
      await LocalVideoEncoder.start({
        outputPath,
        width: VIDEO_WIDTH,
        height: VIDEO_HEIGHT,
        fps: VIDEO_FPS,
        bitRate: VIDEO_BITRATE,
      });

      const total = choreo.frames.length;
      const started = Date.now();
      for (let i = 0; i < total; i++) {
        if (cancelRef.current) throw new RenderCancelled();
        await applyFrame(choreo, i, i === 0 ? 3000 : 450);
        await LocalVideoEncoder.appendFrameFromView(viewTag);
        if (i % 3 === 0 || i === total - 1) {
          const done = (i + 1) / total;
          setProgress(done);
          const elapsed = (Date.now() - started) / 1000;
          setEta(i > 10 ? Math.round((elapsed / done) * (1 - done)) : null);
        }
      }

      setPhase('finishing');
      const videoUri = await LocalVideoEncoder.finish();

      const previous = walk.video_uri;
      await setWalkVideoUri(walk.id, videoUri);
      if (previous && previous !== videoUri) {
        FileSystem.deleteAsync(previous, { idempotent: true }).catch(() => undefined);
      }
      setGeneratedVideoUri(videoUri);
      setPhase('ready');

      // Subir fotos a `walk-media`, video MP4 a `recap-videos` y registrar en `walks`
      setSyncingCloud(true);
      syncCompletedWalkToSupabase(walk.id, { localVideoUri: videoUri })
        .then((saved) => setCloudWalk(saved))
        .catch((syncErr) => console.warn('[recap] cloud sync error:', syncErr))
        .finally(() => setSyncingCloud(false));
    } catch (e) {
      await LocalVideoEncoder.cancel().catch(() => undefined);
      setError(
        e instanceof RenderCancelled
          ? 'La generación se interrumpió. Mantené la app abierta y en pantalla mientras se crea el video.'
          : e instanceof Error
            ? e.message
            : String(e),
      );
      setPhase('error');
    } finally {
      deactivateKeepAwake(KEEP_AWAKE_TAG);
      runningRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choreo, walk]);

  useEffect(() => {
    if (phase === 'waiting-map' && choreo) render();
  }, [phase, choreo, render, attempt]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && runningRef.current) cancelRef.current = true;
    });
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (runningRef.current) return true;
      return false;
    });
    return () => {
      sub.remove();
      back.remove();
      cancelRef.current = true;
    };
  }, []);

  const retry = () => {
    setError(null);
    setGeneratedVideoUri(null);
    setPhase('waiting-map');
    setAttempt((a) => a + 1);
  };

  const onShare = async () => {
    if (!generatedVideoUri) {
      Alert.alert('Archivo de video no disponible', 'El video todavía no está listo para compartir.');
      return;
    }
    setSharing(true);
    try {
      await shareVideoToInstagram(generatedVideoUri);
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

  const ensureCloudWalk = async (): Promise<WalkCloudRecord> => {
    if (cloudWalk?.video_url) return cloudWalk;
    if (!walk) throw new Error('No hay paseo disponible para subir.');
    const synced = await syncCompletedWalkToSupabase(walk.id, {
      localVideoUri: generatedVideoUri,
    });
    setCloudWalk(synced);
    return synced;
  };

  const handlePublishToFeed = async () => {
    if (publishingPost) return;
    setPublishingPost(true);
    try {
      const synced = await ensureCloudWalk();
      await createSocialPostCloud({
        walkId: synced.id,
        mediaUrl: synced.video_url,
        localMediaUri: synced.video_url ? null : generatedVideoUri,
        mediaType: 'recap_video',
        caption: `¡Recap 3D de nuestro paseo! ${synced.distance_km.toFixed(2)} km · ritmo ${synced.avg_pace ?? '--'} 🐾`,
        parkName: 'Buenos Aires',
      });
      Alert.alert(
        '¡Publicado en el Feed! 🐾',
        'Tu Video Recap 3D ya está visible para vos y tus amigos en Inicio.',
      );
    } catch (e) {
      Alert.alert('No se pudo publicar en el Feed', e instanceof Error ? e.message : String(e));
    } finally {
      setPublishingPost(false);
    }
  };

  const handlePublishToStory = async () => {
    if (publishingStory) return;
    setPublishingStory(true);
    try {
      const synced = await ensureCloudWalk();
      await createSocialStoryCloud({
        mediaUrl: synced.video_url,
        localMediaUri: synced.video_url ? null : generatedVideoUri,
        mediaType: 'recap_video',
        parkName: 'Recap 3D · Buenos Aires',
      });
      Alert.alert(
        '¡Subido a tu Historia! ✨',
        'Tu Video Recap 3D estará visible en Historias durante las próximas 24 horas.',
      );
    } catch (e) {
      Alert.alert('No se pudo subir a tu Historia', e instanceof Error ? e.message : String(e));
    } finally {
      setPublishingStory(false);
    }
  };

  const goDetail = () => {
    if (walk) router.replace({ pathname: '/walk/[id]', params: { id: walk.id } });
    else router.replace('/');
  };

  const frame = choreo?.frames[Math.min(frameIndex, choreo.frames.length - 1)];
  const humanAvatar = getHumanAvatar(selectedAvatars.humanId);
  const dogAvatar = getDogAvatar(selectedAvatars.dogId);

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.stageWrap}>
        {phase === 'ready' && generatedVideoUri ? (
          <LoopPreview uri={generatedVideoUri} width={stage.width} height={stage.height} />
        ) : choreo && walk && frame ? (
          <RecapStage
            width={stage.width}
            height={stage.height}
            choreography={choreo}
            frame={frame}
            humanAvatar={humanAvatar}
            dogAvatar={dogAvatar}
            walkStartedAt={walk.started_at}
            walkDurationSeconds={walk.duration_seconds}
            stageRef={stageRef}
            onMapLoaded={onMapLoaded}
            onMapIdle={onMapIdle}
          />
        ) : (
          <View style={{ width: stage.width, height: stage.height, backgroundColor: '#111' }} />
        )}
      </View>

      <View style={styles.panel}>
        {phase === 'ready' ? (
          <>
            <PrimaryButton
              big
              variant="instagram"
              title="Compartir en Instagram"
              onPress={onShare}
              loading={sharing}
            />
            <View style={styles.publishRow}>
              <Pressable
                disabled={publishingPost || syncingCloud}
                onPress={handlePublishToFeed}
                style={[styles.publishBtn, { backgroundColor: COLORS.primary }]}
              >
                <MaterialCommunityIcons name="send-outline" size={16} color="#FFFFFF" />
                <Text style={styles.publishBtnText}>
                  {publishingPost ? 'Publicando…' : 'Publicar en Feed'}
                </Text>
              </Pressable>
              <Pressable
                disabled={publishingStory || syncingCloud}
                onPress={handlePublishToStory}
                style={[styles.publishBtn, { backgroundColor: '#252630', borderWidth: 1, borderColor: COLORS.border }]}
              >
                <MaterialCommunityIcons name="history" size={16} color="#FFFFFF" />
                <Text style={styles.publishBtnText}>
                  {publishingStory ? 'Subiendo…' : 'Subir a Historia (24h)'}
                </Text>
              </Pressable>
            </View>
            <Pressable onPress={goDetail} style={styles.link}>
              <Text style={styles.linkText}>
                {syncingCloud
                  ? 'Sincronizando con Supabase…'
                  : cloudWalk
                    ? 'Guardado en la nube ✓ · Ir al resumen'
                    : 'Ir al resumen del paseo'}
              </Text>
            </Pressable>
          </>
        ) : phase === 'error' ? (
          <>
            <Text style={styles.errorText}>{error}</Text>
            <View style={styles.actions}>
              <PrimaryButton title="Reintentar" onPress={retry} style={{ flex: 1 }} disabled={!choreo} />
              <PrimaryButton
                title="Más tarde"
                variant="secondary"
                onPress={goDetail}
                style={{ flex: 1 }}
              />
            </View>
          </>
        ) : (
          <>
            <View style={styles.progressHeader}>
              <Text style={styles.panelTitle}>
                {phase === 'finishing'
                  ? 'Guardando MP4…'
                  : phase === 'rendering'
                    ? `Creando tu Story (${Math.round(choreo?.durationSeconds ?? 22)}s) 🎬`
                    : phase === 'matching-route'
                      ? 'Ajustando ruta a veredas y plazas…'
                      : 'Preparando mapa 3D y avatares…'}
              </Text>
              <Text style={styles.percent}>{Math.round(progress * 100)}%</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
            </View>
            <Text style={styles.hint}>
              {eta !== null ? `≈ ${eta} s restantes · ` : ''}Mantené la app abierta y la pantalla encendida.
            </Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  stageWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  panel: {
    height: PANEL_HEIGHT,
    backgroundColor: COLORS.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    justifyContent: 'center',
  },
  progressHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  panelTitle: { fontSize: 17, fontWeight: '900', color: COLORS.text },
  percent: { fontSize: 22, fontWeight: '900', color: COLORS.primary, fontVariant: ['tabular-nums'] },
  track: { height: 12, borderRadius: 6, backgroundColor: COLORS.border, marginTop: 12, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: COLORS.primary, borderRadius: 6 },
  hint: { fontSize: 13, color: COLORS.textMuted, marginTop: 10 },
  errorText: { fontSize: 15, color: COLORS.danger, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 12, marginTop: 14 },
  publishRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  publishBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  publishBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  link: { alignItems: 'center', paddingTop: 10 },
  linkText: { color: COLORS.primaryDark, fontWeight: '700', fontSize: 13 },
});
