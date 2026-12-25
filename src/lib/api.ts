import { getSupabaseClient } from './supabase';
import {
  DEFAULT_TITLE_TEMPLATE,
  formatDateYYYYMMDD,
  generateRandomToken,
  generateSlug,
} from './template';
import type {
  AppSettings,
  DefaultPublishStatus,
  EditorDefaultView,
  Member,
  MemberRole,
  MemberStatus,
  MetadataFieldSchema,
  MetadataFieldType,
  OrgSettings,
  Post,
  PostInput,
  PostMetadata,
  PostSummary,
  PrettierProseWrap,
  Project,
  ProjectInput,
  StorageImage,
  ThemePreference,
} from '../types/database';

export const TITLE_TEMPLATE_KEY = 'title_template';
export const IMAGE_STORAGE_BUCKET = 'images';

export const RESERVED_PROJECT_SLUGS = new Set([
  'login',
  'guide',
  'members',
  'settings',
  'write',
  'images',
  'c',
  'api',
  'new',
  'projects',
  '_error',
  '_layout',
]);

export const DEFAULT_ORG_SETTINGS: OrgSettings = {
  org_name: 'contunty',
  org_description: '',
  default_theme: 'system',
};

export const DEFAULT_SETTINGS: AppSettings = {
  title_template: DEFAULT_TITLE_TEMPLATE,
  default_content: '',
  default_publish_status: 'draft',
  editor_default_view: 'split',
  editor_font_size: 14,
  editor_tab_size: 2,
  editor_highlight: true,
  editor_format_on_save: true,
  editor_theme: 'system',
  prettier_prose_wrap: 'preserve',
  prettier_print_width: 80,
  prettier_single_quote: false,
  metadata_schema: [],
  directories: [],
  guest_cms_access: false,
  public_drafts_enabled: false,
  site_title: 'contunty',
  site_intro: '',
  site_url: '',
};

export function normalizeProjectSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateProjectSlug(raw: string): string | null {
  const slug = normalizeProjectSlug(raw);
  if (!slug) return 'Project slug is required (letters, numbers, hyphens).';
  if (slug.length > 64) return 'Project slug must be 64 characters or fewer.';
  if (RESERVED_PROJECT_SLUGS.has(slug)) {
    return `"${slug}" is a reserved route name. Choose a different slug.`;
  }
  return null;
}

export function sanitizeHttpUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
  } catch {
    // Reject malformed or non-HTTP(S) URLs
  }
  return '';
}

export function normalizeDirectoryName(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    .join('/');
}

export function normalizeDirectoryList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = normalizeDirectoryName(item);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    list.push(cleaned);
  }
  return list.sort((a, b) => a.localeCompare(b));
}

const VALID_FIELD_TYPES = new Set<MetadataFieldType>([
  'text',
  'textarea',
  'url',
  'date',
  'boolean',
]);

export function normalizeMetadataSchema(raw: unknown): MetadataFieldSchema[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: MetadataFieldSchema[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const key = typeof obj.key === 'string' ? obj.key.trim() : '';
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const rawType = typeof obj.type === 'string' ? (obj.type as MetadataFieldType) : 'text';
    const type: MetadataFieldType = VALID_FIELD_TYPES.has(rawType) ? rawType : 'text';

    result.push({
      key,
      label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim() : undefined,
      type,
      defaultValue:
        typeof obj.defaultValue === 'string' && obj.defaultValue.length > 0
          ? obj.defaultValue
          : undefined,
      required: Boolean(obj.required),
      placeholder:
        typeof obj.placeholder === 'string' && obj.placeholder.trim()
          ? obj.placeholder.trim()
          : undefined,
    });
  }

  return result;
}

function normalizeMetadata(raw: unknown): PostMetadata {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const result: PostMetadata = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (!key) continue;
    if (v === null || v === undefined) continue;
    result[key] = typeof v === 'string' ? v : String(v);
  }
  return result;
}

