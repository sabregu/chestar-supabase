-- =============================================================================
-- Chestar · Esquema relacional completo para Supabase
-- -----------------------------------------------------------------------------
-- Archivo IDEMPOTENTE: se puede ejecutar varias veces en el SQL Editor de
-- Supabase sin errores (CREATE IF NOT EXISTS, DROP POLICY IF EXISTS, etc.).
--
-- Contenido:
--   1. Tablas: profiles, dogs, friendships, walks, social_posts, post_likes,
--      social_stories, dog_reviews, live_locations
--   2. Funciones auxiliares (amistad, handle disponible) y trigger de alta
--      automática de perfil (+ perro) al registrarse en auth.users
--   3. Row Level Security (RLS) en todas las tablas
--   4. Buckets de Storage: avatars, walk-media, recap-videos (+ políticas)
--   5. Realtime en live_locations y friendships
-- =============================================================================

create extension if not exists pgcrypto;

-- =============================================================================
-- 1. TABLAS
-- =============================================================================

-- ---------------------------------------------------------------------------
-- profiles (Personas / Tutores)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  name              text not null default '',
  handle            text not null unique,
  avatar_url        text,
  emergency_contact text,
  visibility_in_map boolean not null default true,
  theme_mode        text not null default 'dark',
  accent_color      text not null default 'orange',
  created_at        timestamptz not null default now()
);

alter table public.profiles drop constraint if exists profiles_theme_mode_check;
alter table public.profiles
  add constraint profiles_theme_mode_check check (theme_mode in ('dark', 'light', 'system'));

alter table public.profiles drop constraint if exists profiles_accent_color_check;
alter table public.profiles
  add constraint profiles_accent_color_check check (accent_color in ('orange', 'crimson', 'purple'));

alter table public.profiles drop constraint if exists profiles_handle_format_check;
alter table public.profiles
  add constraint profiles_handle_format_check check (handle ~ '^[a-z0-9_.]{2,30}$');

create index if not exists profiles_name_idx on public.profiles (lower(name));

-- ---------------------------------------------------------------------------
-- dogs (Perros)
-- ---------------------------------------------------------------------------
create table if not exists public.dogs (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references public.profiles (id) on delete cascade,
  name          text not null,
  breed         text,
  age           integer,
  weight_kg     numeric(5, 2),
  bio           text,
  temperament   text[] not null default '{}',
  vaccinated    boolean not null default false,
  has_chip      boolean not null default false,
  -- Preset 3D elegido (clasico | bandana | deportivo | aventura). Cada preset
  -- referencia el par persona_final.glb + perro_final.glb en src/constants/avatars.ts
  avatar_preset text not null default 'bandana',
  photo_url     text,
  created_at    timestamptz not null default now()
);

-- Campo complementario opcional (código del microchip) para la Ficha Canina.
alter table public.dogs add column if not exists microchip_id text;

alter table public.dogs drop constraint if exists dogs_age_check;
alter table public.dogs add constraint dogs_age_check check (age is null or (age >= 0 and age <= 40));

create index if not exists dogs_owner_idx on public.dogs (owner_id, created_at);

-- ---------------------------------------------------------------------------
-- friendships (Vínculos entre personas)
-- ---------------------------------------------------------------------------
create table if not exists public.friendships (
  id           uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status       text not null default 'pending',
  created_at   timestamptz not null default now()
);

alter table public.friendships drop constraint if exists friendships_status_check;
alter table public.friendships
  add constraint friendships_status_check check (status in ('pending', 'accepted', 'blocked'));

alter table public.friendships drop constraint if exists friendships_not_self_check;
alter table public.friendships
  add constraint friendships_not_self_check check (requester_id <> addressee_id);

-- Un único vínculo por par de usuarios, sin importar quién lo inició (A→B == B→A)
create unique index if not exists friendships_pair_uidx
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index if not exists friendships_addressee_idx on public.friendships (addressee_id, status);
create index if not exists friendships_requester_idx on public.friendships (requester_id, status);

