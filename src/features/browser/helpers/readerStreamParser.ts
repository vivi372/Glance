export interface ParsedReaderRefineStream {
  title: string;
  summaryItems: string[];
  bodyMarkdown: string;
  hasExplicitMarkers: boolean;
}

const TITLE_MARKER = '<<<TITLE>>>';
const SUMMARY_MARKER = '<<<SUMMARY>>>';
const BODY_MARKER = '<<<BODY>>>';

function stripOuterCodeFence(raw: string): string {
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith('```')) {
    return raw;
  }
  const firstNewline = trimmed.indexOf('\n');
  if (firstNewline === -1) {
    return '';
  }
  let inner = trimmed.slice(firstNewline + 1);
  if (inner.trimEnd().endsWith('```')) {
    const lastFence = inner.lastIndexOf('```');
    inner = inner.slice(0, lastFence);
  }
  return inner;
}

function stripTrailingPartialMarker(text: string): string {
  const lastAngle = text.lastIndexOf('<<<');
  if (lastAngle === -1) return text;
  const tail = text.slice(lastAngle);
  if (
    TITLE_MARKER.startsWith(tail) ||
    SUMMARY_MARKER.startsWith(tail) ||
    BODY_MARKER.startsWith(tail)
  ) {
    return text.slice(0, lastAngle);
  }
  return text;
}

/**
 * 실시간 스트리밍 응답(`<<<TITLE>>>`, `<<<SUMMARY>>>`, `<<<BODY>>>`)을
 * 제목 · 핵심 3줄 요약 불릿 · 마크다운 본문으로 안전하게 분리 파싱한다.
 */
export function parseReaderRefineStream(rawText: string): ParsedReaderRefineStream {
  const cleaned = stripTrailingPartialMarker(stripOuterCodeFence(rawText.replace(/\r\n/g, '\n')));
  const titleIdx = cleaned.indexOf(TITLE_MARKER);
  const summaryIdx = cleaned.indexOf(SUMMARY_MARKER);
  const bodyIdx = cleaned.indexOf(BODY_MARKER);

  const hasExplicitMarkers = titleIdx !== -1 || summaryIdx !== -1 || bodyIdx !== -1;

  if (!hasExplicitMarkers) {
    return {
      title: '',
      summaryItems: [],
      bodyMarkdown: cleaned.trim(),
      hasExplicitMarkers: false,
    };
  }

  let title = '';
  if (titleIdx !== -1) {
    const titleStart = titleIdx + TITLE_MARKER.length;
    const candidates = [summaryIdx, bodyIdx].filter((idx) => idx > titleStart);
    const titleEnd = candidates.length > 0 ? Math.min(...candidates) : cleaned.length;
    const rawTitle = cleaned.slice(titleStart, titleEnd).trim();
    const firstLine = rawTitle.split('\n').find((l) => l.trim().length > 0) ?? '';
    title = firstLine.replace(/^#+\s*/, '').trim();
  }

  let summaryItems: string[] = [];
  if (summaryIdx !== -1) {
    const summaryStart = summaryIdx + SUMMARY_MARKER.length;
    const summaryEnd = bodyIdx > summaryStart ? bodyIdx : cleaned.length;
    const rawSummary = cleaned.slice(summaryStart, summaryEnd);
    summaryItems = rawSummary
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line) => line.replace(/^([-*•]|\d+\.)\s+/, '').trim())
      .filter((line) => line.length > 0)
      .slice(0, 4);
  }

  let bodyMarkdown = '';
  if (bodyIdx !== -1) {
    bodyMarkdown = cleaned.slice(bodyIdx + BODY_MARKER.length).trimStart();
  }

  return {
    title,
    summaryItems,
    bodyMarkdown,
    hasExplicitMarkers: true,
  };
}