function normalizeProject(row: Record<string, unknown>): Project {
  return {
    id: String(row.id ?? ''),
    slug: String(row.slug ?? ''),
    name: String(row.name ?? ''),
    description: typeof row.description === 'string' ? row.description : '',
    site_title:
      typeof row.site_title === 'string' && row.site_title.trim()
        ? row.site_title.trim()
        : undefined,
    site_intro: typeof row.site_intro === 'string' ? row.site_intro : undefined,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

// ---------- Projects ----------

export async function listProjects(): Promise<Project[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('projects')
    .select('id, slug, name, description, created_at, updated_at')
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => normalizeProject(row as Record<string, unknown>));
}

export async function listPublicProjects(): Promise<Project[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('list_public_projects');

  if (error) {
    throw new Error(error.message);
  }

  return (Array.isArray(data) ? data : []).map((row) =>
    normalizeProject(row as Record<string, unknown>),
  );
}

export async function getProjectBySlug(slug: string): Promise<Project | null> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('projects')
    .select('id, slug, name, description, created_at, updated_at')
    .eq('slug', slug)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) return null;
  return normalizeProject(data as Record<string, unknown>);
}

export async function createProject(input: ProjectInput): Promise<Project> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('Project name is required.');
  }

  const slug = normalizeProjectSlug(input.slug || name);
  const slugError = validateProjectSlug(slug);
  if (slugError) {
    throw new Error(slugError);
  }

  const description = (input.description ?? '').trim();
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('projects')
    .insert({ name, slug, description })
    .select('id, slug, name, description, created_at, updated_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error(`Project slug "${slug}" is already in use.`);
    }
    throw new Error(error.message);
  }

  const created = normalizeProject(data as Record<string, unknown>);

  // Seed default project settings so site_title and site_intro match the project
  await supabase.from('settings').upsert(
    [
      { project_id: created.id, key: 'site_title', value: created.name },
      { project_id: created.id, key: 'site_intro', value: created.description },
      { project_id: created.id, key: 'title_template', value: DEFAULT_SETTINGS.title_template },
      { project_id: created.id, key: 'guest_cms_access', value: 'false' },
      { project_id: created.id, key: 'public_drafts_enabled', value: 'false' },
    ],
    { onConflict: 'project_id,key' },
  );

  return created;
}

export async function updateProject(
  id: string,
  input: Partial<ProjectInput>,
): Promise<Project> {
  const patch: Record<string, string> = {};
  if (typeof input.name === 'string') {
    const trimmed = input.name.trim();
    if (!trimmed) throw new Error('Project name cannot be empty.');
    patch.name = trimmed;
  }
  if (typeof input.slug === 'string') {
    const slug = normalizeProjectSlug(input.slug);
    const slugError = validateProjectSlug(slug);
    if (slugError) throw new Error(slugError);
    patch.slug = slug;
  }
  if (typeof input.description === 'string') {
    patch.description = input.description.trim();
  }

  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('projects')
    .update(patch)
    .eq('id', id)
    .select('id, slug, name, description, created_at, updated_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error(`Project slug "${patch.slug}" is already in use.`);
    }
    throw new Error(error.message);
  }

  return normalizeProject(data as Record<string, unknown>);
}

export async function deleteProject(id: string): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.from('projects').delete().eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

// ---------- Posts (scoped per project) ----------

export async function listPosts(projectId: string): Promise<PostSummary[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('posts')
    .select(
      'id, project_id, slug, title, directory, position, metadata, is_published, created_at, updated_at',
    )
    .eq('project_id', projectId)
    .order('position', { ascending: true })
    .order('updated_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => ({
    ...(row as Omit<PostSummary, 'metadata' | 'directory' | 'position'>),
    directory: normalizeDirectoryName(
      typeof (row as { directory?: unknown }).directory === 'string'
        ? ((row as { directory?: string }).directory ?? '')
        : '',
    ),
    position:
      typeof (row as { position?: unknown }).position === 'number'
        ? ((row as { position?: number }).position ?? 0)
        : 0,
    metadata: normalizeMetadata((row as { metadata?: unknown }).metadata),
  }));
}

