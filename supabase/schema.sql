-- ============================================================================
-- Contunty — Supabase PostgreSQL Schema & Row-Level Security (RLS)
-- Multi-project schema. Run this script in the Supabase SQL Editor.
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

-- 2. Projects table
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists projects_created_at_idx
  on public.projects (created_at asc);

drop trigger if exists set_projects_updated_at on public.projects;
create trigger set_projects_updated_at
  before update on public.projects
  for each row
  execute function public.handle_updated_at();

-- 3. Posts table (scoped per project)
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  slug text not null,
  title text not null,
  content text not null default '',
  directory text not null default '',
  position integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint posts_project_slug_key unique (project_id, slug)
);

-- Safe migrations if posts table already existed
alter table public.posts
  add column if not exists project_id uuid references public.projects (id) on delete cascade;

alter table public.posts
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.posts
  add column if not exists directory text not null default '';

alter table public.posts
  add column if not exists position integer not null default 0;

create index if not exists posts_updated_at_idx
  on public.posts (updated_at desc);

create index if not exists posts_project_position_idx
  on public.posts (project_id, position asc, updated_at desc);

create index if not exists posts_project_directory_idx
  on public.posts (project_id, directory);

drop trigger if exists set_posts_updated_at on public.posts;
create trigger set_posts_updated_at
  before update of slug, title, content, directory, metadata, is_published on public.posts
  for each row
  execute function public.handle_updated_at();

-- 4. Settings table (scoped per project)
create table if not exists public.settings (
  project_id uuid not null references public.projects (id) on delete cascade,
  key text not null,
  value text not null default '',
  updated_at timestamptz not null default now(),
  primary key (project_id, key)
);

-- Safe migration if settings table already existed without project_id
alter table public.settings
  add column if not exists project_id uuid references public.projects (id) on delete cascade;

drop trigger if exists set_settings_updated_at on public.settings;
create trigger set_settings_updated_at
  before update on public.settings
  for each row
  execute function public.handle_updated_at();

-- Seed default project, backfill legacy rows, enforce constraints, and seed default settings
do $$
declare
  default_project_id uuid;
  existing_title text;
  existing_intro text;
  settings_pk_cols text[];
begin
  select id into default_project_id
  from public.projects
  order by created_at asc
  limit 1;

  if default_project_id is null then
    select value into existing_title from public.settings where key = 'site_title' limit 1;
    select value into existing_intro from public.settings where key = 'site_intro' limit 1;

    insert into public.projects (slug, name, description)
    values (
      'default',
      coalesce(nullif(trim(existing_title), ''), 'Default'),
      coalesce(existing_intro, '')
    )
    returning id into default_project_id;
  end if;

  update public.posts
  set project_id = default_project_id
  where project_id is null;

  update public.settings
  set project_id = default_project_id
  where project_id is null;

  alter table public.posts
    alter column project_id set not null;

  alter table public.posts
    drop constraint if exists posts_slug_key;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'posts_project_slug_key'
      and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_project_slug_key unique (project_id, slug);
  end if;

  alter table public.settings
    alter column project_id set not null;

  select array_agg(a.attname order by k.ord)
  into settings_pk_cols
  from pg_constraint c
  join unnest(c.conkey) with ordinality as k(attnum, ord) on true
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
  where c.conrelid = 'public.settings'::regclass
    and c.contype = 'p';

  if settings_pk_cols is distinct from array['project_id', 'key'] then
    alter table public.settings
      drop constraint if exists settings_pkey;
    alter table public.settings
      add constraint settings_pkey primary key (project_id, key);
  end if;

  insert into public.settings (project_id, key, value)
  values
    (default_project_id, 'title_template', '[{date}] Untitled - {random}'),
    (default_project_id, 'public_drafts_enabled', 'false'),
    (default_project_id, 'guest_cms_access', 'false')
  on conflict (project_id, key) do nothing;
end $$;

-- 4b. Organization settings table (global org-level config)
create table if not exists public.org_settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);

drop trigger if exists set_org_settings_updated_at on public.org_settings;
create trigger set_org_settings_updated_at
  before update on public.org_settings
  for each row
  execute function public.handle_updated_at();

insert into public.org_settings (key, value)
values
  ('org_name', 'contunty'),
  ('org_description', ''),
  ('default_theme', 'system')
on conflict (key) do nothing;

-- Private helper schema (non-exposed)
create schema if not exists private;

-- 5. Collaboration members table (global admin-approved signup gate)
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

create or replace function private.is_public_drafts_enabled(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select value = 'true'
      from public.settings
      where project_id = target_project_id
        and key = 'public_drafts_enabled'
    ),
    false
  );
$$;

create or replace function private.is_project_guest_enabled(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select value = 'true'
      from public.settings
      where project_id = target_project_id
        and key = 'guest_cms_access'
    ),
    false
  );
$$;

revoke all on schema private from public;
grant usage on schema private to anon, authenticated;
revoke all on function private.is_approved_member() from public;
revoke all on function private.is_admin() from public;
revoke all on function private.is_public_drafts_enabled(uuid) from public;
revoke all on function private.is_project_guest_enabled(uuid) from public;
grant execute on function private.is_approved_member() to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_public_drafts_enabled(uuid) to anon, authenticated;
grant execute on function private.is_project_guest_enabled(uuid) to anon, authenticated;

