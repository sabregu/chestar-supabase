# Paseo Recap 🐾

Aplicación móvil Android **offline-first** en **React Native + Expo (`expo-dev-client`) + TypeScript** para registrar paseos con tu perro, disparar avisos de foto sorpresa cada **3–5 minutos**, georreferenciar cada foto y renderizar localmente en el teléfono un video vertical **9:16 (1080×1920 MP4 H.264)** sobre un **mapa 3D** con edificios e inclinación de cámara, listo para compartir **exclusivamente en Instagram**.

---

## Arquitectura del Proyecto

```
paseo-recap/
├── app/                          # Rutas con Expo Router
│   ├── _layout.tsx               # Stack + observer de deep link desde notificación
│   ├── index.tsx                 # Inicio ("Iniciar Paseo") + historial cronológico SQLite
│   ├── active-walk.tsx           # Paseo activo: cronómetro, distancia, fotos y aviso activo
│   ├── camera.tsx                # Cámara (expo-camera) + guardado en FileSystem + SQLite
│   ├── recap/[walkId].tsx        # RecapGeneratorScreen: mapa 3D (9:16) + codificación MP4
│   └── walk/[id].tsx             # Previsualización en loop + botón único "Compartir en Instagram"
├── modules/
│   └── local-video-encoder/      # Módulo nativo Expo en Kotlin (MediaCodec + MediaMuxer)
│       ├── expo-module.config.json
│       ├── index.ts
│       └── android/src/main/java/expo/modules/localvideoencoder/
│           ├── H264FrameEncoder.kt
│           └── LocalVideoEncoderModule.kt
├── plugins/
│   └── withAndroidConfig.js      # Config Plugin: permisos, <queries> Instagram y foregroundServiceType
└── src/
    ├── components/
    │   ├── Map3DView.tsx         # Wrapper de Mapbox.MapView con textureView={true}
    │   ├── PrimaryButton.tsx
    │   └── RecapStage.tsx        # Escenario 9:16 compuesto (Mapa 3D + edificios + ruta + tarjetas)
    ├── db/
    │   └── database.ts           # Capa SQLite: walks, route_points, walk_photos
    ├── recap/
    │   └── choreography.ts       # Coreografía cuadro a cuadro (cámara, zoom en fotos, tarjeta 1.5 s)
    ├── services/
    │   ├── instagram.ts          # react-native-share exclusivo para Instagram Stories / Feed
    │   ├── mapbox.ts             # Inicialización @rnmapbox/maps sin telemetría
    │   ├── notifications.ts      # Canal Android MAX importance
    │   ├── photoScheduler.ts     # Intervalo aleatorio 180-300 s + expiración de 90 s
    │   └── tracking.ts           # Foreground service GPS cada 4 s
    ├── tasks/
    │   └── locationTask.ts       # TaskManager + filtro anti-ruido (accuracy <= 20 m, dist >= 3 m)
    └── utils/
        ├── format.ts
        └── geo.ts                # Haversine, rumbo e interpolación sobre polilínea
```

---

## Requisitos Previos

1. **Node.js 20+** y **Android Studio / Android SDK** (API 26+ / Android 8.0+).
2. **Token de Mapbox** (plan gratuito):
   * Crear cuenta en <https://account.mapbox.com/>.
   * Copiar el **Public Token (`pk.*`)** para `EXPO_PUBLIC_MAPBOX_TOKEN`.
   * Crear un **Secret Token (`sk.*`)** con el scope `DOWNLOADS:READ` para que Gradle descargue el SDK nativo de Mapbox (`RNMAPBOX_MAPS_DOWNLOAD_TOKEN`).
3. **Facebook App ID** (gratuito, requerido por Meta cuando se comparte a **Instagram Stories**):
   * Crear una app en <https://developers.facebook.com/apps/> y copiar el **App ID** en `EXPO_PUBLIC_FACEBOOK_APP_ID`.
   * *(Para compartir a Feed/Reels con `Share.Social.INSTAGRAM` no es obligatorio).*

---

## Configuración y Compilación (Development Build)

> **Importante:** Esta app utiliza módulos nativos (`@rnmapbox/maps`, `react-native-share`, foreground service de `expo-location` y el módulo Kotlin `local-video-encoder`), por lo que **no se ejecuta en Expo Go**. Debe compilarse con `expo-dev-client`.

1. **Instalar dependencias:**
   ```bash
   npm install
   ```

2. **Configurar variables de entorno:**
   ```bash
   cp .env.example .env
   ```
   Editar `.env` con tus claves:
   ```dotenv
   EXPO_PUBLIC_MAPBOX_TOKEN=pk.tu_token_publico
   EXPO_PUBLIC_FACEBOOK_APP_ID=123456789012345
   ```
   Y exportar el token de descarga de Mapbox para Gradle:
   ```bash
   export RNMAPBOX_MAPS_DOWNLOAD_TOKEN=sk.tu_token_secreto_con_downloads_read
   ```

3. **Generar el proyecto nativo Android y verificar `AndroidManifest.xml`:**
   ```bash
   npx expo prebuild --platform android --clean
   ```
   El plugin `./plugins/withAndroidConfig.js` inyecta automáticamente:
   * Permisos: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `CAMERA`, `POST_NOTIFICATIONS`.
   * Bloque `<queries>` con `<package android:name="com.instagram.android" />`.
   * Servicio `LocationTaskService` con `android:foregroundServiceType="location"`.

4. **Compilar e instalar en un teléfono Android físico conectado por USB:**
   ```bash
   npx expo run:android
   ```
