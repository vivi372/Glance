import React from 'react';

interface MarkdownReportProps {
  content: string;
  variant?: 'overlay' | 'reader';
}

function renderInline(text: string, isReader: boolean): React.ReactNode[] {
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
          className={`px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] font-mono text-[var(--text-primary)] ${
            isReader ? 'text-[13.5px]' : 'text-[11.5px]'
          }`}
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

function isTableSeparatorLine(line: string): boolean {
  return /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(line.trim());
}

function parseTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/**
 * AI 응답 및 리더 보정 마크다운 텍스트를 안전한 React 엘리먼트 트리로 렌더링한다(`dangerouslySetInnerHTML` 미사용).
 */
export const MarkdownReport: React.FC<MarkdownReportProps> = ({
  content,
  variant = 'overlay',
}) => {
  const isReader = variant === 'reader';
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
          className={`rounded-lg bg-[var(--bg-surface)]/80 ring-1 ring-inset ring-[var(--ring-subtle)] overflow-x-auto font-mono text-[var(--text-primary)] ${
            isReader ? 'p-4 text-[13.5px] leading-[1.65] my-4' : 'p-2.5 text-[11.5px] leading-[1.5]'
          }`}
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    if (trimmed.startsWith('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = parseTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseTableCells(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl-${blocks.length}`}
          className={`overflow-x-auto rounded-lg ring-1 ring-inset ring-[var(--ring-subtle)] ${
            isReader ? 'my-4' : 'my-1.5'
          }`}
        >
          <table className={`w-full border-collapse text-left ${isReader ? 'text-[14px]' : 'text-[11.5px]'}`}>
            <thead className="bg-[var(--bg-subtle)]/70 border-b border-[var(--ring-subtle)]">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="px-3 py-2 font-semibold text-[var(--text-primary)]">
                    {renderInline(h, isReader)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ring-subtle)]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-[var(--text-primary)]/90">
                      {renderInline(row[cIdx] ?? '', isReader)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const body = renderInline(hMatch[2], isReader);
      if (level === 1) {
        blocks.push(
          <h1
            key={`h-${blocks.length}`}
            className={
              isReader
                ? 'text-[22px] font-bold text-[var(--text-primary)] mt-7 mb-2 leading-[1.35]'
                : 'text-[14px] font-bold text-[var(--text-primary)] mt-1'
            }
          >
            {body}
          </h1>,
        );
      } else if (level === 2) {
        blocks.push(
          <h2
            key={`h-${blocks.length}`}
            className={
              isReader
                ? 'text-[19px] font-semibold text-[var(--text-primary)] mt-6 mb-1.5 leading-[1.4]'
                : 'text-[13px] font-semibold text-[var(--text-primary)] mt-1'
            }
          >
            {body}
          </h2>,
        );
      } else if (level === 3) {
        blocks.push(
          <h3
            key={`h-${blocks.length}`}
            className={
              isReader
                ? 'text-[17px] font-semibold text-[var(--text-primary)] mt-5 mb-1 leading-[1.45]'
                : 'text-[12.5px] font-semibold text-[var(--text-primary)] mt-0.5'
            }
          >
            {body}
          </h3>,
        );
      } else {
        blocks.push(
          <h4
            key={`h-${blocks.length}`}
            className={
              isReader
                ? 'text-[15.5px] font-semibold text-[var(--text-primary)] mt-4 mb-1'
                : 'text-[12px] font-semibold text-[var(--text-primary)] mt-0.5'
            }
          >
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
          className={
            isReader
              ? 'pl-4 py-1 my-3 border-l-[3px] border-[var(--accent-signal)]/65 text-[15px] leading-[1.75] text-[var(--text-muted)]'
              : 'pl-2.5 border-l-2 border-[var(--accent-signal)]/60 text-[12px] leading-[1.55] text-[var(--text-muted)]'
          }
        >
          {renderInline(quoteLines.join(' '), isReader)}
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
        <ul
          key={`ul-${blocks.length}`}
          className={
            isReader
              ? 'list-disc pl-5 space-y-2 text-[15.5px] leading-[1.85] text-[var(--text-primary)]/90'
              : 'list-disc pl-4 space-y-1 text-[12.5px] leading-[1.6] text-[var(--text-primary)]/90'
          }
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, isReader)}</li>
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
        <ol
          key={`ol-${blocks.length}`}
          className={
            isReader
              ? 'list-decimal pl-5 space-y-2 text-[15.5px] leading-[1.85] text-[var(--text-primary)]/90'
              : 'list-decimal pl-4 space-y-1 text-[12.5px] leading-[1.6] text-[var(--text-primary)]/90'
          }
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, isReader)}</li>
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
      !(lines[i].trim().startsWith('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) &&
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
        <p
          key={`p-${blocks.length}`}
          className={
            isReader
              ? 'text-[15.5px] leading-[1.85] text-[var(--text-primary)]/90'
              : 'text-[12.5px] leading-[1.6] text-[var(--text-primary)]/90'
          }
        >
          {renderInline(paraLines.join(' '), isReader)}
        </p>,
      );
    }
  }

  return <div className={isReader ? 'space-y-4' : 'space-y-1.5'}>{blocks}</div>;
};