export async function listPostsWithContent(
  projectId: string,
  limit = 50,
): Promise<Post[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('posts')
    .select(
      'id, project_id, slug, title, content, directory, position, metadata, is_published, created_at, updated_at',
    )
    .eq('project_id', projectId)
    .order('position', { ascending: true })
    .order('updated_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => ({
    ...(row as Omit<Post, 'metadata' | 'directory' | 'position'>),
    content: typeof (row as { content?: unknown }).content === 'string'
      ? ((row as { content?: string }).content ?? '')
      : '',
    directory: normalizeDirectoryName(
      typeof (row as { directory?: unknown }).directory === 'string'
        ? ((row as { directory?: string }).directory ?? '')
        : '',
    ),
    position:
      typeof (row as { position?: unknown }).position === 'number'
        ? ((row as { position?: number }).position ?? 0)
        : 0,
    metadata: normalizeMetadata((row as { metadata?: unknown }).metadata),
  }));
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getPostById(
  projectId: string,
  idOrSlug: string,
): Promise<Post | null> {
  const supabase = getSupabaseClient();
  const column = UUID_REGEX.test(idOrSlug) ? 'id' : 'slug';
  const { data, error } = await supabase
    .from('posts')
    .select(
      'id, project_id, slug, title, content, directory, position, metadata, is_published, created_at, updated_at',
    )
    .eq('project_id', projectId)
    .eq(column, idOrSlug)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) return null;

  return {
    ...(data as Omit<Post, 'metadata' | 'directory' | 'position'>),
    directory: normalizeDirectoryName(
      typeof (data as { directory?: unknown }).directory === 'string'
        ? ((data as { directory?: string }).directory ?? '')
        : '',
    ),
    position:
      typeof (data as { position?: unknown }).position === 'number'
        ? ((data as { position?: number }).position ?? 0)
        : 0,
    metadata: normalizeMetadata((data as { metadata?: unknown }).metadata),
  };
}

export async function createPost(projectId: string, input: PostInput): Promise<Post> {
  const supabase = getSupabaseClient();
  const title = input.title.trim();
  const slug = input.slug.trim() || generateSlug(title);
  const directory = normalizeDirectoryName(input.directory ?? '');
  const position = typeof input.position === 'number' ? input.position : 0;
  const metadata = normalizeMetadata(input.metadata);

  const { data, error } = await supabase
    .from('posts')
    .insert({
      project_id: projectId,
      title,
      slug,
      content: input.content,
      directory,
      position,
      metadata,
      is_published: input.is_published,
    })
    .select(
      'id, project_id, slug, title, content, directory, position, metadata, is_published, created_at, updated_at',
    )
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error(`Slug "${slug}" is already in use in this project. Choose a different slug.`);
    }
    throw new Error(error.message);
  }

  return {
    ...(data as Omit<Post, 'metadata' | 'directory' | 'position'>),
    directory: normalizeDirectoryName(
      typeof (data as { directory?: unknown }).directory === 'string'
        ? ((data as { directory?: string }).directory ?? '')
        : '',
    ),
    position:
      typeof (data as { position?: unknown }).position === 'number'
        ? ((data as { position?: number }).position ?? 0)
        : 0,
    metadata: normalizeMetadata((data as { metadata?: unknown }).metadata),
  };
}

export async function updatePost(
  projectId: string,
  id: string,
  input: PostInput,
): Promise<Post> {
  const supabase = getSupabaseClient();
  const title = input.title.trim();
  const slug = input.slug.trim() || generateSlug(title);
  const directory = normalizeDirectoryName(input.directory ?? '');
  const metadata = normalizeMetadata(input.metadata);

  const { data, error } = await supabase
    .from('posts')
    .update({
      title,
      slug,
      content: input.content,
      directory,
      metadata,
      is_published: input.is_published,
    })
    .eq('project_id', projectId)
    .eq('id', id)
    .select(
      'id, project_id, slug, title, content, directory, position, metadata, is_published, created_at, updated_at',
    )
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error(`Slug "${slug}" is already in use in this project. Choose a different slug.`);
    }
    throw new Error(error.message);
  }

  return {
    ...(data as Omit<Post, 'metadata' | 'directory' | 'position'>),
    directory: normalizeDirectoryName(
      typeof (data as { directory?: unknown }).directory === 'string'
        ? ((data as { directory?: string }).directory ?? '')
        : '',
    ),
    position:
      typeof (data as { position?: unknown }).position === 'number'
        ? ((data as { position?: number }).position ?? 0)
        : 0,
    metadata: normalizeMetadata((data as { metadata?: unknown }).metadata),
  };
}

export async function updatePostPositions(
  projectId: string,
  updates: Array<{ id: string; position: number }>,
): Promise<void> {
  if (updates.length === 0) return;
  const supabase = getSupabaseClient();

  const results = await Promise.all(
    updates.map(({ id, position }) =>
      supabase
        .from('posts')
        .update({ position })
        .eq('project_id', projectId)
        .eq('id', id),
    ),
  );

  const failed = results.find((res) => res.error);
  if (failed?.error) {
    throw new Error(failed.error.message);
  }
}

