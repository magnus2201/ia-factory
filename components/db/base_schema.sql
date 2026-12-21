-- ============================================================================
-- Plantilla Base Supabase (IA Factory - Antigravity 2.0)
-- Incluye tabla profiles, trigger automático en auth.users, tabla user_app_data
-- y políticas Row Level Security (RLS) aisladas por usuario + soporte admin.
-- ============================================================================

-- 1. Tabla de perfiles públicos/privados vinculados a auth.users
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  photo_url text,
  role text not null default 'client' check (role in ('client', 'admin')),
  last_active timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Helper para consultar rol admin sin recursión RLS
create or replace function public.is_admin_user()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- Políticas de profiles
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles
  for select
  using (auth.uid() = id or public.is_admin_user());

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles
  for insert
  with check (auth.uid() = id and role = 'client');

drop policy if exists "profiles_update_own_or_admin" on public.profiles;
create policy "profiles_update_own_or_admin"
  on public.profiles
  for update
  using (auth.uid() = id or public.is_admin_user())
  with check (
    public.is_admin_user()
    or (
      auth.uid() = id
      and role = (select p.role from public.profiles p where p.id = auth.uid())
    )
  );

-- Defensa en profundidad: impedir escalación de rol por usuarios no-admin
create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and not public.is_admin_user() then
    raise exception 'Permission denied: cannot modify profile role';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_profile_role_escalation on public.profiles;
create trigger trg_prevent_profile_role_escalation
  before update on public.profiles
  for each row execute procedure public.prevent_profile_role_escalation();

-- 2. Trigger automático al registrar un nuevo usuario en Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, photo_url, role, last_active, updated_at)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'display_name',
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1)
    ),
    coalesce(
      new.raw_user_meta_data ->> 'avatar_url',
      new.raw_user_meta_data ->> 'picture'
    ),
    'client',
    now(),
    now()
  )
  on conflict (id) do update set
    email = excluded.email,
    display_name = coalesce(excluded.display_name, public.profiles.display_name),
    photo_url = coalesce(excluded.photo_url, public.profiles.photo_url),
    last_active = now(),
    updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 3. Tabla genérica de datos de aplicación por usuario (JSONB)
create table if not exists public.user_app_data (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  label text,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_app_data enable row level security;

drop policy if exists "user_app_data_select_own_or_admin" on public.user_app_data;
create policy "user_app_data_select_own_or_admin"
  on public.user_app_data
  for select
  using (auth.uid() = user_id or public.is_admin_user());

drop policy if exists "user_app_data_insert_own_or_admin" on public.user_app_data;
create policy "user_app_data_insert_own_or_admin"
  on public.user_app_data
  for insert
  with check (auth.uid() = user_id or public.is_admin_user());

drop policy if exists "user_app_data_update_own_or_admin" on public.user_app_data;
create policy "user_app_data_update_own_or_admin"
  on public.user_app_data
  for update
  using (auth.uid() = user_id or public.is_admin_user())
  with check (auth.uid() = user_id or public.is_admin_user());
