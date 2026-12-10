/**
 * Catálogo de presets de avatares 3D animados (1 Persona 3D + 1 Perro 3D de Blender con correa).
 * Conecta persona_final.glb y perro_final.glb (normalizados desde ~/Blender/*.blend) con Map3DView y RecapStage.
 */
import * as FileSystem from 'expo-file-system/legacy';
import { Image } from 'react-native';

export interface HumanAvatarPreset {
  id: string;
  name: string;
  subtitle: string;
  emoji: string;
  shirtColor: string;
  pantsColor: string;
  skinColor: string;
  hairColor: string;
  shoeColor?: string;
  assetRelativePath: string;
  modelAsset: number;
  /** Secuencia de poses horneadas desde persona_final.blend (ArmatureAction) para reproducción real en Mapbox 3D */
  animationFrames: number[];
  modelScale: [number, number, number];
  /** Ajuste angular (grados en eje Z) para alinear el frente del modelo (+Y) con el bearing */
  rotationOffset: number;
}

export interface DogAvatarPreset {
  id: string;
  name: string;
  breed: string;
  emoji: string;
  coatColor: string;
  accentColor: string;
  collarColor: string;
  bodyLengthRatio: number;
  bodyHeightRatio: number;
  assetRelativePath: string;
  modelAsset: number;
  /** Secuencia de poses horneadas desde perro_final.blend (Trote_Cola_Loop) para reproducción real en Mapbox 3D */
  animationFrames: number[];
  modelScale: [number, number, number];
  /** Ajuste angular (grados en eje Z) para alinear el frente del modelo (+Y) con el bearing */
  rotationOffset: number;
}

/* eslint-disable @typescript-eslint/no-require-imports */
export const HUMAN_ANIM_FRAMES: number[] = [
  require('../../assets/models/humans/frames/persona_f00.glb'),
  require('../../assets/models/humans/frames/persona_f01.glb'),
  require('../../assets/models/humans/frames/persona_f02.glb'),
  require('../../assets/models/humans/frames/persona_f03.glb'),
  require('../../assets/models/humans/frames/persona_f04.glb'),
  require('../../assets/models/humans/frames/persona_f05.glb'),
  require('../../assets/models/humans/frames/persona_f06.glb'),
  require('../../assets/models/humans/frames/persona_f07.glb'),
  require('../../assets/models/humans/frames/persona_f08.glb'),
  require('../../assets/models/humans/frames/persona_f09.glb'),
  require('../../assets/models/humans/frames/persona_f10.glb'),
  require('../../assets/models/humans/frames/persona_f11.glb'),
];

export const DOG_ANIM_FRAMES: number[] = [
  require('../../assets/models/dogs/frames/perro_f00.glb'),
  require('../../assets/models/dogs/frames/perro_f01.glb'),
  require('../../assets/models/dogs/frames/perro_f02.glb'),
  require('../../assets/models/dogs/frames/perro_f03.glb'),
  require('../../assets/models/dogs/frames/perro_f04.glb'),
  require('../../assets/models/dogs/frames/perro_f05.glb'),
  require('../../assets/models/dogs/frames/perro_f06.glb'),
  require('../../assets/models/dogs/frames/perro_f07.glb'),
  require('../../assets/models/dogs/frames/perro_f08.glb'),
  require('../../assets/models/dogs/frames/perro_f09.glb'),
  require('../../assets/models/dogs/frames/perro_f10.glb'),
  require('../../assets/models/dogs/frames/perro_f11.glb'),
];
/* eslint-enable @typescript-eslint/no-require-imports */

export interface SelectedAvatars {
  humanId: string;
  dogId: string;
}