export async function updatePostDirectory(
  projectId: string,
  id: string,
  directory: string,
): Promise<void> {
  const supabase = getSupabaseClient();
  const normalized = normalizeDirectoryName(directory);
  const { error } = await supabase
    .from('posts')
    .update({ directory: normalized })
    .eq('project_id', projectId)
    .eq('id', id);

  if (error) {
    throw new Error(error.message);
  }
}

export async function renamePostsDirectory(
  projectId: string,
  oldDirectory: string,
  newDirectory: string,
): Promise<void> {
  const supabase = getSupabaseClient();
  const from = normalizeDirectoryName(oldDirectory);
  const to = normalizeDirectoryName(newDirectory);
  if (!from || from === to) return;

  const { error } = await supabase
    .from('posts')
    .update({ directory: to })
    .eq('project_id', projectId)
    .eq('directory', from);

  if (error) {
    throw new Error(error.message);
  }
}

export async function saveDirectories(
  projectId: string,
  directories: string[],
): Promise<string[]> {
  const supabase = getSupabaseClient();
  const normalized = normalizeDirectoryList(directories);

  const { error } = await supabase.from('settings').upsert(
    {
      project_id: projectId,
      key: 'directories',
      value: JSON.stringify(normalized),
    },
    { onConflict: 'project_id,key' },
  );

  if (error) {
    throw new Error(error.message);
  }

  return normalized;
}

export async function deletePost(projectId: string, id: string): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from('posts')
    .delete()
    .eq('project_id', projectId)
    .eq('id', id);

  if (error) {
    throw new Error(error.message);
  }
}

// ---------- Settings (scoped per project) ----------

export async function getSettings(projectId: string): Promise<AppSettings> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('settings')
    .select('key, value')
    .eq('project_id', projectId);

  if (error) {
    throw new Error(error.message);
  }

  const map = new Map<string, string>();
  for (const row of data ?? []) {
    if (typeof row.key === 'string' && typeof row.value === 'string') {
      map.set(row.key, row.value);
    }
  }

  const rawPublish = map.get('default_publish_status');
  const default_publish_status: DefaultPublishStatus =
    rawPublish === 'published' ? 'published' : 'draft';

  const rawView = map.get('editor_default_view');
  const editor_default_view: EditorDefaultView =
    rawView === 'write' || rawView === 'preview' || rawView === 'split'
      ? rawView
      : DEFAULT_SETTINGS.editor_default_view;

  const parsedFontSize = Number(map.get('editor_font_size'));
  const editor_font_size =
    Number.isFinite(parsedFontSize) && parsedFontSize >= 12 && parsedFontSize <= 20
      ? parsedFontSize
      : DEFAULT_SETTINGS.editor_font_size;

  const parsedTabSize = Number(map.get('editor_tab_size'));
  const editor_tab_size: 2 | 4 = parsedTabSize === 4 ? 4 : 2;

  const rawHighlight = map.get('editor_highlight');
  const editor_highlight =
    rawHighlight === 'false' ? false : DEFAULT_SETTINGS.editor_highlight;

  const rawFormatOnSave = map.get('editor_format_on_save');
  const editor_format_on_save =
    rawFormatOnSave === 'false' ? false : DEFAULT_SETTINGS.editor_format_on_save;

  const rawTheme = map.get('editor_theme');
  const editor_theme: ThemePreference =
    rawTheme === 'light' || rawTheme === 'dark' || rawTheme === 'system'
      ? rawTheme
      : DEFAULT_SETTINGS.editor_theme;

  const rawProseWrap = map.get('prettier_prose_wrap');
  const prettier_prose_wrap: PrettierProseWrap =
    rawProseWrap === 'always' || rawProseWrap === 'never' || rawProseWrap === 'preserve'
      ? rawProseWrap
      : DEFAULT_SETTINGS.prettier_prose_wrap;

  const parsedPrintWidth = Number(map.get('prettier_print_width'));
  const prettier_print_width: 80 | 100 | 120 =
    parsedPrintWidth === 100 || parsedPrintWidth === 120 ? parsedPrintWidth : 80;

  const rawSingleQuote = map.get('prettier_single_quote');
  const prettier_single_quote =
    rawSingleQuote === 'true' ? true : DEFAULT_SETTINGS.prettier_single_quote;

  let metadata_schema: MetadataFieldSchema[] = [];
  const rawSchema = map.get('metadata_schema');
  if (rawSchema) {
    try {
      metadata_schema = normalizeMetadataSchema(JSON.parse(rawSchema));
    } catch {
      metadata_schema = [];
    }
  }

  let directories: string[] = [];
  const rawDirs = map.get('directories');
  if (rawDirs) {
    try {
      directories = normalizeDirectoryList(JSON.parse(rawDirs));
    } catch {
      directories = [];
    }
  }

  const rawGuestCms = map.get('guest_cms_access');
  const guest_cms_access =
    rawGuestCms === 'true' ? true : DEFAULT_SETTINGS.guest_cms_access;

  const rawPublicDrafts = map.get('public_drafts_enabled');
  const public_drafts_enabled =
    rawPublicDrafts === 'true' ? true : DEFAULT_SETTINGS.public_drafts_enabled;

  return {
    title_template: map.get('title_template')?.trim() || DEFAULT_SETTINGS.title_template,
    default_content: map.get('default_content') ?? DEFAULT_SETTINGS.default_content,
    default_publish_status,
    editor_default_view,
    editor_font_size,
    editor_tab_size,
    editor_highlight,
    editor_format_on_save,
    editor_theme,
    prettier_prose_wrap,
    prettier_print_width,
    prettier_single_quote,
    metadata_schema,
    directories,
    guest_cms_access,
    public_drafts_enabled,
    site_title: map.get('site_title')?.trim() || DEFAULT_SETTINGS.site_title,
    site_intro: map.get('site_intro') ?? '',
    site_url: sanitizeHttpUrl(map.get('site_url') ?? ''),
  };
}

