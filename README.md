# contunty

A minimal, self-hosted Markdown CMS backed by Supabase and built with [Sendary](https://sendary.vercel.app).

I built this so I can write, edit, and organize blog posts from my phone or any browser without opening VS Code, while keeping the database clean enough for any static blog frontend to read directly.

## Stack

- **Framework**: Sendary (Vite + React + TypeScript)
- **Database, Auth & Storage**: Supabase (PostgreSQL, Row-Level Security, Supabase Auth, Storage)
- **Hosting**: Vercel (static pages + Vercel adapter for `/edit/[id]`)

## Features

- **Single-owner auth (`/login`)**: Email/password sign-in only (no signup UI). Unauthenticated visitors are redirected to `/login` unless read-only guest access is enabled in **Settings → Privacy**.
- **Posts & directories (`/`)**: Latest-first list, `Published` / `Draft` filters, inline delete confirmation, client-side store caching across route changes, and drag-and-drop directory organization.
- **Markdown editor (`/write`, `/edit/[id]`)**:
  - Mobile-first `Write` / `Preview` tabs, desktop `Split` view, and a quick formatting toolbar with mobile image upload.
  - Lightweight inline Markdown highlighting (`#` headings, `**bold**`, `__bold__`, `*italic*`, `` `code` ``, `~~strike~~`) without shifting cursor alignment.
  - Prettier formatting on `Cmd/Ctrl + S` (or `Alt + Shift + F`) with cursor and scroll position preserved.
  - Drag-and-drop `.md`/`.txt` files or images (uploaded to Supabase Storage), clipboard image paste, click-to-zoom image lightbox, and unsaved-changes warnings.
- **Structured metadata**: Define a custom metadata schema (`text`, `textarea`, `url`, `date`, `boolean`, required fields, defaults) in **Settings → Metadata**, plus per-post custom key/value fields.
- **Image library (`/images`)**: Browse, upload, preview, copy Markdown/URL, and delete images stored in the Supabase `images` bucket.
- **Settings (`/settings`)**: Tabbed configuration for writing defaults (`{date}`, `{time}`, `{random}` title & body templates), metadata schema, editor preferences (including monochrome dark mode), Prettier options, privacy/RLS toggles, and blog info (title, main intro, public URL).
- **Database guide (`/guide`)**: Copy-ready `@supabase/supabase-js`, PostgREST, RLS reference, and a live **For Agent** Markdown spec (`contunty-db-guide.md`) reflecting your current schema and directories.

## Setup

### 1. Supabase

1. Create a Supabase project and run [`supabase/schema.sql`](./supabase/schema.sql) in the SQL Editor.
2. Create your admin account under **Authentication → Users**.
3. Turn off public signups under **Authentication → Providers → Email** (*Allow new users to sign up → OFF*) so only your account can authenticate.

### 2. Environment variables

Copy `.env.local.example` to `.env.local` and fill in your Supabase URL and public anon/publishable key:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
```

> Do not put `service_role` or `secret` keys in `VITE_*` variables. Security is enforced by PostgreSQL RLS in `supabase/schema.sql`.

### 3. Run locally

```bash
yarn install
yarn dev
```

Build and typecheck:

```bash
yarn typecheck
yarn build
```

## Deploying to Vercel

`vite.config.ts` uses `sendary({ adapter: 'vercel' })`, and `vercel.json` rewrites `/edit/:id` and `/_sendary/data` to [`api/ssr.mjs`](./api/ssr.mjs) while static routes (`/`, `/login`, `/write`, `/images`, `/settings`, `/guide`) are served directly from `dist/`.

1. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel project environment variables.
2. Deploy — Vercel runs `yarn build` and serves `dist/`.

## Layout

```text
pages/
  _layout.tsx        # Global styles, theme sync, AuthProvider
  _error.tsx         # Error fallback page
  index.tsx          # Posts dashboard + directory drag-and-drop
  login.tsx          # Single-owner sign-in
  write.tsx          # New post editor (auto title/body/metadata defaults)
  edit/[id].tsx      # Dynamic SSR post editor (and read-only guest view)
  images.tsx         # Supabase Storage image library
  settings.tsx       # Tabbed settings (Writing, Metadata, Editor, Prettier, Privacy, Blog)
  guide.tsx          # Database integration & AI agent context generator
src/
  components/        # AppShell, PostEditor, MarkdownPreview, Select
  lib/               # supabase, auth, api, store, template, formatMarkdown, markdownHighlight, theme
  styles/global.css  # Monochrome light/dark styles
  types/database.ts  # Shared TypeScript interfaces
supabase/
  schema.sql         # Tables, indexes, triggers, Storage bucket, RLS policies, RPC helpers
```
