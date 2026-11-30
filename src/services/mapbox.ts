import Mapbox from '@rnmapbox/maps';

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '';

export const MAPBOX_TOKEN_CONFIGURED = token.startsWith('pk.');

Mapbox.setAccessToken(token);
// Sin telemetría: la app es 100% local para un único usuario.
Mapbox.setTelemetryEnabled(false);

/** Estilo 3D Mapbox Standard con edificios 3D, árboles, monumentos e iluminación 3D nativa. */
export const MAP_STYLE_URL = 'mapbox://styles/mapbox/standard';

export default Mapbox;
