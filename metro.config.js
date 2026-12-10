const fs = require('fs');
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

for (const ext of ['glb', 'gltf']) {
  if (!config.resolver.assetExts.includes(ext)) {
    config.resolver.assetExts.push(ext);
  }
}

// Sirve archivos .glb con URL limpia terminada en .glb en Dev Client:
// http://127.0.0.1:8081/glb-models/humans/persona_final.glb
// (RNMBXModels.kt elimina query params de Metro y rompe file:/// en Dev Client).
const MODELS_ROOT = path.resolve(__dirname, 'assets/models');
const prevEnhance = config.server?.enhanceMiddleware;

config.server = {
  ...config.server,
  enhanceMiddleware: (middleware, metroServer) => {
    const base = prevEnhance ? prevEnhance(middleware, metroServer) : middleware;
    return (req, res, next) => {
      if (req.url && req.url.startsWith('/glb-models/')) {
        const cleanRel = decodeURIComponent(req.url.split('?')[0].replace(/^\/glb-models\//, ''));
        const absPath = path.resolve(MODELS_ROOT, cleanRel);
        if (absPath.startsWith(MODELS_ROOT) && fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
          res.setHeader('Content-Type', 'model/gltf-binary');
          res.setHeader('Cache-Control', 'public, max-age=3600');
          fs.createReadStream(absPath).pipe(res);
          return;
        }
        res.statusCode = 404;
        res.end('Model not found');
        return;
      }
      return base(req, res, next);
    };
  },
};

module.exports = config;