export const HUMAN_AVATARS: HumanAvatarPreset[] = [
  {
    id: 'human-walker',
    name: 'Walker Atlético',
    subtitle: 'Musculosa azul Francia y pantalón oliva',
    emoji: '🚶‍♂️',
    shirtColor: '#3B66B8',
    pantsColor: '#6E5D38',
    skinColor: '#E6C596',
    hairColor: '#1E1E24',
    shoeColor: '#23252A',
    assetRelativePath: 'models/humans/persona_final.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/persona_final.glb'),
    animationFrames: HUMAN_ANIM_FRAMES,
    modelScale: [8.8, 8.8, 8.8],
    rotationOffset: 0,
  },
  {
    id: 'human-runner',
    name: 'Runner Urbano',
    subtitle: 'Musculosa azul Francia (Human Walker 3D)',
    emoji: '🏃',
    shirtColor: '#3B66B8',
    pantsColor: '#6E5D38',
    skinColor: '#E6C596',
    hairColor: '#1E1E24',
    shoeColor: '#23252A',
    assetRelativePath: 'models/humans/persona_final.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/persona_final.glb'),
    animationFrames: HUMAN_ANIM_FRAMES,
    modelScale: [8.8, 8.8, 8.8],
    rotationOffset: 0,
  },
  {
    id: 'human-casual',
    name: 'Paseante Casual',
    subtitle: 'Musculosa azul Francia (Human Walker 3D)',
    emoji: '🚶',
    shirtColor: '#3B66B8',
    pantsColor: '#6E5D38',
    skinColor: '#E6C596',
    hairColor: '#1E1E24',
    shoeColor: '#23252A',
    assetRelativePath: 'models/humans/persona_final.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/persona_final.glb'),
    animationFrames: HUMAN_ANIM_FRAMES,
    modelScale: [8.8, 8.8, 8.8],
    rotationOffset: 0,
  },
  {
    id: 'human-hoodie',
    name: 'Estilo Hoodie',
    subtitle: 'Human Walker 3D',
    emoji: '🧑‍🦱',
    shirtColor: '#3B66B8',
    pantsColor: '#6E5D38',
    skinColor: '#E6C596',
    hairColor: '#1E1E24',
    shoeColor: '#23252A',
    assetRelativePath: 'models/humans/persona_final.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/persona_final.glb'),
    animationFrames: HUMAN_ANIM_FRAMES,
    modelScale: [8.8, 8.8, 8.8],
    rotationOffset: 0,
  },
  {
    id: 'human-explorer',
    name: 'Explorador de Plazas',
    subtitle: 'Human Walker 3D',
    emoji: '🧢',
    shirtColor: '#3B66B8',
    pantsColor: '#6E5D38',
    skinColor: '#E6C596',
    hairColor: '#1E1E24',
    shoeColor: '#23252A',
    assetRelativePath: 'models/humans/persona_final.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/persona_final.glb'),
    animationFrames: HUMAN_ANIM_FRAMES,
    modelScale: [8.8, 8.8, 8.8],
    rotationOffset: 0,
  },
];

export const DOG_AVATARS: DogAvatarPreset[] = [
  {
    id: 'dog-golden',
    name: 'Chester (Blender 3D)',
    breed: 'Marrón café claro, pecho blanco y hocico negro',
    emoji: '🐕',
    coatColor: '#C89D7C',
    accentColor: '#F5EFE6',
    collarColor: '#E11D48',
    bodyLengthRatio: 1.05,
    bodyHeightRatio: 1.05,
    assetRelativePath: 'models/dogs/perro_final.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/dogs/perro_final.glb'),
    animationFrames: DOG_ANIM_FRAMES,
    modelScale: [10.2, 10.2, 10.2],
    rotationOffset: 0,
  },
  {
    id: 'dog-bulldog',
    name: 'Chester Bandana (Blender 3D)',
    breed: 'Pañuelo rojo y correa activa',
    emoji: '🐶',
    coatColor: '#C89D7C',
    accentColor: '#F5EFE6',
    collarColor: '#E11D48',
    bodyLengthRatio: 1.05,
    bodyHeightRatio: 1.05,
    assetRelativePath: 'models/dogs/perro_final.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/dogs/perro_final.glb'),
    animationFrames: DOG_ANIM_FRAMES,
    modelScale: [10.2, 10.2, 10.2],
    rotationOffset: 0,
  },
  {
    id: 'dog-husky',
    name: 'Chester Deportivo (Blender 3D)',
    breed: 'Arnés reflectante',
    emoji: '🐕‍🦺',
    coatColor: '#C89D7C',
    accentColor: '#F5EFE6',
    collarColor: '#FF763B',
    bodyLengthRatio: 1.05,
    bodyHeightRatio: 1.05,
    assetRelativePath: 'models/dogs/perro_final.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/dogs/perro_final.glb'),
    animationFrames: DOG_ANIM_FRAMES,
    modelScale: [10.2, 10.2, 10.2],
    rotationOffset: 0,
  },
  {
    id: 'dog-dachshund',
    name: 'Chester Aventura (Blender 3D)',
    breed: 'Explorador de parques',
    emoji: '🦮',
    coatColor: '#C89D7C',
    accentColor: '#F5EFE6',
    collarColor: '#10B981',
    bodyLengthRatio: 1.05,
    bodyHeightRatio: 1.05,
    assetRelativePath: 'models/dogs/perro_final.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/dogs/perro_final.glb'),
    animationFrames: DOG_ANIM_FRAMES,
    modelScale: [10.2, 10.2, 10.2],
    rotationOffset: 0,
  },
];