-- ---------------------------------------------------------------------------
-- walks (Paseos)
-- ---------------------------------------------------------------------------
create table if not exists public.walks (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles (id) on delete cascade,
  dog_id           uuid references public.dogs (id) on delete set null,
  distance_km      numeric(8, 3) not null default 0,
  duration_seconds integer not null default 0,
  avg_pace         text,
  calories_burned  integer not null default 0,
  route_geojson    jsonb,
  -- [{ type: 'water' | 'pee_poop' | 'dog_interaction', lat, lng, timestamp, note }]
  events           jsonb not null default '[]'::jsonb,
  video_url        text,
  created_at       timestamptz not null default now()
);

-- Fotos del paseo subidas a walk-media (URLs públicas) — complementario.
alter table public.walks add column if not exists photo_urls text[] not null default '{}';

create index if not exists walks_user_idx on public.walks (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- social_posts + post_likes (Feed)
-- ---------------------------------------------------------------------------
create table if not exists public.social_posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references public.profiles (id) on delete cascade,
  dog_id     uuid references public.dogs (id) on delete set null,
  walk_id    uuid references public.walks (id) on delete set null,
  media_url  text,
  media_type text not null default 'photo',
  caption    text,
  park_name  text,
  created_at timestamptz not null default now()
);

alter table public.social_posts drop constraint if exists social_posts_media_type_check;
alter table public.social_posts
  add constraint social_posts_media_type_check check (media_type in ('photo', 'recap_video'));

create index if not exists social_posts_author_idx on public.social_posts (author_id, created_at desc);

