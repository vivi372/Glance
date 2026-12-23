import { useRef, useState } from 'react';
import { X, Maximize2, Globe } from 'lucide-react';

export const MiniPopupPreviewOverlay = ({ preview, onClose, onPromoteToTab }: any) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [morphRect, setMorphRect] = useState<DOMRect | null>(null);

  if (!preview) return null;

  const handlePromote = () => {
    const rect = cardRef.current?.getBoundingClientRect() ?? null;
    if (rect) {
      setMorphRect(rect);
      window.setTimeout(() => {
        setMorphRect(null);
        onPromoteToTab(preview);
      }, 220);
    } else {
      onPromoteToTab(preview);
    }
  };

  return (
    <div
      data-testid="mini-preview-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !morphRect) onClose();
      }}
      className="fixed inset-0 top-[28px] z-50 bg-[var(--bg-frame)]/65 backdrop-blur-md flex items-center justify-center p-6 select-none"
    >
      {morphRect && (
        <div
          data-testid="mini-preview-ghost-frame"
          className="fixed inset-0 top-[28px] z-[60] pointer-events-none bg-[var(--bg-surface)]/80 border border-[var(--accent-signal)]/40 glance-preview-morph"
          style={{
            left: morphRect.left,
            top: morphRect.top,
            width: morphRect.width,
            height: morphRect.height,
          }}
        />
      )}

      <div
        ref={cardRef}
        className={`w-[78%] h-[82%] max-w-[920px] rounded-2xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl overflow-hidden flex flex-col glance-preview-pop ${
          morphRect ? 'opacity-0 pointer-events-none' : ''
        }`}
      >
        <header className="h-10 px-3.5 bg-[var(--bg-sidebar)] border-b border-[var(--ring-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
            <span className="text-[12px] font-medium truncate">{preview.title}</span>
            <span className="text-[11px] font-mono text-[var(--text-muted)] truncate hidden sm:inline">
              {preview.domain}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="mini-preview-promote-btn"
              onClick={handlePromote}
              className="h-7 px-2.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1.5 active:scale-[0.95] transition-transform cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" strokeWidth={1.5} />
              <span>새 탭으로 열기</span>
            </button>
            <button
              type="button"
              data-testid="mini-preview-close-btn"
              onClick={onClose}
              title="닫기 (Esc)"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-8 md:p-10 select-text">
          <div className="max-w-xl mx-auto space-y-5">
            <div className="text-[11px] font-mono text-[var(--text-muted)]">{preview.url}</div>
            <h2 className="text-[22px] font-semibold tracking-[-0.025em] leading-[1.3]">
              {preview.title}
            </h2>
            <p className="text-[13.5px] leading-[1.75] text-[var(--text-primary)]/90">
              미니 팝업 프리뷰는 메인 탭 목록을 어지럽히지 않고 참조 링크를 빠르게 확인하기 위한 임시 오버레이입니다.
              계속 열어두고 작업해야 한다면 우측 상단의 [새 탭으로 열기]를 눌러 정식 탭으로 승격할 수 있습니다.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
