import { useEffect, useMemo, useState } from 'react';
import { Head } from 'sendary/components';
import { AppShell } from '../src/components/AppShell';
import { Select } from '../src/components/Select';
import { RequireAuth, useAuth } from '../src/lib/auth';
import { getCachedHighlightedCode, highlightCode } from '../src/lib/shiki';
import { useProjects, useSettings } from '../src/lib/store';

type GuideTab = 'overview' | 'sdk' | 'rest' | 'security' | 'agent';

interface CodeCardProps {
  title: string;
  code: string;
  lang: string;
}

function CodeCard({ title, code, lang }: CodeCardProps) {
  const [copied, setCopied] = useState(false);
  const [html, setHtml] = useState<string | null>(() => getCachedHighlightedCode(code, lang));

  useEffect(() => {
    const cached = getCachedHighlightedCode(code, lang);
    if (cached) {
      setHtml(cached);
      return;
    }

    let cancelled = false;
    void highlightCode(code, lang)
      .then((result) => {
        if (!cancelled) {
          setHtml(result);
        }
      })
      .catch(() => {
        // Keep plain fallback code block if highlighting fails
      });

    return () => {
      cancelled = true;
    };
  }, [code, lang]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <div className="code-card">
      <div className="code-card-header">
        <span className="code-card-title">{title}</span>
        <button type="button" className="btn btn--ghost btn--sm" onClick={handleCopy}>
          <i
            className={`${copied ? 'ri-check-line' : 'ri-file-copy-line'} icon icon--sm`}
            aria-hidden="true"
          />
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      {html ? (
        <div className="prose-shiki" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre>
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

function GuideContent() {
  const [tab, setTab] = useState<GuideTab>('overview');
  const { isApproved } = useAuth();
  const { projects } = useProjects(isApproved);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');

  const activeProject = useMemo(() => {
    if (projects.length === 0) return null;
    if (selectedProjectId) {
      const match = projects.find((p) => p.id === selectedProjectId);
      if (match) return match;
    }
    return projects[0];
  }, [projects, selectedProjectId]);

  const { settings } = useSettings(
    activeProject?.id,
    Boolean(activeProject),
    activeProject?.slug,
  );

  const projectId = activeProject?.id ?? 'YOUR_PROJECT_UUID';
  const projectSlug = activeProject?.slug ?? 'default';
  const siteTitle =
    settings.site_title !== 'contunty'
      ? settings.site_title
      : (activeProject?.name ?? 'contunty');

  const env = (import.meta as { env?: ImportMetaEnv }).env;
  const supabaseUrl = env?.VITE_SUPABASE_URL?.trim() || 'https://YOUR_PROJECT_REF.supabase.co';

  const projectOptions = useMemo(
    () =>
      projects.map((p) => ({
        value: p.id,
        label: `${p.site_title || p.name} (/${p.slug})`,
      })),
    [projects],
  );

  const sdkListCode = `import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  '${supabaseUrl}',
  process.env.SUPABASE_ANON_KEY!, // safe public anon / publishable key
);

const PROJECT_ID = '${projectId}';

// Fetch all published posts for this project in display order
export async function getPublishedPosts() {
  const { data, error } = await supabase
    .from('posts')
    .select('id, project_id, slug, title, directory, position, metadata, created_at, updated_at')
    .eq('project_id', PROJECT_ID)
    .eq('is_published', true)
    .order('position', { ascending: true })
    .order('updated_at', { ascending: false });

  if (error) throw error;
  return data;
}

// Fetch a single published post by slug within this project
export async function getPostBySlug(slug: string) {
  const { data, error } = await supabase
    .from('posts')
    .select('id, project_id, slug, title, content, directory, position, metadata, created_at, updated_at')
    .eq('project_id', PROJECT_ID)
    .eq('slug', slug)
    .eq('is_published', true)
    .maybeSingle();

  if (error) throw error;
  return data;
}`;

  const sendarySsgCode = `// Example Sendary blog page: pages/posts/[slug].tsx
import { getPublishedPosts, getPostBySlug } from '../lib/blog';

export async function getStaticParams() {
  const posts = await getPublishedPosts();
  return posts.map((post) => ({ slug: post.slug }));
}

export async function getStaticProps({ params }: { params: { slug: string } }) {
  const post = await getPostBySlug(params.slug);
  if (!post) return { notFound: true };
  return { post };
}`;

  const restCurlCode = `# List published posts for project "${projectSlug}" (no SDK required)
curl "${supabaseUrl}/rest/v1/posts?select=id,slug,title,directory,position,metadata,created_at,updated_at&project_id=eq.${projectId}&is_published=eq.true&order=position.asc,updated_at.desc" \\
  -H "apikey: YOUR_SUPABASE_ANON_KEY"

# Fetch one post by slug in this project
curl "${supabaseUrl}/rest/v1/posts?select=*&project_id=eq.${projectId}&slug=eq.hello-world&is_published=eq.true" \\
  -H "apikey: YOUR_SUPABASE_ANON_KEY" \\
  -H "Accept: application/vnd.pgrst.object+json"`;

  const restFetchCode = `const PROJECT_ID = '${projectId}';

const res = await fetch(
  \`${supabaseUrl}/rest/v1/posts?select=id,slug,title,content,directory,position,metadata,updated_at&project_id=eq.\${PROJECT_ID}&is_published=eq.true&order=position.asc,updated_at.desc\`,
  {
    headers: {
      apikey: 'YOUR_SUPABASE_ANON_KEY',
    },
  },
);

const posts = await res.json();`;

  const rlsHardeningCode = `-- Multi-project RLS uses organization-level membership helpers in the private schema:
--   private.is_approved_member()  -> approved members (admins + members)
--   private.is_admin()            -> approved organization admins
--
-- Optional: restrict posts writes to admins only (instead of all approved members)
drop policy if exists "posts_insert_authenticated" on public.posts;
create policy "posts_insert_authenticated"
  on public.posts for insert to authenticated
  with check ((select private.is_admin()));`;

  const agentContextMarkdown = useMemo(() => {
    const schemaLines =
      settings.metadata_schema.length > 0
        ? settings.metadata_schema
            .map(
              (f) =>
                `  ${JSON.stringify(f.key)}${f.required ? '' : '?'}: string; // type: ${f.type}${f.defaultValue ? `, default: ${f.defaultValue}` : ''}`,
            )
            .join('\n')
        : '  [key: string]: string;';

    const dirsLine =
      settings.directories.length > 0
        ? settings.directories.map((d) => `\`${d}\``).join(', ')
        : '(none defined yet — posts default to `""` root)';

    return `# ${siteTitle} — Supabase CMS Database Contract (for AI Agents)

Use this specification when building a frontend blog or tool that reads content managed by **contunty** (multi-project CMS).

## Connection & Target Project
- **Supabase Project URL**: \`${supabaseUrl}\`
- **Public Key Env Var**: \`SUPABASE_ANON_KEY\` (or \`VITE_SUPABASE_ANON_KEY\` / publishable key — safe for browser & SSG builds)
- **Never** use \`service_role\` / secret keys in frontend code.
- **Target Project ID**: \`${projectId}\`
- **Target Project Slug**: \`${projectSlug}\`
- **REST Endpoint**: \`${supabaseUrl}/rest/v1/posts?project_id=eq.${projectId}\`
- **Project Image Storage Base**: \`${supabaseUrl}/storage/v1/object/public/images/${projectId}/<path>\`

## Tables

### \`public.projects\`
- \`id\`: \`uuid\` (PK)
- \`slug\`: \`text\` (unique, URL-safe project identifier)
- \`name\`: \`text\`
- \`description\`: \`text\`
- \`created_at\`: \`timestamptz\`
- \`updated_at\`: \`timestamptz\`

### \`public.posts\` (scoped per project)
- \`id\`: \`uuid\` (PK)
- \`project_id\`: \`uuid\` (FK → \`public.projects(id)\` ON DELETE CASCADE)
- \`slug\`: \`text\` (unique per project: \`unique (project_id, slug)\`)
- \`title\`: \`text\`
- \`content\`: \`text\` (GFM Markdown)
- \`directory\`: \`text\` (empty string \`""\` for root, or folder path like \`notes\` / \`dev/react\`)
- \`position\`: \`integer\` (ascending display order; reordering does NOT update \`updated_at\`)
- \`metadata\`: \`jsonb\` (key-value string map)
- \`is_published\`: \`boolean\` (default \`false\`)
- \`created_at\`: \`timestamptz\`
- \`updated_at\`: \`timestamptz\`

### \`public.settings\` (scoped per project)
- Composite PK: \`(project_id, key)\`
- \`value\`: \`text\`
- \`updated_at\`: \`timestamptz\`

### \`public.members\` (organization-level)
- \`user_id\`: \`uuid\` (PK, FK → \`auth.users(id)\`)
- \`email\`: \`text\`
- \`role\`: \`'admin' | 'member'\`
- \`status\`: \`'pending' | 'approved' | 'rejected'\`

## Configured Directories (for \`${projectSlug}\`)
${dirsLine}

## TypeScript Types
\`\`\`ts
export interface PostMetadata {
${schemaLines}
  [key: string]: string | undefined;
}

export interface Post {
  id: string;
  project_id: string;
  slug: string;
  title: string;
  content: string;
  directory: string;
  position: number;
  metadata: PostMetadata;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}
\`\`\`

## Access & RLS Rules
- \`public.posts\`:
  - \`SELECT\` (anon): ${
    settings.public_drafts_enabled
      ? 'published and draft rows for this project are currently readable via anon key.'
      : 'only rows with `is_published = true` are readable via anon key.'
  }
  - Always filter with \`.eq('project_id', '${projectId}').eq('is_published', true)\` in public blog queries.
  - \`INSERT / UPDATE / DELETE\`: approved organization members (\`private.is_approved_member()\`).
- \`public.projects\`:
  - \`SELECT\` (anon): only projects with \`guest_cms_access = 'true'\`.
  - \`INSERT / UPDATE / DELETE\`: organization admins (\`private.is_admin()\`).
- \`public.settings\`: authenticated only (do NOT query \`settings\` from public blog clients).
- Public RPCs (safe for anon):
  - \`supabase.rpc('get_public_site_info', { target_project_slug: '${projectSlug}' })\`
  - \`supabase.rpc('list_public_projects')\`
  - \`supabase.rpc('is_guest_cms_enabled', { target_project_slug: '${projectSlug}' })\`

## Recommended Queries (\`@supabase/supabase-js\`)
\`\`\`ts
const PROJECT_ID = '${projectId}';

// List published posts in configured display order
const { data } = await supabase
  .from('posts')
  .select('id, project_id, slug, title, directory, position, metadata, created_at, updated_at')
  .eq('project_id', PROJECT_ID)
  .eq('is_published', true)
  .order('position', { ascending: true })
  .order('updated_at', { ascending: false });

// Fetch single post by slug
const { data: post } = await supabase
  .from('posts')
  .select('id, project_id, slug, title, content, directory, position, metadata, created_at, updated_at')
  .eq('project_id', PROJECT_ID)
  .eq('slug', slug)
  .eq('is_published', true)
  .maybeSingle();
\`\`\`
`;
  }, [
    siteTitle,
    supabaseUrl,
    projectId,
    projectSlug,
    settings.metadata_schema,
    settings.directories,
    settings.public_drafts_enabled,
  ]);

  function handleDownloadAgentMd() {
    const blob = new Blob([agentContextMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectSlug}-db-guide.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <Head>
        <title>{`Guide - ${siteTitle}`}</title>
      </Head>
      <AppShell>
        <div className="page-header">
          <div>
            <h1 className="page-title">Database Guide</h1>
            <p className="page-subtitle">
              How to read published project content from Supabase in your frontend or external tools.
            </p>
          </div>
          {projectOptions.length > 1 && activeProject && (
            <div style={{ minWidth: 200 }}>
              <Select
                value={activeProject.id}
                options={projectOptions}
                onChange={(nextId) => setSelectedProjectId(nextId)}
                ariaLabel="Select project for code examples"
              />
            </div>
          )}
        </div>

        <div className="guide-tabs">
          <div className="tab-strip" role="tablist" aria-label="Database guide sections">
            {(
              [
                { id: 'overview', label: 'Overview', icon: 'ri-database-2-line' },
                { id: 'sdk', label: 'Supabase JS', icon: 'ri-code-box-line' },
                { id: 'rest', label: 'REST API', icon: 'ri-terminal-line' },
                { id: 'security', label: 'RLS & Security', icon: 'ri-shield-check-line' },
                { id: 'agent', label: 'For Agent', icon: 'ri-robot-2-line' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`tab-btn${tab === item.id ? ' tab-btn--active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                <i className={`${item.icon} icon icon--sm`} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {tab === 'overview' && (
          <div className="guide-section">
            <div className="guide-block">
              <h2 className="section-heading">Connection</h2>
              <p>
                Your frontend connects directly to Supabase using the project URL and public{' '}
                <code>anon</code> (publishable) key. Always scope queries with{' '}
                <code>project_id</code> so each site reads only its own project&apos;s posts.
              </p>
              <ul className="guide-kv-list">
                <li className="guide-kv-row">
                  <span className="guide-kv-key">Supabase URL</span>
                  <span className="guide-kv-val">
                    <code>{supabaseUrl}</code>
                  </span>
                </li>
                <li className="guide-kv-row">
                  <span className="guide-kv-key">Project ID</span>
                  <span className="guide-kv-val">
                    <code>{projectId}</code>
                  </span>
                </li>
                <li className="guide-kv-row">
                  <span className="guide-kv-key">Project slug</span>
                  <span className="guide-kv-val">
                    <code>/{projectSlug}</code>
                  </span>
                </li>
                <li className="guide-kv-row">
                  <span className="guide-kv-key">REST endpoint</span>
                  <span className="guide-kv-val">
                    <code>{supabaseUrl}/rest/v1/posts?project_id=eq.{projectId}</code>
                  </span>
                </li>
                <li className="guide-kv-row">
                  <span className="guide-kv-key">Guest site access</span>
                  <span className="guide-kv-val">
                    {settings.guest_cms_access
                      ? `Allowed (guests can read published content at /${projectSlug})`
                      : 'Blocked (redirects guests to /login)'}
                  </span>
                </li>
                <li className="guide-kv-row">
                  <span className="guide-kv-key">Guest draft API</span>
                  <span className="guide-kv-val">
                    {settings.public_drafts_enabled
                      ? 'Visible (published + drafts readable via anon key)'
                      : 'Hidden (only published content readable via anon key)'}
                  </span>
                </li>
                <li className="guide-kv-row">
                  <span className="guide-kv-key">Image storage</span>
                  <span className="guide-kv-val">
                    <code>{supabaseUrl}/storage/v1/object/public/images/{projectId}/...</code>
                  </span>
                </li>
              </ul>
            </div>

            <div className="guide-block">
              <h2 className="section-heading">Schema</h2>
              <p>
                Content, settings, and images are scoped per project, while organization
                memberships and approvals are managed globally at <code>/members</code>.
              </p>
              <div className="prose-table-wrap">
                <table className="var-table" style={{ marginTop: 4 }}>
                  <thead>
                    <tr>
                      <th>Table</th>
                      <th>Columns</th>
                      <th>Access</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <code>projects</code>
                      </td>
                      <td>
                        <code>id</code>, <code>slug</code> (unique), <code>name</code>,{' '}
                        <code>description</code>, <code>created_at</code>,{' '}
                        <code>updated_at</code>
                      </td>
                      <td>Read: public (if guest enabled) / approved · Write: admin</td>
                    </tr>
                    <tr>
                      <td>
                        <code>posts</code>
                      </td>
                      <td>
                        <code>id</code>, <code>project_id</code>, <code>slug</code>,{' '}
                        <code>title</code>, <code>content</code>, <code>directory</code>,{' '}
                        <code>position</code>, <code>metadata</code> (jsonb),{' '}
                        <code>is_published</code>, <code>created_at</code>,{' '}
                        <code>updated_at</code>
                      </td>
                      <td>Read: public (published) / approved · Write: approved</td>
                    </tr>
                    <tr>
                      <td>
                        <code>settings</code>
                      </td>
                      <td>
                        <code>project_id</code>, <code>key</code>, <code>value</code>,{' '}
                        <code>updated_at</code>
                      </td>
                      <td>Read: approved · Write: admin</td>
                    </tr>
                    <tr>
                      <td>
                        <code>org_settings</code>
                      </td>
                      <td>
                        <code>key</code>, <code>value</code>, <code>updated_at</code>
                      </td>
                      <td>Read: approved · Write: admin</td>
                    </tr>
                    <tr>
                      <td>
                        <code>members</code>
                      </td>
                      <td>
                        <code>user_id</code>, <code>email</code>, <code>role</code>,{' '}
                        <code>status</code>, <code>created_at</code>, <code>updated_at</code>
                      </td>
                      <td>Read: own / admin · Write: admin</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'sdk' && (
          <div className="guide-section">
            <div className="guide-block">
              <h2 className="section-heading">Query project posts with @supabase/supabase-js</h2>
              <p>
                Install <code>@supabase/supabase-js</code> in your frontend repository and
                filter by <code>project_id</code> to read published posts at build time (SSG)
                or on demand.
              </p>
              <CodeCard title="lib/blog.ts" code={sdkListCode} lang="ts" />
            </div>

            <div className="guide-block">
              <h2 className="section-heading">Static generation in Sendary</h2>
              <p>
                Pair the helper above with <code>getStaticParams</code> and{' '}
                <code>getStaticProps</code> to pre-render every published post into static HTML.
              </p>
              <CodeCard title="pages/posts/[slug].tsx" code={sendarySsgCode} lang="tsx" />
            </div>
          </div>
        )}

        {tab === 'rest' && (
          <div className="guide-section">
            <div className="guide-block">
              <h2 className="section-heading">Direct PostgREST API (zero dependencies)</h2>
              <p>
                Every Supabase table is exposed over PostgREST. Pass your public{' '}
                <code>anon</code> key in the <code>apikey</code> header and filter by{' '}
                <code>project_id</code>.
              </p>
              <CodeCard title="curl" code={restCurlCode} lang="bash" />
            </div>

            <div className="guide-block">
              <h2 className="section-heading">Browser / Node fetch</h2>
              <CodeCard title="fetch.ts" code={restFetchCode} lang="ts" />
            </div>
          </div>
        )}

        {tab === 'security' && (
          <div className="guide-section">
            <div className="guide-block">
              <h2 className="section-heading">Security checklist</h2>
              <ul className="guide-kv-list">
                <li className="guide-kv-row">
                  <span className="guide-kv-key">anon / publishable key</span>
                  <span className="guide-kv-val">
                    Safe for browser &amp; static builds when RLS is enabled.
                  </span>
                </li>
                <li className="guide-kv-row">
                  <span className="guide-kv-key">service_role / secret key</span>
                  <span className="guide-kv-val">
                    Never expose to the browser — bypasses all RLS policies.
                  </span>
                </li>
                <li className="guide-kv-row">
                  <span className="guide-kv-key">Organization members</span>
                  <span className="guide-kv-val">
                    New signups start as <code>pending</code> and cannot read drafts or edit
                    content until approved by an admin at <code>/members</code>.
                  </span>
                </li>
                <li className="guide-kv-row">
                  <span className="guide-kv-key">Per-project privacy</span>
                  <span className="guide-kv-val">
                    Guest browsing (<code>guest_cms_access</code>) and draft API exposure (
                    <code>public_drafts_enabled</code>) are configured independently per
                    project.
                  </span>
                </li>
              </ul>
            </div>

            <div className="guide-block">
              <h2 className="section-heading">Optional: restrict writes to admins only</h2>
              <p>
                By default, all approved members can create and edit posts across projects.
                To lock post writes to organization admins only, update the RLS policy:
              </p>
              <CodeCard title="supabase/hardening.sql" code={rlsHardeningCode} lang="sql" />
            </div>
          </div>
        )}

        {tab === 'agent' && (
          <div className="guide-section">
            <div className="guide-block">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <h2 className="section-heading">AI Agent Context (llms.txt / AGENTS.md)</h2>
                  <p>
                    Copy or download this live Markdown specification for{' '}
                    <code>/{projectSlug}</code> and paste it into your coding agent when
                    building a frontend against this project.
                  </p>
                </div>
                <button type="button" className="btn btn--sm" onClick={handleDownloadAgentMd}>
                  <i className="ri-download-2-line icon icon--sm" aria-hidden="true" />
                  <span>Download .md</span>
                </button>
              </div>
              <CodeCard
                title={`${projectSlug}-db-guide.md`}
                code={agentContextMarkdown}
                lang="markdown"
              />
            </div>
          </div>
        )}
      </AppShell>
    </>
  );
}

export default function GuidePage() {
  return (
    <RequireAuth>
      <GuideContent />
    </RequireAuth>
  );
}