create table if not exists public.post_likes (
  post_id    uuid not null references public.social_posts (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index if not exists post_likes_user_idx on public.post_likes (user_id);

-- ---------------------------------------------------------------------------
-- social_stories (Historias 24 hs)
-- ---------------------------------------------------------------------------
create table if not exists public.social_stories (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references public.profiles (id) on delete cascade,
  dog_id     uuid references public.dogs (id) on delete set null,
  media_url  text not null,
  media_type text not null default 'photo',
  park_name  text,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now()
);

alter table public.social_stories drop constraint if exists social_stories_media_type_check;
alter table public.social_stories
  add constraint social_stories_media_type_check check (media_type in ('photo', 'recap_video'));

create index if not exists social_stories_author_idx on public.social_stories (author_id, expires_at desc);

-- ---------------------------------------------------------------------------
-- dog_reviews (Reseñas moderables por el tutor del perro)
-- ---------------------------------------------------------------------------
create table if not exists public.dog_reviews (
  id          uuid primary key default gen_random_uuid(),
  dog_id      uuid not null references public.dogs (id) on delete cascade,
  reviewer_id uuid not null references public.profiles (id) on delete cascade,
  rating      integer not null,
  comment     text,
  is_visible  boolean not null default true,
  created_at  timestamptz not null default now()
);

alter table public.dog_reviews drop constraint if exists dog_reviews_rating_check;
alter table public.dog_reviews
  add constraint dog_reviews_rating_check check (rating between 1 and 5);

create index if not exists dog_reviews_dog_idx on public.dog_reviews (dog_id, created_at desc);

-- ---------------------------------------------------------------------------
-- live_locations (Ubicación en tiempo real en el Mapa 3D)
-- ---------------------------------------------------------------------------
create table if not exists public.live_locations (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  dog_id     uuid references public.dogs (id) on delete set null,
  lat        double precision not null,
  lng        double precision not null,
  heading    double precision not null default 0,
  is_walking boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Necesario para que Realtime entregue la fila completa en UPDATE/DELETE.
alter table public.live_locations replica identity full;
alter table public.friendships replica identity full;

-- =============================================================================
-- 2. FUNCIONES AUXILIARES Y TRIGGERS
-- =============================================================================

-- ¿Son amigos confirmados? (SECURITY DEFINER para evitar recursión de RLS)
create or replace function public.are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.friendships f
    where f.status = 'accepted'
      and (
        (f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a)
      )
  );
$$;

-- ¿El usuario autenticado es el dueño o un amigo confirmado de `target`?
create or replace function public.is_self_or_friend(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and (target = auth.uid() or public.are_friends(auth.uid(), target));
$$;

-- ¿El usuario autenticado es dueño del perro?
create or replace function public.owns_dog(p_dog_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.dogs d where d.id = p_dog_id and d.owner_id = auth.uid());
$$;

-- Disponibilidad de @usuario antes del registro (accesible para anon).
create or replace function public.is_handle_available(p_handle text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1 from public.profiles where handle = lower(regexp_replace(p_handle, '^@', ''))
  );
$$;

grant execute on function public.are_friends(uuid, uuid) to authenticated;
grant execute on function public.is_self_or_friend(uuid) to authenticated;
grant execute on function public.owns_dog(uuid) to authenticated;
grant execute on function public.is_handle_available(text) to anon, authenticated;

-- Alta automática de profile (+ perro inicial) al crearse un usuario en auth.users.
-- Lee los metadatos enviados en supabase.auth.signUp({ options: { data: {...} } }):
--   name, handle, dog_name, dog_breed, dog_age
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta         jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  base_handle  text;
  final_handle text;
  suffix       integer := 0;
  dog_age_txt  text;
begin
  base_handle := lower(
    regexp_replace(
      coalesce(nullif(meta ->> 'handle', ''), split_part(coalesce(new.email, ''), '@', 1), 'tutor'),
      '[^a-zA-Z0-9_.]', '', 'g'
    )
  );
  if length(base_handle) < 2 then
    base_handle := 'tutor' || substr(replace(new.id::text, '-', ''), 1, 6);
  end if;
  base_handle := substr(base_handle, 1, 24);
  final_handle := base_handle;

  while exists (select 1 from public.profiles where handle = final_handle) loop
    suffix := suffix + 1;
    final_handle := base_handle || suffix::text;
  end loop;

  insert into public.profiles (id, name, handle)
  values (
    new.id,
    coalesce(nullif(meta ->> 'name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    final_handle
  )
  on conflict (id) do nothing;

  if coalesce(meta ->> 'dog_name', '') <> '' then
    dog_age_txt := meta ->> 'dog_age';
    insert into public.dogs (owner_id, name, breed, age)
    values (
      new.id,
      meta ->> 'dog_name',
      nullif(meta ->> 'dog_breed', ''),
      case when dog_age_txt ~ '^\d{1,2}$' then dog_age_txt::integer else null end
    );
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Historias: expires_at siempre = created_at + 24 hs si no se envía.
create or replace function public.set_story_expiration()
returns trigger
language plpgsql
as $$
begin
  if new.expires_at is null then
    new.expires_at := coalesce(new.created_at, now()) + interval '24 hours';
  end if;
  return new;
end;
$$;

drop trigger if exists social_stories_set_expiration on public.social_stories;
create trigger social_stories_set_expiration
  before insert on public.social_stories
  for each row execute function public.set_story_expiration();

-- live_locations: updated_at automático en cada upsert.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists live_locations_touch on public.live_locations;
create trigger live_locations_touch
  before insert or update on public.live_locations
  for each row execute function public.touch_updated_at();

-- =============================================================================
-- 3. PERMISOS DE TABLA (GRANT) Y ROW LEVEL SECURITY
-- =============================================================================

grant usage on schema public to anon, authenticated;

grant select, insert, update         on public.profiles       to authenticated;
grant select, insert, update, delete on public.dogs           to authenticated;
grant select, insert, update, delete on public.friendships    to authenticated;
grant select, insert, update, delete on public.walks          to authenticated;
grant select, insert, update, delete on public.social_posts   to authenticated;
grant select, insert, delete         on public.post_likes     to authenticated;
grant select, insert, delete         on public.social_stories to authenticated;
grant select, insert, delete         on public.dog_reviews    to authenticated;
grant select, insert, update, delete on public.live_locations to authenticated;

alter table public.profiles       enable row level security;
alter table public.dogs           enable row level security;
alter table public.friendships    enable row level security;
alter table public.walks          enable row level security;
alter table public.social_posts   enable row level security;
alter table public.post_likes     enable row level security;
alter table public.social_stories enable row level security;
alter table public.dog_reviews    enable row level security;
alter table public.live_locations enable row level security;

-- ---------------------------------------------------------------------------
-- profiles: lectura abierta a autenticados (buscador de amigos); edición propia
-- ---------------------------------------------------------------------------
drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- dogs: lectura abierta a autenticados; CRUD sólo del dueño
-- ---------------------------------------------------------------------------
drop policy if exists "dogs_select_authenticated" on public.dogs;
create policy "dogs_select_authenticated" on public.dogs
  for select to authenticated using (true);

drop policy if exists "dogs_insert_own" on public.dogs;
create policy "dogs_insert_own" on public.dogs
  for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "dogs_update_own" on public.dogs;
create policy "dogs_update_own" on public.dogs
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "dogs_delete_own" on public.dogs;
create policy "dogs_delete_own" on public.dogs
  for delete to authenticated using (owner_id = auth.uid());

-- ---------------------------------------------------------------------------
-- friendships: cada parte ve su vínculo; sólo el destinatario acepta/bloquea
-- ---------------------------------------------------------------------------
drop policy if exists "friendships_select_participants" on public.friendships;
create policy "friendships_select_participants" on public.friendships
  for select to authenticated
  using (auth.uid() in (requester_id, addressee_id));

drop policy if exists "friendships_insert_requester" on public.friendships;
create policy "friendships_insert_requester" on public.friendships
  for insert to authenticated
  with check (requester_id = auth.uid() and status = 'pending');

drop policy if exists "friendships_update_addressee" on public.friendships;
create policy "friendships_update_addressee" on public.friendships
  for update to authenticated
  using (addressee_id = auth.uid())
  with check (addressee_id = auth.uid() and status in ('accepted', 'blocked', 'pending'));

drop policy if exists "friendships_delete_participants" on public.friendships;
create policy "friendships_delete_participants" on public.friendships
  for delete to authenticated
  using (auth.uid() in (requester_id, addressee_id));

-- ---------------------------------------------------------------------------
-- walks: el dueño y sus amigos confirmados leen (estadísticas del feed)
-- ---------------------------------------------------------------------------
drop policy if exists "walks_select_self_or_friends" on public.walks;
create policy "walks_select_self_or_friends" on public.walks
  for select to authenticated using (public.is_self_or_friend(user_id));

drop policy if exists "walks_insert_own" on public.walks;
create policy "walks_insert_own" on public.walks
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "walks_update_own" on public.walks;
create policy "walks_update_own" on public.walks
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "walks_delete_own" on public.walks;
create policy "walks_delete_own" on public.walks
  for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- social_posts: sólo el autor y sus amigos confirmados
-- ---------------------------------------------------------------------------
drop policy if exists "social_posts_select_self_or_friends" on public.social_posts;
create policy "social_posts_select_self_or_friends" on public.social_posts
  for select to authenticated using (public.is_self_or_friend(author_id));

drop policy if exists "social_posts_insert_own" on public.social_posts;
create policy "social_posts_insert_own" on public.social_posts
  for insert to authenticated with check (author_id = auth.uid());

drop policy if exists "social_posts_update_own" on public.social_posts;
create policy "social_posts_update_own" on public.social_posts
  for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "social_posts_delete_own" on public.social_posts;
create policy "social_posts_delete_own" on public.social_posts
  for delete to authenticated using (author_id = auth.uid());

-- ---------------------------------------------------------------------------
-- post_likes: visibles/creables sólo sobre posts que el usuario puede ver
-- ---------------------------------------------------------------------------
drop policy if exists "post_likes_select_visible_posts" on public.post_likes;
create policy "post_likes_select_visible_posts" on public.post_likes
  for select to authenticated
  using (
    exists (
      select 1 from public.social_posts p
      where p.id = post_id and public.is_self_or_friend(p.author_id)
    )
  );

drop policy if exists "post_likes_insert_own" on public.post_likes;
create policy "post_likes_insert_own" on public.post_likes
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.social_posts p
      where p.id = post_id and public.is_self_or_friend(p.author_id)
    )
  );

drop policy if exists "post_likes_delete_own" on public.post_likes;
create policy "post_likes_delete_own" on public.post_likes
  for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- social_stories: autor + amigos confirmados, y sólo si no expiraron
-- ---------------------------------------------------------------------------
drop policy if exists "social_stories_select_active" on public.social_stories;
create policy "social_stories_select_active" on public.social_stories
  for select to authenticated
  using (expires_at > now() and public.is_self_or_friend(author_id));

drop policy if exists "social_stories_insert_own" on public.social_stories;
create policy "social_stories_insert_own" on public.social_stories
  for insert to authenticated with check (author_id = auth.uid());

drop policy if exists "social_stories_delete_own" on public.social_stories;
create policy "social_stories_delete_own" on public.social_stories
  for delete to authenticated using (author_id = auth.uid());

-- ---------------------------------------------------------------------------
-- dog_reviews: públicas visibles para todos los autenticados; el tutor del
-- perro ve también las ocultas y SÓLO puede modificar la columna is_visible.
-- ---------------------------------------------------------------------------
drop policy if exists "dog_reviews_select" on public.dog_reviews;
create policy "dog_reviews_select" on public.dog_reviews
  for select to authenticated
  using (is_visible or reviewer_id = auth.uid() or public.owns_dog(dog_id));

drop policy if exists "dog_reviews_insert_reviewer" on public.dog_reviews;
create policy "dog_reviews_insert_reviewer" on public.dog_reviews
  for insert to authenticated
  with check (reviewer_id = auth.uid() and not public.owns_dog(dog_id));

drop policy if exists "dog_reviews_update_dog_owner" on public.dog_reviews;
create policy "dog_reviews_update_dog_owner" on public.dog_reviews
  for update to authenticated
  using (public.owns_dog(dog_id))
  with check (public.owns_dog(dog_id));

drop policy if exists "dog_reviews_delete_reviewer" on public.dog_reviews;
create policy "dog_reviews_delete_reviewer" on public.dog_reviews
  for delete to authenticated using (reviewer_id = auth.uid());

-- Privilegio a nivel de columna: el tutor sólo puede alternar is_visible.
revoke update on public.dog_reviews from anon, authenticated;
grant update (is_visible) on public.dog_reviews to authenticated;

-- ---------------------------------------------------------------------------
-- live_locations: el propio usuario + amigos confirmados (si el dueño tiene
-- visibility_in_map = true). Escritura sólo de la fila propia.
-- ---------------------------------------------------------------------------
drop policy if exists "live_locations_select_self_or_friends" on public.live_locations;
create policy "live_locations_select_self_or_friends" on public.live_locations
  for select to authenticated
  using (
    user_id = auth.uid()
    or (
      public.are_friends(auth.uid(), user_id)
      and exists (
        select 1 from public.profiles p
        where p.id = live_locations.user_id and p.visibility_in_map
      )
    )
  );

drop policy if exists "live_locations_insert_own" on public.live_locations;
create policy "live_locations_insert_own" on public.live_locations
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "live_locations_update_own" on public.live_locations;
create policy "live_locations_update_own" on public.live_locations
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "live_locations_delete_own" on public.live_locations;
create policy "live_locations_delete_own" on public.live_locations
  for delete to authenticated using (user_id = auth.uid());

-- =============================================================================
-- 4. STORAGE: buckets públicos + políticas
--    Convención de rutas: <bucket>/<auth.uid()>/<archivo>
-- =============================================================================

insert into storage.buckets (id, name, public)
values
  ('avatars', 'avatars', true),
  ('walk-media', 'walk-media', true),
  ('recap-videos', 'recap-videos', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists "chestar_storage_read_authenticated" on storage.objects;
create policy "chestar_storage_read_authenticated" on storage.objects
  for select to authenticated
  using (bucket_id in ('avatars', 'walk-media', 'recap-videos'));

drop policy if exists "chestar_storage_insert_own_folder" on storage.objects;
create policy "chestar_storage_insert_own_folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('avatars', 'walk-media', 'recap-videos')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "chestar_storage_update_own_folder" on storage.objects;
create policy "chestar_storage_update_own_folder" on storage.objects
  for update to authenticated
  using (
    bucket_id in ('avatars', 'walk-media', 'recap-videos')
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id in ('avatars', 'walk-media', 'recap-videos')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "chestar_storage_delete_own_folder" on storage.objects;
create policy "chestar_storage_delete_own_folder" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('avatars', 'walk-media', 'recap-videos')
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- =============================================================================
-- 5. REALTIME (WebSockets) en live_locations y friendships
--    Equivalente idempotente de:
--    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_locations, public.friendships;
-- =============================================================================

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_locations'
  ) then
    alter publication supabase_realtime add table public.live_locations;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friendships'
  ) then
    alter publication supabase_realtime add table public.friendships;
  end if;
end;
$$;
