/**
 * Compartir EXCLUSIVAMENTE en Instagram mediante react-native-share
 * sin depender de FACEBOOK_APP_ID.
 * No se usa el menú genérico de compartir del sistema.
 */
import * as FileSystem from 'expo-file-system/legacy';
import { Linking } from 'react-native';
import Share, { type ShareSingleOptions, type Social } from 'react-native-share';

export const INSTAGRAM_PACKAGE = 'com.instagram.android';

export class InstagramNotInstalledError extends Error {
  constructor() {
    super('Instagram no está instalado en este teléfono.');
    this.name = 'InstagramNotInstalledError';
  }
}

export class VideoFileError extends Error {
  constructor(message = 'No se encontró el archivo de video (.mp4) para compartir.') {
    super(message);
    this.name = 'VideoFileError';
  }
}

export async function isInstagramInstalled(): Promise<boolean> {
  try {
    const { isInstalled } = await Share.isPackageInstalled(INSTAGRAM_PACKAGE);
    if (isInstalled) return true;
  } catch {
    // fallback con Linking
  }
  try {
    return await Linking.canOpenURL('instagram://app');
  } catch {
    return false;
  }
}

export function openInstagramInStore() {
  Linking.openURL(`market://details?id=${INSTAGRAM_PACKAGE}`).catch(() =>
    Linking.openURL(`https://play.google.com/store/apps/details?id=${INSTAGRAM_PACKAGE}`),
  );
}

export async function shareVideoToInstagram(videoUri: string): Promise<void> {
  if (!videoUri || !videoUri.trim()) {
    throw new VideoFileError();
  }

  const sourceUri = videoUri.startsWith('file://') ? videoUri : `file://${videoUri}`;

  const info = await FileSystem.getInfoAsync(sourceUri);
  if (!info.exists) {
    throw new VideoFileError('El archivo de video ya no existe en el almacenamiento local. Volvé a generarlo.');
  }

  if (!(await isInstagramInstalled())) {
    throw new InstagramNotInstalledError();
  }

  // Copiamos el MP4 a cacheDirectory para que FileProvider (com.sabregu.paseorecap.rnshare.fileprovider)
  // genere siempre un content:// URI válido con permisos de lectura para Instagram.
  const shareCacheUri = `${FileSystem.cacheDirectory}paseo-recap-share.mp4`;
  await FileSystem.deleteAsync(shareCacheUri, { idempotent: true }).catch(() => undefined);
  await FileSystem.copyAsync({ from: sourceUri, to: shareCacheUri });

  const options: ShareSingleOptions = {
    social: Share.Social.INSTAGRAM as Social.Instagram,
    url: shareCacheUri,
    type: 'video/mp4',
    forceDialog: false,
    useInternalStorage: true,
  };

  try {
    await Share.shareSingle(options);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    if (/cancel|dismiss/i.test(message)) return;
    throw e;
  }
}