-- Public read-only RPC returning whether guest read-only browsing is enabled
-- (for a specific project slug, or for any project when target_project_slug is null)
drop function if exists public.is_guest_cms_enabled();
create or replace function public.is_guest_cms_enabled(target_project_slug text default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when target_project_slug is null or trim(target_project_slug) = '' then
      exists (
        select 1
        from public.settings s
        join public.projects p on p.id = s.project_id
        where s.key = 'guest_cms_access'
          and s.value = 'true'
      )
    else
      exists (
        select 1
        from public.settings s
        join public.projects p on p.id = s.project_id
        where p.slug = trim(target_project_slug)
          and s.key = 'guest_cms_access'
          and s.value = 'true'
      )
  end;
$$;

grant execute on function public.is_guest_cms_enabled(text) to anon, authenticated;

-- Public read-only RPC returning non-sensitive blog title & intro for a project
drop function if exists public.get_public_site_info();
create or replace function public.get_public_site_info(target_project_slug text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with target_project as (
    select id, slug, name, description
    from public.projects
    where (
      target_project_slug is not null
      and trim(target_project_slug) <> ''
      and slug = trim(target_project_slug)
    )
    or (
      target_project_slug is null or trim(target_project_slug) = ''
    )
    order by created_at asc
    limit 1
  )
  select coalesce(
    (
      select jsonb_build_object(
        'project_id', tp.id,
        'project_slug', tp.slug,
        'project_name', tp.name,
        'site_title',
        coalesce(
          (select value from public.settings where project_id = tp.id and key = 'site_title'),
          tp.name
        ),
        'site_intro',
        coalesce(
          (select value from public.settings where project_id = tp.id and key = 'site_intro'),
          tp.description
        )
      )
      from target_project tp
    ),
    jsonb_build_object('site_title', 'contunty', 'site_intro', '')
  );
$$;

grant execute on function public.get_public_site_info(text) to anon, authenticated;

-- Public read-only RPC listing guest-accessible projects
create or replace function public.list_public_projects()
returns table (
  id uuid,
  slug text,
  name text,
  description text,
  site_title text,
  site_intro text,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.slug,
    p.name,
    p.description,
    coalesce(
      (select s.value from public.settings s where s.project_id = p.id and s.key = 'site_title'),
      p.name
    ) as site_title,
    coalesce(
      (select s.value from public.settings s where s.project_id = p.id and s.key = 'site_intro'),
      p.description
    ) as site_intro,
    p.created_at,
    p.updated_at
  from public.projects p
  where exists (
    select 1
    from public.settings s
    where s.project_id = p.id
      and s.key = 'guest_cms_access'
      and s.value = 'true'
  )
  order by p.created_at asc;
$$;

grant execute on function public.list_public_projects() to anon, authenticated;

-- Public read-only RPC returning organization name & description
create or replace function public.get_public_org_info()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'org_name',
    coalesce(
      nullif(trim((select value from public.org_settings where key = 'org_name')), ''),
      'contunty'
    ),
    'org_description',
    coalesce((select value from public.org_settings where key = 'org_description'), '')
  );
$$;

grant execute on function public.get_public_org_info() to anon, authenticated;

-- 6. Enable Row-Level Security (RLS)
alter table public.projects enable row level security;
alter table public.posts enable row level security;
alter table public.settings enable row level security;
alter table public.org_settings enable row level security;
alter table public.members enable row level security;

-- 7. Explicit Data API role grants
grant usage on schema public to anon, authenticated;

grant select on table public.projects to anon;
grant select, insert, update, delete on table public.projects to authenticated;

grant select on table public.posts to anon;
grant select, insert, update, delete on table public.posts to authenticated;

revoke all on table public.settings from anon;
grant select, insert, update, delete on table public.settings to authenticated;

revoke all on table public.org_settings from anon;
grant select, insert, update, delete on table public.org_settings to authenticated;

revoke all on table public.members from anon;
revoke insert on table public.members from authenticated;
grant select, update, delete on table public.members to authenticated;

-- 8. RLS Policies: projects
drop policy if exists "projects_select_anon" on public.projects;
create policy "projects_select_anon"
  on public.projects
  for select
  to anon
  using ((select private.is_project_guest_enabled(id)));

drop policy if exists "projects_select_authenticated" on public.projects;
create policy "projects_select_authenticated"
  on public.projects
  for select
  to authenticated
  using ((select private.is_approved_member()));

drop policy if exists "projects_insert_authenticated" on public.projects;
create policy "projects_insert_authenticated"
  on public.projects
  for insert
  to authenticated
  with check ((select private.is_admin()));

drop policy if exists "projects_update_authenticated" on public.projects;
create policy "projects_update_authenticated"
  on public.projects
  for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "projects_delete_authenticated" on public.projects;
create policy "projects_delete_authenticated"
  on public.projects
  for delete
  to authenticated
  using ((select private.is_admin()));

-- 9. RLS Policies: posts
drop policy if exists "posts_select_public" on public.posts;
drop policy if exists "posts_select_anon" on public.posts;
create policy "posts_select_anon"
  on public.posts
  for select
  to anon
  using (is_published = true or (select private.is_public_drafts_enabled(project_id)));

drop function if exists private.is_public_drafts_enabled();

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

-- 10. RLS Policies: settings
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

-- 10b. RLS Policies: org_settings
drop policy if exists "org_settings_select_authenticated" on public.org_settings;
create policy "org_settings_select_authenticated"
  on public.org_settings
  for select
  to authenticated
  using ((select private.is_approved_member()));

drop policy if exists "org_settings_insert_authenticated" on public.org_settings;
create policy "org_settings_insert_authenticated"
  on public.org_settings
  for insert
  to authenticated
  with check ((select private.is_admin()));

drop policy if exists "org_settings_update_authenticated" on public.org_settings;
create policy "org_settings_update_authenticated"
  on public.org_settings
  for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "org_settings_delete_authenticated" on public.org_settings;
create policy "org_settings_delete_authenticated"
  on public.org_settings
  for delete
  to authenticated
  using ((select private.is_admin()));

-- 11. RLS Policies: members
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

-- 12. Storage bucket & RLS policies for drag-and-drop image uploads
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
