import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Check, ChevronDown, Loader2, Pin } from 'lucide-react';

/**
 * 스쿼시 & 스트레치(Squash & Stretch) 탄성 스위치
 */
export function SquashSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
}) {
  const [pressing, setPressing] = useState(false);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onMouseDown={() => setPressing(true)}
      onMouseUp={() => setPressing(false)}
      onMouseLeave={() => setPressing(false)}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={`relative inline-flex items-center shrink-0 w-[38px] h-[22px] rounded-full transition-colors duration-250 focus:outline-none cursor-pointer ${
        checked ? 'bg-[var(--bg-dock)]' : 'bg-[var(--bg-subtle)]'
      }`}
      style={{
        boxShadow: checked
          ? 'inset 0 1px 1px rgba(0,0,0,0.22)'
          : 'inset 0 1px 2px rgba(0,0,0,0.08)',
      }}
    >
      <span
        style={{
          width: pressing ? '20px' : '16px',
          transform: checked
            ? `translateX(${pressing ? '15px' : '19px'})`
            : 'translateX(3px)',
          transition:
            'transform 340ms cubic-bezier(0.34, 1.48, 0.64, 1), width 160ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className={`inline-block h-[16px] rounded-full shadow-sm ${
          checked ? 'bg-[var(--text-on-dock)]' : 'bg-[var(--bg-surface)]'
        }`}
      />
    </button>
  );
}

/**
 * 스프링 슬라이딩 세그먼트 컨트롤 (측정된 요소 좌표/너비 기반 유체 이동)
 */
export function SlidingSegmentedControl({
  options,
  value,
  onChange,
  variant = 'tray',
}: {
  options: Array<{ value?: string; id?: string; label: string }>;
  value: string;
  onChange: (next: any) => void;
  variant?: 'nav' | 'tray';
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pillStyle, setPillStyle] = useState({ left: 0, width: 0, ready: false });

  const updatePill = useCallback(() => {
    const activeEl = itemRefs.current[value];
    if (!activeEl) return;
    setPillStyle({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
      ready: true,
    });
  }, [value]);

  useEffect(() => {
    updatePill();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updatePill);
    if (containerRef.current) ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [updatePill, options]);

  const isNav = variant === 'nav';

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center select-none ${
        isNav
          ? 'p-1 rounded-full bg-[var(--bg-surface)]/92 backdrop-blur-md glance-tactile-pill'
          : 'p-1 rounded-[12px] bg-[var(--bg-subtle)]'
      }`}
    >
      {pillStyle.ready && (
        <div
          style={{
            left: pillStyle.left,
            width: pillStyle.width,
            transition:
              'left 380ms cubic-bezier(0.34, 1.36, 0.64, 1), width 380ms cubic-bezier(0.34, 1.36, 0.64, 1)',
          }}
          className={`absolute top-1 bottom-1 pointer-events-none ${
            isNav
              ? 'rounded-full bg-[var(--bg-dock)] shadow-md'
              : 'rounded-[8px] bg-[var(--bg-surface)] glance-keycap-surface'
          }`}
        />
      )}

      {options.map((opt) => {
        const optKey = (opt.value ?? opt.id) as string;
        const active = optKey === value;
        return (
          <button
            key={optKey}
            ref={(el) => {
              itemRefs.current[optKey] = el;
            }}
            type="button"
            onClick={() => onChange(optKey)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 font-medium transition-colors duration-200 whitespace-nowrap cursor-pointer ${
              isNav
                ? `h-8 px-3.5 rounded-full text-[12.5px] ${
                    active
                      ? 'text-[var(--text-on-dock)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`
                : `h-7 px-3 rounded-[8px] text-[12px] ${
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`
            }`}
          >
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * 자체 디자인 Glance 드롭다운 (OS 기본 <select> 전면 배제)
 */
export function GlanceDropdown<T extends string>({
  options,
  value,
  onChange,
  widthClass = 'w-44',
  testId,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  widthClass?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  const current = options.find((o) => o.value === value) || options[0];

  return (
    <div ref={wrapRef} className={`relative ${widthClass}`}>
      <button
        type="button"
        data-testid={testId}
        onClick={() => setOpen((v) => !v)}
        className={`w-full h-9 px-3 rounded-[10px] text-[12.5px] font-medium text-[var(--text-primary)] flex items-center justify-between gap-2 transition-all active:scale-[0.985] cursor-pointer ${
          open
            ? 'bg-[var(--bg-surface)] ring-[1.5px] ring-[var(--accent-signal)] shadow-sm'
            : 'bg-[var(--bg-subtle)] hover:opacity-90'
        }`}
      >
        <span className="truncate">{current?.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
          strokeWidth={1.5}
        />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-50 w-full min-w-[172px] p-1 rounded-[14px] bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl space-y-0.5 glance-pop-in">
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={testId ? `${testId}-option` : undefined}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full h-8 px-2.5 rounded-[10px] text-[12.5px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-primary)]/85 hover:bg-[var(--bg-subtle)]/60'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {selected && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * 추천 프리셋 + 자유 입력(string) 지원 모델 콤보박스
 */
export function ModelCombobox({
  value,
  onChange,
  presets,
  placeholder = '모델명 선택 또는 직접 입력',
}: {
  value: string;
  onChange: (next: string) => void;
  presets: string[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery(value);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return presets;
    return presets.filter((p) => p.toLowerCase().includes(q));
  }, [presets, query]);

  const trimmed = query.trim();
  const showCustom = trimmed.length > 0 && !presets.includes(trimmed);

  return (
    <div ref={wrapRef} className="relative w-full">
      <div
        className={`h-9 px-3 rounded-[10px] flex items-center gap-2 transition-all ${
          open
            ? 'bg-[var(--bg-surface)] ring-[1.5px] ring-[var(--accent-signal)] shadow-sm'
            : 'bg-[var(--bg-subtle)]'
        }`}
      >
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            onChange(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          className="w-full bg-transparent text-[12.5px] font-mono text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:outline-none select-text"
        />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
        >
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
            strokeWidth={1.5}
          />
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 p-1 rounded-[14px] bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl max-h-52 overflow-y-auto space-y-0.5 glance-pop-in">
          {filtered.map((preset) => {
            const selected = preset === value;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  onChange(preset);
                  setQuery(preset);
                  setOpen(false);
                }}
                className={`w-full h-8 px-2.5 rounded-[10px] text-[12px] font-mono flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  selected
                    ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-primary)]/85 hover:bg-[var(--bg-subtle)]/60'
                }`}
              >
                <span className="truncate">{preset}</span>
                {selected && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />}
              </button>
            );
          })}

          {showCustom && (
            <button
              type="button"
              onClick={() => {
                onChange(trimmed);
                setQuery(trimmed);
                setOpen(false);
              }}
              className="w-full h-8 px-2.5 rounded-[10px] text-[12px] text-[var(--accent-signal)] hover:bg-[var(--bg-subtle)]/70 flex items-center gap-1.5 text-left cursor-pointer"
            >
              <span className="font-mono truncate">"{trimmed}"</span>
              <span className="shrink-0 font-medium">직접 사용</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 움푹 들어간 입력창 (포커스 시 1.5px 코발트 광학 포커스 링 적용)
 */
export function RecessedInput({
  type = 'text',
  value,
  onChange,
  placeholder,
  mono = false,
  rightBadge = null,
  onKeyDown,
}: {
  type?: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  mono?: boolean;
  rightBadge?: string | null;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="relative flex items-center">
      <input
        type={type}
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className={`w-full h-9 px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-[1.5px] focus:ring-[var(--accent-signal)] focus:shadow-sm transition-all select-text ${
          mono ? 'font-mono text-[12px]' : ''
        } ${rightBadge ? 'pr-16' : ''}`}
      />
      {rightBadge && (
        <span className="absolute right-2.5 px-1.5 py-0.5 rounded-[6px] bg-[var(--bg-surface)]/80 text-[10px] font-medium text-[var(--text-muted)] pointer-events-none">
          {rightBadge}
        </span>
      )}
    </div>
  );
}

/**
 * 유체 모핑 [연결 테스트] 버튼
 */
export function MorphingTestButton({
  status,
  latencyMs,
  onTest,
  testId,
}: {
  status: 'idle' | 'testing' | 'success' | 'error';
  latencyMs?: number | null;
  onTest: () => void;
  testId?: string;
}) {
  const isTesting = status === 'testing';
  const isSuccess = status === 'success';

  return (
    <button
      type="button"
      data-testid={testId}
      disabled={isTesting}
      onClick={onTest}
      style={{
        transition: 'all 360ms cubic-bezier(0.34, 1.36, 0.64, 1)',
      }}
      className={`h-8 rounded-full text-[12px] font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.96] overflow-hidden cursor-pointer ${
        isTesting
          ? 'w-10 px-0 bg-[var(--bg-subtle)] text-[var(--text-primary)]'
          : isSuccess
            ? 'px-3.5 bg-[var(--accent-signal)] text-white shadow-md'
            : status === 'error'
              ? 'px-3.5 bg-red-500/12 text-[var(--status-danger)]'
              : 'px-3.5 bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:opacity-90 glance-tactile-btn'
      }`}
    >
      {isTesting ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
      ) : isSuccess ? (
        <>
          <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
          <span className="whitespace-nowrap tabular-nums">연결됨 · {latencyMs ?? 0}ms</span>
        </>
      ) : status === 'error' ? (
        <span className="whitespace-nowrap">연결 실패 · 재시도</span>
      ) : (
        <span className="whitespace-nowrap">연결 테스트</span>
      )}
    </button>
  );
}

/**
 * 실시간 동기화 미니 브라우저 프리뷰
 */
export function MiniBrowserPreview({
  isDarkPreview,
  dockAutoHide,
  alwaysOnTop,
  searchDomain,
}: {
  isDarkPreview: boolean;
  dockAutoHide: boolean;
  alwaysOnTop: boolean;
  searchDomain: string;
}) {
  const [bottomHovered, setBottomHovered] = useState(false);
  const showDock = !dockAutoHide || bottomHovered;

  return (
    <div className="space-y-2">
      <div
        onMouseLeave={() => setBottomHovered(false)}
        className="relative h-[196px] rounded-[22px] p-4 overflow-hidden select-none glance-tactile-card"
        style={{
          background: isDarkPreview
            ? 'radial-gradient(circle at 20% 0%, #242422 0%, #121211 100%)'
            : 'radial-gradient(circle at 20% 0%, #FFFFFF 0%, #ECECE8 100%)',
        }}
      >
        <div
          style={{
            transform: alwaysOnTop ? 'translate(-6px, 4px) scale(0.97)' : 'translate(0, 0) scale(1)',
            opacity: alwaysOnTop ? 0.45 : 0.78,
            filter: alwaysOnTop ? 'blur(1.5px)' : 'blur(0.5px)',
            transition: 'all 420ms cubic-bezier(0.34, 1.36, 0.64, 1)',
          }}
          className={`absolute left-5 top-4 w-[52%] h-[142px] rounded-[14px] p-3 border ${
            isDarkPreview ? 'bg-[#1B1B19] border-white/10' : 'bg-white/80 border-black/5'
          }`}
        >
          <div className="flex items-center gap-1.5 mb-3">
            <span className="w-2 h-2 rounded-full bg-current opacity-20" />
            <span className="w-2 h-2 rounded-full bg-current opacity-20" />
            <span className="w-2 h-2 rounded-full bg-current opacity-20" />
          </div>
          <div className="space-y-2 opacity-25">
            <div className="h-2 w-1/2 rounded bg-current" />
            <div className="h-2 w-5/6 rounded bg-current" />
            <div className="h-2 w-2/3 rounded bg-current" />
          </div>
        </div>

        <div
          style={{
            transform: alwaysOnTop ? 'translateY(-3px) scale(1.02)' : 'translateY(0) scale(1)',
            boxShadow: alwaysOnTop
              ? '0 22px 44px -12px rgba(0,0,0,0.28), 0 0 0 1px rgba(37,99,235,0.22)'
              : '0 14px 28px -10px rgba(0,0,0,0.16)',
            transition: 'all 420ms cubic-bezier(0.34, 1.36, 0.64, 1)',
          }}
          className={`relative ml-auto w-[74%] h-full rounded-[16px] overflow-hidden flex flex-col border ${
            isDarkPreview
              ? 'bg-[#181817] border-white/10 text-[#F4F4F2]'
              : 'bg-[#FFFFFF] border-black/[0.07] text-[#141413]'
          }`}
        >
          <div
            data-testid="settings-preview-pin-badge"
            style={{
              opacity: alwaysOnTop ? 1 : 0,
              transform: alwaysOnTop ? 'scale(1)' : 'scale(0.8)',
              transition: 'all 320ms cubic-bezier(0.34, 1.4, 0.64, 1)',
            }}
            className="absolute top-2.5 right-2.5 z-20 w-6 h-6 rounded-full flex items-center justify-center bg-[var(--accent-signal)]/12 text-[var(--accent-signal)] pointer-events-none"
          >
            <Pin className="w-3 h-3" strokeWidth={1.75} />
          </div>

          <div className="flex-1 p-4 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="text-[9.5px] font-mono opacity-45 tracking-wider">GLANCE WORKSPACE</div>
              <div className={`h-3 w-3/5 rounded-md ${isDarkPreview ? 'bg-white/15' : 'bg-black/10'}`} />
              <div className={`h-2 w-4/5 rounded ${isDarkPreview ? 'bg-white/10' : 'bg-black/[0.06]'}`} />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-3">
              <div className={`h-16 rounded-[10px] ${isDarkPreview ? 'bg-white/[0.05]' : 'bg-black/[0.035]'}`} />
              <div className={`h-16 rounded-[10px] ${isDarkPreview ? 'bg-white/[0.05]' : 'bg-black/[0.035]'}`} />
            </div>
          </div>

          <div
            onMouseEnter={() => setBottomHovered(true)}
            className="absolute bottom-0 inset-x-0 h-10 z-20 flex items-end justify-center pb-2.5"
          >
            <div
              style={{
                transform: showDock ? 'translateY(0) scale(1)' : 'translateY(14px) scale(0.9)',
                opacity: showDock ? 1 : 0,
                boxShadow: isDarkPreview
                  ? '0 8px 20px -4px rgba(0,0,0,0.65), 0 0 0 1px rgba(255,255,255,0.12)'
                  : '0 8px 20px -4px rgba(0,0,0,0.28), 0 0 0 1px rgba(255,255,255,0.14)',
                transition: 'all 340ms cubic-bezier(0.34, 1.4, 0.64, 1)',
              }}
              className={`h-6 px-3 rounded-full flex items-center gap-2 text-[10px] font-medium pointer-events-none ${
                isDarkPreview ? 'bg-[#F4F4F2] text-[#141413]' : 'bg-[#141413] text-[#F4F4F2]'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-signal)]" />
              <span className="font-mono tracking-tight">{searchDomain}</span>
              <span className="opacity-45">·</span>
              <span className="opacity-75 font-mono">3</span>
            </div>
          </div>
        </div>
      </div>

      <div className="h-4 px-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
        <span>화면 미리보기</span>
        <span
          className={`transition-opacity duration-200 ${
            dockAutoHide ? 'opacity-100 text-[var(--accent-signal)]' : 'opacity-0'
          }`}
        >
          하단 가장자리에 마우스를 올려 독 동작을 확인하세요
        </span>
      </div>
    </div>
  );
}