export async function getPublicSiteInfo(projectSlug?: string): Promise<{
  site_title: string;
  site_intro: string;
}> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('get_public_site_info', {
    target_project_slug: projectSlug ?? null,
  });

  if (error || !data || typeof data !== 'object') {
    return { site_title: DEFAULT_SETTINGS.site_title, site_intro: '' };
  }

  const info = data as { site_title?: unknown; site_intro?: unknown };
  return {
    site_title:
      typeof info.site_title === 'string' && info.site_title.trim()
        ? info.site_title.trim()
        : DEFAULT_SETTINGS.site_title,
    site_intro: typeof info.site_intro === 'string' ? info.site_intro : '',
  };
}

export async function saveSettings(
  projectId: string,
  next: AppSettings,
): Promise<AppSettings> {
  const supabase = getSupabaseClient();
  const normalizedSchema = normalizeMetadataSchema(next.metadata_schema);
  const normalizedDirectories = normalizeDirectoryList(next.directories);
  const normalized: AppSettings = {
    title_template: next.title_template.trim() || DEFAULT_SETTINGS.title_template,
    default_content: next.default_content,
    default_publish_status:
      next.default_publish_status === 'published' ? 'published' : 'draft',
    editor_default_view: next.editor_default_view,
    editor_font_size: Math.min(20, Math.max(12, Math.round(next.editor_font_size))),
    editor_tab_size: next.editor_tab_size === 4 ? 4 : 2,
    editor_highlight: Boolean(next.editor_highlight),
    editor_format_on_save: Boolean(next.editor_format_on_save),
    editor_theme:
      next.editor_theme === 'light' || next.editor_theme === 'dark'
        ? next.editor_theme
        : 'system',
    prettier_prose_wrap: next.prettier_prose_wrap,
    prettier_print_width:
      next.prettier_print_width === 100 || next.prettier_print_width === 120
        ? next.prettier_print_width
        : 80,
    prettier_single_quote: Boolean(next.prettier_single_quote),
    metadata_schema: normalizedSchema,
    directories: normalizedDirectories,
    guest_cms_access: Boolean(next.guest_cms_access),
    public_drafts_enabled: Boolean(next.public_drafts_enabled),
    site_title: next.site_title.trim() || DEFAULT_SETTINGS.site_title,
    site_intro: next.site_intro.trim(),
    site_url: sanitizeHttpUrl(next.site_url),
  };

  const rows = [
    { project_id: projectId, key: 'title_template', value: normalized.title_template },
    { project_id: projectId, key: 'default_content', value: normalized.default_content },
    {
      project_id: projectId,
      key: 'default_publish_status',
      value: normalized.default_publish_status,
    },
    { project_id: projectId, key: 'editor_default_view', value: normalized.editor_default_view },
    {
      project_id: projectId,
      key: 'editor_font_size',
      value: String(normalized.editor_font_size),
    },
    { project_id: projectId, key: 'editor_tab_size', value: String(normalized.editor_tab_size) },
    {
      project_id: projectId,
      key: 'editor_highlight',
      value: String(normalized.editor_highlight),
    },
    {
      project_id: projectId,
      key: 'editor_format_on_save',
      value: String(normalized.editor_format_on_save),
    },
    { project_id: projectId, key: 'editor_theme', value: normalized.editor_theme },
    {
      project_id: projectId,
      key: 'prettier_prose_wrap',
      value: normalized.prettier_prose_wrap,
    },
    {
      project_id: projectId,
      key: 'prettier_print_width',
      value: String(normalized.prettier_print_width),
    },
    {
      project_id: projectId,
      key: 'prettier_single_quote',
      value: String(normalized.prettier_single_quote),
    },
    { project_id: projectId, key: 'metadata_schema', value: JSON.stringify(normalizedSchema) },
    { project_id: projectId, key: 'directories', value: JSON.stringify(normalizedDirectories) },
    {
      project_id: projectId,
      key: 'guest_cms_access',
      value: String(normalized.guest_cms_access),
    },
    {
      project_id: projectId,
      key: 'public_drafts_enabled',
      value: String(normalized.public_drafts_enabled),
    },
    { project_id: projectId, key: 'site_title', value: normalized.site_title },
    { project_id: projectId, key: 'site_intro', value: normalized.site_intro },
    { project_id: projectId, key: 'site_url', value: normalized.site_url },
  ];

  const { error } = await supabase
    .from('settings')
    .upsert(rows, { onConflict: 'project_id,key' });

  if (error) {
    throw new Error(error.message);
  }

  return normalized;
}

