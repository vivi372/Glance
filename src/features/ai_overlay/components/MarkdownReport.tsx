import React from 'react';

interface MarkdownReportProps {
  content: string;
}

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-[var(--text-primary)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="px-1 py-0.5 rounded bg-[var(--bg-subtle)] text-[11.5px] font-mono text-[var(--text-primary)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (linkMatch) {
        nodes.push(
          <a
            key={`a-${keyIdx++}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[var(--accent-signal)]/60 text-[var(--accent-signal)] hover:opacity-80"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    lastIdx = tokenRe.lastIndex;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

/**
 * AI 응답 마크다운 텍스트를 안전한 React 엘리먼트 트리로 렌더링한다(`dangerouslySetInnerHTML` 미사용).
 */
export const MarkdownReport: React.FC<MarkdownReportProps> = ({ content }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre
          key={`pre-${blocks.length}`}
          data-lang={lang || undefined}
          className="p-2.5 rounded-lg bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] overflow-x-auto text-[11.5px] leading-[1.5] font-mono text-[var(--text-primary)]"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const body = renderInline(hMatch[2]);
      if (level === 1) {
        blocks.push(
          <h1 key={`h-${blocks.length}`} className="text-[14px] font-bold text-[var(--text-primary)] mt-1">
            {body}
          </h1>,
        );
      } else if (level === 2) {
        blocks.push(
          <h2 key={`h-${blocks.length}`} className="text-[13px] font-semibold text-[var(--text-primary)] mt-1">
            {body}
          </h2>,
        );
      } else if (level === 3) {
        blocks.push(
          <h3 key={`h-${blocks.length}`} className="text-[12.5px] font-semibold text-[var(--text-primary)] mt-0.5">
            {body}
          </h3>,
        );
      } else {
        blocks.push(
          <h4 key={`h-${blocks.length}`} className="text-[12px] font-semibold text-[var(--text-primary)] mt-0.5">
            {body}
          </h4>,
        );
      }
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`q-${blocks.length}`}
          className="pl-2.5 border-l-2 border-[var(--accent-signal)]/60 text-[12px] leading-[1.55] text-[var(--text-muted)]"
        >
          {renderInline(quoteLines.join(' '))}
        </blockquote>,
      );
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${blocks.length}`} className="list-disc pl-4 space-y-1 text-[12.5px] leading-[1.6] text-[var(--text-primary)]/90">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${blocks.length}`} className="list-decimal pl-4 space-y-1 text-[12.5px] leading-[1.6] text-[var(--text-primary)]/90">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push(
        <p key={`p-${blocks.length}`} className="text-[12.5px] leading-[1.6] text-[var(--text-primary)]/90">
          {renderInline(paraLines.join(' '))}
        </p>,
      );
    }
  }

  return <div className="space-y-1.5">{blocks}</div>;
};
