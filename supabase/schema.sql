-- ============================================================================
-- Contunty — Supabase PostgreSQL Schema & Row-Level Security (RLS)
-- Run this script in the Supabase SQL Editor.
-- ============================================================================

-- 1. Helper trigger function for updated_at (SECURITY INVOKER + fixed search_path)
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 2. Posts table
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  content text not null default '',
  directory text not null default '',
  position integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Safe migrations if posts table already existed
alter table public.posts
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.posts
  add column if not exists directory text not null default '';

alter table public.posts
  add column if not exists position integer not null default 0;

create index if not exists posts_updated_at_idx
  on public.posts (updated_at desc);

create index if not exists posts_position_idx
  on public.posts (position asc, updated_at desc);

create index if not exists posts_directory_idx
  on public.posts (directory);

drop trigger if exists set_posts_updated_at on public.posts;
create trigger set_posts_updated_at
  before update on public.posts
  for each row
  execute function public.handle_updated_at();

-- 3. Settings table
create table if not exists public.settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);

drop trigger if exists set_settings_updated_at on public.settings;
create trigger set_settings_updated_at
  before update on public.settings
  for each row
  execute function public.handle_updated_at();

-- Seed default settings
insert into public.settings (key, value)
values
  ('title_template', '[{date}] Untitled - {random}'),
  ('public_drafts_enabled', 'false'),
  ('guest_cms_access', 'false')
on conflict (key) do nothing;

-- Private helper (non-exposed schema) to check whether drafts are visible to guests (anon)
create schema if not exists private;

drop function if exists private.is_public_posts_enabled();

create or replace function private.is_public_drafts_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select value = 'true' from public.settings where key = 'public_drafts_enabled'),
    false
  );
$$;

revoke all on schema private from public;
grant usage on schema private to anon, authenticated;
grant execute on function private.is_public_drafts_enabled() to anon, authenticated;

-- Public read-only RPC returning only whether guest read-only browsing on this CMS is enabled
drop function if exists public.is_guest_drafts_visible();

create or replace function public.is_guest_cms_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select value = 'true' from public.settings where key = 'guest_cms_access'),
    false
  );
$$;

grant execute on function public.is_guest_cms_enabled() to anon, authenticated;

-- Public read-only RPC returning only non-sensitive blog title & intro for guest view
create or replace function public.get_public_site_info()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'site_title',
    coalesce((select value from public.settings where key = 'site_title'), 'contunty'),
    'site_intro',
    coalesce((select value from public.settings where key = 'site_intro'), '')
  );
$$;

grant execute on function public.get_public_site_info() to anon, authenticated;

-- 4. Enable Row-Level Security (RLS)
alter table public.posts enable row level security;
alter table public.settings enable row level security;

-- 5. Explicit Data API role grants
grant usage on schema public to anon, authenticated;

grant select on table public.posts to anon;
grant select, insert, update, delete on table public.posts to authenticated;

revoke all on table public.settings from anon;
grant select, insert, update, delete on table public.settings to authenticated;

-- 6. RLS Policies: posts
-- Guests (anon) can always read published posts; drafts are readable by anon only when
-- public_drafts_enabled = 'true'. Authenticated non-anonymous admin can read/write/delete.
drop policy if exists "posts_select_public" on public.posts;
drop policy if exists "posts_select_anon" on public.posts;
create policy "posts_select_anon"
  on public.posts
  for select
  to anon
  using (is_published = true or (select private.is_public_drafts_enabled()));

drop policy if exists "posts_select_authenticated" on public.posts;
create policy "posts_select_authenticated"
  on public.posts
  for select
  to authenticated
  using (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

drop policy if exists "posts_insert_authenticated" on public.posts;
create policy "posts_insert_authenticated"
  on public.posts
  for insert
  to authenticated
  with check (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

drop policy if exists "posts_update_authenticated" on public.posts;
create policy "posts_update_authenticated"
  on public.posts
  for update
  to authenticated
  using (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  )
  with check (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

drop policy if exists "posts_delete_authenticated" on public.posts;
create policy "posts_delete_authenticated"
  on public.posts
  for delete
  to authenticated
  using (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

-- 7. RLS Policies: settings
-- Authenticated non-anonymous admin only
drop policy if exists "settings_select_authenticated" on public.settings;
create policy "settings_select_authenticated"
  on public.settings
  for select
  to authenticated
  using (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

drop policy if exists "settings_insert_authenticated" on public.settings;
create policy "settings_insert_authenticated"
  on public.settings
  for insert
  to authenticated
  with check (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

drop policy if exists "settings_update_authenticated" on public.settings;
create policy "settings_update_authenticated"
  on public.settings
  for update
  to authenticated
  using (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  )
  with check (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

drop policy if exists "settings_delete_authenticated" on public.settings;
create policy "settings_delete_authenticated"
  on public.settings
  for delete
  to authenticated
  using (
    (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

-- 8. Storage bucket & RLS policies for drag-and-drop image uploads
insert into storage.buckets (id, name, public)
values ('images', 'images', true)
on conflict (id) do nothing;

drop policy if exists "images_select_public" on storage.objects;
create policy "images_select_public"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'images');

drop policy if exists "images_insert_authenticated" on storage.objects;
create policy "images_insert_authenticated"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'images'
    and (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

drop policy if exists "images_update_authenticated" on storage.objects;
create policy "images_update_authenticated"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'images'
    and (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  )
  with check (
    bucket_id = 'images'
    and (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );

drop policy if exists "images_delete_authenticated" on storage.objects;
create policy "images_delete_authenticated"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'images'
    and (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
  );
