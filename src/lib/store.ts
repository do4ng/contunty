import { useEffect, useSyncExternalStore } from 'react';
import {
  DEFAULT_ORG_SETTINGS,
  DEFAULT_SETTINGS,
  createPost as apiCreatePost,
  createProject as apiCreateProject,
  deleteImage as apiDeleteImage,
  deletePost as apiDeletePost,
  deleteProject as apiDeleteProject,
  getOrgSettings as apiGetOrgSettings,
  getPostById as apiGetPostById,
  getPublicOrgInfo as apiGetPublicOrgInfo,
  getPublicSiteInfo as apiGetPublicSiteInfo,
  getSettings as apiGetSettings,
  listImages as apiListImages,
  listPosts as apiListPosts,
  listPostsWithContent as apiListPostsWithContent,
  listProjects as apiListProjects,
  listPublicProjects as apiListPublicProjects,
  normalizeDirectoryList,
  normalizeDirectoryName,
  renamePostsDirectory as apiRenamePostsDirectory,
  saveDirectories as apiSaveDirectories,
  saveOrgSettings as apiSaveOrgSettings,
  saveSettings as apiSaveSettings,
  updatePost as apiUpdatePost,
  updatePostDirectory as apiUpdatePostDirectory,
  updatePostPositions as apiUpdatePostPositions,
  updateProject as apiUpdateProject,
  uploadImageWithMeta as apiUploadImageWithMeta,
} from './api';
import { applyThemePreference } from './theme';
import type {
  AppSettings,
  EditorDefaultView,
  OrgSettings,
  Post,
  PostInput,
  PostSummary,
  Project,
  ProjectInput,
  StorageImage,
} from '../types/database';

export interface ProjectDataSlice {
  settings: AppSettings;
  settingsLoaded: boolean;
  settingsLoading: boolean;
  posts: PostSummary[];
  postsLoaded: boolean;
  postsLoading: boolean;
  postsError: string | null;
  postsById: Record<string, Post>;
  images: StorageImage[];
  imagesLoaded: boolean;
  imagesLoading: boolean;
  imagesError: string | null;
}

export interface DataStoreState {
  orgSettings: OrgSettings;
  orgSettingsLoaded: boolean;
  publicOrgInfoLoaded: boolean;
  orgSettingsLoading: boolean;
  projects: Project[];
  projectsLoaded: boolean;
  projectsLoading: boolean;
  projectsError: string | null;
  projectsScope: 'approved' | 'public' | null;
  editorViewMode: EditorDefaultView | null;
  byProject: Record<string, ProjectDataSlice>;
}

interface DataStore {
  getState: () => DataStoreState;
  subscribe: (listener: () => void) => () => void;
  getProjectSlice: (projectId: string) => ProjectDataSlice;
  loadOrgSettings: (force?: boolean) => Promise<OrgSettings>;
  loadPublicOrgInfo: () => Promise<{ org_name: string; org_description: string }>;
  updateOrgSettings: (next: OrgSettings) => Promise<OrgSettings>;
  loadProjects: (isApproved: boolean, force?: boolean) => Promise<Project[]>;
  createProject: (input: ProjectInput) => Promise<Project>;
  updateProject: (id: string, input: Partial<ProjectInput>) => Promise<Project>;
  deleteProject: (id: string) => Promise<void>;
  loadSettings: (projectId: string, force?: boolean) => Promise<AppSettings>;
  loadPublicSiteInfo: (
    projectId: string,
    projectSlug?: string,
  ) => Promise<{ site_title: string; site_intro: string }>;
  updateSettings: (projectId: string, next: AppSettings) => Promise<AppSettings>;
  setEditorViewMode: (mode: EditorDefaultView) => void;
  loadPosts: (projectId: string, force?: boolean) => Promise<PostSummary[]>;
  getCachedPost: (projectId: string, idOrSlug: string) => Post | null;
  isPostFresh: (projectId: string, idOrSlug: string) => boolean;
  loadPostById: (projectId: string, idOrSlug: string, force?: boolean) => Promise<Post | null>;
  prefetchPost: (projectId: string, idOrSlug: string) => void;
  prefetchProjectPosts: (projectId: string, force?: boolean) => Promise<void>;
  seedPost: (projectId: string, post: Post) => void;
  createPost: (projectId: string, input: PostInput) => Promise<Post>;
  updatePost: (projectId: string, id: string, input: PostInput) => Promise<Post>;
  movePost: (projectId: string, id: string, directory: string) => Promise<void>;
  reorderPosts: (
    projectId: string,
    draggedId: string,
    targetId: string,
    placement: 'before' | 'after',
  ) => Promise<void>;
  deletePost: (projectId: string, id: string) => Promise<void>;
  addDirectory: (projectId: string, name: string) => Promise<string[]>;
  renameDirectory: (projectId: string, oldName: string, newName: string) => Promise<string[]>;
  deleteDirectory: (projectId: string, name: string) => Promise<string[]>;
  loadImages: (projectId: string, force?: boolean) => Promise<StorageImage[]>;
  uploadImage: (projectId: string, file: File) => Promise<StorageImage>;
  deleteImage: (projectId: string, path: string) => Promise<void>;
  clear: () => void;
}

declare global {
  var __CONTUNTY_DATA_STORE_V2__: DataStore | undefined;
}

export const EMPTY_PROJECT_SLICE: ProjectDataSlice = {
  settings: DEFAULT_SETTINGS,
  settingsLoaded: false,
  settingsLoading: false,
  posts: [],
  postsLoaded: false,
  postsLoading: false,
  postsError: null,
  postsById: {},
  images: [],
  imagesLoaded: false,
  imagesLoading: false,
  imagesError: null,
};

const INITIAL_STATE: DataStoreState = {
  orgSettings: DEFAULT_ORG_SETTINGS,
  orgSettingsLoaded: false,
  publicOrgInfoLoaded: false,
  orgSettingsLoading: false,
  projects: [],
  projectsLoaded: false,
  projectsLoading: false,
  projectsError: null,
  projectsScope: null,
  editorViewMode: null,
  byProject: {},
};

