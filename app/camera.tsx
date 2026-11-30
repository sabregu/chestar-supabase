import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import * as FileSystem from 'expo-file-system/legacy';
import * as Location from 'expo-location';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PrimaryButton } from '@/components/PrimaryButton';
import { COLORS } from '@/constants';
import { addWalkPhoto, generateId, getActiveWalk, getLastRoutePoint } from '@/db/database';
import { markPromptOpened, onCameraDismissedWithoutPhoto, onPhotoCaptured } from '@/services/photoScheduler';

const PHOTOS_DIR = `${FileSystem.documentDirectory}photos/`;

/** Última coordenada GPS válida del paseo (fallback: última conocida / actual). */
async function resolvePhotoCoordinate(walkId: string): Promise<{ latitude: number; longitude: number }> {
  const last = await getLastRoutePoint(walkId);
  if (last) return { latitude: last.latitude, longitude: last.longitude };
  const known = await Location.getLastKnownPositionAsync({ maxAge: 60_000 });
  if (known) return known.coords;
  const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return current.coords;
}

export default function CameraScreen() {
  const { walkId, promptId } = useLocalSearchParams<{ walkId: string; promptId?: string }>();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expired, setExpired] = useState(false);
  const capturedRef = useRef(false);

  // Registrar apertura del aviso (regla de 90 s) y reprogramar si se sale sin foto.
  useEffect(() => {
    if (walkId && promptId) {
      markPromptOpened(walkId, promptId).then((r) => setExpired(r.expired)).catch(() => undefined);
    }
    return () => {
      if (walkId && promptId && !capturedRef.current) {
        onCameraDismissedWithoutPhoto(walkId, promptId).catch(() => undefined);
      }
    };
  }, [walkId, promptId]);

  const leave = () => {
    const routes = navigation.getState()?.routes ?? [];
    const cameFromWalk = routes.some((r) => r.name === 'walk/active' || r.name === 'active-walk');
    if (cameFromWalk && router.canGoBack()) router.back();
    else router.replace('/walk/active');
  };

  const takePhoto = async () => {
    if (!cameraRef.current || !walkId || saving) return;
    setSaving(true);
    try {
      const active = await getActiveWalk();
      if (!active || active.id !== walkId) {
        Alert.alert('Paseo finalizado', 'Este paseo ya terminó.');
        router.replace('/');
        return;
      }
      const picture = await cameraRef.current.takePictureAsync({ quality: 0.8, exif: false });
      if (!picture?.uri) throw new Error('No se pudo capturar la foto');

      const timestamp = Date.now();
      const photoId = generateId();
      const dir = `${PHOTOS_DIR}${walkId}/`;
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => undefined);
      const dest = `${dir}${photoId}.jpg`;
      await FileSystem.moveAsync({ from: picture.uri, to: dest });

      const coord = await resolvePhotoCoordinate(walkId);
      await addWalkPhoto({
        id: photoId,
        walk_id: walkId,
        photo_uri: dest,
        latitude: coord.latitude,
        longitude: coord.longitude,
        timestamp,
      });

      capturedRef.current = true;
      await onPhotoCaptured(walkId); // siguiente intervalo aleatorio de 3-5 min
      leave();
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  if (!permission) return <View style={styles.black} />;

  if (!permission.granted) {
    return (
      <View style={[styles.black, styles.center, { padding: 24 }]}>
        <Text style={styles.permissionText}>Necesitamos acceso a la cámara para fotografiar el paseo.</Text>
        <PrimaryButton title="Permitir cámara" onPress={requestPermission} style={{ marginTop: 16, alignSelf: 'stretch' }} />
        <PrimaryButton title="Volver" variant="secondary" onPress={leave} style={{ marginTop: 12, alignSelf: 'stretch' }} />
      </View>
    );
  }

  return (
    <View style={styles.black}>
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing={facing}
        mode="picture"
        onCameraReady={() => setReady(true)}
      />

      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={leave} style={styles.iconButton} hitSlop={12}>
          <Text style={styles.iconText}>✕</Text>
        </Pressable>
        <Text style={styles.title}>{expired ? 'Turno expirado · foto libre' : '¡Capturá el momento! 🐾'}</Text>
        <Pressable onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))} style={styles.iconButton} hitSlop={12}>
          <Text style={styles.iconText}>⟲</Text>
        </Pressable>
      </View>

      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 28 }]}>
        <Pressable
          onPress={takePhoto}
          disabled={!ready || saving}
          style={({ pressed }) => [styles.shutter, (pressed || saving) && { transform: [{ scale: 0.92 }] }]}
        >
          {saving ? <ActivityIndicator color={COLORS.primary} /> : <View style={styles.shutterInner} />}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  black: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  permissionText: { color: '#FFF', fontSize: 17, textAlign: 'center' },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  title: { color: '#FFF', fontSize: 16, fontWeight: '800', textShadowColor: '#000', textShadowRadius: 6 },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconText: { color: '#FFF', fontSize: 22, fontWeight: '700' },
  bottomBar: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center' },
  shutter: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 5,
    borderColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: { width: 64, height: 64, borderRadius: 32, backgroundColor: COLORS.primary },
});
