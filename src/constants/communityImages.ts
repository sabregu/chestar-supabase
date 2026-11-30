import type { ImageSourcePropType } from 'react-native';

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const CHESTER_PHOTO = require('../../assets/demo/photo1.jpg');
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const LUNA_PHOTO = require('../../assets/demo/photo2.jpg');
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const ROCCO_PHOTO = require('../../assets/demo/photo3.jpg');
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const KIRA_PHOTO = require('../../assets/demo/photo2.jpg');

export function getCommunityDogImage(
  keyOrUserId: string,
  customUri?: string | null,
): ImageSourcePropType {
  if (customUri && customUri.trim().length > 0) {
    return { uri: customUri };
  }
  switch (keyOrUserId) {
    case 'user_seba':
    case 'chester':
      return CHESTER_PHOTO;
    case 'user_vale':
    case 'luna':
      return LUNA_PHOTO;
    case 'user_mateo':
    case 'rocco':
      return ROCCO_PHOTO;
    case 'user_cami':
    case 'kira':
      return KIRA_PHOTO;
    default:
      return CHESTER_PHOTO;
  }
}

export function getCommunityAccentColor(userId: string): string {
  switch (userId) {
    case 'user_seba':
      return '#FF6D24';
    case 'user_vale':
      return '#9D4EDD';
    case 'user_mateo':
      return '#38BDF8';
    case 'user_cami':
      return '#F59E0B';
    default:
      return '#FF6D24';
  }
}
