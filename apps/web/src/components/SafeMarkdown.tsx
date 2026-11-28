import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { useMemo } from 'react';

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const safeMarked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html({ raw }) {
      return escapeHtml(raw);
    },
  },
});

export function renderSafeMarkdown(markdown: string): string {
  const rendered = safeMarked.parse(markdown, { async: false }) as string;
  return DOMPurify.sanitize(rendered);
}

export function SafeMarkdown({ content, className }: { content: string; className?: string }) {
  const html = useMemo(() => renderSafeMarkdown(content), [content]);
  return <div className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
