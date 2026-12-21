import type { HighlighterCore, LanguageRegistration } from '@shikijs/core';

type LangModule = { default: LanguageRegistration | LanguageRegistration[] };

const LANG_ALIASES: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  py: 'python',
  yml: 'yaml',
  md: 'markdown',
  rs: 'rust',
  'c++': 'cpp',
  cc: 'cpp',
  docker: 'dockerfile',
  gql: 'graphql',
  kt: 'kotlin',
  rb: 'ruby',
};

const LANG_LOADERS: Record<string, () => Promise<LangModule>> = {
  javascript: () => import('@shikijs/langs/javascript'),
  typescript: () => import('@shikijs/langs/typescript'),
  jsx: () => import('@shikijs/langs/jsx'),
  tsx: () => import('@shikijs/langs/tsx'),
  json: () => import('@shikijs/langs/json'),
  html: () => import('@shikijs/langs/html'),
  css: () => import('@shikijs/langs/css'),
  scss: () => import('@shikijs/langs/scss'),
  bash: () => import('@shikijs/langs/bash'),
  python: () => import('@shikijs/langs/python'),
  sql: () => import('@shikijs/langs/sql'),
  yaml: () => import('@shikijs/langs/yaml'),
  markdown: () => import('@shikijs/langs/markdown'),
  mdx: () => import('@shikijs/langs/mdx'),
  go: () => import('@shikijs/langs/go'),
  rust: () => import('@shikijs/langs/rust'),
  java: () => import('@shikijs/langs/java'),
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  diff: () => import('@shikijs/langs/diff'),
  toml: () => import('@shikijs/langs/toml'),
  xml: () => import('@shikijs/langs/xml'),
  dockerfile: () => import('@shikijs/langs/dockerfile'),
  graphql: () => import('@shikijs/langs/graphql'),
  swift: () => import('@shikijs/langs/swift'),
  kotlin: () => import('@shikijs/langs/kotlin'),
  ruby: () => import('@shikijs/langs/ruby'),
  php: () => import('@shikijs/langs/php'),
  svelte: () => import('@shikijs/langs/svelte'),
  vue: () => import('@shikijs/langs/vue'),
};

const htmlCache = new Map<string, string>();
const loadedLangs = new Set<string>();
const loadingLangs = new Map<string, Promise<void>>();
let highlighterPromise: Promise<HighlighterCore> | null = null;

export function normalizeLang(raw?: string): string {
  if (!raw) return 'text';
  const cleaned = raw.trim().toLowerCase().replace(/^language-/, '');
  if (!cleaned) return 'text';
  return LANG_ALIASES[cleaned] ?? cleaned;
}

function cacheKey(code: string, lang: string): string {
  return `${lang}\0${code}`;
}

export function getCachedHighlightedCode(code: string, rawLang?: string): string | null {
  const lang = normalizeLang(rawLang);
  return htmlCache.get(cacheKey(code, lang)) ?? null;
}

async function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, light, dark] =
        await Promise.all([
          import('shiki/core'),
          import('shiki/engine/javascript'),
          import('@shikijs/themes/github-light'),
          import('@shikijs/themes/github-dark'),
        ]);

      return createHighlighterCore({
        themes: [light.default, dark.default],
        langs: [],
        engine: createJavaScriptRegexEngine(),
      });
    })();
  }
  return highlighterPromise;
}

async function ensureLanguageLoaded(highlighter: HighlighterCore, lang: string): Promise<string> {
  if (lang === 'text' || lang === 'plaintext' || lang === 'txt') {
    return 'text';
  }
  if (loadedLangs.has(lang)) {
    return lang;
  }
  const loader = LANG_LOADERS[lang];
  if (!loader) {
    return 'text';
  }

  let pending = loadingLangs.get(lang);
  if (!pending) {
    pending = loader()
      .then((mod) => highlighter.loadLanguage(mod.default))
      .then(() => {
        loadedLangs.add(lang);
      })
      .finally(() => {
        loadingLangs.delete(lang);
      });
    loadingLangs.set(lang, pending);
  }

  try {
    await pending;
    return loadedLangs.has(lang) ? lang : 'text';
  } catch {
    return 'text';
  }
}

export async function highlightCode(code: string, rawLang?: string): Promise<string> {
  const lang = normalizeLang(rawLang);
  const key = cacheKey(code, lang);
  const cached = htmlCache.get(key);
  if (cached) return cached;

  const highlighter = await getHighlighter();
  const resolvedLang = await ensureLanguageLoaded(highlighter, lang);
  const html = highlighter.codeToHtml(code, {
    lang: resolvedLang,
    themes: {
      light: 'github-light',
      dark: 'github-dark',
    },
    defaultColor: false,
  });

  if (htmlCache.size >= 200) {
    const firstKey = htmlCache.keys().next().value;
    if (firstKey !== undefined) {
      htmlCache.delete(firstKey);
    }
  }
  htmlCache.set(key, html);
  return html;
}
