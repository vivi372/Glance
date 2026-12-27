import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { MarkdownReport } from '../../../shared/ui/MarkdownReport';
import { useBrowserStore } from '../store/browserStore';
import { useReaderAiRefine } from '../hooks/useReaderAiRefine';

export const ReaderViewOverlay = ({ tab, remoteContent, onExit }: any) => {
  const [serif, setSerif] = useState(false);
  const [sepia, setSepia] = useState(false);
  const [curtainSettled, setCurtainSettled] = useState(false);
  const [summaryExpanded, setSummaryExpanded] = useState(true);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountedAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : Date.now());
  const snapshotUrl = useBrowserStore((s) => (tab?.id ? s.thumbnailDataByTab[tab.id] : undefined));
  const {
    status: refineStatus,
    viewMode: refineViewMode,
    parsedStream,
    errorMessage: refineError,
    isRefinedView,
    startRefine,
    cancelRefine,
    toggleViewMode,
  } = useReaderAiRefine(tab?.id, remoteContent);

  const displayTitle = isRefinedView
    ? parsedStream.title || remoteContent?.title || tab.title
    : remoteContent?.title || tab.title;
  const displaySite = remoteContent?.siteName || tab.domain;
  const displayByline = remoteContent?.byline || '';

  const handleRefineButtonClick = () => {
    if (refineStatus === 'refining') {
      cancelRefine();
      return;
    }
    if (refineStatus === 'refined') {
      toggleViewMode();
      return;
    }
    void startRefine();
  };

  const refineActiveStyle =
    refineStatus === 'refining' || (refineStatus === 'refined' && refineViewMode === 'refined')
      ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]';

  let refineTooltip = 'AI로 메뉴·노이즈 제거 및 가독성 정돈';
  if (refineStatus === 'refined') {
    refineTooltip = '원본 / AI 보정 전환';
  } else if (refineStatus === 'refining') {
    refineTooltip = '클릭하여 보정 취소';
  }

  useEffect(() => {
    // Rust MoveFocus(PROGRAMMATIC)로 전달된 WebView2 포커스를 뺏지 않도록 Tauri setFocus() 호출 없이 DOM 포커스만 부여
    const focusReader = () => {
      window.focus();
      containerRef.current?.focus({ preventScroll: true });
    };
    focusReader();
    const t1 = window.setTimeout(focusReader, 60);
    const t2 = window.setTimeout(focusReader, 180);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [tab?.id]);

  useEffect(() => {
    mountedAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    setCurtainSettled(false);
  }, [tab?.id]);

  useEffect(() => {
    if (!remoteContent) {
      mountedAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
      setCurtainSettled(false);
      // 안전 타임아웃: 파싱이 과도하게 지연될 경우 커튼 영구 고착 방지
      const fallbackTimer = window.setTimeout(() => setCurtainSettled(true), 1500);
      return () => window.clearTimeout(fallbackTimer);
    }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = now - mountedAtRef.current;
    // 최소 420ms 동안 페이퍼 글래스 커튼이 화면을 덮은 뒤 자연스럽게 걷히도록 보장
    const remain = Math.max(0, 420 - elapsed);
    const timer = window.setTimeout(() => setCurtainSettled(true), remain);
    return () => window.clearTimeout(timer);
  }, [remoteContent]);

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      data-testid="reader-mode-view"
      style={{
        backgroundColor: sepia ? 'var(--bg-reader-sepia, #F6EFE2)' : 'var(--bg-sidebar)',
        fontFamily: serif
          ? '"Noto Serif KR", Georgia, "Times New Roman", serif'
          : '"Pretendard Variable", "Inter", -apple-system, sans-serif',
      }}
      className="relative h-full w-full overflow-y-auto text-[var(--text-primary)] transition-colors duration-200 select-text outline-none"
    >
      {/* 직전 탭 스냅샷(있을 경우)을 커튼 아래에 깔아 웹뷰 숨김 시 단색 깜빡임 방지 */}
      {!curtainSettled && snapshotUrl && (
        <img
          src={snapshotUrl.startsWith('data:') ? snapshotUrl : `data:image/jpeg;base64,${snapshotUrl}`}
          alt=""
          className="pointer-events-none absolute inset-0 z-20 w-full h-full object-cover opacity-55 blur-[10px]"
        />
      )}
      {/* 페이퍼 글래스 수직 커튼 (3줄 스켈레톤 제거, 진입 즉시 마운트 후 파싱 완료 시 걷힘) */}
      <div
        data-testid="reader-paper-curtain"
        data-settled={curtainSettled ? 'true' : 'false'}
        style={{
          backdropFilter: 'blur(20px) saturate(150%)',
          WebkitBackdropFilter: 'blur(20px) saturate(150%)',
          backgroundColor: sepia
            ? 'rgba(246, 239, 226, 0.96)'
            : 'color-mix(in srgb, var(--bg-sidebar) 96%, transparent)',
        }}
        className={`absolute inset-0 z-30 pointer-events-none ${
          curtainSettled ? 'glance-reader-curtain-exit' : 'glance-reader-curtain-enter'
        }`}
      />

      <div className="sticky top-4 z-20 flex justify-end px-5 pointer-events-none">
        <div className="pointer-events-auto h-9 px-1.5 rounded-full bg-[var(--bg-surface)]/95 ring-1 ring-inset ring-[var(--ring-subtle)] shadow-lg backdrop-blur-sm flex items-center gap-1 text-[11.5px] font-medium">
          <button
            onClick={() => setSerif((v) => !v)}
            className={`h-7 px-2.5 rounded-full transition-colors ${
              serif ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {serif ? '명조' : '산세리프'}
          </button>
          <button
            onClick={() => setSepia((v) => !v)}
            className={`h-7 px-2.5 rounded-full transition-colors ${
              sepia ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {sepia ? '세피아 해제' : '세피아'}
          </button>
          {remoteContent?.contentHtml && (
            <button
              type="button"
              data-testid="reader-ai-refine-btn"
              onClick={handleRefineButtonClick}
              title={refineTooltip}
              className={`h-7 px-2.5 rounded-full transition-colors inline-flex items-center gap-1.5 leading-none cursor-pointer ${refineActiveStyle}`}
            >
              {refineStatus === 'refining' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" strokeWidth={2} />
              ) : (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="block shrink-0"
                >
                  <path d="M12 3L14.1 9.9L21 12L14.1 14.1L12 21L9.9 14.1L3 12L9.9 9.9Z" />
                </svg>
              )}
              {refineStatus === 'refining' && <span>보정 중</span>}
              {refineStatus === 'refined' && (
                <span>{refineViewMode === 'refined' ? 'AI 보정' : '원본'}</span>
              )}
              {refineStatus === 'idle' && <span>AI 보정</span>}
            </button>
          )}
          <span className="w-px h-4 bg-[var(--ring-subtle)] mx-0.5" />
          <button
            onClick={onExit}
            className="h-7 px-2.5 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] inline-flex items-center gap-1"
          >
            <span>원본 보기</span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">Esc</span>
          </button>
        </div>
      </div>

      <article
        key={remoteContent ? 'ready' : 'loading'}
        className={`max-w-[680px] mx-auto px-8 pt-8 pb-28 space-y-6 ${
          remoteContent ? 'glance-reader-rise' : 'opacity-0'
        }`}
      >
        <header className="space-y-3 pb-6 border-b border-[var(--ring-subtle)]">
          <div className="text-[11.5px] font-medium text-[var(--text-muted)] tracking-[0.02em]">
            {displaySite} · Reader View
          </div>
          <h1 className="text-[28px] font-semibold tracking-[-0.025em] leading-[1.3]">{displayTitle}</h1>
          {displayByline && (
            <div className="text-[12.5px] text-[var(--text-muted)]">
              {displayByline}
            </div>
          )}
          {refineError && (
            <div className="text-[12px] text-[var(--text-muted)] bg-[var(--bg-subtle)]/70 px-3 py-1.5 rounded-lg">
              {refineError}
            </div>
          )}
        </header>

        {isRefinedView && (
          <div data-testid="reader-refined-content" className="space-y-6">
            {parsedStream.summaryItems.length > 0 && (
              <section
                data-testid="reader-summary-card"
                className="rounded-xl bg-[var(--bg-surface)]/75 ring-1 ring-inset ring-[var(--ring-subtle)] px-4 py-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)] tracking-[-0.01em]">
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="block shrink-0 text-[var(--accent-signal)]"
                    >
                      <path d="M12 3L14.1 9.9L21 12L14.1 14.1L12 21L9.9 14.1L3 12L9.9 9.9Z" />
                    </svg>
                    <span>핵심 3줄 요약</span>
                  </div>
                  <button
                    type="button"
                    data-testid="reader-summary-toggle"
                    onClick={() => setSummaryExpanded((v) => !v)}
                    className="h-6 px-2 rounded-full text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <span>{summaryExpanded ? '접기' : '펼치기'}</span>
                    {summaryExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
                {summaryExpanded && (
                  <ul className="space-y-1.5 text-[14px] leading-[1.65] text-[var(--text-primary)]/90 list-disc pl-5">
                    {parsedStream.summaryItems.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            {parsedStream.bodyMarkdown && (
              <MarkdownReport content={parsedStream.bodyMarkdown} variant="reader" />
            )}
            {refineStatus === 'refining' && (
              <div
                data-testid="reader-streaming-indicator"
                className="inline-flex items-center gap-2 text-[12px] text-[var(--text-muted)] pt-1"
              >
                <span className="w-2 h-2 rounded-full bg-[var(--accent-signal)] animate-pulse" />
                <span>본문을 정돈하고 있습니다…</span>
              </div>
            )}
          </div>
        )}

        {!isRefinedView && remoteContent?.contentHtml && (
          <div
            data-testid="reader-remote-content"
            className="space-y-5 text-[15.5px] leading-[1.85] text-[var(--text-primary)]/90"
            dangerouslySetInnerHTML={{ __html: remoteContent.contentHtml }}
          />
        )}

        {!isRefinedView && !remoteContent?.contentHtml && (
          <div className="py-8 text-[14px] text-[var(--text-muted)]">
            {remoteContent ? '표시할 본문 내용이 없습니다.' : '페이지 본문을 불러오는 중입니다...'}
          </div>
        )}
      </article>
    </div>
  );
};

