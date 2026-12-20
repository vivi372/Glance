import { useEffect, useState } from 'react';
import { emitTo, listen } from '@tauri-apps/api/event';
import { ArrowLeftRight, GripVertical, X } from 'lucide-react';
import { getTauriWindowLabel } from '../../../shared/utils/runtime';

interface SplitBarStatePayload {
  pane: 'left' | 'right';
  title: string;
  focused: boolean;
  darkMode: boolean;
}

/**
 * 2분할 각 패널 우측 상단에 백엔드 단일 좌표(`compute_split_bounds`) 기준으로 표시되는 투명 플로팅 조작 바 창입니다.
 */
export function SplitBarWindowApp() {
  const windowLabel = getTauriWindowLabel();
  const pane: 'left' | 'right' = windowLabel === 'split_bar_right' ? 'right' : 'left';
  const [state, setState] = useState<SplitBarStatePayload>({
    pane,
    title: pane === 'left' ? '왼쪽 탭' : '오른쪽 탭',
    focused: pane === 'left',
    darkMode: false,
  });

  useEffect(() => {
    document.title = pane === 'right' ? 'Glance Split Bar Right' : 'Glance Split Bar Left';
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      unlisten = await listen<SplitBarStatePayload>('browser:split_bar_state', (event) => {
        if (cancelled || !event.payload || event.payload.pane !== pane) return;
        setState(event.payload);
      });
      await emitTo('main', 'browser:split_bar_ready', { pane }).catch(() => {});
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [pane]);

  const sendCmd = (command: 'focus' | 'openPicker' | 'swap' | 'close') => {
    void emitTo('main', 'browser:split_bar_command', { pane, command }).catch(() => {});
  };

  const themeClass = state.focused
    ? state.darkMode
      ? 'bg-[#F4F4F2]/95 text-[#141413] border-white/20'
      : 'bg-[#141413]/92 text-[#F4F4F2] border-black/15'
    : state.darkMode
      ? 'bg-[#1E1E1C]/92 text-[#F4F4F2] border-white/15'
      : 'bg-[#FFFFFF]/94 text-[#141413] border-black/12';

  return (
    <div
      className="h-screen w-screen flex items-center justify-end bg-transparent overflow-hidden select-none"
      onMouseDown={() => sendCmd('focus')}
    >
      <div
        data-testid={`split-bar-${pane}`}
        className={`h-7 max-w-full rounded-full border shadow-md backdrop-blur-md flex items-center gap-1 px-2 transition-colors ${themeClass}`}
      >
        <GripVertical className="w-3 h-3 shrink-0 opacity-55" strokeWidth={1.5} />
        <span className="max-w-[96px] text-[11px] font-medium truncate">{state.title}</span>
        <button
          type="button"
          data-testid={`split-change-tab-${pane}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            sendCmd('openPicker');
          }}
          title="탭 변경"
          className="h-5 px-1.5 rounded-full text-[10.5px] font-medium opacity-85 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/15 shrink-0"
        >
          탭 변경
        </button>
        <button
          type="button"
          data-testid={`split-swap-${pane}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            sendCmd('swap');
          }}
          title="좌우 교체"
          className="w-5 h-5 rounded-full flex items-center justify-center opacity-80 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/15 shrink-0"
        >
          <ArrowLeftRight className="w-3 h-3" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          data-testid={`split-close-${pane}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            sendCmd('close');
          }}
          title="분할 닫기"
          className="w-5 h-5 rounded-full flex items-center justify-center opacity-80 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/15 shrink-0"
        >
          <X className="w-3 h-3" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
}
