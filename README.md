# contunty

A minimal, self-hosted multi-project Markdown CMS backed by Supabase and built with [Sendary](https://sendary.vercel.app).

Built so you can write, edit, and organize posts across multiple blogs or content projects from your phone or any browser without opening VS Code, while keeping the Postgres schema clean enough for any static frontend to read directly.

## Stack

- **Framework**: Sendary (Vite + React 19 + TypeScript)
- **Database, Auth & Storage**: Supabase (PostgreSQL, Row-Level Security, Supabase Auth, Storage)
- **Hosting**: Vercel (static organization pages + Vercel SSR adapter for dynamic `/[project]/*` routes)

## Features

- **Multi-project workspace (`/`, `/[project]`)**:
  - `/` is the **Contunty → Projects** hub — browse projects, create new projects (admins), and jump into any project via the topbar switcher.
  - Each project has its own isolated posts, directories, Storage image folder (`<project_id>/...`), and settings under `/[project]/*`.
- **Organization-level auth & members (`/login`, `/members`, `/settings`)**:
  - Email/password sign-in and approval-gated sign-up at **Contunty → `/login`**. The first account is automatically promoted to `admin`; subsequent sign-ups start as `pending` until approved by an admin in **Contunty → Members** (`/members`).
  - Role management (`admin` / `member`), approval/rejection, and member removal live globally in **Contunty → Members** (`/members`).
  - Workspace-wide identity (organization name, description) and default monochrome theme (`system` / `light` / `dark`) are configured in **Contunty → Organization Settings** (`/settings`).
  - Unauthenticated visitors can browse projects that enable read-only guest access (`guest_cms_access`) in **Contunty → Project Settings → Privacy** (`/[project]/settings`).
- **Posts & directories (`/[project]`)**:
  - Latest-first and custom-ordered post lists, `Published` / `Draft` filters, inline delete confirmation, client-side store caching across route and project switches, and drag-and-drop directory & post ordering (reordering preserves `updated_at`).
- **Markdown editor (`/[project]/write`, `/[project]/c/[id]`)**:
  - Mobile-first `Write` / `Preview` tabs, desktop `Split` view, Shiki-highlighted code previews, and a quick formatting toolbar with mobile image upload.
  - Lightweight inline Markdown highlighting (`#` headings, `**bold**`, `__bold__`, `*italic*`, `` `code` ``, `~~strike~~`) without shifting cursor alignment.
  - Prettier formatting on `Cmd/Ctrl + S` (or `Alt + Shift + F`) with cursor and scroll position preserved.
  - Drag-and-drop `.md`/`.txt` files or images (uploaded to Supabase Storage under the active project), clipboard image paste, click-to-zoom image lightbox, and unsaved-changes warnings.
- **Structured metadata**: Define a per-project metadata schema (`text`, `textarea`, `url`, `date`, `boolean`, required fields, defaults) in **Contunty → Project Settings → Metadata** (`/[project]/settings`), plus per-post custom key/value fields.
- **Image library (`/[project]/images`)**: Browse, upload, preview, copy Markdown/URL, and delete images scoped to the current project inside the **Supabase Storage** `images` bucket.
- **Project settings (`/[project]/settings`)**: Tabbed per-project configuration in **Contunty → Project Settings** for **Writing** (`{date}`, `{time}`, `{random}` title & body templates), **Metadata**, **Editor**, **Prettier**, **Privacy** (`guest_cms_access`, `public_drafts_enabled`), **Blog** (title, intro, public URL), and **Project** (rename, slug, delete — admin-only).
- **Database guide (`/guide`)**: Project-scoped `@supabase/supabase-js` and PostgREST snippets, RLS reference, and a live **For Agent** Markdown spec (`<project-slug>-db-guide.md`) in **Contunty → Guide** reflecting your selected project's schema and directories.

## Setup

### 1. Supabase

1. Create a Supabase project and run [`supabase/schema.sql`](./supabase/schema.sql) in **Supabase → SQL Editor**. The script is idempotent and can also be re-run safely to upgrade an existing single-project database to the multi-project + organization schema.
2. Create your first account via **Contunty → `/login`** (or **Supabase → Authentication → Users**). The first member in `public.members` is automatically granted `admin` + `approved`; any later sign-ups remain `pending` until approved by an admin in **Contunty → Members** (`/members`).
3. If you want to prevent new sign-ups entirely, disable **Allow new users to sign up** under **Supabase → Authentication → Providers → Email**.

### 2. Environment variables

Copy `.env.local.example` to `.env.local` and fill in your Supabase URL and public anon/publishable key:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
```

> Do not put `service_role` or `secret` keys in `VITE_*` variables. Access control is enforced by PostgreSQL RLS in `supabase/schema.sql`.

### 3. Run locally

```bash
yarn install
yarn dev
```

Typecheck and build:

```bash
yarn typecheck
yarn build
```

## Deploying to Vercel

`vite.config.ts` uses `sendary({ adapter: 'vercel' })`, and `vercel.json` rewrites dynamic project routes (`/:project`, `/:project/write`, `/:project/images`, `/:project/settings`, `/:project/c/:id`) and `/_sendary/data` to `/api/ssr`, while static organization routes (`/`, `/login`, `/members`, `/settings`, `/guide`) are served directly from `dist/`.

1. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in **Vercel → Project Settings → Environment Variables**.
2. Deploy — Vercel runs `yarn build` and serves `dist/`.

## Layout

```text
pages/
  _layout.tsx              # Global styles, theme sync, AuthProvider
  _error.tsx               # Error fallback page
  index.tsx                # Projects hub (workspace overview & project creation)
  login.tsx                # Email/password sign-in & approval-gated sign-up
  members.tsx              # Organization member approvals, roles & access control
  settings.tsx             # Organization settings (name, description, default theme)
  guide.tsx                # Project-aware DB integration & AI agent spec generator
  [project]/
    index.tsx              # Project posts dashboard + directory/post drag-and-drop
    write.tsx              # New post editor (title/body/metadata defaults)
    c/[id].tsx             # Dynamic SSR post editor (and read-only guest view)
    images.tsx             # Project-scoped Supabase Storage image library
    settings.tsx           # Per-project tabbed settings (Writing → Project)
src/
  components/              # AppShell, ContentActions, MarkdownPreview, PostEditor, Select
  lib/                     # supabase, auth, api, store, contentActions, template,
                           # formatMarkdown, markdownHighlight, shiki, theme
  styles/                  # Modular monochrome CSS (global, base, layout, dashboard,
                           # editor, prose, settings, guide, auth, responsive)
  types/database.ts        # Shared TypeScript interfaces
supabase/
  schema.sql               # Tables (projects, posts, settings, org_settings, members),
                           # indexes, triggers, Storage bucket, RLS policies & RPCs
```
