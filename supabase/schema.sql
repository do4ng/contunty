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
  before update of slug, title, content, directory, metadata, is_published on public.posts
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

-- 3b. Collaboration members table (admin-approved signup gate)
create table if not exists public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists members_status_created_at_idx
  on public.members (status, created_at desc);

drop trigger if exists set_members_updated_at on public.members;
create trigger set_members_updated_at
  before update on public.members
  for each row
  execute function public.handle_updated_at();

-- Backfill existing auth.users as approved admins (safe for single-owner upgrades)
insert into public.members (user_id, email, role, status)
select id, coalesce(email, ''), 'admin', 'approved'
from auth.users
where coalesce(is_anonymous, false) = false
on conflict (user_id) do nothing;

-- Auto-create member row on signup: first user becomes approved admin, subsequent users wait for admin approval
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  has_admin boolean;
begin
  if coalesce(new.is_anonymous, false) then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtext('contunty_members_bootstrap'));

  select exists (
    select 1
    from public.members
    where role = 'admin'
      and status = 'approved'
  ) into has_admin;

  insert into public.members (user_id, email, role, status)
  values (
    new.id,
    coalesce(new.email, ''),
    case when has_admin then 'member' else 'admin' end,
    case when has_admin then 'pending' else 'approved' end
  )
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function private.handle_new_user();

-- Guard against demoting or deleting the last approved admin
create or replace function private.prevent_last_admin_loss()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'Cannot change member user_id.'
      using errcode = 'check_violation';
  end if;

  if old.role = 'admin' and old.status = 'approved' then
    if tg_op = 'DELETE' or new.role <> 'admin' or new.status <> 'approved' then
      if not exists (
        select 1
        from public.members
        where user_id <> old.user_id
          and role = 'admin'
          and status = 'approved'
      ) then
        raise exception 'Cannot remove or demote the last approved admin.'
          using errcode = 'check_violation';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_last_admin on public.members;
create trigger guard_last_admin
  before update or delete on public.members
  for each row
  execute function private.prevent_last_admin_loss();

-- Private authorization helpers (non-exposed schema, used by RLS policies)
create or replace function private.is_approved_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and exists (
      select 1
      from public.members
      where user_id = (select auth.uid())
        and status = 'approved'
    );
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
    and exists (
      select 1
      from public.members
      where user_id = (select auth.uid())
        and role = 'admin'
        and status = 'approved'
    );
$$;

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
revoke all on function private.is_approved_member() from public;
revoke all on function private.is_admin() from public;
revoke all on function private.is_public_drafts_enabled() from public;
grant execute on function private.is_approved_member() to authenticated;
grant execute on function private.is_admin() to authenticated;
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
alter table public.members enable row level security;

-- 5. Explicit Data API role grants
grant usage on schema public to anon, authenticated;

grant select on table public.posts to anon;
grant select, insert, update, delete on table public.posts to authenticated;

revoke all on table public.settings from anon;
grant select, insert, update, delete on table public.settings to authenticated;

revoke all on table public.members from anon;
revoke insert on table public.members from authenticated;
grant select, update, delete on table public.members to authenticated;

-- 6. RLS Policies: posts
-- Guests (anon) can always read published posts; drafts are readable by anon only when
-- public_drafts_enabled = 'true'. Approved members (including admins) can read/write/delete.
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
  using ((select private.is_approved_member()));

drop policy if exists "posts_insert_authenticated" on public.posts;
create policy "posts_insert_authenticated"
  on public.posts
  for insert
  to authenticated
  with check ((select private.is_approved_member()));

drop policy if exists "posts_update_authenticated" on public.posts;
create policy "posts_update_authenticated"
  on public.posts
  for update
  to authenticated
  using ((select private.is_approved_member()))
  with check ((select private.is_approved_member()));

drop policy if exists "posts_delete_authenticated" on public.posts;
create policy "posts_delete_authenticated"
  on public.posts
  for delete
  to authenticated
  using ((select private.is_approved_member()));

-- 7. RLS Policies: settings
-- Approved members can read settings; only approved admins can modify settings.
drop policy if exists "settings_select_authenticated" on public.settings;
create policy "settings_select_authenticated"
  on public.settings
  for select
  to authenticated
  using ((select private.is_approved_member()));

drop policy if exists "settings_insert_authenticated" on public.settings;
create policy "settings_insert_authenticated"
  on public.settings
  for insert
  to authenticated
  with check ((select private.is_admin()));

drop policy if exists "settings_update_authenticated" on public.settings;
create policy "settings_update_authenticated"
  on public.settings
  for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "settings_delete_authenticated" on public.settings;
create policy "settings_delete_authenticated"
  on public.settings
  for delete
  to authenticated
  using ((select private.is_admin()));

-- 7b. RLS Policies: members
-- Users can view their own membership status; only approved admins can view all and approve/manage members.
drop policy if exists "members_select_own_or_admin" on public.members;
create policy "members_select_own_or_admin"
  on public.members
  for select
  to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "members_update_admin" on public.members;
create policy "members_update_admin"
  on public.members
  for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "members_delete_admin" on public.members;
create policy "members_delete_admin"
  on public.members
  for delete
  to authenticated
  using ((select private.is_admin()) and user_id <> (select auth.uid()));

-- 8. Storage bucket & RLS policies for drag-and-drop image uploads
-- Enforce 10 MB size limit and safe raster MIME types server-side (blocks SVG/HTML XSS uploads)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'images',
  'images',
  true,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']
)
on conflict (id) do update
set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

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
    and (select private.is_approved_member())
  );

drop policy if exists "images_update_authenticated" on storage.objects;
create policy "images_update_authenticated"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'images'
    and (select private.is_approved_member())
  )
  with check (
    bucket_id = 'images'
    and (select private.is_approved_member())
  );

drop policy if exists "images_delete_authenticated" on storage.objects;
create policy "images_delete_authenticated"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'images'
    and (select private.is_approved_member())
  );
