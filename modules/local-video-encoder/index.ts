import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

export interface EncoderStartOptions {
  /** Ruta absoluta (con o sin "file://") del .mp4 de salida. */
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  bitRate: number;
}

export interface EncoderStartResult {
  /** Resolución real elegida (puede caer a 720x1280 si el encoder no soporta 1080x1920). */
  width: number;
  height: number;
  outputPath: string;
}

interface LocalVideoEncoderNative {
  isSupported(): boolean;
  start(options: EncoderStartOptions): Promise<EncoderStartResult>;
  /** Captura la vista (por react tag) y la codifica como el siguiente cuadro. Devuelve el total de cuadros. */
  appendFrameFromView(viewTag: number): Promise<number>;
  /** Cierra el MP4 y devuelve su URI "file://…". */
  finish(): Promise<string>;
  cancel(): Promise<void>;
}

const native =
  Platform.OS === 'android' ? requireOptionalNativeModule<LocalVideoEncoderNative>('LocalVideoEncoder') : null;

function ensureNative(): LocalVideoEncoderNative {
  if (!native) {
    throw new Error(
      'El módulo nativo LocalVideoEncoder no está disponible. Generá un development build (npx expo run:android).',
    );
  }
  return native;
}

const LocalVideoEncoder = {
  isAvailable(): boolean {
    return !!native && native.isSupported();
  },
  start(options: EncoderStartOptions) {
    return ensureNative().start(options);
  },
  appendFrameFromView(viewTag: number) {
    return ensureNative().appendFrameFromView(viewTag);
  },
  finish() {
    return ensureNative().finish();
  },
  cancel() {
    return native ? native.cancel() : Promise.resolve();
  },
};

export default LocalVideoEncoder;
