import { useEffect, useSyncExternalStore } from 'react';
import {
  DEFAULT_SETTINGS,
  createPost as apiCreatePost,
  deleteImage as apiDeleteImage,
  deletePost as apiDeletePost,
  getPostById as apiGetPostById,
  getPublicSiteInfo as apiGetPublicSiteInfo,
  getSettings as apiGetSettings,
  listImages as apiListImages,
  listPosts as apiListPosts,
  normalizeDirectoryList,
  normalizeDirectoryName,
  renamePostsDirectory as apiRenamePostsDirectory,
  saveDirectories as apiSaveDirectories,
  saveSettings as apiSaveSettings,
  updatePost as apiUpdatePost,
  updatePostDirectory as apiUpdatePostDirectory,
  updatePostPositions as apiUpdatePostPositions,
  uploadImageWithMeta as apiUploadImageWithMeta,
} from './api';
import { applyThemePreference } from './theme';
import type {
  AppSettings,
  EditorDefaultView,
  Post,
  PostInput,
  PostSummary,
  StorageImage,
} from '../types/database';

interface DataStoreState {
  settings: AppSettings;
  settingsLoaded: boolean;
  settingsLoading: boolean;
  editorViewMode: EditorDefaultView | null;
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

interface DataStore {
  getState: () => DataStoreState;
  subscribe: (listener: () => void) => () => void;
  loadSettings: (force?: boolean) => Promise<AppSettings>;
  loadPublicSiteInfo: () => Promise<{ site_title: string; site_intro: string }>;
  updateSettings: (next: AppSettings) => Promise<AppSettings>;
  setEditorViewMode: (mode: EditorDefaultView) => void;
  loadPosts: (force?: boolean) => Promise<PostSummary[]>;
  getCachedPost: (idOrSlug: string) => Post | null;
  loadPostById: (id: string, force?: boolean) => Promise<Post | null>;
  seedPost: (post: Post) => void;
  createPost: (input: PostInput) => Promise<Post>;
  updatePost: (id: string, input: PostInput) => Promise<Post>;
  movePost: (id: string, directory: string) => Promise<void>;
  reorderPosts: (draggedId: string, targetId: string, placement: 'before' | 'after') => Promise<void>;
  deletePost: (id: string) => Promise<void>;
  addDirectory: (name: string) => Promise<string[]>;
  renameDirectory: (oldName: string, newName: string) => Promise<string[]>;
  deleteDirectory: (name: string) => Promise<string[]>;
  loadImages: (force?: boolean) => Promise<StorageImage[]>;
  uploadImage: (file: File) => Promise<StorageImage>;
  deleteImage: (path: string) => Promise<void>;
  clear: () => void;
}

declare global {
  var __CONTUNTY_DATA_STORE__: DataStore | undefined;
}

const INITIAL_STATE: DataStoreState = {
  settings: DEFAULT_SETTINGS,
  settingsLoaded: false,
  settingsLoading: false,
  editorViewMode: null,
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

function toSummary(post: Post): PostSummary {
  return {
    id: post.id,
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

const STORAGE_CACHE_KEY = 'contunty_cache_v1';
const POST_CACHE_PREFIX = 'contunty_post_v1:';
const POST_CACHE_INDEX_KEY = 'contunty_post_index_v1';
const MAX_CACHED_POSTS = 30;
const POST_CACHE_TTL_MS = 5 * 60 * 1000;

interface PersistedCache {
  settings?: AppSettings;
  editorViewMode?: EditorDefaultView;
  posts?: PostSummary[];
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
    const payload: PersistedCache = {
      settings: state.settings,
      ...(state.editorViewMode ? { editorViewMode: state.editorViewMode } : {}),
      posts: state.posts,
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
  idOrSlug: string,
  posts: PostSummary[],
): CachedPostEntry | null {
  if (typeof window === 'undefined' || !idOrSlug) return null;
  try {
    const index = readPostCacheIndex();
    const resolvedId =
      index.bySlug[idOrSlug] ??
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
      !isCacheFresh(parsed.cachedAt)
    ) {
      removeCachedPostFromStorage(resolvedId);
      return null;
    }
    return { post: parsed.post, cachedAt: parsed.cachedAt as number };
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
    for (const [slug, id] of Object.entries(index.bySlug)) {
      if (id === post.id && slug !== post.slug) {
        delete index.bySlug[slug];
      }
    }
    if (post.slug) {
      index.bySlug[post.slug] = post.id;
    }
    index.order = [...index.order.filter((id) => id !== post.id), post.id];
    while (index.order.length > MAX_CACHED_POSTS) {
      const evictedId = index.order.shift();
      if (!evictedId) break;
      window.localStorage.removeItem(`${POST_CACHE_PREFIX}${evictedId}`);
      for (const [slug, id] of Object.entries(index.bySlug)) {
        if (id === evictedId) delete index.bySlug[slug];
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
    for (const [slug, mappedId] of Object.entries(index.bySlug)) {
      if (mappedId === id) delete index.bySlug[slug];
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
      if (key && key.startsWith(POST_CACHE_PREFIX)) {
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
  let state: DataStoreState = {
    ...INITIAL_STATE,
    settings: persisted?.settings
      ? { ...DEFAULT_SETTINGS, ...persisted.settings }
      : DEFAULT_SETTINGS,
    editorViewMode: normalizeEditorViewMode(persisted?.editorViewMode),
    posts: Array.isArray(persisted?.posts) ? persisted.posts : [],
    postsById: {},
  };
  const listeners = new Set<() => void>();

  let settingsInFlight: Promise<AppSettings> | null = null;
  let publicInfoLoaded = false;
  let publicInfoInFlight: Promise<{ site_title: string; site_intro: string }> | null = null;
  let postsInFlight: Promise<PostSummary[]> | null = null;
  let imagesInFlight: Promise<StorageImage[]> | null = null;
  const postByIdInFlight = new Map<string, Promise<Post | null>>();
  const postCachedAt = new Map<string, number>();

  function emit(patch: Partial<DataStoreState>, persist = false) {
    state = { ...state, ...patch };
    if (persist) {
      writePersistedCache(state);
    }
    for (const listener of listeners) {
      listener();
    }
  }

  async function loadSettings(force = false): Promise<AppSettings> {
    if (!force && state.settingsLoaded) {
      return state.settings;
    }
    if (settingsInFlight) {
      return settingsInFlight;
    }

    emit({ settingsLoading: true });
    settingsInFlight = apiGetSettings()
      .then((loaded) => {
        applyThemePreference(loaded.editor_theme);
        emit(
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
        emit({ settingsLoading: false });
        throw err;
      })
      .finally(() => {
        settingsInFlight = null;
      });

    return settingsInFlight;
  }

  async function loadPublicSiteInfo(): Promise<{ site_title: string; site_intro: string }> {
    if (state.settingsLoaded || publicInfoLoaded) {
      return {
        site_title: state.settings.site_title,
        site_intro: state.settings.site_intro,
      };
    }
    if (publicInfoInFlight) {
      return publicInfoInFlight;
    }

    publicInfoInFlight = apiGetPublicSiteInfo()
      .then((info) => {
        publicInfoLoaded = true;
        emit(
          {
            settings: {
              ...state.settings,
              site_title: info.site_title,
              site_intro: info.site_intro,
            },
          },
          true,
        );
        return info;
      })
      .finally(() => {
        publicInfoInFlight = null;
      });

    return publicInfoInFlight;
  }

  async function updateSettings(next: AppSettings): Promise<AppSettings> {
    applyThemePreference(next.editor_theme);
    const persisted = await apiSaveSettings(next);
    emit(
      {
        settings: persisted,
        settingsLoaded: true,
        settingsLoading: false,
      },
      true,
    );
    return persisted;
  }

  async function loadPosts(force = false): Promise<PostSummary[]> {
    if (!force && state.postsLoaded) {
      return state.posts;
    }
    if (postsInFlight) {
      return postsInFlight;
    }

    emit({ postsLoading: true, postsError: null });
    postsInFlight = apiListPosts()
      .then((rows) => {
        emit(
          {
            posts: rows,
            postsLoaded: true,
            postsLoading: false,
            postsError: null,
          },
          true,
        );
        return rows;
      })
      .catch((err) => {
        emit({
          postsLoading: false,
          postsError: err instanceof Error ? err.message : 'Failed to load posts.',
        });
        throw err;
      })
      .finally(() => {
        postsInFlight = null;
      });

    return postsInFlight;
  }

  function findFreshMemoryPost(idOrSlug: string): Post | null {
    const direct = state.postsById[idOrSlug];
    if (direct && isCacheFresh(postCachedAt.get(direct.id))) {
      return direct;
    }
    const bySlug = Object.values(state.postsById).find((p) => p.slug === idOrSlug);
    if (bySlug && isCacheFresh(postCachedAt.get(bySlug.id))) {
      return bySlug;
    }
    return null;
  }

  function getCachedPost(idOrSlug: string): Post | null {
    if (!idOrSlug) return null;
    const mem = findFreshMemoryPost(idOrSlug);
    if (mem) return mem;
    const fromStorage = readCachedPostFromStorage(idOrSlug, state.posts);
    return fromStorage ? fromStorage.post : null;
  }

  async function loadPostById(idOrSlug: string, force = false): Promise<Post | null> {
    if (!idOrSlug) return null;
    if (!force) {
      const mem = findFreshMemoryPost(idOrSlug);
      if (mem) return mem;
      const fromStorage = readCachedPostFromStorage(idOrSlug, state.posts);
      if (fromStorage) {
        postCachedAt.set(fromStorage.post.id, fromStorage.cachedAt);
        emit({ postsById: { ...state.postsById, [fromStorage.post.id]: fromStorage.post } });
        return fromStorage.post;
      }
    }

    const existing = postByIdInFlight.get(idOrSlug);
    if (existing) {
      return existing;
    }

    const promise = apiGetPostById(idOrSlug)
      .then((post) => {
        if (post) {
          const now = Date.now();
          postCachedAt.set(post.id, now);
          writeCachedPostToStorage(post, now);
          emit({
            postsById: { ...state.postsById, [post.id]: post },
          });
        }
        return post;
      })
      .finally(() => {
        postByIdInFlight.delete(idOrSlug);
      });

    postByIdInFlight.set(idOrSlug, promise);
    return promise;
  }

  async function createPost(input: PostInput): Promise<Post> {
    const minPos =
      state.posts.length > 0
        ? Math.min(...state.posts.map((p) => p.position ?? 0))
        : 0;
    const created = await apiCreatePost({
      ...input,
      position: input.position ?? minPos - 1,
    });
    const summary = toSummary(created);
    const nextPosts = [summary, ...state.posts.filter((p) => p.id !== created.id)];

    const now = Date.now();
    postCachedAt.set(created.id, now);
    writeCachedPostToStorage(created, now);
    emit(
      {
        posts: nextPosts,
        postsById: { ...state.postsById, [created.id]: created },
      },
      true,
    );

    return created;
  }

  async function updatePost(id: string, input: PostInput): Promise<Post> {
    const updated = await apiUpdatePost(id, input);
    const summary = toSummary(updated);
    const exists = state.posts.some((p) => p.id === id);
    const nextPosts = exists
      ? state.posts.map((p) => (p.id === id ? summary : p))
      : [summary, ...state.posts];

    const now = Date.now();
    postCachedAt.set(id, now);
    writeCachedPostToStorage(updated, now);
    emit(
      {
        posts: nextPosts,
        postsById: { ...state.postsById, [id]: updated },
      },
      true,
    );

    return updated;
  }

  async function reorderPosts(
    draggedId: string,
    targetId: string,
    placement: 'before' | 'after',
  ): Promise<void> {
    if (!draggedId || !targetId || draggedId === targetId) return;

    const prevPosts = state.posts;
    const prevById = state.postsById;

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

    emit({ posts: nextPosts, postsById: nextById }, true);

    try {
      await apiUpdatePostPositions(changed);
    } catch (err) {
      for (const { id } of changed) {
        if (prevById[id]) writeCachedPostToStorage(prevById[id]);
      }
      emit({ posts: prevPosts, postsById: prevById }, true);
      throw err;
    }
  }

  async function movePost(id: string, directory: string): Promise<void> {
    const targetDir = normalizeDirectoryName(directory);
    const prevPosts = state.posts;
    const prevById = state.postsById;

    const nextPosts = state.posts.map((p) =>
      p.id === id ? { ...p, directory: targetDir } : p,
    );
    const cached = state.postsById[id];
    const nextById = cached
      ? { ...state.postsById, [id]: { ...cached, directory: targetDir } }
      : state.postsById;
    if (nextById[id]) {
      writeCachedPostToStorage(nextById[id]);
    }

    emit({ posts: nextPosts, postsById: nextById }, true);

    try {
      await apiUpdatePostDirectory(id, targetDir);
    } catch (err) {
      if (prevById[id]) writeCachedPostToStorage(prevById[id]);
      emit({ posts: prevPosts, postsById: prevById }, true);
      throw err;
    }
  }

  async function deletePost(id: string): Promise<void> {
    await apiDeletePost(id);
    const nextById = { ...state.postsById };
    delete nextById[id];
    postCachedAt.delete(id);
    removeCachedPostFromStorage(id);

    emit(
      {
        posts: state.posts.filter((p) => p.id !== id),
        postsById: nextById,
      },
      true,
    );
  }

  async function addDirectory(name: string): Promise<string[]> {
    const cleaned = normalizeDirectoryName(name);
    if (!cleaned) return state.settings.directories;
    const nextDirs = normalizeDirectoryList([...state.settings.directories, cleaned]);
    emit({
      settings: { ...state.settings, directories: nextDirs },
    });
    const saved = await apiSaveDirectories(nextDirs);
    emit({
      settings: { ...state.settings, directories: saved },
    });
    return saved;
  }

  async function renameDirectory(oldName: string, newName: string): Promise<string[]> {
    const from = normalizeDirectoryName(oldName);
    const to = normalizeDirectoryName(newName);
    if (!from || !to || from === to) return state.settings.directories;

    const nextDirs = normalizeDirectoryList([
      ...state.settings.directories.filter((d) => d !== from),
      to,
    ]);
    const nextPosts = state.posts.map((p) =>
      p.directory === from ? { ...p, directory: to } : p,
    );
    const nextById: Record<string, Post> = {};
    for (const [k, v] of Object.entries(state.postsById)) {
      nextById[k] = v.directory === from ? { ...v, directory: to } : v;
    }

    emit({
      settings: { ...state.settings, directories: nextDirs },
      posts: nextPosts,
      postsById: nextById,
    });

    await Promise.all([apiRenamePostsDirectory(from, to), apiSaveDirectories(nextDirs)]);
    return nextDirs;
  }

  async function deleteDirectory(name: string): Promise<string[]> {
    const target = normalizeDirectoryName(name);
    if (!target) return state.settings.directories;

    const nextDirs = state.settings.directories.filter((d) => d !== target);
    const nextPosts = state.posts.map((p) =>
      p.directory === target ? { ...p, directory: '' } : p,
    );
    const nextById: Record<string, Post> = {};
    for (const [k, v] of Object.entries(state.postsById)) {
      nextById[k] = v.directory === target ? { ...v, directory: '' } : v;
    }

    emit({
      settings: { ...state.settings, directories: nextDirs },
      posts: nextPosts,
      postsById: nextById,
    });

    await Promise.all([apiRenamePostsDirectory(target, ''), apiSaveDirectories(nextDirs)]);
    return nextDirs;
  }

  async function loadImages(force = false): Promise<StorageImage[]> {
    if (!force && state.imagesLoaded) {
      return state.images;
    }
    if (imagesInFlight) {
      return imagesInFlight;
    }

    emit({ imagesLoading: true, imagesError: null });
    imagesInFlight = apiListImages()
      .then((rows) => {
        emit({
          images: rows,
          imagesLoaded: true,
          imagesLoading: false,
          imagesError: null,
        });
        return rows;
      })
      .catch((err) => {
        emit({
          imagesLoading: false,
          imagesError: err instanceof Error ? err.message : 'Failed to load images.',
        });
        throw err;
      })
      .finally(() => {
        imagesInFlight = null;
      });

    return imagesInFlight;
  }

  async function uploadImage(file: File): Promise<StorageImage> {
    const uploaded = await apiUploadImageWithMeta(file);
    emit({
      images: [uploaded, ...state.images.filter((img) => img.path !== uploaded.path)],
    });
    return uploaded;
  }

  async function deleteImage(path: string): Promise<void> {
    await apiDeleteImage(path);
    emit({
      images: state.images.filter((img) => img.path !== path),
    });
  }

  function seedPost(post: Post) {
    if (!post?.id) return;
    const now = Date.now();
    postCachedAt.set(post.id, now);
    writeCachedPostToStorage(post, now);
    const existing = state.postsById[post.id];
    if (existing && existing.updated_at === post.updated_at && existing.content === post.content) {
      return;
    }
    emit({
      postsById: { ...state.postsById, [post.id]: post },
    });
  }

  function setEditorViewMode(mode: EditorDefaultView) {
    const normalized = normalizeEditorViewMode(mode);
    if (!normalized || state.editorViewMode === normalized) return;
    emit({ editorViewMode: normalized }, true);
  }

  function clear() {
    settingsInFlight = null;
    publicInfoLoaded = false;
    publicInfoInFlight = null;
    postsInFlight = null;
    imagesInFlight = null;
    postByIdInFlight.clear();
    postCachedAt.clear();
    clearPersistedCache();
    emit({ ...INITIAL_STATE, postsById: {} });
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    loadSettings,
    loadPublicSiteInfo,
    updateSettings,
    setEditorViewMode,
    loadPosts,
    getCachedPost,
    loadPostById,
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
      loadSettings: async () => DEFAULT_SETTINGS,
      loadPublicSiteInfo: async () => ({
        site_title: DEFAULT_SETTINGS.site_title,
        site_intro: '',
      }),
      updateSettings: async (next) => next,
      setEditorViewMode: () => {},
      loadPosts: async () => [],
      getCachedPost: () => null,
      loadPostById: async () => null,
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

  if (!globalThis.__CONTUNTY_DATA_STORE__) {
    globalThis.__CONTUNTY_DATA_STORE__ = createDataStore();
  }

  return globalThis.__CONTUNTY_DATA_STORE__;
}

export function clearDataStore(): void {
  if (typeof window !== 'undefined' && globalThis.__CONTUNTY_DATA_STORE__) {
    globalThis.__CONTUNTY_DATA_STORE__.clear();
  }
}

export function useDataStore(): DataStoreState {
  const store = getDataStore();
  return useSyncExternalStore(store.subscribe, store.getState, () => INITIAL_STATE);
}

/**
 * Returns cached settings immediately and fetches from Supabase only once per session.
 */
export function useSettings(enabled = true) {
  const state = useDataStore();

  useEffect(() => {
    if (enabled && !state.settingsLoaded) {
      void getDataStore()
        .loadSettings()
        .catch(() => {});
    } else if (!enabled && !state.settingsLoaded) {
      void getDataStore()
        .loadPublicSiteInfo()
        .catch(() => {});
    }
  }, [enabled, state.settingsLoaded]);

  return {
    settings: state.settings,
    loaded: state.settingsLoaded,
    loading: enabled && state.settingsLoading && !state.settingsLoaded,
    save: (next: AppSettings) => getDataStore().updateSettings(next),
    refresh: () => getDataStore().loadSettings(true),
  };
}

/**
 * Returns cached posts list immediately and fetches from Supabase only on first load
 * (or explicit refresh). Create / update / delete mutate the cache in place.
 */
export function usePosts() {
  const state = useDataStore();

  useEffect(() => {
    if (!state.postsLoaded) {
      void getDataStore()
        .loadPosts()
        .catch(() => {});
    }
  }, [state.postsLoaded]);

  const hasCachedPosts = state.posts.length > 0;

  return {
    posts: state.posts,
    loaded: state.postsLoaded || hasCachedPosts,
    loading: !state.postsLoaded && !hasCachedPosts && state.postsLoading,
    refreshing: (state.postsLoaded || hasCachedPosts) && state.postsLoading,
    error: state.postsError,
    refresh: () => getDataStore().loadPosts(true),
    move: (id: string, directory: string) => getDataStore().movePost(id, directory),
    reorder: (draggedId: string, targetId: string, placement: 'before' | 'after') =>
      getDataStore().reorderPosts(draggedId, targetId, placement),
    remove: (id: string) => getDataStore().deletePost(id),
    addDirectory: (name: string) => getDataStore().addDirectory(name),
    renameDirectory: (oldName: string, newName: string) =>
      getDataStore().renameDirectory(oldName, newName),
    deleteDirectory: (name: string) => getDataStore().deleteDirectory(name),
  };
}

export function useImages() {
  const state = useDataStore();

  useEffect(() => {
    if (!state.imagesLoaded) {
      void getDataStore()
        .loadImages()
        .catch(() => {});
    }
  }, [state.imagesLoaded]);

  return {
    images: state.images,
    loaded: state.imagesLoaded,
    loading: !state.imagesLoaded && state.imagesLoading,
    refreshing: state.imagesLoaded && state.imagesLoading,
    error: state.imagesError,
    refresh: () => getDataStore().loadImages(true),
    upload: (file: File) => getDataStore().uploadImage(file),
    remove: (path: string) => getDataStore().deleteImage(path),
  };
}
