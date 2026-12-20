import React from 'react';

const INLINE_PATTERN =
  /(`[^`\n]+`|\*\*[^*\n]+?\*\*|__[^_\n]+?__|~~[^~\n]+?~~|\*(?!\s)[^*\n]+?(?<!\s)\*|(?<![A-Za-z0-9])_(?!\s)[^_\n]+?(?<!\s)_(?![A-Za-z0-9]))/g;

function highlightInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let matchIndex = 0;

  INLINE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = INLINE_PATTERN.exec(text)) !== null) {
    const start = match.index;
    const token = match[0];

    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }

    const key = `${keyPrefix}-${matchIndex++}`;

    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      nodes.push(
        <span key={key} className="md-bold">
          <span className="md-mark">**</span>
          {token.slice(2, -2)}
          <span className="md-mark">**</span>
        </span>,
      );
    } else if (token.startsWith('__') && token.endsWith('__') && token.length > 4) {
      nodes.push(
        <span key={key} className="md-bold">
          <span className="md-mark">__</span>
          {token.slice(2, -2)}
          <span className="md-mark">__</span>
        </span>,
      );
    } else if (token.startsWith('~~') && token.endsWith('~~') && token.length > 4) {
      nodes.push(
        <span key={key} className="md-strike">
          <span className="md-mark">~~</span>
          {token.slice(2, -2)}
          <span className="md-mark">~~</span>
        </span>,
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      nodes.push(
        <span key={key} className="md-code">
          <span className="md-mark">`</span>
          {token.slice(1, -1)}
          <span className="md-mark">`</span>
        </span>,
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*') && token.length > 2) ||
      (token.startsWith('_') && token.endsWith('_') && token.length > 2)
    ) {
      const marker = token[0];
      nodes.push(
        <span key={key} className="md-italic">
          <span className="md-mark">{marker}</span>
          {token.slice(1, -1)}
          <span className="md-mark">{marker}</span>
        </span>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = start + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

/**
 * Lightweight, text-centric Markdown highlighter for the transparent textarea overlay.
 * Keeps font size strictly constant so cursor alignment never drifts:
 * - `#`..`######` headings: bold only
 * - `**text**`, `__text__`: bold
 * - `*text*`, `_text_`: italic
 * - `~~text~~`: strikethrough
 * - `` `code` ``: subtle inline highlight
 */
export function renderHighlightedMarkdown(content: string): React.ReactNode {
  const lines = content.split('\n');

  return lines.map((line, index) => {
    const suffix = index < lines.length - 1 ? '\n' : '';
    const headingMatch = /^(#{1,6})(\s+)(.*)$/.exec(line);

    if (headingMatch) {
      const [, hashes, space, rest] = headingMatch;
      return (
        <React.Fragment key={index}>
          <span className="md-heading">
            <span className="md-mark">{hashes}</span>
            {space}
            {highlightInline(rest, `h${index}`)}
          </span>
          {suffix}
        </React.Fragment>
      );
    }

    const quoteMatch = /^(>\s?)(.*)$/.exec(line);
    if (quoteMatch) {
      const [, marker, rest] = quoteMatch;
      return (
        <React.Fragment key={index}>
          <span className="md-quote">
            <span className="md-mark">{marker}</span>
            {highlightInline(rest, `q${index}`)}
          </span>
          {suffix}
        </React.Fragment>
      );
    }

    return (
      <React.Fragment key={index}>
        {highlightInline(line, `l${index}`)}
        {suffix}
      </React.Fragment>
    );
  });
}
