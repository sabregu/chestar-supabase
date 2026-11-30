/**
 * Expo Config Plugin: configuración nativa Android de Paseo Recap.
 *
 * Garantiza en AndroidManifest.xml:
 *  1. Permisos de ubicación (incl. segundo plano), foreground service de ubicación,
 *     cámara y notificaciones.
 *  2. Bloque <queries> para que react-native-share / Linking detecten Instagram
 *     en Android 11+ (package visibility).
 *  3. Que el servicio de ubicación de expo-location declare
 *     android:foregroundServiceType="location" (obligatorio en Android 14+).
 */
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');

const REQUIRED_PERMISSIONS = [
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_BACKGROUND_LOCATION',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION',
  'android.permission.CAMERA',
  'android.permission.POST_NOTIFICATIONS',
];

const INSTAGRAM_PACKAGE = 'com.instagram.android';
const LOCATION_SERVICE = 'expo.modules.location.services.LocationTaskService';

function ensurePermissions(manifest) {
  manifest['uses-permission'] = manifest['uses-permission'] || [];
  const existing = new Set(manifest['uses-permission'].map((p) => p.$ && p.$['android:name']));
  for (const permission of REQUIRED_PERMISSIONS) {
    if (!existing.has(permission)) {
      manifest['uses-permission'].push({ $: { 'android:name': permission } });
    }
  }
}

function hasIntent(queries, predicate) {
  return (queries.intent || []).some(predicate);
}

function ensureQueries(manifest) {
  manifest.queries = manifest.queries || [];
  if (manifest.queries.length === 0) manifest.queries.push({});
  const queries = manifest.queries[0];

  // <package android:name="com.instagram.android" />
  queries.package = queries.package || [];
  if (!queries.package.some((p) => p.$ && p.$['android:name'] === INSTAGRAM_PACKAGE)) {
    queries.package.push({ $: { 'android:name': INSTAGRAM_PACKAGE } });
  }

  queries.intent = queries.intent || [];

  // Intent de Instagram Stories (com.instagram.share.ADD_TO_STORY)
  const storyAction = 'com.instagram.share.ADD_TO_STORY';
  if (
    !hasIntent(queries, (i) =>
      (i.action || []).some((a) => a.$ && a.$['android:name'] === storyAction),
    )
  ) {
    queries.intent.push({ action: [{ $: { 'android:name': storyAction } }] });
  }

  // Esquema instagram:// para Linking.canOpenURL
  if (
    !hasIntent(queries, (i) =>
      (i.data || []).some((d) => d.$ && d.$['android:scheme'] === 'instagram'),
    )
  ) {
    queries.intent.push({
      action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
      data: [{ $: { 'android:scheme': 'instagram' } }],
    });
  }
}

function ensureLocationForegroundService(androidManifest) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(androidManifest);
  app.service = app.service || [];
  let service = app.service.find((s) => s.$ && s.$['android:name'] === LOCATION_SERVICE);
  if (!service) {
    service = { $: { 'android:name': LOCATION_SERVICE, 'android:exported': 'false' } };
    app.service.push(service);
  }
  service.$['android:foregroundServiceType'] = 'location';
}

function withAndroidConfig(config) {
  config = withAndroidManifest(config, (cfg) => {
    const androidManifest = cfg.modResults;
    ensurePermissions(androidManifest.manifest);
    ensureQueries(androidManifest.manifest);
    ensureLocationForegroundService(androidManifest);
    return cfg;
  });

  // Garantiza que FileProvider de react-native-share exponga tanto cacheDir como filesDir (documentDirectory)
  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const xmlDir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(xmlDir, 'share_download_paths.xml'),
        `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="rnshare1" path="Download/" />
    <cache-path name="rnshare2" path="/" />
    <files-path name="rnshare3" path="/" />
    <external-cache-path name="rnshare4" path="/" />
    <external-files-path name="rnshare5" path="/" />
</paths>
`,
      );
      return cfg;
    },
  ]);

  return config;
}

module.exports = withAndroidConfig;
