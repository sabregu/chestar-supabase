/**
 * Catálogo de presets de avatares 3D (Persona + Perro).
 * Conecta el modelo human_walker.glb generado en Blender con Map3DView y el selector M3.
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
  modelScale: [number, number, number];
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
  modelScale: [number, number, number];
}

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
    assetRelativePath: 'models/humans/human_walker.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/human_walker.glb'),
    modelScale: [5.5, 5.5, 5.5],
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
    assetRelativePath: 'models/humans/human_walker.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/human_walker.glb'),
    modelScale: [5.5, 5.5, 5.5],
  },
  {
    id: 'human-casual',
    name: 'Paseante Casual',
    subtitle: 'Remera azul y jean',
    emoji: '🚶',
    shirtColor: '#3B66B8',
    pantsColor: '#6E5D38',
    skinColor: '#E6C596',
    hairColor: '#1E1E24',
    shoeColor: '#23252A',
    assetRelativePath: 'models/humans/human_walker.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/human_walker.glb'),
    modelScale: [5.5, 5.5, 5.5],
  },
  {
    id: 'human-hoodie',
    name: 'Estilo Hoodie',
    subtitle: 'Buzo violeta oversize',
    emoji: '🧑‍🦱',
    shirtColor: '#7A3DC7',
    pantsColor: '#292933',
    skinColor: '#DBA37A',
    hairColor: '#1A1A1F',
    assetRelativePath: 'models/humans/hoodie.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/hoodie.glb'),
    modelScale: [5.5, 5.5, 5.5],
  },
  {
    id: 'human-explorer',
    name: 'Explorador de Plazas',
    subtitle: 'Chaleco verde outdoor',
    emoji: '🧢',
    shirtColor: '#2E9E61',
    pantsColor: '#755C3D',
    skinColor: '#F0BF99',
    hairColor: '#D9AD3D',
    assetRelativePath: 'models/humans/explorer.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/humans/explorer.glb'),
    modelScale: [5.5, 5.5, 5.5],
  },
];

export const DOG_AVATARS: DogAvatarPreset[] = [
  {
    id: 'dog-golden',
    name: 'Golden / Labrador',
    breed: 'Dorado energético',
    emoji: '🦮',
    coatColor: '#EBAD42',
    accentColor: '#D6942E',
    collarColor: '#DB293D',
    bodyLengthRatio: 1.05,
    bodyHeightRatio: 1.05,
    assetRelativePath: 'models/dogs/golden.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/dogs/golden.glb'),
    modelScale: [5.8, 5.8, 5.8],
  },
  {
    id: 'dog-bulldog',
    name: 'Frenchie / Bulldog',
    breed: 'Compacto y curioso',
    emoji: '🐶',
    coatColor: '#E0D6C7',
    accentColor: '#524238',
    collarColor: '#2985E0',
    bodyLengthRatio: 0.85,
    bodyHeightRatio: 0.88,
    assetRelativePath: 'models/dogs/bulldog.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/dogs/bulldog.glb'),
    modelScale: [5.6, 5.6, 5.6],
  },
  {
    id: 'dog-husky',
    name: 'Husky / Border',
    breed: 'Pelaje bicolor',
    emoji: '🐺',
    coatColor: '#5C6675',
    accentColor: '#EBF0F5',
    collarColor: '#FF763B',
    bodyLengthRatio: 1.08,
    bodyHeightRatio: 1.08,
    assetRelativePath: 'models/dogs/husky.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/dogs/husky.glb'),
    modelScale: [5.8, 5.8, 5.8],
  },
  {
    id: 'dog-dachshund',
    name: 'Salchicha / Mestizo',
    breed: 'Bajito y alargado',
    emoji: '🐕',
    coatColor: '#854724',
    accentColor: '#61331A',
    collarColor: '#33B86B',
    bodyLengthRatio: 1.32,
    bodyHeightRatio: 0.72,
    assetRelativePath: 'models/dogs/dachshund.glb',
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    modelAsset: require('../../assets/models/dogs/dachshund.glb'),
    modelScale: [5.8, 5.8, 5.8],
  },
];

export const DEFAULT_AVATARS: SelectedAvatars = {
  humanId: 'human-walker',
  dogId: DOG_AVATARS[0].id,
};

export function getHumanAvatar(id?: string | null): HumanAvatarPreset {
  return HUMAN_AVATARS.find((h) => h.id === id) ?? HUMAN_AVATARS[0];
}

export function getDogAvatar(id?: string | null): DogAvatarPreset {
  return DOG_AVATARS.find((d) => d.id === id) ?? DOG_AVATARS[0];
}

const resolvedGlbCache = new Map<string, string>();

export async function resolveAvatarGlbUri(
  preset: HumanAvatarPreset | DogAvatarPreset,
): Promise<string> {
  const cacheKey = `${preset.id}:${preset.assetRelativePath}`;
  const cached = resolvedGlbCache.get(cacheKey);
  if (cached) return cached;

  const modelsDir = `${FileSystem.documentDirectory}models/`;
  await FileSystem.makeDirectoryAsync(modelsDir, { intermediates: true }).catch(() => undefined);
  const fileName = preset.assetRelativePath.replace(/\//g, '_');
  const destUri = `${modelsDir}${fileName}`;

  const existing = await FileSystem.getInfoAsync(destUri);
  if (existing.exists) {
    resolvedGlbCache.set(cacheKey, destUri);
    return destUri;
  }

  try {
    await FileSystem.copyAsync({
      from: `${FileSystem.bundleDirectory ?? 'asset:///'}${preset.assetRelativePath}`,
      to: destUri,
    });
    const check = await FileSystem.getInfoAsync(destUri);
    if (check.exists) {
      resolvedGlbCache.set(cacheKey, destUri);
      return destUri;
    }
  } catch {
    // Fallback a Metro / Image.resolveAssetSource
  }

  const assetSource = Image.resolveAssetSource(preset.modelAsset);
  if (assetSource?.uri) {
    if (assetSource.uri.startsWith('http://') || assetSource.uri.startsWith('https://')) {
      await FileSystem.downloadAsync(assetSource.uri, destUri);
      resolvedGlbCache.set(cacheKey, destUri);
      return destUri;
    }
    if (assetSource.uri.startsWith('file://')) {
      await FileSystem.copyAsync({ from: assetSource.uri, to: destUri });
      resolvedGlbCache.set(cacheKey, destUri);
      return destUri;
    }
    return assetSource.uri;
  }

  return destUri;
}
