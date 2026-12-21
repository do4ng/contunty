import type { PostMetadata } from '../types/database';

export interface ExportableContent {
  title: string;
  slug: string;
  content: string;
  directory?: string;
  metadata?: PostMetadata;
  is_published?: boolean;
  updated_at?: string;
}

function escapeYamlValue(value: string): string {
  if (/[\n\r:#{}\[\],&*?|>!'"%@`]|^\s|\s$/.test(value) || value === '') {
    return JSON.stringify(value);
  }
  return value;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'content';
}

export function formatMarkdownWithFrontmatter(item: ExportableContent): string {
  const lines: string[] = ['---'];
  lines.push(`title: ${escapeYamlValue(item.title || 'Untitled')}`);
  if (item.slug) {
    lines.push(`slug: ${escapeYamlValue(item.slug)}`);
  }
  if (item.directory) {
    lines.push(`directory: ${escapeYamlValue(item.directory)}`);
  }
  if (typeof item.is_published === 'boolean') {
    lines.push(`published: ${item.is_published ? 'true' : 'false'}`);
  }
  if (item.updated_at) {
    lines.push(`updated_at: ${escapeYamlValue(item.updated_at)}`);
  }
  for (const [key, value] of Object.entries(item.metadata ?? {})) {
    if (!key.trim()) continue;
    lines.push(`${key.trim()}: ${escapeYamlValue(value)}`);
  }
  lines.push('---', '');
  return `${lines.join('\n')}${item.content}`;
}

export function formatPlainMarkdown(item: ExportableContent): string {
  const trimmed = item.content.trimStart();
  if (trimmed.startsWith('# ')) {
    return item.content;
  }
  const heading = item.title.trim() ? `# ${item.title.trim()}\n\n` : '';
  return `${heading}${item.content}`;
}

export function formatJsonExport(item: ExportableContent): string {
  return JSON.stringify(
    {
      title: item.title,
      slug: item.slug,
      directory: item.directory ?? '',
      is_published: Boolean(item.is_published),
      metadata: item.metadata ?? {},
      updated_at: item.updated_at ?? new Date().toISOString(),
      content: item.content,
    },
    null,
    2,
  );
}

export function formatHtmlDocument(item: ExportableContent): string {
  const title = escapeHtml(item.title || 'Untitled');
  const body = escapeHtml(item.content);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    body {
      max-width: 72ch;
      margin: 40px auto;
      padding: 0 20px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.7;
      color: #111;
    }
    h1 {
      font-size: 1.75rem;
      margin-bottom: 1.25rem;
    }
    pre {
      white-space: pre-wrap;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.92rem;
      line-height: 1.7;
    }
  </style>
</head>
<body>
  <article>
    <h1>${title}</h1>
    <pre>${body}</pre>
  </article>
</body>
</html>
`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
