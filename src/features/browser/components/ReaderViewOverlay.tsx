import { useEffect, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauriRuntime } from '../../../shared/utils/runtime';
import { useBrowserStore } from '../store/browserStore';

export const ReaderViewOverlay = ({ tab, remoteContent, onExit }: any) => {
  const [serif, setSerif] = useState(false);
  const [sepia, setSepia] = useState(false);
  const [curtainSettled, setCurtainSettled] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountedAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : Date.now());
  const snapshotUrl = useBrowserStore((s) => (tab?.id ? s.thumbnailDataByTab[tab.id] : undefined));
  const displayTitle = remoteContent?.title || tab.title;
  const displaySite = remoteContent?.siteName || tab.domain;
  const displayByline = remoteContent?.byline || '';

  useEffect(() => {
    // 리더 모드 진입 즉시 Shell/오버레이로 포커스를 이동해 클릭 없이 Esc 닫기가 동작하도록 보장
    const focusReader = () => {
      if (isTauriRuntime()) {
        void getCurrentWindow().setFocus().catch(() => {});
      }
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onExit]);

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
        </header>

        {remoteContent?.contentHtml ? (
          <div
            data-testid="reader-remote-content"
            className="space-y-5 text-[15.5px] leading-[1.85] text-[var(--text-primary)]/90"
            dangerouslySetInnerHTML={{ __html: remoteContent.contentHtml }}
          />
        ) : (
          <div className="py-8 text-[14px] text-[var(--text-muted)]">
            {remoteContent ? '표시할 본문 내용이 없습니다.' : '페이지 본문을 불러오는 중입니다...'}
          </div>
        )}
      </article>
    </div>
  );
};