export const DEFAULT_AVATARS: SelectedAvatars = {
  humanId: 'human-walker',
  dogId: 'dog-golden',
};

export function getHumanAvatar(id?: string | null): HumanAvatarPreset {
  return HUMAN_AVATARS.find((h) => h.id === id) ?? HUMAN_AVATARS[0];
}

export function getDogAvatar(id?: string | null): DogAvatarPreset {
  return DOG_AVATARS.find((d) => d.id === id) ?? DOG_AVATARS[0];
}

const resolvedGlbCache = new Map<string, Promise<string | number>>();

/**
 * Resuelve cualquier asset `.glb` (`require(...)`) a una URI `file:///.../*.glb`
 * cuando corre con Metro (Dev Client), porque Metro sirve URLs sin extensión `.glb`
 * (`/assets/?unstable_path=...`) que Mapbox Core v11 rechaza con "Unknown model file type".
 */
export function resolveGlbModelAsset(
  modelAsset: number,
  fileName: string,
): Promise<string | number> {
  const safeName = fileName.endsWith('.glb') ? fileName : `${fileName}.glb`;
  const cacheKey = `v7:${safeName}`;
  const existingPromise = resolvedGlbCache.get(cacheKey);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<string | number> => {
    const assetSource = Image.resolveAssetSource(modelAsset);
    const uri = assetSource?.uri ?? '';

    // En build release empaquetado con asset://...glb o file://...glb directo
    if (
      (uri.startsWith('asset://') || uri.startsWith('file://')) &&
      uri.split('?')[0].toLowerCase().endsWith('.glb')
    ) {
      return uri;
    }

    const modelsDir = `${FileSystem.documentDirectory}models_v7/`;
    await FileSystem.makeDirectoryAsync(modelsDir, { intermediates: true }).catch(() => undefined);
    const destUri = `${modelsDir}${safeName}`;

    const info = await FileSystem.getInfoAsync(destUri).catch(() => ({ exists: false }));
    if (info.exists && 'size' in info && (info.size ?? 0) > 100) {
      return destUri;
    }

    if (uri.startsWith('http://') || uri.startsWith('https://')) {
      const dl = await FileSystem.downloadAsync(uri, destUri);
      if (dl.status >= 200 && dl.status < 300) {
        return dl.uri;
      }
      throw new Error(`No se pudo descargar ${safeName} (HTTP ${dl.status})`);
    }

    if (uri.startsWith('file://')) {
      await FileSystem.copyAsync({ from: uri, to: destUri });
      return destUri;
    }

    return modelAsset;
  })().catch((err) => {
    resolvedGlbCache.delete(cacheKey);
    throw err;
  });

  resolvedGlbCache.set(cacheKey, task);
  return task;
}

export async function resolveAvatarGlbUri(
  preset: HumanAvatarPreset | DogAvatarPreset,
): Promise<string> {
  const fileName = preset.assetRelativePath.replace(/\//g, '_');
  const resolved = await resolveGlbModelAsset(preset.modelAsset, fileName);
  return typeof resolved === 'string' ? resolved : fileName;
}