// ---------- Images (scoped per project folder) ----------

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

export async function uploadImageWithMeta(
  projectId: string,
  file: File,
): Promise<StorageImage> {
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image exceeds the 10 MB upload limit.');
  }

  const ext = ALLOWED_IMAGE_MIME_TO_EXT[file.type.toLowerCase()];
  if (!ext) {
    throw new Error(
      'Unsupported image format. Allowed formats: PNG, JPG, WebP, GIF, AVIF.',
    );
  }

  const supabase = getSupabaseClient();
  const datePath = formatDateYYYYMMDD().replace(/-/g, '/');
  const name = `${Date.now()}-${generateRandomToken(6)}.${ext}`;
  const filePath = `${projectId}/${datePath}/${name}`;

  const { error: uploadError } = await supabase.storage
    .from(IMAGE_STORAGE_BUCKET)
    .upload(filePath, file, {
      cacheControl: '31536000',
      upsert: false,
      contentType: file.type,
    });

  if (uploadError) {
    throw new Error(
      `Image upload failed (${uploadError.message}). Make sure the "${IMAGE_STORAGE_BUCKET}" Storage bucket exists in Supabase.`,
    );
  }

  const { data } = supabase.storage.from(IMAGE_STORAGE_BUCKET).getPublicUrl(filePath);
  return {
    path: filePath,
    name,
    publicUrl: data.publicUrl,
    size: file.size,
    createdAt: new Date().toISOString(),
    mimeType: file.type || undefined,
  };
}

export async function uploadImage(projectId: string, file: File): Promise<string> {
  const uploaded = await uploadImageWithMeta(projectId, file);
  return uploaded.publicUrl;
}

export async function listImages(projectId: string): Promise<StorageImage[]> {
  const supabase = getSupabaseClient();
  const bucket = supabase.storage.from(IMAGE_STORAGE_BUCKET);
  const results: StorageImage[] = [];

  async function walk(prefix: string, depth: number) {
    if (depth > 5) return;
    const { data, error } = await bucket.list(prefix, {
      limit: 100,
      sortBy: { column: 'created_at', order: 'desc' },
    });

    if (error) {
      throw new Error(error.message);
    }

    const folderWalks: Promise<void>[] = [];

    for (const item of data ?? []) {
      if (!item.name || item.name === '.emptyFolderPlaceholder') continue;
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
      const isFolder = item.id === null || !item.metadata;

      if (isFolder) {
        folderWalks.push(walk(fullPath, depth + 1));
      } else {
        const { data: urlData } = bucket.getPublicUrl(fullPath);
        const meta = item.metadata as { size?: number; mimetype?: string } | undefined;
        results.push({
          path: fullPath,
          name: item.name,
          publicUrl: urlData.publicUrl,
          size: typeof meta?.size === 'number' ? meta.size : 0,
          createdAt: item.created_at || item.updated_at || new Date(0).toISOString(),
          mimeType: meta?.mimetype,
        });
      }
    }

    if (folderWalks.length > 0) {
      await Promise.all(folderWalks);
    }
  }

  await walk(projectId, 0);

  return results.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function deleteImage(path: string): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.storage.from(IMAGE_STORAGE_BUCKET).remove([path]);
  if (error) {
    throw new Error(error.message);
  }
}

