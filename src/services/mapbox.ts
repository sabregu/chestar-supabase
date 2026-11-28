import Mapbox from '@rnmapbox/maps';

const token = process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '';

export const MAPBOX_TOKEN_CONFIGURED = token.startsWith('pk.');

Mapbox.setAccessToken(token);
// Sin telemetría: la app es 100% local para un único usuario.
Mapbox.setTelemetryEnabled(false);

/** Estilo con fuente "composite" (capa "building") para extruir edificios 3D. */
export const MAP_STYLE_URL = Mapbox.StyleURL.Street;

export default Mapbox;