function toSummary(post: Post): PostSummary {
  return {
    id: post.id,
    project_id: post.project_id,
    slug: post.slug,
    title: post.title,
    directory: post.directory ?? '',
    position: post.position ?? 0,
    metadata: post.metadata ?? {},
    is_published: post.is_published,
    created_at: post.created_at,
    updated_at: post.updated_at,
  };
}

const STORAGE_CACHE_KEY = 'contunty_cache_v2';
const POST_CACHE_PREFIX = 'contunty_post_v2:';
const POST_CACHE_INDEX_KEY = 'contunty_post_index_v2';
const MAX_CACHED_POSTS = 50;
const POST_CACHE_TTL_MS = 5 * 60 * 1000;

interface PersistedProjectSlice {
  settings?: AppSettings;
  posts?: PostSummary[];
}

interface PersistedCache {
  orgSettings?: OrgSettings;
  projects?: Project[];
  editorViewMode?: EditorDefaultView;
  byProject?: Record<string, PersistedProjectSlice>;
}

interface PostCacheIndex {
  bySlug: Record<string, string>;
  order: string[];
}

interface CachedPostEntry {
  post: Post;
  cachedAt: number;
}

function isCacheFresh(cachedAt: number | undefined): boolean {
  return typeof cachedAt === 'number' && Date.now() - cachedAt < POST_CACHE_TTL_MS;
}

function normalizeEditorViewMode(raw: unknown): EditorDefaultView | null {
  return raw === 'write' || raw === 'split' || raw === 'preview' ? raw : null;
}

function slugCacheKey(projectId: string, slug: string): string {
  return `${projectId}:${slug}`;
}

function readPersistedCache(): PersistedCache | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedCache;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writePersistedCache(state: DataStoreState): void {
  if (typeof window === 'undefined') return;
  try {
    const byProject: Record<string, PersistedProjectSlice> = {};
    for (const [projectId, slice] of Object.entries(state.byProject)) {
      byProject[projectId] = {
        settings: slice.settings,
        posts: slice.posts,
      };
    }
    const payload: PersistedCache = {
      orgSettings: state.orgSettings,
      projects: state.projects,
      ...(state.editorViewMode ? { editorViewMode: state.editorViewMode } : {}),
      byProject,
    };
    window.localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota or storage access errors
  }
}

function readPostCacheIndex(): PostCacheIndex {
  if (typeof window === 'undefined') return { bySlug: {}, order: [] };
  try {
    const raw = window.localStorage.getItem(POST_CACHE_INDEX_KEY);
    if (!raw) return { bySlug: {}, order: [] };
    const parsed = JSON.parse(raw) as Partial<PostCacheIndex>;
    return {
      bySlug: parsed?.bySlug && typeof parsed.bySlug === 'object' ? { ...parsed.bySlug } : {},
      order: Array.isArray(parsed?.order)
        ? parsed.order.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return { bySlug: {}, order: [] };
  }
}

function writePostCacheIndex(index: PostCacheIndex): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(POST_CACHE_INDEX_KEY, JSON.stringify(index));
  } catch {
    // Ignore storage access errors
  }
}