// ---------- Organization Settings (global) ----------

export async function getOrgSettings(): Promise<OrgSettings> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.from('org_settings').select('key, value');

  if (error) {
    throw new Error(error.message);
  }

  const map = new Map<string, string>();
  for (const row of data ?? []) {
    if (typeof row.key === 'string' && typeof row.value === 'string') {
      map.set(row.key, row.value);
    }
  }

  const rawTheme = map.get('default_theme');
  const default_theme: ThemePreference =
    rawTheme === 'light' || rawTheme === 'dark' || rawTheme === 'system'
      ? rawTheme
      : DEFAULT_ORG_SETTINGS.default_theme;

  return {
    org_name: map.get('org_name')?.trim() || DEFAULT_ORG_SETTINGS.org_name,
    org_description: map.get('org_description') ?? '',
    default_theme,
  };
}

export async function getPublicOrgInfo(): Promise<{
  org_name: string;
  org_description: string;
}> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.rpc('get_public_org_info');

  if (error || !data || typeof data !== 'object') {
    return {
      org_name: DEFAULT_ORG_SETTINGS.org_name,
      org_description: DEFAULT_ORG_SETTINGS.org_description,
    };
  }

  const info = data as { org_name?: unknown; org_description?: unknown };
  return {
    org_name:
      typeof info.org_name === 'string' && info.org_name.trim()
        ? info.org_name.trim()
        : DEFAULT_ORG_SETTINGS.org_name,
    org_description: typeof info.org_description === 'string' ? info.org_description : '',
  };
}

export async function saveOrgSettings(next: OrgSettings): Promise<OrgSettings> {
  const supabase = getSupabaseClient();
  const normalized: OrgSettings = {
    org_name: next.org_name.trim() || DEFAULT_ORG_SETTINGS.org_name,
    org_description: next.org_description.trim(),
    default_theme:
      next.default_theme === 'light' || next.default_theme === 'dark'
        ? next.default_theme
        : 'system',
  };

  const rows = [
    { key: 'org_name', value: normalized.org_name },
    { key: 'org_description', value: normalized.org_description },
    { key: 'default_theme', value: normalized.default_theme },
  ];

  const { error } = await supabase
    .from('org_settings')
    .upsert(rows, { onConflict: 'key' });

  if (error) {
    throw new Error(error.message);
  }

  return normalized;
}

// ---------- Members (global) ----------

function normalizeMember(row: Record<string, unknown>): Member {
  const rawRole = row.role;
  const role: MemberRole = rawRole === 'admin' ? 'admin' : 'member';
  const rawStatus = row.status;
  const status: MemberStatus =
    rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : 'pending';
  return {
    user_id: String(row.user_id ?? ''),
    email: String(row.email ?? ''),
    role,
    status,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

export async function getMyMember(userId: string): Promise<Member | null> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('members')
    .select('user_id, email, role, status, created_at, updated_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data) return null;
  return normalizeMember(data as Record<string, unknown>);
}

export async function listMembers(): Promise<Member[]> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('members')
    .select('user_id, email, role, status, created_at, updated_at')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => normalizeMember(row as Record<string, unknown>));
}

export async function updateMember(
  userId: string,
  patch: { status?: MemberStatus; role?: MemberRole },
): Promise<Member> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('members')
    .update(patch)
    .eq('user_id', userId)
    .select('user_id, email, role, status, created_at, updated_at')
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return normalizeMember(data as Record<string, unknown>);
}

export async function deleteMember(userId: string): Promise<void> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.from('members').delete().eq('user_id', userId);
  if (error) {
    throw new Error(error.message);
  }
}
