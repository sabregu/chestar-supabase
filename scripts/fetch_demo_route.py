#!/usr/bin/env python3
import json
import os
import urllib.parse
import urllib.request

env_path = "/home/Sabregu/paseo-recap/.env"
token = ""
if os.path.exists(env_path):
    with open(env_path) as f:
        for line in f:
            line = line.strip()
            if line.startswith("EXPO_PUBLIC_MAPBOX_TOKEN="):
                token = line.split("=", 1)[1].strip().strip('"').strip("'")

assert token.startswith("pk."), "Missing EXPO_PUBLIC_MAPBOX_TOKEN in .env"

# Puntos GPS crudos simulando el paseo desde Jerónimo Salguero 319 (Almagro)
# subiendo por Jerónimo Salguero hasta Av. Córdoba y regresando por Salguero + Plaza Almagro hasta Salguero 319.
raw_waypoints = [
    # Salida: Jerónimo Salguero 319 (entre Tte. Gral. J. D. Perón y Sarmiento, frente a Plaza Almagro)
    [-58.41984, -34.60618],
    [-58.41968, -34.60562],
    # Salguero y Sarmiento (esquina NE de Plaza Almagro)
    [-58.41951, -34.60506],
    [-58.41928, -34.60422],
    # Salguero y Av. Corrientes (Salguero 600) - Foto 1
    [-58.41902, -34.60332],
    [-58.41876, -34.60242],
    # Salguero y Guardia Vieja (Salguero 700)
    [-58.41850, -34.60153],
    # Salguero y Humahuaca (Salguero 800)
    [-58.41824, -34.60062],
    # Salguero y Lavalle (Salguero 900)
    [-58.41797, -34.59971],
    # Salguero y Tucumán (Salguero 1000)
    [-58.41771, -34.59881],
    # Salguero y Av. Córdoba (Salguero 1100 / 1200) - Foto 2
    [-58.41736, -34.59758],
    # Vuelta hacia el sur por Jerónimo Salguero
    [-58.41770, -34.59880],
    [-58.41796, -34.59970],
    [-58.41823, -34.60061],
    [-58.41849, -34.60152],
    [-58.41901, -34.60331],
    # Al llegar a Sarmiento, entra a recorrer Plaza Almagro (espacio verde entre Salguero, Sarmiento, Bulnes y Perón)
    [-58.41951, -34.60506],
    [-58.42010, -34.60525],
    # Centro / sendero verde de Plaza Almagro - Foto 3
    [-58.42038, -34.60575],
    [-58.42022, -34.60638],
    # Salida por Tte. Gral. J. D. Perón y Salguero de regreso a Salguero 319
    [-58.41996, -34.60652],
    [-58.41984, -34.60618],
]

coords_str = ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in raw_waypoints)
radiuses_str = ";".join("25" for _ in raw_waypoints)
url = (
    f"https://api.mapbox.com/matching/v5/mapbox/walking/{coords_str}.json"
    f"?geometries=geojson&overview=full&tidy=true"
    f"&radiuses={urllib.parse.quote(radiuses_str)}"
    f"&access_token={urllib.parse.quote(token)}"
)

req = urllib.request.Request(url, headers={"User-Agent": "PaseoRecap/1.0"})
with urllib.request.urlopen(req, timeout=15) as resp:
    data = json.loads(resp.read().decode("utf-8"))

assert data.get("code") == "Ok" and data.get("matchings"), f"Map Matching failed: {data}"
matched_coords = []
total_dist = 0.0
for m in data["matchings"]:
    matched_coords.extend(m["geometry"]["coordinates"])
    total_dist += m.get("distance", 0.0)

out_path = "/home/Sabregu/paseo-recap/src/constants/demoRouteData.json"
with open(out_path, "w") as f:
    json.dump({
        "rawWaypoints": raw_waypoints,
        "matchedCoords": matched_coords,
        "distanceMeters": round(total_dist, 1),
    }, f, indent=2)

print(f"Map Matching OK: {len(raw_waypoints)} raw -> {len(matched_coords)} matched points, distance={total_dist:.1f}m")
