import { useEffect, useRef, useState } from 'react';
import { emitTo, listen } from '@tauri-apps/api/event';
import { browserApi } from '../api/browserApi';

export interface FxOverlayStatePayload {
  darkMode?: boolean;
  curtainSeq?: number;
  curtainAction?: 'start' | 'reveal' | 'cancel';
  curtainSnapshotUrl?: string | null;
  splitDrag?: {
    active: boolean;
    ratioPct: number;
  };
}

/**
 * 완전 클릭 통과(`WS_EX_TRANSPARENT | WS_EX_NOACTIVATE`) 시각 효과 오버레이 창입니다.
 * 새 탭 전환 커튼(240ms 진입 -> 첫 로드/타임아웃 대기 -> 180ms 페이드아웃 / 1100ms 안전 타임아웃)과
 * 2분할 경계선 드래그 블러·가이드선만 담당하며, 평상시에는 OS 창 자체를 `hide()` 상태로 유지합니다.
 */
export function FxOverlayWindowApp() {
  const [darkMode, setDarkMode] = useState(false);
  const [splitDrag, setSplitDrag] = useState<{ active: boolean; ratioPct: number }>({
    active: false,
    ratioPct: 50,
  });
  const [curtainPhase, setCurtainPhase] = useState<'idle' | 'entering' | 'holding' | 'fading'>('idle');
  const [curtainSnapshot, setCurtainSnapshot] = useState<string | null>(null);

  const curtainTimersRef = useRef<number[]>([]);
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
        if (p.splitDrag) {
          setSplitDrag(p.splitDrag);
        }
        if (p.curtainAction === 'cancel') {
          clearCurtainTimers();
          setCurtainPhase('idle');
          setCurtainSnapshot(null);
        } else if (p.curtainAction === 'reveal') {
          // 오래된 시퀀스의 뒤늦은 reveal 요청 무시
          if (typeof p.curtainSeq === 'number' && p.curtainSeq !== lastCurtainSeqRef.current) {
            return;
          }
          clearCurtainTimers();
          setCurtainPhase('fading');
          const tFade = window.setTimeout(() => {
            setCurtainPhase('idle');
            setCurtainSnapshot(null);
          }, 180);
          curtainTimersRef.current.push(tFade);
        } else if (p.curtainAction === 'start' && typeof p.curtainSeq === 'number') {
          if (p.curtainSeq === lastCurtainSeqRef.current) return;
          lastCurtainSeqRef.current = p.curtainSeq;
          clearCurtainTimers();
          setCurtainSnapshot(p.curtainSnapshotUrl ?? null);
          setCurtainPhase('entering');

          // 240ms 좌→우 슬라이드 완료 시점에 main에 탭 생성 요청 후 holding 대기
          const tCover = window.setTimeout(() => {
            setCurtainPhase('holding');
            void emitTo('main', 'browser:curtain_covered', { seq: p.curtainSeq }).catch(() => {});
          }, 240);

          // 안전 타임아웃(1500ms): 로딩 지연/실패 시에도 커튼이 화면을 영구 가리지 않도록 강제 해제
          const tSafety = window.setTimeout(() => {
            clearCurtainTimers();
            setCurtainPhase('fading');
            const tEnd = window.setTimeout(() => {
              setCurtainPhase('idle');
              setCurtainSnapshot(null);
            }, 180);
            curtainTimersRef.current.push(tEnd);
          }, 1500);

          curtainTimersRef.current.push(tCover, tSafety);
        }
      });
      await emitTo('main', 'browser:fx_ready', {}).catch(() => {});
    })();

    return () => {
      cancelled = true;
      unlisten?.();
      clearCurtainTimers();
    };
  }, []);

  const overlayMode: 'hidden' | 'full' =
    splitDrag.active || curtainPhase !== 'idle' ? 'full' : 'hidden';
  const lastModeRef = useRef<'hidden' | 'full'>('hidden');

  useEffect(() => {
    if (lastModeRef.current === overlayMode) return;
    lastModeRef.current = overlayMode;
    if (overlayMode === 'hidden') {
      void browserApi
        .syncFxOverlay(false, 'hidden', { suppressAutoFeedback: true })
        .catch(() => {});
    }
  }, [overlayMode]);

  return (
    <div className="pointer-events-none relative h-screen w-screen overflow-hidden bg-transparent select-none">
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

      {/* 새 탭 리얼 글래스 커튼 전환 애니메이션 (불투명 L0 스냅샷 배경 1.02->1.0 + 블러 + 사선 광택 / 50ms 실패 시 세라믹 셔터 폴백) */}
      {curtainPhase !== 'idle' && (
        <>
          {curtainSnapshot && (
            <div
              data-testid="fx-curtain-snapshot"
              style={{
                backgroundColor: darkMode ? '#141413' : '#F6F6F4',
                opacity: curtainPhase === 'fading' ? 0 : 1,
                transition:
                  curtainPhase === 'fading' ? 'opacity 180ms ease-out' : 'none',
              }}
              className="pointer-events-none fixed inset-0 top-[28px] overflow-hidden"
            >
              <img
                src={curtainSnapshot}
                alt=""
                style={{
                  transform: curtainPhase === 'entering' ? 'scale(1.02)' : 'scale(1)',
                  transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                className="w-full h-full object-cover"
              />
            </div>
          )}
          <div
            data-testid="fx-curtain-overlay"
            data-shutter-fallback={curtainSnapshot ? 'false' : 'true'}
            style={{
              backgroundColor: curtainSnapshot
                ? darkMode
                  ? 'rgba(20, 20, 19, 0.42)'
                  : 'rgba(246, 246, 244, 0.42)'
                : darkMode
                  ? 'rgba(20, 20, 19, 0.98)'
                  : 'rgba(246, 246, 244, 0.98)',
              backdropFilter: 'blur(28px) saturate(185%)',
              WebkitBackdropFilter: 'blur(28px) saturate(185%)',
              transform: 'translateX(0)',
              opacity: curtainPhase === 'fading' ? 0 : 1,
              transition:
                curtainPhase === 'fading' ? 'opacity 180ms ease-out' : 'none',
            }}
            className={`pointer-events-none fixed inset-0 top-[28px] glance-curtain-glass border-r-[1.5px] border-[#2563EB] overflow-hidden ${
              curtainPhase === 'entering'
                ? 'animate-[curtainIn_240ms_cubic-bezier(0.22,1,0.36,1)_forwards]'
                : ''
            }`}
          >
            <div className="pointer-events-none absolute inset-0 glance-curtain-sheen" />
          </div>
        </>
      )}
    </div>
  );
}
