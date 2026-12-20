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
  uploadImageWithMeta as apiUploadImageWithMeta,
} from './api';
import { applyThemePreference } from './theme';
import type {
  AppSettings,
  Post,
  PostInput,
  PostSummary,
  StorageImage,
} from '../types/database';

interface DataStoreState {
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

interface DataStore {
  getState: () => DataStoreState;
  subscribe: (listener: () => void) => () => void;
  loadSettings: (force?: boolean) => Promise<AppSettings>;
  loadPublicSiteInfo: () => Promise<{ site_title: string; site_intro: string }>;
  updateSettings: (next: AppSettings) => Promise<AppSettings>;
  loadPosts: (force?: boolean) => Promise<PostSummary[]>;
  loadPostById: (id: string, force?: boolean) => Promise<Post | null>;
  createPost: (input: PostInput) => Promise<Post>;
  updatePost: (id: string, input: PostInput) => Promise<Post>;
  movePost: (id: string, directory: string) => Promise<void>;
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
    metadata: post.metadata ?? {},
    is_published: post.is_published,
    created_at: post.created_at,
    updated_at: post.updated_at,
  };
}

function createDataStore(): DataStore {
  let state: DataStoreState = { ...INITIAL_STATE, postsById: {} };
  const listeners = new Set<() => void>();

  let settingsInFlight: Promise<AppSettings> | null = null;
  let publicInfoLoaded = false;
  let publicInfoInFlight: Promise<{ site_title: string; site_intro: string }> | null = null;
  let postsInFlight: Promise<PostSummary[]> | null = null;
  let imagesInFlight: Promise<StorageImage[]> | null = null;
  const postByIdInFlight = new Map<string, Promise<Post | null>>();

  function emit(patch: Partial<DataStoreState>) {
    state = { ...state, ...patch };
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
        emit({
          settings: loaded,
          settingsLoaded: true,
          settingsLoading: false,
        });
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
        emit({
          settings: {
            ...state.settings,
            site_title: info.site_title,
            site_intro: info.site_intro,
          },
        });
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
    emit({
      settings: persisted,
      settingsLoaded: true,
      settingsLoading: false,
    });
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
        emit({
          posts: rows,
          postsLoaded: true,
          postsLoading: false,
          postsError: null,
        });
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

  async function loadPostById(idOrSlug: string, force = false): Promise<Post | null> {
    if (!idOrSlug) return null;
    if (!force) {
      if (state.postsById[idOrSlug]) {
        return state.postsById[idOrSlug];
      }
      const bySlug = Object.values(state.postsById).find((p) => p.slug === idOrSlug);
      if (bySlug) {
        return bySlug;
      }
    }

    const existing = postByIdInFlight.get(idOrSlug);
    if (existing) {
      return existing;
    }

    const promise = apiGetPostById(idOrSlug)
      .then((post) => {
        if (post) {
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
    const created = await apiCreatePost(input);
    const summary = toSummary(created);
    const nextPosts = [summary, ...state.posts.filter((p) => p.id !== created.id)];

    emit({
      posts: nextPosts,
      postsById: { ...state.postsById, [created.id]: created },
    });

    return created;
  }

  async function updatePost(id: string, input: PostInput): Promise<Post> {
    const updated = await apiUpdatePost(id, input);
    const summary = toSummary(updated);
    const nextPosts = [summary, ...state.posts.filter((p) => p.id !== id)];

    emit({
      posts: nextPosts,
      postsById: { ...state.postsById, [id]: updated },
    });

    return updated;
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

    emit({ posts: nextPosts, postsById: nextById });

    try {
      await apiUpdatePostDirectory(id, targetDir);
    } catch (err) {
      emit({ posts: prevPosts, postsById: prevById });
      throw err;
    }
  }

  async function deletePost(id: string): Promise<void> {
    await apiDeletePost(id);
    const nextById = { ...state.postsById };
    delete nextById[id];

    emit({
      posts: state.posts.filter((p) => p.id !== id),
      postsById: nextById,
    });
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

  function clear() {
    settingsInFlight = null;
    publicInfoLoaded = false;
    publicInfoInFlight = null;
    postsInFlight = null;
    imagesInFlight = null;
    postByIdInFlight.clear();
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
    loadPosts,
    loadPostById,
    createPost,
    updatePost,
    movePost,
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
      loadPosts: async () => [],
      loadPostById: async () => null,
      createPost: async () => {
        throw new Error('Client only');
      },
      updatePost: async () => {
        throw new Error('Client only');
      },
      movePost: async () => {},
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

  return {
    posts: state.posts,
    loaded: state.postsLoaded,
    loading: !state.postsLoaded && state.postsLoading,
    refreshing: state.postsLoaded && state.postsLoading,
    error: state.postsError,
    refresh: () => getDataStore().loadPosts(true),
    move: (id: string, directory: string) => getDataStore().movePost(id, directory),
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