function readCachedPostFromStorage(
  projectId: string,
  idOrSlug: string,
  posts: PostSummary[],
): CachedPostEntry | null {
  if (typeof window === 'undefined' || !projectId || !idOrSlug) return null;
  try {
    const index = readPostCacheIndex();
    const resolvedId =
      index.bySlug[slugCacheKey(projectId, idOrSlug)] ??
      posts.find((p) => p.slug === idOrSlug || p.id === idOrSlug)?.id ??
      idOrSlug;
    const raw = window.localStorage.getItem(`${POST_CACHE_PREFIX}${resolvedId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedPostEntry> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.post ||
      typeof parsed.post.id !== 'string' ||
      parsed.post.project_id !== projectId
    ) {
      return null;
    }
    return {
      post: parsed.post,
      cachedAt: typeof parsed.cachedAt === 'number' ? parsed.cachedAt : 0,
    };
  } catch {
    return null;
  }
}

function writeCachedPostToStorage(post: Post, cachedAt = Date.now()): void {
  if (typeof window === 'undefined' || !post?.id) return;
  try {
    const entry: CachedPostEntry = { post, cachedAt };
    window.localStorage.setItem(`${POST_CACHE_PREFIX}${post.id}`, JSON.stringify(entry));
    const index = readPostCacheIndex();
    const targetSlugKey = slugCacheKey(post.project_id, post.slug);
    for (const [k, id] of Object.entries(index.bySlug)) {
      if (id === post.id && k !== targetSlugKey) {
        delete index.bySlug[k];
      }
    }
    if (post.slug && post.project_id) {
      index.bySlug[targetSlugKey] = post.id;
    }
    index.order = [...index.order.filter((id) => id !== post.id), post.id];
    while (index.order.length > MAX_CACHED_POSTS) {
      const evictedId = index.order.shift();
      if (!evictedId) break;
      window.localStorage.removeItem(`${POST_CACHE_PREFIX}${evictedId}`);
      for (const [k, id] of Object.entries(index.bySlug)) {
        if (id === evictedId) delete index.bySlug[k];
      }
    }
    writePostCacheIndex(index);
  } catch {
    // Ignore quota or storage access errors
  }
}

function removeCachedPostFromStorage(id: string): void {
  if (typeof window === 'undefined' || !id) return;
  try {
    window.localStorage.removeItem(`${POST_CACHE_PREFIX}${id}`);
    const index = readPostCacheIndex();
    index.order = index.order.filter((item) => item !== id);
    for (const [k, mappedId] of Object.entries(index.bySlug)) {
      if (mappedId === id) delete index.bySlug[k];
    }
    writePostCacheIndex(index);
  } catch {
    // Ignore storage access errors
  }
}

function clearPersistedCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_CACHE_KEY);
    const index = readPostCacheIndex();
    for (const id of index.order) {
      window.localStorage.removeItem(`${POST_CACHE_PREFIX}${id}`);
    }
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const key = window.localStorage.key(i);
      if (key && (key.startsWith(POST_CACHE_PREFIX) || key === 'contunty_cache_v1')) {
        window.localStorage.removeItem(key);
      }
    }
    window.localStorage.removeItem(POST_CACHE_INDEX_KEY);
  } catch {
    // Ignore storage access errors
  }
}

function createDataStore(): DataStore {
  const persisted = readPersistedCache();
  const postCachedAt = new Map<string, number>();
  const initialByProject: Record<string, ProjectDataSlice> = {};
  if (persisted?.byProject && typeof persisted.byProject === 'object') {
    for (const [projectId, slice] of Object.entries(persisted.byProject)) {
      initialByProject[projectId] = {
        ...EMPTY_PROJECT_SLICE,
        settings: slice?.settings
          ? { ...DEFAULT_SETTINGS, ...slice.settings }
          : DEFAULT_SETTINGS,
        posts: Array.isArray(slice?.posts) ? slice.posts : [],
        postsById: {},
      };
    }
  }

  // Hydrate cached full posts from localStorage into memory so clicks are instant even after reload
  if (typeof window !== 'undefined') {
    const index = readPostCacheIndex();
    for (const id of index.order) {
      try {
        const raw = window.localStorage.getItem(`${POST_CACHE_PREFIX}${id}`);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Partial<CachedPostEntry> | null;
        if (!parsed?.post?.id || !parsed.post.project_id) continue;
        const pid = parsed.post.project_id;
        if (!initialByProject[pid]) {
          initialByProject[pid] = { ...EMPTY_PROJECT_SLICE, postsById: {} };
        }
        initialByProject[pid].postsById[parsed.post.id] = parsed.post;
        if (typeof parsed.cachedAt === 'number') {
          postCachedAt.set(parsed.post.id, parsed.cachedAt);
        }
      } catch {
        // Ignore malformed entry
      }
    }
  }

  let state: DataStoreState = {
    ...INITIAL_STATE,
    orgSettings: persisted?.orgSettings
      ? { ...DEFAULT_ORG_SETTINGS, ...persisted.orgSettings }
      : DEFAULT_ORG_SETTINGS,
    projects: Array.isArray(persisted?.projects) ? persisted.projects : [],
    editorViewMode: normalizeEditorViewMode(persisted?.editorViewMode),
    byProject: initialByProject,
  };
  const listeners = new Set<() => void>();

  let orgSettingsInFlight: Promise<OrgSettings> | null = null;
  let publicOrgInfoLoaded = false;
  let publicOrgInfoInFlight: Promise<{ org_name: string; org_description: string }> | null = null;
  let projectsInFlight: Promise<Project[]> | null = null;
  const settingsInFlight = new Map<string, Promise<AppSettings>>();
  const publicInfoLoaded = new Set<string>();
  const publicInfoInFlight = new Map<string, Promise<{ site_title: string; site_intro: string }>>();
  const postsInFlight = new Map<string, Promise<PostSummary[]>>();
  const projectPostsPrewarmInFlight = new Map<string, Promise<void>>();
  const projectPostsPrewarmedAt = new Map<string, number>();
  const imagesInFlight = new Map<string, Promise<StorageImage[]>>();
  const postByIdInFlight = new Map<string, Promise<Post | null>>();

  function getProjectSlice(projectId: string): ProjectDataSlice {
    return state.byProject[projectId] ?? EMPTY_PROJECT_SLICE;
  }

  function emit(patch: Partial<DataStoreState>, persist = false) {
    state = { ...state, ...patch };
    if (persist) {
      writePersistedCache(state);
    }
    for (const listener of listeners) {
      listener();
    }
  }

  function emitSlice(
    projectId: string,
    patch: Partial<ProjectDataSlice>,
    persist = false,
  ) {
    const current = getProjectSlice(projectId);
    const nextSlice: ProjectDataSlice = { ...current, ...patch };
    emit(
      {
        byProject: {
          ...state.byProject,
          [projectId]: nextSlice,
        },
      },
      persist,
    );
  }

  async function loadOrgSettings(force = false): Promise<OrgSettings> {
    if (!force && state.orgSettingsLoaded) {
      return state.orgSettings;
    }
    if (orgSettingsInFlight) {
      return orgSettingsInFlight;
    }

    emit({ orgSettingsLoading: true });
    orgSettingsInFlight = apiGetOrgSettings()
      .then((loaded) => {
        emit(
          {
            orgSettings: loaded,
            orgSettingsLoaded: true,
            orgSettingsLoading: false,
          },
          true,
        );
        return loaded;
      })
      .catch((err) => {
        emit({ orgSettingsLoading: false, orgSettingsLoaded: true });
        throw err;
      })
      .finally(() => {
        orgSettingsInFlight = null;
      });

    return orgSettingsInFlight;
  }

  async function loadPublicOrgInfo(): Promise<{ org_name: string; org_description: string }> {
    if (state.orgSettingsLoaded || publicOrgInfoLoaded) {
      return {
        org_name: state.orgSettings.org_name,
        org_description: state.orgSettings.org_description,
      };
    }
    if (publicOrgInfoInFlight) {
      return publicOrgInfoInFlight;
    }

    publicOrgInfoInFlight = apiGetPublicOrgInfo()
      .then((info) => {
        publicOrgInfoLoaded = true;
        emit(
          {
            orgSettings: {
              ...state.orgSettings,
              org_name: info.org_name,
              org_description: info.org_description,
            },
            publicOrgInfoLoaded: true,
          },
          true,
        );
        return info;
      })
      .catch(() => {
        publicOrgInfoLoaded = true;
        emit({ publicOrgInfoLoaded: true });
        return {
          org_name: state.orgSettings.org_name,
          org_description: state.orgSettings.org_description,
        };
      })
      .finally(() => {
        publicOrgInfoInFlight = null;
      });

    return publicOrgInfoInFlight;
  }

  async function updateOrgSettings(next: OrgSettings): Promise<OrgSettings> {
    applyThemePreference(next.default_theme);
    const saved = await apiSaveOrgSettings(next);
    emit(
      {
        orgSettings: saved,
        orgSettingsLoaded: true,
        orgSettingsLoading: false,
      },
      true,
    );
    return saved;
  }

  async function loadProjects(isApproved: boolean, force = false): Promise<Project[]> {
    const scope = isApproved ? 'approved' : 'public';
    if (!force && state.projectsLoaded && state.projectsScope === scope) {
      return state.projects;
    }
    if (projectsInFlight && state.projectsScope === scope) {
      return projectsInFlight;
    }

    emit({ projectsLoading: true, projectsError: null, projectsScope: scope });
    projectsInFlight = (isApproved ? apiListProjects() : apiListPublicProjects())
      .then((rows) => {
        emit(
          {
            projects: rows,
            projectsLoaded: true,
            projectsLoading: false,
            projectsError: null,
            projectsScope: scope,
          },
          true,
        );
        return rows;
      })
      .catch((err) => {
        emit({
          projectsLoading: false,
          projectsError: err instanceof Error ? err.message : 'Failed to load projects.',
        });
        throw err;
      })
      .finally(() => {
        projectsInFlight = null;
      });

    return projectsInFlight;
  }

  async function createProject(input: ProjectInput): Promise<Project> {
    const created = await apiCreateProject(input);
    emit(
      {
        projects: [...state.projects.filter((p) => p.id !== created.id), created],
        projectsLoaded: true,
      },
      true,
    );
    return created;
  }

  async function updateProject(
    id: string,
    input: Partial<ProjectInput>,
  ): Promise<Project> {
    const updated = await apiUpdateProject(id, input);
    emit(
      {
        projects: state.projects.map((p) => (p.id === id ? updated : p)),
      },
      true,
    );
    return updated;
  }

  async function deleteProject(id: string): Promise<void> {
    await apiDeleteProject(id);
    const nextByProject = { ...state.byProject };
    delete nextByProject[id];
    emit(
      {
        projects: state.projects.filter((p) => p.id !== id),
        byProject: nextByProject,
      },
      true,
    );
  }

  async function loadSettings(projectId: string, force = false): Promise<AppSettings> {
    const slice = getProjectSlice(projectId);
    if (!force && slice.settingsLoaded) {
      return slice.settings;
    }
    const existing = settingsInFlight.get(projectId);
    if (existing) {
      return existing;
    }

    emitSlice(projectId, { settingsLoading: true });
    const promise = apiGetSettings(projectId)
      .then((loaded) => {
        applyThemePreference(loaded.editor_theme);
        emitSlice(
          projectId,
          {
            settings: loaded,
            settingsLoaded: true,
            settingsLoading: false,
          },
          true,
        );
        return loaded;
      })
      .catch((err) => {
        emitSlice(projectId, { settingsLoading: false });
        throw err;
      })
      .finally(() => {
        settingsInFlight.delete(projectId);
      });

    settingsInFlight.set(projectId, promise);
    return promise;
  }

  async function loadPublicSiteInfo(
    projectId: string,
    projectSlug?: string,
  ): Promise<{ site_title: string; site_intro: string }> {
    const slice = getProjectSlice(projectId);
    if (slice.settingsLoaded || publicInfoLoaded.has(projectId)) {
      return {
        site_title: slice.settings.site_title,
        site_intro: slice.settings.site_intro,
      };
    }
    const existing = publicInfoInFlight.get(projectId);
    if (existing) {
      return existing;
    }

    const promise = apiGetPublicSiteInfo(projectSlug)
      .then((info) => {
        publicInfoLoaded.add(projectId);
        const latest = getProjectSlice(projectId);
        emitSlice(
          projectId,
          {
            settings: {
              ...latest.settings,
              site_title: info.site_title,
              site_intro: info.site_intro,
            },
          },
          true,
        );
        return info;
      })
      .finally(() => {
        publicInfoInFlight.delete(projectId);
      });

    publicInfoInFlight.set(projectId, promise);
    return promise;
  }

  async function updateSettings(projectId: string, next: AppSettings): Promise<AppSettings> {
    applyThemePreference(next.editor_theme);
    const persistedSettings = await apiSaveSettings(projectId, next);
    emitSlice(
      projectId,
      {
        settings: persistedSettings,
        settingsLoaded: true,
        settingsLoading: false,
      },
      true,
    );
    return persistedSettings;
  }

  async function loadPosts(projectId: string, force = false): Promise<PostSummary[]> {
    const slice = getProjectSlice(projectId);
    if (!force && slice.postsLoaded) {
      return slice.posts;
    }
    const existing = postsInFlight.get(projectId);
    if (existing) {
      return existing;
    }

    emitSlice(projectId, { postsLoading: true, postsError: null });
    const promise = apiListPosts(projectId)
      .then((rows) => {
        emitSlice(
          projectId,
          {
            posts: rows,
            postsLoaded: true,
            postsLoading: false,
            postsError: null,
          },
          true,
        );
        // Quietly prewarm full post content in the background so clicking any post is instant
        if (rows.length > 0) {
          void prefetchProjectPosts(projectId, force).catch(() => {});
        }
        return rows;
      })
      .catch((err) => {
        emitSlice(projectId, {
          postsLoading: false,
          postsError: err instanceof Error ? err.message : 'Failed to load posts.',
        });
        throw err;
      })
      .finally(() => {
        postsInFlight.delete(projectId);
      });

    postsInFlight.set(projectId, promise);
    return promise;
  }

  function findMemoryPost(projectId: string, idOrSlug: string): Post | null {
    const slice = getProjectSlice(projectId);
    const direct = slice.postsById[idOrSlug];
    if (direct) return direct;
    return Object.values(slice.postsById).find((p) => p.slug === idOrSlug) ?? null;
  }

  function isPostFresh(projectId: string, idOrSlug: string): boolean {
    if (!projectId || !idOrSlug) return false;
    const mem = findMemoryPost(projectId, idOrSlug);
    if (!mem) return false;
    return isCacheFresh(postCachedAt.get(mem.id));
  }

  function getCachedPost(projectId: string, idOrSlug: string): Post | null {
    if (!projectId || !idOrSlug) return null;
    const mem = findMemoryPost(projectId, idOrSlug);
    if (mem) return mem;
    const slice = getProjectSlice(projectId);
    const fromStorage = readCachedPostFromStorage(projectId, idOrSlug, slice.posts);
    return fromStorage ? fromStorage.post : null;
  }

  async function prefetchProjectPosts(projectId: string, force = false): Promise<void> {
    if (!projectId) return;
    if (!force && isCacheFresh(projectPostsPrewarmedAt.get(projectId))) {
      return;
    }
    const existing = projectPostsPrewarmInFlight.get(projectId);
    if (existing) {
      return existing;
    }

    const promise = apiListPostsWithContent(projectId, MAX_CACHED_POSTS)
      .then((posts) => {
        const now = Date.now();
        projectPostsPrewarmedAt.set(projectId, now);
        if (posts.length === 0) return;

        const latest = getProjectSlice(projectId);
        const nextById = { ...latest.postsById };
        let changed = false;

        for (const post of posts) {
          postCachedAt.set(post.id, now);
          writeCachedPostToStorage(post, now);
          const prev = nextById[post.id];
          if (!prev || prev.updated_at !== post.updated_at || prev.content !== post.content) {
            nextById[post.id] = post;
            changed = true;
          }
        }

        if (changed) {
          emitSlice(projectId, { postsById: nextById });
        }
      })
      .finally(() => {
        projectPostsPrewarmInFlight.delete(projectId);
      });

    projectPostsPrewarmInFlight.set(projectId, promise);
    return promise;
  }

  function prefetchPost(projectId: string, idOrSlug: string): void {
    if (!projectId || !idOrSlug) return;
    if (isPostFresh(projectId, idOrSlug)) return;
    void loadPostById(projectId, idOrSlug, true).catch(() => {});
  }

  async function loadPostById(
    projectId: string,
    idOrSlug: string,
    force = false,
  ): Promise<Post | null> {
    if (!projectId || !idOrSlug) return null;
    const slice = getProjectSlice(projectId);
    if (!force) {
      const mem = findMemoryPost(projectId, idOrSlug);
      if (mem && isCacheFresh(postCachedAt.get(mem.id))) return mem;
      const fromStorage = readCachedPostFromStorage(projectId, idOrSlug, slice.posts);
      if (fromStorage && isCacheFresh(fromStorage.cachedAt)) {
        postCachedAt.set(fromStorage.post.id, fromStorage.cachedAt);
        emitSlice(projectId, {
          postsById: { ...slice.postsById, [fromStorage.post.id]: fromStorage.post },
        });
        return fromStorage.post;
      }
    }

    const inflightKey = `${projectId}:${idOrSlug}`;
    const existing = postByIdInFlight.get(inflightKey);
    if (existing) {
      return existing;
    }

    const promise = apiGetPostById(projectId, idOrSlug)
      .then((post) => {
        if (post) {
          const now = Date.now();
          postCachedAt.set(post.id, now);
          writeCachedPostToStorage(post, now);
          const latest = getProjectSlice(projectId);
          emitSlice(projectId, {
            postsById: { ...latest.postsById, [post.id]: post },
          });
        }
        return post;
      })
      .finally(() => {
        postByIdInFlight.delete(inflightKey);
      });

    postByIdInFlight.set(inflightKey, promise);
    return promise;
  }

  async function createPost(projectId: string, input: PostInput): Promise<Post> {
    const slice = getProjectSlice(projectId);
    const minPos =
      slice.posts.length > 0
        ? Math.min(...slice.posts.map((p) => p.position ?? 0))
        : 0;
    const created = await apiCreatePost(projectId, {
      ...input,
      position: input.position ?? minPos - 1,
    });
    const summary = toSummary(created);
    const latest = getProjectSlice(projectId);
    const nextPosts = [summary, ...latest.posts.filter((p) => p.id !== created.id)];

    const now = Date.now();
    postCachedAt.set(created.id, now);
    writeCachedPostToStorage(created, now);
    emitSlice(
      projectId,
      {
        posts: nextPosts,
        postsById: { ...latest.postsById, [created.id]: created },
      },
      true,
    );

    return created;
  }

  async function updatePost(projectId: string, id: string, input: PostInput): Promise<Post> {
    const updated = await apiUpdatePost(projectId, id, input);
    const summary = toSummary(updated);
    const latest = getProjectSlice(projectId);
    const exists = latest.posts.some((p) => p.id === id);
    const nextPosts = exists
      ? latest.posts.map((p) => (p.id === id ? summary : p))
      : [summary, ...latest.posts];

    const now = Date.now();
    postCachedAt.set(id, now);
    writeCachedPostToStorage(updated, now);
    emitSlice(
      projectId,
      {
        posts: nextPosts,
        postsById: { ...latest.postsById, [id]: updated },
      },
      true,
    );

    return updated;
  }

  async function reorderPosts(
    projectId: string,
    draggedId: string,
    targetId: string,
    placement: 'before' | 'after',
  ): Promise<void> {
    if (!draggedId || !targetId || draggedId === targetId) return;

    const slice = getProjectSlice(projectId);
    const prevPosts = slice.posts;
    const prevById = slice.postsById;

    const dragged = prevPosts.find((p) => p.id === draggedId);
    if (!dragged) return;

    const withoutDragged = prevPosts.filter((p) => p.id !== draggedId);
    const targetIndex = withoutDragged.findIndex((p) => p.id === targetId);
    if (targetIndex === -1) return;

    const insertIndex = placement === 'after' ? targetIndex + 1 : targetIndex;
    const reordered = [...withoutDragged];
    reordered.splice(insertIndex, 0, dragged);

    const changed: Array<{ id: string; position: number }> = [];
    const nextPosts = reordered.map((post, idx) => {
      if (post.position !== idx) {
        changed.push({ id: post.id, position: idx });
        return { ...post, position: idx };
      }
      return post;
    });

    if (changed.length === 0) return;

    const nextById = { ...prevById };
    for (const { id, position } of changed) {
      if (nextById[id]) {
        nextById[id] = { ...nextById[id], position };
        writeCachedPostToStorage(nextById[id]);
      }
    }

    emitSlice(projectId, { posts: nextPosts, postsById: nextById }, true);

    try {
      await apiUpdatePostPositions(projectId, changed);
    } catch (err) {
      for (const { id } of changed) {
        if (prevById[id]) writeCachedPostToStorage(prevById[id]);
      }
      emitSlice(projectId, { posts: prevPosts, postsById: prevById }, true);
      throw err;
    }
  }

  async function movePost(projectId: string, id: string, directory: string): Promise<void> {
    const targetDir = normalizeDirectoryName(directory);
    const slice = getProjectSlice(projectId);
    const prevPosts = slice.posts;
    const prevById = slice.postsById;

    const nextPosts = slice.posts.map((p) =>
      p.id === id ? { ...p, directory: targetDir } : p,
    );
    const cached = slice.postsById[id];
    const nextById = cached
      ? { ...slice.postsById, [id]: { ...cached, directory: targetDir } }
      : slice.postsById;
    if (nextById[id]) {
      writeCachedPostToStorage(nextById[id]);
    }

    emitSlice(projectId, { posts: nextPosts, postsById: nextById }, true);

    try {
      await apiUpdatePostDirectory(projectId, id, targetDir);
    } catch (err) {
      if (prevById[id]) writeCachedPostToStorage(prevById[id]);
      emitSlice(projectId, { posts: prevPosts, postsById: prevById }, true);
      throw err;
    }
  }

  async function deletePost(projectId: string, id: string): Promise<void> {
    await apiDeletePost(projectId, id);
    const slice = getProjectSlice(projectId);
    const nextById = { ...slice.postsById };
    delete nextById[id];
    postCachedAt.delete(id);
    removeCachedPostFromStorage(id);

    emitSlice(
      projectId,
      {
        posts: slice.posts.filter((p) => p.id !== id),
        postsById: nextById,
      },
      true,
    );
  }

  async function addDirectory(projectId: string, name: string): Promise<string[]> {
    const slice = getProjectSlice(projectId);
    const cleaned = normalizeDirectoryName(name);
    if (!cleaned) return slice.settings.directories;
    const nextDirs = normalizeDirectoryList([...slice.settings.directories, cleaned]);
    emitSlice(projectId, {
      settings: { ...slice.settings, directories: nextDirs },
    });
    const saved = await apiSaveDirectories(projectId, nextDirs);
    const latest = getProjectSlice(projectId);
    emitSlice(
      projectId,
      {
        settings: { ...latest.settings, directories: saved },
      },
      true,
    );
    return saved;
  }

  async function renameDirectory(
    projectId: string,
    oldName: string,
    newName: string,
  ): Promise<string[]> {
    const slice = getProjectSlice(projectId);
    const from = normalizeDirectoryName(oldName);
    const to = normalizeDirectoryName(newName);
    if (!from || !to || from === to) return slice.settings.directories;

    const nextDirs = normalizeDirectoryList([
      ...slice.settings.directories.filter((d) => d !== from),
      to,
    ]);
    const nextPosts = slice.posts.map((p) =>
      p.directory === from ? { ...p, directory: to } : p,
    );
    const nextById: Record<string, Post> = {};
    for (const [k, v] of Object.entries(slice.postsById)) {
      nextById[k] = v.directory === from ? { ...v, directory: to } : v;
    }

    emitSlice(
      projectId,
      {
        settings: { ...slice.settings, directories: nextDirs },
        posts: nextPosts,
        postsById: nextById,
      },
      true,
    );

    await Promise.all([
      apiRenamePostsDirectory(projectId, from, to),
      apiSaveDirectories(projectId, nextDirs),
    ]);
    return nextDirs;
  }

  async function deleteDirectory(projectId: string, name: string): Promise<string[]> {
    const slice = getProjectSlice(projectId);
    const target = normalizeDirectoryName(name);
    if (!target) return slice.settings.directories;

    const nextDirs = slice.settings.directories.filter((d) => d !== target);
    const nextPosts = slice.posts.map((p) =>
      p.directory === target ? { ...p, directory: '' } : p,
    );
    const nextById: Record<string, Post> = {};
    for (const [k, v] of Object.entries(slice.postsById)) {
      nextById[k] = v.directory === target ? { ...v, directory: '' } : v;
    }

    emitSlice(
      projectId,
      {
        settings: { ...slice.settings, directories: nextDirs },
        posts: nextPosts,
        postsById: nextById,
      },
      true,
    );

    await Promise.all([
      apiRenamePostsDirectory(projectId, target, ''),
      apiSaveDirectories(projectId, nextDirs),
    ]);
    return nextDirs;
  }

  async function loadImages(projectId: string, force = false): Promise<StorageImage[]> {
    const slice = getProjectSlice(projectId);
    if (!force && slice.imagesLoaded) {
      return slice.images;
    }
    const existing = imagesInFlight.get(projectId);
    if (existing) {
      return existing;
    }

    emitSlice(projectId, { imagesLoading: true, imagesError: null });
    const promise = apiListImages(projectId)
      .then((rows) => {
        emitSlice(projectId, {
          images: rows,
          imagesLoaded: true,
          imagesLoading: false,
          imagesError: null,
        });
        return rows;
      })
      .catch((err) => {
        emitSlice(projectId, {
          imagesLoading: false,
          imagesError: err instanceof Error ? err.message : 'Failed to load images.',
        });
        throw err;
      })
      .finally(() => {
        imagesInFlight.delete(projectId);
      });

    imagesInFlight.set(projectId, promise);
    return promise;
  }

  async function uploadImage(projectId: string, file: File): Promise<StorageImage> {
    const uploaded = await apiUploadImageWithMeta(projectId, file);
    const slice = getProjectSlice(projectId);
    emitSlice(projectId, {
      images: [uploaded, ...slice.images.filter((img) => img.path !== uploaded.path)],
    });
    return uploaded;
  }

  async function deleteImage(projectId: string, path: string): Promise<void> {
    await apiDeleteImage(path);
    const slice = getProjectSlice(projectId);
    emitSlice(projectId, {
      images: slice.images.filter((img) => img.path !== path),
    });
  }

  function seedPost(projectId: string, post: Post) {
    if (!projectId || !post?.id) return;
    const now = Date.now();
    postCachedAt.set(post.id, now);
    writeCachedPostToStorage(post, now);
    const slice = getProjectSlice(projectId);
    const existing = slice.postsById[post.id];
    if (existing && existing.updated_at === post.updated_at && existing.content === post.content) {
      return;
    }
    emitSlice(projectId, {
      postsById: { ...slice.postsById, [post.id]: post },
    });
  }

  function setEditorViewMode(mode: EditorDefaultView) {
    const normalized = normalizeEditorViewMode(mode);
    if (!normalized || state.editorViewMode === normalized) return;
    emit({ editorViewMode: normalized }, true);
  }

  function clear() {
    orgSettingsInFlight = null;
    publicOrgInfoLoaded = false;
    publicOrgInfoInFlight = null;
    projectsInFlight = null;
    settingsInFlight.clear();
    publicInfoLoaded.clear();
    publicInfoInFlight.clear();
    postsInFlight.clear();
    projectPostsPrewarmInFlight.clear();
    projectPostsPrewarmedAt.clear();
    imagesInFlight.clear();
    postByIdInFlight.clear();
    postCachedAt.clear();
    clearPersistedCache();
    emit({ ...INITIAL_STATE, byProject: {} });
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getProjectSlice,
    loadOrgSettings,
    loadPublicOrgInfo,
    updateOrgSettings,
    loadProjects,
    createProject,
    updateProject,
    deleteProject,
    loadSettings,
    loadPublicSiteInfo,
    updateSettings,
    setEditorViewMode,
    loadPosts,
    getCachedPost,
    isPostFresh,
    loadPostById,
    prefetchPost,
    prefetchProjectPosts,
    seedPost,
    createPost,
    updatePost,
    movePost,
    reorderPosts,
    deletePost,
    addDirectory,
    renameDirectory,
    deleteDirectory,
    loadImages,
    uploadImage,
    deleteImage,
    clear,
  };
}

export function getDataStore(): DataStore {
  if (typeof window === 'undefined') {
    return {
      getState: () => INITIAL_STATE,
      subscribe: () => () => {},
      getProjectSlice: () => EMPTY_PROJECT_SLICE,
      loadOrgSettings: async () => DEFAULT_ORG_SETTINGS,
      loadPublicOrgInfo: async () => ({
        org_name: DEFAULT_ORG_SETTINGS.org_name,
        org_description: DEFAULT_ORG_SETTINGS.org_description,
      }),
      updateOrgSettings: async (next) => next,
      loadProjects: async () => [],
      createProject: async () => {
        throw new Error('Client only');
      },
      updateProject: async () => {
        throw new Error('Client only');
      },
      deleteProject: async () => {},
      loadSettings: async () => DEFAULT_SETTINGS,
      loadPublicSiteInfo: async () => ({
        site_title: DEFAULT_SETTINGS.site_title,
        site_intro: '',
      }),
      updateSettings: async (_projectId, next) => next,
      setEditorViewMode: () => {},
      loadPosts: async () => [],
      getCachedPost: () => null,
      isPostFresh: () => false,
      loadPostById: async () => null,
      prefetchPost: () => {},
      prefetchProjectPosts: async () => {},
      seedPost: () => {},
      createPost: async () => {
        throw new Error('Client only');
      },
      updatePost: async () => {
        throw new Error('Client only');
      },
      movePost: async () => {},
      reorderPosts: async () => {},
      deletePost: async () => {},
      addDirectory: async () => [],
      renameDirectory: async () => [],
      deleteDirectory: async () => [],
      loadImages: async () => [],
      uploadImage: async () => {
        throw new Error('Client only');
      },
      deleteImage: async () => {},
      clear: () => {},
    };
  }

  if (!globalThis.__CONTUNTY_DATA_STORE_V2__) {
    globalThis.__CONTUNTY_DATA_STORE_V2__ = createDataStore();
  }

  return globalThis.__CONTUNTY_DATA_STORE_V2__;
}

export function clearDataStore(): void {
  if (typeof window !== 'undefined' && globalThis.__CONTUNTY_DATA_STORE_V2__) {
    globalThis.__CONTUNTY_DATA_STORE_V2__.clear();
  }
}

export function useDataStore(): DataStoreState {
  const store = getDataStore();
  return useSyncExternalStore(store.subscribe, store.getState, () => INITIAL_STATE);
}

export function useOrgSettings(isApproved = true) {
  const state = useDataStore();

  useEffect(() => {
    if (isApproved && !state.orgSettingsLoaded) {
      void getDataStore()
        .loadOrgSettings()
        .catch(() => {});
    } else if (!isApproved && !state.orgSettingsLoaded) {
      void getDataStore()
        .loadPublicOrgInfo()
        .catch(() => {});
    }
  }, [isApproved, state.orgSettingsLoaded]);

  return {
    orgSettings: state.orgSettings,
    loaded: state.orgSettingsLoaded,
    ready: state.orgSettingsLoaded || (!isApproved && state.publicOrgInfoLoaded),
    loading: isApproved && state.orgSettingsLoading && !state.orgSettingsLoaded,
    save: (next: OrgSettings) => getDataStore().updateOrgSettings(next),
    refresh: () => getDataStore().loadOrgSettings(true),
  };
}

export function useProjects(isApproved: boolean) {
  const state = useDataStore();
  const desiredScope = isApproved ? 'approved' : 'public';

  useEffect(() => {
    if (!state.projectsLoaded || state.projectsScope !== desiredScope) {
      void getDataStore()
        .loadProjects(isApproved)
        .catch(() => {});
    }
  }, [isApproved, desiredScope, state.projectsLoaded, state.projectsScope]);

  const hasCached = state.projects.length > 0;

  return {
    projects: state.projects,
    loaded: state.projectsLoaded || hasCached,
    resolved: state.projectsLoaded && state.projectsScope === desiredScope,
    loading: !state.projectsLoaded && !hasCached && state.projectsLoading,
    refreshing: (state.projectsLoaded || hasCached) && state.projectsLoading,
    error: state.projectsError,
    refresh: () => getDataStore().loadProjects(isApproved, true),
    create: (input: ProjectInput) => getDataStore().createProject(input),
    update: (id: string, input: Partial<ProjectInput>) =>
      getDataStore().updateProject(id, input),
    remove: (id: string) => getDataStore().deleteProject(id),
  };
}

export function useProjectBySlug(slug: string | undefined, isApproved: boolean) {
  const { projects, loaded, loading, error, refresh } = useProjects(isApproved);
  const project = slug ? projects.find((p) => p.slug === slug) ?? null : null;
  const notFound = Boolean(slug && loaded && !loading && !project);

  return {
    project,
    projects,
    loaded,
    loading: !project && (loading || !loaded),
    notFound,
    error,
    refresh,
  };
}

export function useSettings(
  projectId: string | undefined,
  enabled = true,
  projectSlug?: string,
) {
  const state = useDataStore();
  const slice = projectId ? state.byProject[projectId] ?? EMPTY_PROJECT_SLICE : EMPTY_PROJECT_SLICE;

  useEffect(() => {
    if (!projectId) return;
    if (enabled && !slice.settingsLoaded) {
      void getDataStore()
        .loadSettings(projectId)
        .catch(() => {});
    } else if (!enabled && !slice.settingsLoaded) {
      void getDataStore()
        .loadPublicSiteInfo(projectId, projectSlug)
        .catch(() => {});
    }
  }, [projectId, projectSlug, enabled, slice.settingsLoaded]);

  return {
    settings: slice.settings,
    loaded: slice.settingsLoaded,
    loading: Boolean(projectId && enabled && slice.settingsLoading && !slice.settingsLoaded),
    save: (next: AppSettings) => {
      if (!projectId) return Promise.resolve(next);
      return getDataStore().updateSettings(projectId, next);
    },
    refresh: () => {
      if (!projectId) return Promise.resolve(DEFAULT_SETTINGS);
      return getDataStore().loadSettings(projectId, true);
    },
  };
}

export function usePosts(projectId: string | undefined) {
  const state = useDataStore();
  const slice = projectId ? state.byProject[projectId] ?? EMPTY_PROJECT_SLICE : EMPTY_PROJECT_SLICE;

  useEffect(() => {
    if (!projectId) return;
    if (!slice.postsLoaded) {
      void getDataStore()
        .loadPosts(projectId)
        .catch(() => {});
    }
  }, [projectId, slice.postsLoaded]);

  const hasCachedPosts = slice.posts.length > 0;

  return {
    posts: slice.posts,
    loaded: slice.postsLoaded || hasCachedPosts,
    loading: Boolean(projectId && !slice.postsLoaded && !hasCachedPosts && slice.postsLoading),
    refreshing: Boolean(projectId && (slice.postsLoaded || hasCachedPosts) && slice.postsLoading),
    error: slice.postsError,
    refresh: () => (projectId ? getDataStore().loadPosts(projectId, true) : Promise.resolve([])),
    move: (id: string, directory: string) =>
      projectId ? getDataStore().movePost(projectId, id, directory) : Promise.resolve(),
    reorder: (draggedId: string, targetId: string, placement: 'before' | 'after') =>
      projectId
        ? getDataStore().reorderPosts(projectId, draggedId, targetId, placement)
        : Promise.resolve(),
    remove: (id: string) =>
      projectId ? getDataStore().deletePost(projectId, id) : Promise.resolve(),
    addDirectory: (name: string) =>
      projectId ? getDataStore().addDirectory(projectId, name) : Promise.resolve([]),
    renameDirectory: (oldName: string, newName: string) =>
      projectId
        ? getDataStore().renameDirectory(projectId, oldName, newName)
        : Promise.resolve([]),
    deleteDirectory: (name: string) =>
      projectId ? getDataStore().deleteDirectory(projectId, name) : Promise.resolve([]),
  };
}

export function usePost(projectId: string | undefined, idOrSlug: string | undefined) {
  const state = useDataStore();
  const slice = projectId ? state.byProject[projectId] ?? EMPTY_PROJECT_SLICE : EMPTY_PROJECT_SLICE;

  let post: Post | null = null;
  if (projectId && idOrSlug) {
    post =
      slice.postsById[idOrSlug] ??
      Object.values(slice.postsById).find((p) => p.slug === idOrSlug) ??
      getDataStore().getCachedPost(projectId, idOrSlug);
  }

  const summary =
    projectId && idOrSlug
      ? slice.posts.find((p) => p.id === idOrSlug || p.slug === idOrSlug) ?? null
      : null;

  const fresh = Boolean(projectId && idOrSlug && getDataStore().isPostFresh(projectId, idOrSlug));

  return { post, summary, fresh };
}

export function useImages(projectId: string | undefined) {
  const state = useDataStore();
  const slice = projectId ? state.byProject[projectId] ?? EMPTY_PROJECT_SLICE : EMPTY_PROJECT_SLICE;

  useEffect(() => {
    if (!projectId) return;
    if (!slice.imagesLoaded) {
      void getDataStore()
        .loadImages(projectId)
        .catch(() => {});
    }
  }, [projectId, slice.imagesLoaded]);

  return {
    images: slice.images,
    loaded: slice.imagesLoaded,
    loading: Boolean(projectId && !slice.imagesLoaded && slice.imagesLoading),
    refreshing: Boolean(projectId && slice.imagesLoaded && slice.imagesLoading),
    error: slice.imagesError,
    refresh: () => (projectId ? getDataStore().loadImages(projectId, true) : Promise.resolve([])),
    upload: (file: File) => {
      if (!projectId) return Promise.reject(new Error('No active project.'));
      return getDataStore().uploadImage(projectId, file);
    },
    remove: (path: string) =>
      projectId ? getDataStore().deleteImage(projectId, path) : Promise.resolve(),
  };
}
