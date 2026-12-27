import { useRef, useState } from 'react';
import { X, Maximize2, Globe } from 'lucide-react';

export const MiniPopupPreviewOverlay = ({
  preview,
  backdropSnapshotUrl,
  onBeforePromote,
  onClose,
  onPromoteToTab,
}: any) => {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [morphRect, setMorphRect] = useState<DOMRect | null>(null);

  if (!preview) return null;

  const hasOrigin =
    typeof preview.originX === 'number' &&
    Number.isFinite(preview.originX) &&
    typeof preview.originY === 'number' &&
    Number.isFinite(preview.originY);
  let cardTransformOrigin = 'center center';
  if (hasOrigin && typeof window !== 'undefined') {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const cardW = Math.min(vw * 0.78, 920);
    const cardH = Math.max(0, (vh - 28) * 0.82);
    const estLeft = (vw - cardW) / 2;
    const estTop = 28 + (vh - 28 - cardH) / 2;
    const localX = Math.round(preview.originX - estLeft);
    // 상단 28px 앱 헤더 오프셋 반영 (originY + 28)
    const localY = Math.round(preview.originY + 28 - estTop);
    cardTransformOrigin = `${localX}px ${localY}px`;
  }

  const handlePromote = async () => {
    const rect = cardRef.current?.getBoundingClientRect() ?? null;
    if (onBeforePromote) {
      await Promise.resolve(onBeforePromote()).catch(() => {});
    }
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
      className="fixed inset-0 top-[28px] z-50 bg-[var(--bg-frame)]/55 backdrop-blur-md flex items-center justify-center p-0 select-none overflow-hidden"
    >
      {backdropSnapshotUrl && (
        <img
          src={
            backdropSnapshotUrl.startsWith('data:')
              ? backdropSnapshotUrl
              : `data:image/jpeg;base64,${backdropSnapshotUrl}`
          }
          alt=""
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-55 blur-[10px] scale-[1.02] -z-10"
        />
      )}
      {morphRect && (
        <div
          data-testid="mini-preview-ghost-frame"
          className="fixed z-[60] pointer-events-none bg-[var(--bg-surface)]/85 border border-[var(--accent-signal)]/45 glance-preview-morph"
          style={
            {
              '--morph-left': `${morphRect.left}px`,
              '--morph-top': `${morphRect.top}px`,
              '--morph-width': `${morphRect.width}px`,
              '--morph-height': `${morphRect.height}px`,
              left: morphRect.left,
              top: morphRect.top,
              width: morphRect.width,
              height: morphRect.height,
            } as React.CSSProperties
          }
        />
      )}

      <div
        ref={cardRef}
        data-testid="mini-preview-card"
        style={{ transformOrigin: cardTransformOrigin }}
        className={`w-[78%] h-[82%] max-w-[920px] rounded-2xl bg-transparent ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl overflow-hidden flex flex-col glance-preview-pop ${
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

        <div className="flex-1 bg-transparent pointer-events-none" />
      </div>
    </div>
  );
};
