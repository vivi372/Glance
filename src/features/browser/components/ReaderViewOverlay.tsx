import { useEffect, useState } from 'react';

export const ReaderViewOverlay = ({ tab, remoteContent, onExit }: any) => {
  const [serif, setSerif] = useState(false);
  const [sepia, setSepia] = useState(false);
  const [curtainSettled, setCurtainSettled] = useState(false);
  const displayTitle = remoteContent?.title || tab.title;
  const displaySite = remoteContent?.siteName || tab.domain;
  const displayByline =
    remoteContent?.byline || '작성자 김민수 · 2026년 12월 16일 · 읽기 시간 4분';

  useEffect(() => {
    const timer = window.setTimeout(() => setCurtainSettled(true), 280);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onExit]);

  return (
    <div
      data-testid="reader-mode-view"
      style={{
        backgroundColor: sepia ? 'var(--bg-reader-sepia, #F6EFE2)' : 'var(--bg-sidebar)',
        fontFamily: serif
          ? '"Noto Serif KR", Georgia, "Times New Roman", serif'
          : '"Pretendard Variable", "Inter", -apple-system, sans-serif',
      }}
      className="relative h-full w-full overflow-y-auto text-[var(--text-primary)] transition-colors duration-200 select-text"
    >
      {/* 페이퍼 글래스 수직 커튼 + 3줄 미니멀 스켈레톤 */}
      <div
        data-testid="reader-paper-curtain"
        style={{
          backdropFilter: 'blur(20px) saturate(150%)',
          WebkitBackdropFilter: 'blur(20px) saturate(150%)',
          backgroundColor: sepia ? 'rgba(246, 239, 226, 0.92)' : 'rgba(246, 246, 244, 0.9)',
        }}
        className={`absolute inset-0 z-30 flex items-center justify-center pointer-events-none transition-opacity duration-200 ${
          curtainSettled ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <div className="w-full max-w-[540px] px-8 space-y-3">
          <div className="h-3 w-2/3 rounded bg-[var(--text-primary)]/15" />
          <div className="h-3 w-full rounded bg-[var(--text-primary)]/10" />
          <div className="h-3 w-5/6 rounded bg-[var(--text-primary)]/10" />
        </div>
      </div>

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

      <article className="max-w-[680px] mx-auto px-8 pt-8 pb-28 space-y-6 glance-reader-rise">
        <header className="space-y-3 pb-6 border-b border-[var(--ring-subtle)]">
          <div className="text-[11.5px] font-medium text-[var(--text-muted)] tracking-[0.02em]">
            {displaySite} · Reader View
          </div>
          <h1 className="text-[28px] font-semibold tracking-[-0.025em] leading-[1.3]">{displayTitle}</h1>
          <div className="text-[12.5px] text-[var(--text-muted)]">
            {displayByline}
          </div>
        </header>

        {remoteContent?.contentHtml ? (
          <div
            data-testid="reader-remote-content"
            className="space-y-5 text-[15.5px] leading-[1.85] text-[var(--text-primary)]/90"
            dangerouslySetInnerHTML={{ __html: remoteContent.contentHtml }}
          />
        ) : (
          <div className="space-y-5 text-[15.5px] leading-[1.85] text-[var(--text-primary)]/90">
          <p>
            데스크톱 브라우저는 오랫동안 상단 2단 크롬과 고정형 사이드바라는 틀에 머물러 있었습니다.
            Glance는 웹 화면을 창 끝까지 확장하고, AI 역시 고정 패널이 아닌 투명 플로팅 오버레이로 전환해
            읽기와 작업의 몰입을 극대화합니다.
          </p>
          <p>
            리더 모드는 백엔드에서 광고, 내비게이션, 사이드 위젯을 모두 걷어내고 순수 본문 구조만 추출해
            Shell UI 위에서 직접 렌더링합니다.
          </p>
          <blockquote className="pl-4 border-l-2 border-[var(--text-muted)]/40 text-[var(--text-muted)] italic">
            좋은 도구는 사용자가 도구의 존재를 의식하지 않을 때 가장 완성도가 높다.
          </blockquote>
          </div>
        )}
      </article>
    </div>
  );
};

