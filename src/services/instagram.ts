/**
 * Compartir EXCLUSIVAMENTE en Instagram (Historias o Feed/Reels).
 * No se usa el menú genérico de compartir del sistema.
 */
import { Linking } from 'react-native';
import Share from 'react-native-share';

export const INSTAGRAM_PACKAGE = 'com.instagram.android';
export type InstagramTarget = 'stories' | 'feed';

const FACEBOOK_APP_ID = process.env.EXPO_PUBLIC_FACEBOOK_APP_ID ?? '';

export class InstagramNotInstalledError extends Error {
  constructor() {
    super('Instagram no está instalado en este teléfono.');
    this.name = 'InstagramNotInstalledError';
  }
}

export async function isInstagramInstalled(): Promise<boolean> {
  try {
    const { isInstalled } = await Share.isPackageInstalled(INSTAGRAM_PACKAGE);
    if (isInstalled) return true;
  } catch {
    // seguimos con Linking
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

export function hasFacebookAppId(): boolean {
  return FACEBOOK_APP_ID.length > 0;
}

type ShareSingleOptions = Parameters<typeof Share.shareSingle>[0];

export async function shareVideoToInstagram(videoUri: string, target: InstagramTarget): Promise<void> {
  if (!(await isInstagramInstalled())) throw new InstagramNotInstalledError();

  const uri = videoUri.startsWith('file://') ? videoUri : `file://${videoUri}`;

  const options: ShareSingleOptions =
    target === 'stories'
      ? ({
          social: Share.Social.INSTAGRAM_STORIES,
          appId: FACEBOOK_APP_ID,
          backgroundVideo: uri,
        } as ShareSingleOptions)
      : ({
          social: Share.Social.INSTAGRAM,
          url: uri,
          type: 'video/mp4',
        } as ShareSingleOptions);

  try {
    await Share.shareSingle(options);
  } catch (e: unknown) {
    // El usuario cerró Instagram sin publicar: no es un error real.
    const message = e instanceof Error ? e.message : String(e);
    if (/cancel|dismiss/i.test(message)) return;
    throw e;
  }
}
