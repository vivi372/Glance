import { useEffect, useRef, useState } from 'react';
import { emitTo, listen } from '@tauri-apps/api/event';
import { browserApi } from '../api/browserApi';

export interface FxOverlayStatePayload {
  loading?: boolean;
  darkMode?: boolean;
  curtainSeq?: number;
  curtainAction?: 'start' | 'cancel';
  splitDrag?: {
    active: boolean;
    ratioPct: number;
  };
}

/**
 * 완전 클릭 통과(`WS_EX_TRANSPARENT | WS_EX_NOACTIVATE`) 시각 효과 통합 오버레이 창입니다.
 * 상단 4px 로딩바, 새 탭 커튼 슬라이드(200ms 진입 -> 전환 -> 120ms 페이드아웃 / 600ms 안전 타임아웃),
 * 2분할 경계선 드래그 블러·가이드선을 담당하며, 활성 효과가 없으면 OS 창 자체를 `hide()` 상태로 유지합니다.
 */
export function FxOverlayWindowApp() {
  const [loading, setLoading] = useState(false);
  const [loadingVisible, setLoadingVisible] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [splitDrag, setSplitDrag] = useState<{ active: boolean; ratioPct: number }>({
    active: false,
    ratioPct: 50,
  });
  const [curtainPhase, setCurtainPhase] = useState<'idle' | 'entering' | 'fading'>('idle');

  const curtainTimersRef = useRef<number[]>([]);
  const loadingFadeTimerRef = useRef<number | null>(null);
  const lastCurtainSeqRef = useRef<number>(0);

  const clearCurtainTimers = () => {
    curtainTimersRef.current.forEach((id) => window.clearTimeout(id));
    curtainTimersRef.current = [];
  };

  useEffect(() => {
    document.title = 'Glance FX Overlay';
    let cancelled = false;
    let unlisten: (() => void) | undefined;

    void (async () => {
      unlisten = await listen<FxOverlayStatePayload>('browser:fx_state', (event) => {
        if (cancelled || !event.payload) return;
        const p = event.payload;
        if (typeof p.darkMode === 'boolean') {
          setDarkMode(p.darkMode);
        }
        if (typeof p.loading === 'boolean') {
          setLoading(p.loading);
          if (loadingFadeTimerRef.current !== null) {
            window.clearTimeout(loadingFadeTimerRef.current);
            loadingFadeTimerRef.current = null;
          }
          if (p.loading) {
            setLoadingVisible(true);
          } else {
            loadingFadeTimerRef.current = window.setTimeout(() => {
              setLoadingVisible(false);
              loadingFadeTimerRef.current = null;
            }, 220);
          }
        }
        if (p.splitDrag) {
          setSplitDrag(p.splitDrag);
        }
        if (p.curtainAction === 'cancel') {
          clearCurtainTimers();
          setCurtainPhase('idle');
        } else if (p.curtainAction === 'start' && typeof p.curtainSeq === 'number') {
          if (p.curtainSeq === lastCurtainSeqRef.current) return;
          lastCurtainSeqRef.current = p.curtainSeq;
          clearCurtainTimers();
          setCurtainPhase('entering');

          // 200ms 좌→우 슬라이드 완료 시점에 main에 탭 전환 요청
          const tCover = window.setTimeout(() => {
            void emitTo('main', 'browser:curtain_covered', { seq: p.curtainSeq }).catch(() => {});
            setCurtainPhase('fading');
            const tFade = window.setTimeout(() => {
              setCurtainPhase('idle');
            }, 120);
            curtainTimersRef.current.push(tFade);
          }, 200);

          // 안전 타임아웃(600ms): 어떠한 경우에도 커튼이 화면을 영구 가리지 않도록 해제
          const tSafety = window.setTimeout(() => {
            clearCurtainTimers();
            setCurtainPhase('idle');
          }, 600);

          curtainTimersRef.current.push(tCover, tSafety);
        }
      });
      await emitTo('main', 'browser:fx_ready', {}).catch(() => {});
    })();

    return () => {
      cancelled = true;
      unlisten?.();
      clearCurtainTimers();
      if (loadingFadeTimerRef.current !== null) {
        window.clearTimeout(loadingFadeTimerRef.current);
      }
    };
  }, []);

  const overlayMode: 'hidden' | 'loading_bar' | 'full' =
    splitDrag.active || curtainPhase !== 'idle'
      ? 'full'
      : loading || loadingVisible
        ? 'loading_bar'
        : 'hidden';
  const lastModeRef = useRef<'hidden' | 'loading_bar' | 'full'>('hidden');

  useEffect(() => {
    if (lastModeRef.current === overlayMode) return;
    lastModeRef.current = overlayMode;
    if (overlayMode === 'hidden') {
      void browserApi
        .syncFxOverlay(false, 'hidden', { suppressAutoFeedback: true })
        .catch(() => {});
    } else if (overlayMode === 'loading_bar') {
      void browserApi
        .syncFxOverlay(true, 'loading_bar', { suppressAutoFeedback: true })
        .catch(() => {});
    }
  }, [overlayMode]);

  const curtainBg = darkMode ? '#141413' : '#F4F4F2';

  return (
    <div className="pointer-events-none relative h-screen w-screen overflow-hidden bg-transparent select-none">
      {/* 상단 4px 오버레이 로딩바 */}
      {(loading || loadingVisible) && (
        <div
          data-testid="fx-loading-bar"
          className={`pointer-events-none fixed top-0 left-0 right-0 h-[4px] bg-[#2563EB] transition-opacity duration-200 ${
            loading ? 'opacity-100 animate-pulse' : 'opacity-0'
          }`}
        />
      )}

      {/* 2분할 경계선 드래그 블러·가이드선 */}
      {splitDrag.active && (
        <div
          data-testid="fx-split-drag-overlay"
          className={`pointer-events-none fixed inset-0 backdrop-blur-[3px] transition-opacity ${
            darkMode ? 'bg-black/20' : 'bg-white/25'
          }`}
        >
          <div
            style={{ left: `${splitDrag.ratioPct}%` }}
            className="absolute top-0 bottom-0 w-[2px] -translate-x-1/2 bg-[#2563EB] shadow-[0_0_8px_rgba(37,99,235,0.6)]"
          />
        </div>
      )}

      {/* 새 탭 커튼 전환 애니메이션 */}
      {curtainPhase !== 'idle' && (
        <div
          data-testid="fx-curtain-overlay"
          style={{
            backgroundColor: curtainBg,
            transform: curtainPhase === 'entering' ? 'translateX(0)' : 'translateX(0)',
            opacity: curtainPhase === 'fading' ? 0 : 1,
            transition:
              curtainPhase === 'entering'
                ? 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)'
                : 'opacity 120ms ease-out',
          }}
          className="pointer-events-none fixed inset-0 animate-[curtainIn_200ms_cubic-bezier(0.22,1,0.36,1)_forwards]"
        />
      )}
    </div>
  );
}
