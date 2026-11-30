import {
  DEFAULT_ACTIVE_USER_ID,
  getDb,
  notifyCommunityChanged,
  setActiveUserId,
} from '@/db/database';

const SEED_TIMESTAMP = 1732900000000;

export async function seedTestCommunityIfEmpty(): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM community_users`,
  );
  if ((row?.n ?? 0) >= 4) {
    return;
  }
  await populateTestCommunityData();
}

export async function resetTestCommunity(): Promise<void> {
  const db = await getDb();
  await db.execAsync(`
    DELETE FROM social_reviews;
    DELETE FROM social_posts;
    DELETE FROM social_stories;
    DELETE FROM friendships;
    DELETE FROM community_users;
  `);
  await populateTestCommunityData();
  await setActiveUserId(DEFAULT_ACTIVE_USER_ID);
  notifyCommunityChanged();
}

async function populateTestCommunityData(): Promise<void> {
  const db = await getDb();

  // 1. Perfiles de la comunidad (Sebastián + 3 usuarios ficticios en Buenos Aires)
  const users = [
    {
      id: 'user_seba',
      name: 'Sebastián',
      handle: '@seba_abregu',
      email: 'seba@pawpals.com.ar',
      badge: 'Fundador Canino',
      level: 'Nivel 14',
      dog_name: 'Chester',
      dog_breed: 'Golden Retriever',
      dog_age_years: 3,
      dog_rating: 4.9,
      dog_photo_uri: '',
      bio: 'Amante de los paseos largos por el barrio, las plazas y saludar a cada perro que se cruza.',
      attributes_json: JSON.stringify(['Amigable', 'Juguetón', 'Sociable', 'Tranquilo']),
      avatar_style: 'bandana',
      latitude: -34.6085,
      longitude: -58.422,
      location_label: 'Almagro',
      status_text: 'En paseo por Almagro (Salguero ↔ Córdoba)',
      distance_label: 'Tu ubicación',
      share_live_location: 1,
    },
    {
      id: 'user_vale',
      name: 'Valentina Rossi',
      handle: '@valerossi',
      email: 'vale.rossi@pawpals.com.ar',
      badge: 'Guía de Manada',
      level: 'Nivel 11',
      dog_name: 'Luna',
      dog_breed: 'Border Collie',
      dog_age_years: 2,
      dog_rating: 4.9,
      dog_photo_uri: '',
      bio: 'Fanática total del frisbee en Plaza Almagro. Le encanta correr a la par y sumarse a paseos en manada sin tirar de la correa.',
      attributes_json: JSON.stringify([
        'Amigable',
        'Juguetona',
        'Sociable con cachorros',
        'Alta energía',
      ]),
      avatar_style: 'deportivo',
      latitude: -34.6062,
      longitude: -58.4193,
      location_label: 'Plaza Almagro',
      status_text: 'Jugando al frisbee en Plaza Almagro',
      distance_label: 'A 280m',
      share_live_location: 1,
    },
    {
      id: 'user_mateo',
      name: 'Mateo Fernández',
      handle: '@mateofer',
      email: 'mateo.fer@pawpals.com.ar',
      badge: 'Explorador Urbano',
      level: 'Nivel 9',
      dog_name: 'Rocco',
      dog_breed: 'Bulldog Francés',
      dog_age_years: 4,
      dog_rating: 4.8,
      dog_photo_uri: '',
      bio: 'Paseos tranquilos por Parque Centenario. Amante de las siestas al sol y los premios; se lleva bárbaro con perros medianos y chicos.',
      attributes_json: JSON.stringify(['Tranquilo', 'Amigable', 'Bueno con niños']),
      avatar_style: 'clasico',
      latitude: -34.6065,
      longitude: -58.4357,
      location_label: 'Parque Centenario',
      status_text: 'Caminando junto al lago de Parque Centenario',
      distance_label: 'A 1.1 km',
      share_live_location: 1,
    },
    {
      id: 'user_cami',
      name: 'Camila Gómez',
      handle: '@camigomez',
      email: 'cami.gomez@pawpals.com.ar',
      badge: 'Nueva en el Barrio',
      level: 'Nivel 5',
      dog_name: 'Kira',
      dog_breed: 'Mestiza / Galgo cruza',
      dog_age_years: 3,
      dog_rating: 4.7,
      dog_photo_uri: '',
      bio: 'Recién mudada al barrio. Tímida los primeros 5 minutos hasta que entra en confianza; después corre como un rayo.',
      attributes_json: JSON.stringify(['Tímida', 'Juguetona', 'Selectiva']),
      avatar_style: 'aventura',
      latitude: -34.6118,
      longitude: -58.4215,
      location_label: 'Almagro',
      status_text: 'Explorando plazas de Almagro Sur',
      distance_label: 'A 360m',
      share_live_location: 1,
    },
  ];

  for (const u of users) {
    await db.runAsync(
      `INSERT OR REPLACE INTO community_users (
        id, name, handle, email, badge, level,
        dog_name, dog_breed, dog_age_years, dog_rating, dog_photo_uri,
        bio, attributes_json, avatar_style,
        latitude, longitude, location_label, status_text, distance_label, share_live_location
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      u.id,
      u.name,
      u.handle,
      u.email,
      u.badge,
      u.level,
      u.dog_name,
      u.dog_breed,
      u.dog_age_years,
      u.dog_rating,
      u.dog_photo_uri,
      u.bio,
      u.attributes_json,
      u.avatar_style,
      u.latitude,
      u.longitude,
      u.location_label,
      u.status_text,
      u.distance_label,
      u.share_live_location,
    );
  }

  // 2. Relaciones de amistad iniciales:
  // - user_seba <-> user_vale: accepted
  // - user_seba <-> user_mateo: accepted
  // - user_cami -> user_seba: pending (solicitud entrante enviada por Camila a Sebastián)
  // - user_vale <-> user_mateo: accepted
  const friendships = [
    {
      id: 'fr-seba-vale',
      requester_id: 'user_seba',
      addressee_id: 'user_vale',
      status: 'accepted',
      created_at: SEED_TIMESTAMP - 86400000 * 10,
    },
    {
      id: 'fr-seba-mateo',
      requester_id: 'user_seba',
      addressee_id: 'user_mateo',
      status: 'accepted',
      created_at: SEED_TIMESTAMP - 86400000 * 7,
    },
    {
      id: 'fr-cami-seba',
      requester_id: 'user_cami',
      addressee_id: 'user_seba',
      status: 'pending',
      created_at: SEED_TIMESTAMP - 3600000 * 2,
    },
    {
      id: 'fr-vale-mateo',
      requester_id: 'user_vale',
      addressee_id: 'user_mateo',
      status: 'accepted',
      created_at: SEED_TIMESTAMP - 86400000 * 5,
    },
  ];

  for (const f of friendships) {
    await db.runAsync(
      `INSERT OR REPLACE INTO friendships (id, requester_id, addressee_id, status, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      f.id,
      f.requester_id,
      f.addressee_id,
      f.status,
      f.created_at,
    );
  }

  // 3. Historias activas (Stories)
  const stories = [
    {
      id: 'story-seba',
      user_id: 'user_seba',
      location_label: 'Almagro · Salguero 319',
      status_label: 'Tu historia',
      badge_type: 'photo',
      caption: 'Chester listo para salir por Jerónimo Salguero rumbo a Plaza Almagro 🐾✨',
      photo_key: 'chester',
      created_at: SEED_TIMESTAMP - 600000,
    },
    {
      id: 'story-vale',
      user_id: 'user_vale',
      location_label: 'Plaza Almagro',
      status_label: 'En Plaza Almagro',
      badge_type: 'live',
      caption: 'Luna atrapando el frisbee al vuelo en el canil de Plaza Almagro 🥏🐕',
      photo_key: 'luna',
      created_at: SEED_TIMESTAMP - 1200000,
    },
    {
      id: 'story-mateo',
      user_id: 'user_mateo',
      location_label: 'Parque Centenario',
      status_label: 'P. Centenario',
      badge_type: 'park',
      caption: 'Rocco tomando solcito frente al lago de Parque Centenario ☀️🐾',
      photo_key: 'rocco',
      created_at: SEED_TIMESTAMP - 2400000,
    },
    {
      id: 'story-cami',
      user_id: 'user_cami',
      location_label: 'Almagro',
      status_label: 'En Almagro',
      badge_type: 'live',
      caption: 'Kira reconociendo las veredas arboladas de nuestro nuevo barrio 🌿🐕',
      photo_key: 'kira',
      created_at: SEED_TIMESTAMP - 900000,
    },
  ];

  for (const s of stories) {
    await db.runAsync(
      `INSERT OR REPLACE INTO social_stories (
        id, user_id, location_label, status_label, badge_type, caption, photo_key, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      s.id,
      s.user_id,
      s.location_label,
      s.status_label,
      s.badge_type,
      s.caption,
      s.photo_key,
      s.created_at,
    );
  }

  // 4. Publicaciones del Feed de la Manada
  const posts = [
    {
      id: 'post-vale-1',
      user_id: 'user_vale',
      location_label: 'Plaza Almagro',
      time_label: 'Hace 35 min',
      body: 'Luna estrenó su nuevo frisbee y recorrimos 2.4 km por Plaza Almagro',
      route_title: 'Vuelta activa por Plaza Almagro & Bulnes',
      distance_label: '2.4 km',
      duration_label: '34 min',
      pace_label: "14'10'' /km",
      friends_crossed_label: 'Con Chester',
      photo_key: 'luna',
      likes_count: 24,
      liked_by_me: 1,
      comments_count: 6,
      created_at: SEED_TIMESTAMP - 35 * 60000,
    },
    {
      id: 'post-mateo-1',
      user_id: 'user_mateo',
      location_label: 'Parque Centenario',
      time_label: 'Hace 2 horas',
      body: 'Vuelta tranquila alrededor del lago de Parque Centenario',
      route_title: 'Circuito Lago de Parque Centenario',
      distance_label: '1.8 km',
      duration_label: '28 min',
      pace_label: "15'33'' /km",
      friends_crossed_label: '2 amigos',
      photo_key: 'rocco',
      likes_count: 19,
      liked_by_me: 0,
      comments_count: 4,
      created_at: SEED_TIMESTAMP - 120 * 60000,
    },
    {
      id: 'post-cami-1',
      user_id: 'user_cami',
      location_label: 'Almagro',
      time_label: 'Hace 15 min',
      body: 'Explorando las plazas nuevas de Almagro con Kira',
      route_title: 'Recorrido inaugural por Almagro',
      distance_label: '2.1 km',
      duration_label: '26 min',
      pace_label: "12'20'' /km",
      friends_crossed_label: 'Nuevo en el barrio',
      photo_key: 'kira',
      likes_count: 11,
      liked_by_me: 0,
      comments_count: 3,
      created_at: SEED_TIMESTAMP - 15 * 60000,
    },
  ];

  for (const p of posts) {
    await db.runAsync(
      `INSERT OR REPLACE INTO social_posts (
        id, user_id, location_label, time_label, body, route_title,
        distance_label, duration_label, pace_label, friends_crossed_label,
        photo_key, likes_count, liked_by_me, comments_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      p.id,
      p.user_id,
      p.location_label,
      p.time_label,
      p.body,
      p.route_title,
      p.distance_label,
      p.duration_label,
      p.pace_label,
      p.friends_crossed_label,
      p.photo_key,
      p.likes_count,
      p.liked_by_me,
      p.comments_count,
      p.created_at,
    );
  }

  // 5. Reseñas públicas/ocultables de cada perro
  const reviews = [
    {
      id: 'rev-seba-vale',
      target_user_id: 'user_seba',
      author_user_id: 'user_vale',
      author_label: 'Valentina Rossi & Luna',
      rating: 5,
      date_label: 'Hace 1 día',
      comment: 'Chester es súper educado y dulce, compartió su pelota con Luna toda la tarde.',
      is_public: 1,
      created_at: SEED_TIMESTAMP - 86400000,
    },
    {
      id: 'rev-seba-mateo',
      target_user_id: 'user_seba',
      author_user_id: 'user_mateo',
      author_label: 'Mateo Fernández & Rocco',
      rating: 5,
      date_label: 'Hace 3 días',
      comment: 'Gran compañero de caminatas, cero reactivo y muy juguetón.',
      is_public: 1,
      created_at: SEED_TIMESTAMP - 86400000 * 3,
    },
    {
      id: 'rev-vale-seba',
      target_user_id: 'user_vale',
      author_user_id: 'user_seba',
      author_label: 'Sebastián & Chester',
      rating: 5,
      date_label: 'Hace 2 días',
      comment: 'Luna tiene una energía increíble y obedece al instante en Plaza Almagro.',
      is_public: 1,
      created_at: SEED_TIMESTAMP - 86400000 * 2,
    },
    {
      id: 'rev-mateo-seba',
      target_user_id: 'user_mateo',
      author_user_id: 'user_seba',
      author_label: 'Sebastián & Chester',
      rating: 5,
      date_label: 'Hace 4 días',
      comment: 'Rocco es un genio total, súper tranquilo y sociable junto al lago.',
      is_public: 1,
      created_at: SEED_TIMESTAMP - 86400000 * 4,
    },
    {
      id: 'rev-cami-vecino',
      target_user_id: 'user_cami',
      author_user_id: 'user_vale',
      author_label: 'Valentina Rossi & Luna',
      rating: 5,
      date_label: 'Hace 1 día',
      comment: 'Kira es un amor una vez que entra en confianza, corre rapidísimo.',
      is_public: 1,
      created_at: SEED_TIMESTAMP - 86400000,
    },
  ];

  for (const r of reviews) {
    await db.runAsync(
      `INSERT OR REPLACE INTO social_reviews (
        id, target_user_id, author_user_id, author_label, rating, date_label, comment, is_public, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      r.id,
      r.target_user_id,
      r.author_user_id,
      r.author_label,
      r.rating,
      r.date_label,
      r.comment,
      r.is_public,
      r.created_at,
    );
  }
}
