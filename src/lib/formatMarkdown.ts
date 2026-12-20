import type { PrettierProseWrap } from '../types/database';

export interface FormatMarkdownOptions {
  tabWidth?: 2 | 4;
  proseWrap?: PrettierProseWrap;
  printWidth?: 80 | 100 | 120;
  singleQuote?: boolean;
}

export interface FormatResult {
  formatted: string;
  cursorOffset: number;
}

let cachedPrettier: {
  formatWithCursor: typeof import('prettier/standalone').formatWithCursor;
  plugins: unknown[];
} | null = null;

async function loadPrettier() {
  if (cachedPrettier) return cachedPrettier;

  const [
    prettierMod,
    markdownMod,
    estreeMod,
    babelMod,
    typescriptMod,
    postcssMod,
    htmlMod,
    yamlMod,
  ] = await Promise.all([
    import('prettier/standalone'),
    import('prettier/plugins/markdown'),
    import('prettier/plugins/estree'),
    import('prettier/plugins/babel'),
    import('prettier/plugins/typescript'),
    import('prettier/plugins/postcss'),
    import('prettier/plugins/html'),
    import('prettier/plugins/yaml'),
  ]);

  const prettier =
    typeof prettierMod.formatWithCursor === 'function'
      ? prettierMod
      : (prettierMod.default ?? prettierMod);

  const unwrap = (mod: Record<string, unknown>) =>
    (mod.default as Record<string, unknown> | undefined) ?? mod;

  cachedPrettier = {
    formatWithCursor: prettier.formatWithCursor,
    plugins: [
      unwrap(markdownMod as Record<string, unknown>),
      unwrap(estreeMod as Record<string, unknown>),
      unwrap(babelMod as Record<string, unknown>),
      unwrap(typescriptMod as Record<string, unknown>),
      unwrap(postcssMod as Record<string, unknown>),
      unwrap(htmlMod as Record<string, unknown>),
      unwrap(yamlMod as Record<string, unknown>),
    ],
  };

  return cachedPrettier;
}

/**
 * Lazy-loads Prettier standalone + Markdown & embedded language plugins in the browser
 * and formats Markdown while preserving the exact cursor offset via `formatWithCursor`.
 */
export async function formatMarkdownWithCursor(
  source: string,
  cursorOffset: number,
  options: FormatMarkdownOptions = {},
): Promise<FormatResult> {
  if (!source.trim()) {
    return { formatted: source, cursorOffset };
  }

  const { formatWithCursor, plugins } = await loadPrettier();
  const clampedOffset = Math.max(0, Math.min(cursorOffset, source.length));

  const result = await formatWithCursor(source, {
    parser: 'markdown',
    plugins: plugins as import('prettier').Plugin[],
    cursorOffset: clampedOffset,
    tabWidth: options.tabWidth ?? 2,
    proseWrap: options.proseWrap ?? 'preserve',
    printWidth: options.printWidth ?? 80,
    singleQuote: options.singleQuote ?? false,
  });

  return {
    formatted: result.formatted,
    cursorOffset: Math.max(0, Math.min(result.cursorOffset, result.formatted.length)),
  };
}
