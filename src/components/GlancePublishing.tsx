// @ts-nocheck
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import type { Unit6PublishingBindings } from '../shared/types/publishingBindings';
import {
  ArrowLeft,
  ArrowRight,
  RotateCw,
  X,
  MoreHorizontal,
  Plus,
  Pin,
  Download,
  Settings,
  Languages,
  Crop,
  Copy,
  MessageSquare,
  AtSign,
  Check,
  Shield,
  Sun,
  Moon,
  Key,
  Sliders,
  Keyboard,
  Trash2,
  Columns,
  ArrowLeftRight,
  CornerDownLeft,
  GripVertical,
  Search,
  BookOpen,
  ExternalLink,
  Volume2,
  VolumeX,
  FolderOpen,
  Code2,
  Layers,
  Printer,
  Save,
  Sparkles,
  Globe,
  Bookmark,
  Clock,
  Command,
  Play,
  Pause,
  Edit3,
  Undo2,
  Maximize2,
  Image as ImageIcon,
  ListChecks,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

// ============================================================================
// 1. 초기 데이터 (고정 오디오 탭, 3개 탭이 묶인 접힌 '리서치' 그룹, 업무/결제 탭)
// ============================================================================

const GROUP_COLORS = [
  { name: '코발트', value: '#2563EB' },
  { name: '에메랄드', value: '#059669' },
  { name: '앰버', value: '#D97706' },
  { name: '로즈', value: '#E11D48' },
  { name: '슬레이트', value: '#52525B' },
];

const INITIAL_GROUPS = [
  {
    id: 'grp-research',
    name: '리서치',
    color: '#2563EB',
    isCollapsed: true,
    lastActiveTabId: 'tab-article',
  },
  {
    id: 'grp-work',
    name: '업무',
    color: '#059669',
    isCollapsed: false,
    lastActiveTabId: 'tab-dashboard',
  },
];

const INITIAL_TABS = [
  {
    id: 'tab-audio',
    title: 'Ambient Focus Stream',
    domain: 'radio.glance.fm',
    url: 'https://radio.glance.fm/live/deep-work',
    originalUrl: 'https://radio.glance.fm/live/deep-work',
    translated: false,
    pinned: true,
    audioPlaying: true,
    muted: false,
    groupId: null,
    isProtected: false,
    type: 'audio-stream',
    previewAccent: '#141413',
  },
  {
    id: 'tab-article',
    title: '차세대 데스크톱 브라우저 아키텍처 설계기',
    domain: 'techblog.dev',
    url: 'https://techblog.dev/browser-architecture',
    originalUrl: 'https://techblog.dev/browser-architecture',
    translated: false,
    pinned: false,
    audioPlaying: false,
    muted: false,
    groupId: 'grp-research',
    isProtected: false,
    type: 'article',
    previewAccent: '#2563EB',
  },
  {
    id: 'tab-rust',
    title: 'WebView2 컴포지션 및 멀티 프로세스 최적화',
    domain: 'docs.tauri.app',
    url: 'https://docs.tauri.app/v2/webview-composition',
    originalUrl: 'https://docs.tauri.app/v2/webview-composition',
    translated: false,
    pinned: false,
    audioPlaying: false,
    muted: false,
    groupId: 'grp-research',
    isProtected: false,
    type: 'article',
    previewAccent: '#2563EB',
  },
  {
    id: 'tab-design',
    title: '고대비 뉴트럴 인터페이스와 광학 시그널 설계',
    domain: 'design.glance.dev',
    url: 'https://design.glance.dev/optical-signals',
    originalUrl: 'https://design.glance.dev/optical-signals',
    translated: false,
    pinned: false,
    audioPlaying: false,
    muted: false,
    groupId: 'grp-research',
    isProtected: false,
    type: 'article',
    previewAccent: '#2563EB',
  },
  {
    id: 'tab-dashboard',
    title: 'Q4 제품 지표 분석 — Acme Dashboard',
    domain: 'dashboard.acme.io',
    url: 'https://dashboard.acme.io/q4-analytics',
    originalUrl: 'https://dashboard.acme.io/q4-analytics',
    translated: false,
    pinned: false,
    audioPlaying: false,
    muted: false,
    groupId: 'grp-work',
    isProtected: false,
    type: 'dashboard',
    previewAccent: '#059669',
  },
  {
    id: 'tab-checkout',
    title: '결제 및 인증 확인 — Stripe Checkout',
    domain: 'checkout.stripe.com',
    url: 'https://checkout.stripe.com/pay/session_9x',
    originalUrl: 'https://checkout.stripe.com/pay/session_9x',
    translated: false,
    pinned: false,
    audioPlaying: false,
    muted: false,
    groupId: null,
    isProtected: true,
    type: 'checkout',
    previewAccent: '#DC2626',
  },
];

const LOCAL_BOOKMARKS = [
  { id: 'bm-1', title: 'Tauri v2 공식 가이드', url: 'https://docs.tauri.app/v2/webview', domain: 'docs.tauri.app', kind: '북마크' },
  { id: 'bm-2', title: 'Linear 디자인 시스템 노트', url: 'https://linear.app/method', domain: 'linear.app', kind: '북마크' },
  { id: 'bm-3', title: 'Rust Async 런타임 비교', url: 'https://techblog.dev/rust-async-2026', domain: 'techblog.dev', kind: '북마크' },
];

const LOCAL_HISTORY = [
  { id: 'his-1', title: 'WebView2 Composition 가이드', url: 'https://learn.microsoft.com/webview2', domain: 'learn.microsoft.com', kind: '기록' },
  { id: 'his-2', title: 'Q4 제품 지표 분석 — Acme Dashboard', url: 'https://dashboard.acme.io/q4-analytics', domain: 'dashboard.acme.io', kind: '기록' },
  { id: 'his-3', title: '차세대 데스크톱 브라우저 아키텍처 설계기', url: 'https://techblog.dev/browser-architecture', domain: 'techblog.dev', kind: '기록' },
];

const INITIAL_DOWNLOADS = [
  {
    id: 'dl-active',
    filename: 'glance_runtime_symbols_v2.5.zip',
    domain: 'releases.glance.dev',
    size: '48.2 MB',
    time: '진행 중',
    status: 'downloading',
    progress: 42,
  },
  {
    id: 'dl-1',
    filename: 'Q4_Product_Summary_2026.pdf',
    domain: 'dashboard.acme.io',
    size: '2.4 MB',
    time: '오늘 17:40',
    status: 'completed',
    progress: 100,
  },
  {
    id: 'dl-2',
    filename: 'browser_benchmark_raw.csv',
    domain: 'techblog.dev',
    size: '612 KB',
    time: '오늘 16:15',
    status: 'completed',
    progress: 100,
  },
];

const INITIAL_BOOSTS = [
  {
    id: 'boost-1',
    name: 'TechBlog 읽기 집중 스타일',
    domainPattern: 'techblog.dev',
    isEnabled: false,
    customCss: `.boost-article-title {\n  letter-spacing: -0.04em;\n  color: #2563EB;\n}\n.boost-article-lead {\n  border-left: 2px solid #2563EB;\n  padding-left: 14px;\n}`,
    customJs: `// 페이지 로드 후 실행될 사용자 스크립트\nconsole.log('Glance Boost active on techblog.dev');`,
  },
  {
    id: 'boost-2',
    name: 'Acme 컴팩트 지표 카드',
    domainPattern: 'dashboard.acme.io',
    isEnabled: true,
    customCss: `.boost-metric-card {\n  border-color: rgba(5, 150, 105, 0.35);\n}`,
    customJs: `// Acme Dashboard 보조 스크립트`,
  },
];

const INTERVIEW_QUESTIONS = [
  {
    id: 'format',
    question: '어떤 형식으로 정리할까요?',
    options: ['핵심 요약', '비교 표', '체크리스트'],
  },
  {
    id: 'depth',
    question: '분량은 어느 정도가 좋을까요?',
    options: ['간결하게 (3줄)', '상세하게'],
  },
  {
    id: 'tone',
    question: '문체는 어떻게 맞출까요?',
    options: ['실무 보고형', '대화형'],
  },
];

const DEFAULT_PLAN_STEPS = [
  { id: 'step-1', label: '현재 페이지 구조 및 핵심 본문 분석', enabled: true, status: 'pending' },
  { id: 'step-2', label: '담당자 이메일 입력 (승인 대기)', enabled: true, status: 'pending' },
  { id: 'step-3', label: '뉴스레터 수신 주기 옵션 선택 (승인 대기)', enabled: true, status: 'pending' },
  { id: 'step-4', label: '실행 결과 마크다운 요약 생성', enabled: true, status: 'pending' },
];

// ============================================================================
// 2. 브랜드 워드마크 SVG 컴포넌트 (라이트/다크 모드 CSS 변수 자동 대응)
// ============================================================================

const GlanceLogo = ({ className = 'h-5 w-auto' }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 620 200"
    fill="none"
    role="img"
    aria-label="glance"
    className={className}
  >
    <g fill="var(--text-primary)">
      <path
        fillRule="evenodd"
        d="M 60 46 A 52 52 0 1 1 60 150 A 52 52 0 1 1 60 46 Z M 60 70 A 28 28 0 1 0 60 126 A 28 28 0 1 0 60 70 Z"
      />
      <path d="M 88 49 H 112 V 140 A 52 52 0 0 1 15.9 167.6 L 36.3 154.8 A 28 28 0 0 0 88 140 Z" />
      <rect x="131" y="8" width="24" height="141" />
      <path
        fillRule="evenodd"
        d="M 221 46 A 52 52 0 1 1 221 150 A 52 52 0 1 1 221 46 Z M 221 70 A 28 28 0 1 0 221 126 A 28 28 0 1 0 221 70 Z"
      />
      <rect x="249" y="49" width="24" height="100" />
      <path d="M 292 149 V 49 H 315 V 61 C 324 51 335 46 347 46 C 371 46 386 63 386 92 V 149 H 362 V 94 C 362 76 353 69 340 69 C 325 69 316 79 316 96 V 149 Z" />
      <path d="M 499.9 80.2 A 52 52 0 1 0 485.8 136.6 L 469.7 118.8 A 28 28 0 1 1 477.3 88.4 Z" />
    </g>
    <g fill="var(--accent-signal)">
      <path
        fillRule="evenodd"
        d="M 399 101 C 402 137 427 153 453 153 C 483 153 500 135 516 118 C 524 110 532 107 544 107 H 609.2 A 51 51 0 1 0 508 95 C 496 102 485 117 472 128 C 460 138 446 139 432 135 C 414 130 403 116 399 101 Z M 533.5 89 H 584.5 A 27 27 0 0 0 533.5 89 Z"
      />
      <path d="M 514.5 122.5 A 51 51 0 0 0 604.4 121.2 L 583.1 110.3 A 27 27 0 0 1 535.4 111.1 Z" />
    </g>
  </svg>
);

// ============================================================================
// 3. 비주얼 탭 스위처 (세로 스택 탭 그룹 + 2축 Ctrl+Tab 방안 A + 선두 고정 탭)
// ============================================================================

const TabSwitcherOverlay = ({
  tabs,
  groups,
  closedTabs,
  activeTabId,
  splitTabId,
  thumbnails = {},
  openedViaCtrlTab,
  onSelectTab,
  onOpenInSplit,
  onCloseTab,
  onTogglePinTab,
  onToggleMuteTab,
  onAssignTabGroup,
  onCreateGroup,
  onUpdateGroup,
  onDeleteGroup,
  onToggleGroupCollapse,
  onReopenClosedTab,
  onNewTab,
  onDismiss,
}) => {
  // 캐러셀 슬롯 구성: 선두 고정 탭 -> 접힌 그룹은 세로 스택 1슬롯, 펼친 그룹은 개별 카드 -> 미분류 탭
  const deckItems = useMemo(() => {
    const pinnedItems = tabs
      .filter((t) => t.pinned)
      .map((t) => ({ kind: 'tab', id: t.id, tab: t, group: null }));

    const unpinned = tabs.filter((t) => !t.pinned);
    const groupedItems = [];
    const consumedIds = new Set();

    groups.forEach((grp) => {
      const members = unpinned.filter((t) => t.groupId === grp.id);
      if (members.length === 0) return;
      members.forEach((m) => consumedIds.add(m.id));
      if (grp.isCollapsed) {
        const rep =
          members.find((m) => m.id === grp.lastActiveTabId) ||
          members.find((m) => m.id === activeTabId) ||
          members[0];
        groupedItems.push({
          kind: 'stack',
          id: `stack-${grp.id}`,
          group: grp,
          members,
          representative: rep,
        });
      } else {
        members.forEach((m) => groupedItems.push({ kind: 'tab', id: m.id, tab: m, group: grp }));
      }
    });

    const ungroupedItems = unpinned
      .filter((t) => !consumedIds.has(t.id))
      .map((t) => ({ kind: 'tab', id: t.id, tab: t, group: null }));

    return [...pinnedItems, ...groupedItems, ...ungroupedItems];
  }, [tabs, groups, activeTabId]);

  const initialIndex = useMemo(() => {
    const idx = deckItems.findIndex((item) =>
      item.kind === 'tab'
        ? item.tab.id === activeTabId
        : item.members.some((m) => m.id === activeTabId)
    );
    return Math.max(0, idx);
  }, [deckItems, activeTabId]);

  const [focusedIndex, setFocusedIndex] = useState(initialIndex);
  // 중앙 세로 스택이 제자리에서 펼쳐진 상태 (groupId) + 내부 세로 포커스 인덱스
  const [expandedStackId, setExpandedStackId] = useState(null);
  const [verticalIdx, setVerticalIdx] = useState(0);

  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [groupMenuTabId, setGroupMenuTabId] = useState(null);
  const [editingGroupId, setEditingGroupId] = useState(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupColor, setEditGroupColor] = useState('#2563EB');

  const pointerStartRef = useRef(null);
  const backdropDownRef = useRef(null);
  const wheelLockRef = useRef(false);

  useEffect(() => {
    if (focusedIndex >= deckItems.length) {
      setFocusedIndex(Math.max(0, deckItems.length - 1));
    }
  }, [deckItems.length, focusedIndex]);

  // 가로 이동 시 열려 있던 세로 스택 닫기
  const moveHorizontal = useCallback(
    (delta) => {
      setExpandedStackId(null);
      setVerticalIdx(0);
      setFocusedIndex((prev) => {
        const next = prev + delta;
        if (next < 0) return deckItems.length - 1;
        if (next >= deckItems.length) return 0;
        return next;
      });
    },
    [deckItems.length]
  );

  // 2축 키보드 탐색 (방안 A): Ctrl+Tab 가로 순환, ↓/↑ 세로 스택 제자리 펼침 및 이동, Ctrl 릴리즈 시 대표 탭/선택 탭 즉시 진입
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (editingGroupId) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (expandedStackId) {
          setExpandedStackId(null);
        } else {
          onDismiss();
        }
        return;
      }

      const cur = deckItems[focusedIndex];

      // Ctrl+Tab 연타 가로 순환
      if ((e.ctrlKey || e.metaKey) && e.key === 'Tab') {
        e.preventDefault();
        moveHorizontal(e.shiftKey ? -1 : 1);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        moveHorizontal(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        moveHorizontal(-1);
      } else if (e.key === 'ArrowDown') {
        if (cur?.kind === 'stack') {
          e.preventDefault();
          if (expandedStackId !== cur.group.id) {
            setExpandedStackId(cur.group.id);
            setVerticalIdx(0);
          } else {
            setVerticalIdx((v) => Math.min(cur.members.length - 1, v + 1));
          }
        }
      } else if (e.key === 'ArrowUp') {
        if (cur?.kind === 'stack' && expandedStackId === cur.group.id) {
          e.preventDefault();
          if (verticalIdx === 0) {
            setExpandedStackId(null);
          } else {
            setVerticalIdx((v) => Math.max(0, v - 1));
          }
        }
      } else if (e.key === 'Enter' && cur) {
        e.preventDefault();
        if (cur.kind === 'stack') {
          if (expandedStackId === cur.group.id) {
            const picked = cur.members[verticalIdx] || cur.representative;
            onSelectTab(picked.id);
          } else {
            onSelectTab(cur.representative.id);
          }
        } else {
          onSelectTab(cur.tab.id);
        }
      }
    };

    const handleKeyUp = (e) => {
      if (!openedViaCtrlTab) return;
      if (e.key === 'Control' || e.key === 'Meta') {
        const cur = deckItems[focusedIndex];
        if (!cur) return;
        if (cur.kind === 'stack') {
          if (expandedStackId === cur.group.id) {
            const picked = cur.members[verticalIdx] || cur.representative;
            onSelectTab(picked.id);
          } else {
            // 방안 A: 접힌 그룹 위에서 Ctrl을 떼면 대표 탭(마지막 활성 탭)으로 즉시 진입
            onSelectTab(cur.representative.id);
          }
        } else {
          onSelectTab(cur.tab.id);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    focusedIndex,
    deckItems,
    expandedStackId,
    verticalIdx,
    editingGroupId,
    openedViaCtrlTab,
    moveHorizontal,
    onSelectTab,
    onDismiss,
  ]);

  // 마우스 휠: 세로 스택이 펼쳐져 있으면 세로 이동, 아니면 가로 캐러셀 이동
  const handleWheel = (e) => {
    if (wheelLockRef.current) return;
    const cur = deckItems[focusedIndex];
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(delta) < 12) return;

    wheelLockRef.current = true;
    if (cur?.kind === 'stack' && expandedStackId === cur.group.id) {
      setVerticalIdx((prev) =>
        delta > 0 ? Math.min(cur.members.length - 1, prev + 1) : Math.max(0, prev - 1)
      );
    } else {
      moveHorizontal(delta > 0 ? 1 : -1);
    }
    setTimeout(() => {
      wheelLockRef.current = false;
    }, 130);
  };

  const handleBackdropMouseDown = (e) => {
    if (e.target === e.currentTarget) {
      backdropDownRef.current = { x: e.clientX, y: e.clientY };
    } else {
      backdropDownRef.current = null;
    }
  };

  const handleBackdropMouseUp = (e) => {
    if (pointerStartRef.current) {
      finalizeDeckDrag();
      return;
    }
    if (e.target === e.currentTarget && backdropDownRef.current) {
      const dist = Math.hypot(
        e.clientX - backdropDownRef.current.x,
        e.clientY - backdropDownRef.current.y
      );
      if (dist < 5) {
        if (expandedStackId) setExpandedStackId(null);
        else onDismiss();
      }
    }
    backdropDownRef.current = null;
  };

  const handleCardMouseDown = (e, item, index) => {
    if (e.button === 1 && item.kind === 'tab' && !item.tab.pinned) {
      e.preventDefault();
      onCloseTab(item.tab.id);
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();
    setGroupMenuTabId(null);
    pointerStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      dy: 0,
      item,
      index,
      moved: false,
    };
  };

  const handleMouseMove = (e) => {
    const start = pointerStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    start.dy = dy;
    if (Math.abs(dx) > 6) start.moved = true;
    if (start.moved) setDragOffsetX(dx);
  };

  const finalizeDeckDrag = () => {
    const start = pointerStartRef.current;
    if (!start) return;

    if (start.dy <= -80 && start.item.kind === 'tab' && !start.item.tab.pinned) {
      onCloseTab(start.item.tab.id);
      pointerStartRef.current = null;
      setDragOffsetX(0);
      return;
    }

    if (start.moved) {
      if (dragOffsetX < -60) moveHorizontal(1);
      else if (dragOffsetX > 60) moveHorizontal(-1);
    } else {
      if (start.index === focusedIndex) {
        if (start.item.kind === 'stack') {
          // 중앙에 위치한 세로 스택 클릭 -> 제자리에서 세로 캐러셀 펼침
          if (expandedStackId === start.item.group.id) {
            setExpandedStackId(null);
          } else {
            setExpandedStackId(start.item.group.id);
            setVerticalIdx(0);
          }
        } else {
          onSelectTab(start.item.tab.id);
        }
      } else {
        setExpandedStackId(null);
        setVerticalIdx(0);
        setFocusedIndex(start.index);
      }
    }
    pointerStartRef.current = null;
    setDragOffsetX(0);
  };

  const CARD_STEP = 314;

  return (
    <div
      onWheel={handleWheel}
      onMouseDown={handleBackdropMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleBackdropMouseUp}
      className="absolute inset-0 z-40 bg-[var(--bg-frame)]/80 backdrop-blur-md flex flex-col items-center justify-center overflow-hidden select-none"
    >
      {/* 상단 탭 그룹 관리 바 */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[var(--bg-surface)]/95 ring-1 ring-inset ring-[var(--ring-subtle)] shadow-md max-w-[92vw] overflow-x-auto"
      >
        <span className="text-[11px] font-medium text-[var(--text-muted)] px-1.5 shrink-0">그룹</span>
        {groups.map((grp) => {
          const count = tabs.filter((t) => !t.pinned && t.groupId === grp.id).length;
          return (
            <div
              key={grp.id}
              className="inline-flex items-center gap-1 pl-2 pr-1 h-6 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[11.5px] shrink-0"
            >
              <button
                onClick={() => {
                  setExpandedStackId(null);
                  onToggleGroupCollapse(grp.id);
                }}
                title={grp.isCollapsed ? '캐러셀에 개별 카드로 펼치기' : '세로 스택으로 접기'}
                className="inline-flex items-center gap-1.5"
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: grp.color }} />
                <span className="font-medium text-[var(--text-primary)]">{grp.name}</span>
                <span className="text-[10.5px] text-[var(--text-muted)]">
                  {count} {grp.isCollapsed ? '· 스택' : ''}
                </span>
              </button>
              <button
                onClick={() => {
                  setEditingGroupId(grp.id);
                  setEditGroupName(grp.name);
                  setEditGroupColor(grp.color);
                }}
                title="그룹 편집"
                className="p-0.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <Edit3 className="w-2.5 h-2.5" strokeWidth={1.5} />
              </button>
            </div>
          );
        })}

        <button
          onClick={onCreateGroup}
          className="h-6 px-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-dock)] hover:text-[var(--text-on-dock)] text-[11px] font-medium inline-flex items-center gap-1 transition-colors shrink-0"
        >
          <Plus className="w-3 h-3" strokeWidth={1.5} />
          <span>새 그룹</span>
        </button>
      </div>

      {/* 그룹 편집 팝오버 */}
      {editingGroupId && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-16 left-1/2 -translate-x-1/2 z-50 w-64 p-3 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-2.5"
        >
          <div className="flex items-center justify-between text-[12px] font-semibold">
            <span>그룹 편집</span>
            <button onClick={() => setEditingGroupId(null)}>
              <X className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
            </button>
          </div>
          <input
            type="text"
            value={editGroupName}
            onChange={(e) => setEditGroupName(e.target.value)}
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[12px] focus:outline-none select-text"
          />
          <div className="flex items-center gap-2">
            {GROUP_COLORS.map((c) => (
              <button
                key={c.value}
                onClick={() => setEditGroupColor(c.value)}
                style={{ backgroundColor: c.value }}
                className={`w-5 h-5 rounded-full transition-transform ${
                  editGroupColor === c.value ? 'ring-2 ring-offset-2 ring-[var(--text-primary)] scale-110' : ''
                }`}
              />
            ))}
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              onClick={() => {
                onDeleteGroup(editingGroupId);
                setEditingGroupId(null);
              }}
              className="text-[11.5px] text-[var(--status-danger)] hover:underline"
            >
              그룹 삭제
            </button>
            <button
              onClick={() => {
                onUpdateGroup(editingGroupId, editGroupName.trim() || '그룹', editGroupColor);
                setEditingGroupId(null);
              }}
              className="h-7 px-3 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium"
            >
              저장
            </button>
          </div>
        </div>
      )}

      {/* 가로 카드 캐러셀 + 세로 스택 탭 그룹 */}
      <div className="relative w-full h-[360px] flex items-center justify-center pointer-events-none">
        {deckItems.map((item, idx) => {
          const offsetFromCenter = idx - focusedIndex;
          const isCenter = offsetFromCenter === 0;
          const translateX = offsetFromCenter * CARD_STEP + dragOffsetX;
          const scale = isCenter ? 1 : 0.87;
          const opacity =
            Math.abs(offsetFromCenter) > 2
              ? 0
              : expandedStackId && !isCenter
              ? 0.35
              : isCenter
              ? 1
              : 0.72;

          // 세로 스택 탭 그룹 슬롯
          if (item.kind === 'stack') {
            const isStackExpanded = isCenter && expandedStackId === item.group.id;

            return (
              <div
                key={item.id}
                onMouseDown={(e) => {
                  if (!isStackExpanded) handleCardMouseDown(e, item, idx);
                }}
                style={{
                  transform: `translate3d(${translateX}px, 0, 0) scale(${scale})`,
                  opacity,
                  zIndex: isCenter ? 30 : 10 - Math.abs(offsetFromCenter),
                  transition: pointerStartRef.current
                    ? 'none'
                    : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out',
                }}
                className="pointer-events-auto absolute w-[284px] h-[236px]"
              >
                {!isStackExpanded ? (
                  // 접힌 세로 스택 (위로 겹쳐진 카드 레이어)
                  <div className="relative w-full h-full cursor-pointer">
                    {item.members.length > 2 && (
                      <div className="absolute inset-x-4 -top-4 h-full rounded-xl bg-[var(--bg-surface)]/65 ring-1 ring-inset ring-[var(--ring-subtle)] shadow-sm" />
                    )}
                    {item.members.length > 1 && (
                      <div className="absolute inset-x-2 -top-2 h-full rounded-xl bg-[var(--bg-surface)]/85 ring-1 ring-inset ring-[var(--ring-subtle)] shadow-md" />
                    )}
                    <div
                      className={`relative w-full h-full rounded-xl bg-[var(--bg-surface)] p-4 flex flex-col justify-between ${
                        isCenter
                          ? 'ring-2 ring-[var(--text-primary)] shadow-2xl'
                          : 'ring-1 ring-[var(--ring-subtle)] shadow-lg'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.group.color }}
                          />
                          <span className="text-[13.5px] font-semibold truncate">{item.group.name}</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[10.5px] font-medium text-[var(--text-muted)] shrink-0">
                          {item.members.length}개 탭
                        </span>
                      </div>

                      {/* 대표 탭 프리뷰 */}
                      <div className="p-3 rounded-lg bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-1.5">
                        <div className="text-[10px] font-mono text-[var(--text-muted)] truncate">
                          대표 탭 · {item.representative.domain}
                        </div>
                        <div className="text-[12px] font-medium line-clamp-2 text-[var(--text-primary)]">
                          {item.representative.title}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                        <span>클릭 또는 ↓ 로 세로 펼침</span>
                        <span className="font-mono">Enter: 대표 탭</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  // 제자리에서 펼쳐진 세로 캐러셀 스택
                  <div
                    onMouseDown={(e) => e.stopPropagation()}
                    className="relative w-full h-full flex items-center justify-center"
                  >
                    <div className="absolute -top-12 left-0 right-0 flex items-center justify-between px-1">
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: item.group.color }}
                        />
                        <span>{item.group.name}</span>
                        <span className="text-[11px] text-[var(--text-muted)] font-normal">
                          ({verticalIdx + 1}/{item.members.length})
                        </span>
                      </span>
                      <button
                        onClick={() => setExpandedStackId(null)}
                        className="h-6 px-2 rounded-full bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[10.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        접기
                      </button>
                    </div>

                    {item.members.map((member, mIdx) => {
                      const vOffset = mIdx - verticalIdx;
                      const isVFocused = vOffset === 0;
                      return (
                        <div
                          key={member.id}
                          onClick={() => {
                            if (isVFocused) onSelectTab(member.id);
                            else setVerticalIdx(mIdx);
                          }}
                          style={{
                            transform: `translate3d(0, ${vOffset * 92}px, 0) scale(${
                              isVFocused ? 1 : 0.93
                            })`,
                            opacity: Math.abs(vOffset) > 1 ? 0.25 : isVFocused ? 1 : 0.78,
                            zIndex: isVFocused ? 40 : 30 - Math.abs(vOffset),
                            transition:
                              'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out',
                          }}
                          className={`absolute w-[284px] h-[168px] rounded-xl bg-[var(--bg-surface)] overflow-hidden flex flex-col cursor-pointer ${
                            isVFocused
                              ? 'ring-2 ring-[var(--accent-signal)] shadow-2xl'
                              : 'ring-1 ring-[var(--ring-subtle)] shadow-md'
                          }`}
                        >
                          <div className="h-8 px-3 bg-[var(--bg-sidebar)] flex items-center justify-between gap-2 shrink-0">
                            <span className="text-[11.5px] font-medium truncate">{member.title}</span>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenInSplit(member.id);
                                }}
                                title="분할로 열기"
                                className="p-1 rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                              >
                                <Columns className="w-3 h-3" strokeWidth={1.5} />
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCloseTab(member.id);
                                }}
                                title="닫기"
                                className="p-1 rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                              >
                                <X className="w-3 h-3" strokeWidth={1.5} />
                              </button>
                            </div>
                          </div>
                          <div className="flex-1 p-3.5 flex flex-col justify-between">
                            <div className="text-[10.5px] font-mono text-[var(--text-muted)] truncate">
                              {member.domain}
                            </div>
                            <div className="space-y-1.5">
                              <div className="h-2.5 w-3/4 rounded bg-[var(--text-primary)]/15" />
                              <div className="h-2 w-full rounded bg-[var(--bg-subtle)]" />
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)] flex justify-between">
                              <span>{member.id === activeTabId ? '현재 탭' : '열림'}</span>
                              <span>{isVFocused ? '클릭 또는 Enter로 이동' : ''}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          // 일반 / 고정 탭 카드
          const { tab, group } = item;
          return (
            <div
              key={tab.id}
              data-testid={`switcher-card-${tab.id}`}
              onMouseDown={(e) => handleCardMouseDown(e, item, idx)}
              style={{
                transform: `translate3d(${translateX}px, 0, 0) scale(${scale})`,
                opacity,
                zIndex: isCenter ? 20 : 10 - Math.abs(offsetFromCenter),
                transition: pointerStartRef.current
                  ? 'none'
                  : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out',
              }}
              className={`pointer-events-auto absolute w-[284px] h-[236px] rounded-xl bg-[var(--bg-surface)] overflow-visible flex flex-col cursor-grab active:cursor-grabbing ${
                isCenter
                  ? 'ring-2 ring-[var(--text-primary)] shadow-2xl'
                  : 'ring-1 ring-[var(--ring-subtle)] shadow-lg'
              }`}
            >
              <div className="h-9 px-2.5 rounded-t-xl flex items-center justify-between gap-1 bg-[var(--bg-sidebar)] shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: group ? group.color : tab.previewAccent }}
                  />
                  <span className="text-[12px] font-medium truncate text-[var(--text-primary)]">
                    {tab.title}
                  </span>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {tab.audioPlaying && (
                    <button
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleMuteTab(tab.id);
                      }}
                      title={tab.muted ? '음소거 해제' : '음소거'}
                      className={`p-1 rounded-md transition-colors ${
                        tab.muted
                          ? 'text-[var(--status-danger)] bg-[var(--bg-subtle)]'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {tab.muted ? (
                        <VolumeX className="w-3.5 h-3.5" strokeWidth={1.5} />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      )}
                    </button>
                  )}

                  {!tab.pinned && (
                    <div className="relative">
                      <button
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setGroupMenuTabId((prev) => (prev === tab.id ? null : tab.id));
                        }}
                        title="그룹 지정"
                        className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      >
                        <Layers className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                      {groupMenuTabId === tab.id && (
                        <div
                          onMouseDown={(e) => e.stopPropagation()}
                          className="absolute right-0 top-7 z-50 w-36 p-1 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5 text-[11.5px]"
                        >
                          {groups.map((g) => (
                            <button
                              key={g.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                onAssignTabGroup(tab.id, g.id);
                                setGroupMenuTabId(null);
                              }}
                              className="w-full h-7 px-2 rounded-md flex items-center justify-between hover:bg-[var(--bg-subtle)]"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: g.color }} />
                                <span>{g.name}</span>
                              </span>
                              {tab.groupId === g.id && <Check className="w-3 h-3" strokeWidth={1.5} />}
                            </button>
                          ))}
                          {tab.groupId && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onAssignTabGroup(tab.id, null);
                                setGroupMenuTabId(null);
                              }}
                              className="w-full h-7 px-2 rounded-md text-left text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                            >
                              그룹 해제
                            </button>
                          )}
                          <div className="pt-0.5 border-t border-[var(--ring-subtle)]">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onTogglePinTab(tab.id);
                                setGroupMenuTabId(null);
                              }}
                              className="w-full h-7 px-2 rounded-md text-left hover:bg-[var(--bg-subtle)]"
                            >
                              탭 고정
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {tab.id !== activeTabId && (
                    <button
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenInSplit(tab.id);
                      }}
                      title="분할로 열기"
                      className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <Columns className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  )}

                  {tab.pinned ? (
                    <button
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePinTab(tab.id);
                      }}
                      title="고정 해제"
                      className="p-1 rounded-md text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <Pin className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  ) : (
                    <button
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.id);
                      }}
                      title="탭 닫기"
                      className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 p-4 rounded-b-xl flex flex-col justify-between bg-[var(--bg-surface)]">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-[var(--text-muted)] truncate">
                      {tab.domain || tab.url}
                    </span>
                    {group && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[9.5px] font-medium"
                        style={{ backgroundColor: `${group.color}18`, color: group.color }}
                      >
                        {group.name}
                      </span>
                    )}
                  </div>
                  {thumbnails[tab.id] ? (
                    <div className="pt-2">
                      <img
                        src={thumbnails[tab.id]}
                        alt={tab.title}
                        className="h-24 w-full rounded-lg object-cover ring-1 ring-inset ring-[var(--ring-subtle)]"
                      />
                    </div>
                  ) : (
                    <div className="pt-2 space-y-2">
                      <div className="h-3 w-3/4 rounded bg-[var(--text-primary)]/15" />
                      <div className="h-2 w-full rounded bg-[var(--bg-subtle)]" />
                      <div className="h-2 w-5/6 rounded bg-[var(--bg-subtle)]" />
                      <div className="h-10 w-full rounded-lg bg-[var(--bg-subtle)] mt-2" />
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                  <span>
                    {tab.pinned ? '고정된 탭' : tab.id === activeTabId ? '현재 탭' : tab.id === splitTabId ? '분할 열림' : '열림'}
                  </span>
                  <span>
                    {tab.isProtected
                      ? '보안 보호'
                      : tab.audioPlaying
                      ? tab.muted
                        ? '음소거됨'
                        : '재생 중'
                      : tab.translated
                      ? '번역됨'
                      : ''}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 하단 새 탭 & 닫은 탭 복구 + 2축 조작 힌트 */}
      <div onMouseDown={(e) => e.stopPropagation()} className="mt-4 flex flex-col items-center gap-2.5">
        <div className="flex items-center gap-2">
          <button
            onClick={onNewTab}
            className="h-9 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium inline-flex items-center gap-1.5 shadow-md active:scale-[0.98] transition-transform"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>새 탭</span>
            <span className="ml-1 font-mono text-[10.5px] opacity-60">Ctrl+T</span>
          </button>

          {closedTabs.length > 0 && (
            <button
              onClick={onReopenClosedTab}
              className="h-9 px-3.5 rounded-full bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 shadow-sm hover:bg-[var(--bg-subtle)] transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>닫은 탭 복구</span>
            </button>
          )}
        </div>
        <div className="text-[11px] text-[var(--text-muted)] font-mono">
          ← → 가로 이동 · 스택 위 ↓ ↑ 세로 펼침 · Esc 닫기
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 4. 리더 모드 (Option 3-B: 산세리프/명조 + 기본/세피아 토글)
// ============================================================================

const ReaderViewOverlay = ({ tab, remoteContent, onExit }) => {
  const [serif, setSerif] = useState(false);
  const [sepia, setSepia] = useState(false);
  const displayTitle = remoteContent?.title || tab.title;
  const displaySite = remoteContent?.siteName || tab.domain;
  const displayByline =
    remoteContent?.byline || '작성자 김민수 · 2026년 12월 16일 · 읽기 시간 4분';

  return (
    <div
      style={{
        backgroundColor: sepia ? 'var(--bg-reader-sepia)' : 'var(--bg-sidebar)',
        fontFamily: serif
          ? '"Noto Serif KR", Georgia, "Times New Roman", serif'
          : '"Pretendard Variable", "Inter", -apple-system, sans-serif',
      }}
      className="h-full w-full overflow-y-auto text-[var(--text-primary)] transition-colors duration-200 select-text"
    >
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
            {sepia ? '세피아' : '기본 배경'}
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

      <article className="max-w-[680px] mx-auto px-8 pt-8 pb-28 space-y-6">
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

// ============================================================================
// 5. 미니 팝업 프리뷰 (Option 4-B: blur-md + dim 백드롭, 정식 탭 승격)
// ============================================================================

const MiniPopupPreviewOverlay = ({ preview, onClose, onPromoteToTab }) => {
  if (!preview) return null;
  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[var(--bg-frame)]/65 backdrop-blur-md flex items-center justify-center p-6 select-none"
    >
      <div className="w-[78%] h-[82%] max-w-[920px] rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl overflow-hidden flex flex-col">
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
              onClick={() => onPromoteToTab(preview)}
              className="h-7 px-2.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1.5 active:scale-[0.98] transition-transform"
            >
              <Maximize2 className="w-3 h-3" strokeWidth={1.5} />
              <span>새 탭으로 열기</span>
            </button>
            <button
              onClick={onClose}
              title="닫기 (Esc)"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-8 md:p-10 select-text">
          <div className="max-w-xl mx-auto space-y-5">
            <div className="text-[11px] font-mono text-[var(--text-muted)]">{preview.url}</div>
            <h2 className="text-[22px] font-semibold tracking-[-0.025em] leading-[1.3]">{preview.title}</h2>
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

// ============================================================================
// 6. 내부 페이지: glance://settings
// ============================================================================

const SettingsInternalPage = ({
  isDefaultBrowser,
  setIsDefaultBrowser,
  darkMode,
  setDarkMode,
  dockAutoHide,
  setDockAutoHide,
  pinned,
  setPinned,
  primaryProvider,
  setPrimaryProvider,
  apiConfigured,
  setApiConfigured,
  visionAutoSwitch,
  setVisionAutoSwitch,
  distractionFreeEnabled,
  setDistractionFreeEnabled,
  distractionExceptions,
  setDistractionExceptions,
  boosts,
  setBoosts,
  onClearBrowsingData,
  onTestConnection,
  onUpsertBoost,
  onDeleteBoost,
  syncedProviders = [],
  blockedDomains = [],
  onUpsertBlockedDomain,
  onDeleteBlockedDomain,
  sitePermissions = [],
  onUpsertSitePermission,
  onClosePage,
  showToast,
}) => {
  const [section, setSection] = useState('general');
  const [exceptionInput, setExceptionInput] = useState('');
  const [blockedDomainInput, setBlockedDomainInput] = useState('');
  const [permDomainInput, setPermDomainInput] = useState('');
  const [permTypeInput, setPermTypeInput] = useState('camera');
  const [permDecisionInput, setPermDecisionInput] = useState('allow');
  const [clearOpts, setClearOpts] = useState({ cookies: true, cache: true, history: false });
  const [selectedBoostId, setSelectedBoostId] = useState(boosts[0]?.id || null);
  const [boostCodeTab, setBoostCodeTab] = useState('css');

  const selectedBoost = boosts.find((b) => b.id === selectedBoostId) || boosts[0] || null;

  const navItems = [
    { id: 'general', label: '일반', icon: Sliders },
    { id: 'ai', label: 'AI 모델', icon: Key },
    { id: 'privacy', label: '프라이버시', icon: Shield },
    { id: 'boosts', label: 'Boosts', icon: Code2 },
    { id: 'shortcuts', label: '단축키', icon: Keyboard },
  ];

  const handleAddBoost = () => {
    const id = `boost-${Date.now()}`;
    const newBoost = {
      id,
      name: '새 사이트 스타일',
      domainPattern: 'example.com',
      isEnabled: true,
      customCss: `/* 사용자 지정 CSS */\n`,
      customJs: `// 사용자 지정 JS\n`,
    };
    setBoosts((prev) => [newBoost, ...prev]);
    setSelectedBoostId(id);
  };

  const updateSelectedBoost = (patch) => {
    if (!selectedBoost) return;
    const updated = { ...selectedBoost, ...patch };
    setBoosts((prev) => prev.map((b) => (b.id === selectedBoost.id ? updated : b)));
  };

  return (
    <div className="relative h-full flex bg-[var(--bg-surface)] text-[var(--text-primary)]">
      <button
        onClick={onClosePage}
        title="닫기 (Esc)"
        className="absolute top-4 right-5 z-10 h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)]/80 hover:bg-[var(--bg-subtle)] text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors"
      >
        <span>닫기</span>
        <X className="w-3.5 h-3.5" strokeWidth={1.5} />
      </button>

      <nav className="w-44 shrink-0 p-5 space-y-1 bg-[var(--bg-sidebar)]">
        <div className="px-2.5 pb-5 pt-0.5 flex items-center">
          <GlanceLogo className="h-[19px] w-auto" />
        </div>
        {navItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setSection(item.id)}
            className={`w-full flex items-center gap-2.5 px-2.5 h-8 rounded-lg text-[12.5px] font-medium transition-colors ${
              section === item.id
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <item.icon className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="flex-1 overflow-y-auto p-8 md:p-10 pb-24">
        <div className="max-w-2xl space-y-8">
          {section === 'general' && (
            <div className="max-w-lg space-y-6">
              <h1 className="text-[16px] font-semibold tracking-[-0.02em]">일반</h1>

              <div className="p-4 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] flex items-center justify-between gap-4">
                <div>
                  <p className="text-[13px] font-medium">Windows 기본 브라우저</p>
                  <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                    {isDefaultBrowser
                      ? 'Glance가 시스템 기본 브라우저로 등록되어 있습니다.'
                      : '외부 앱에서 링크를 열 때 Glance를 기본으로 사용합니다.'}
                  </p>
                </div>
                {isDefaultBrowser ? (
                  <span className="h-7 px-2.5 rounded-full bg-[var(--bg-subtle)] text-[11.5px] font-medium inline-flex items-center gap-1 shrink-0">
                    <Check className="w-3 h-3" strokeWidth={1.75} />
                    <span>등록됨</span>
                  </span>
                ) : (
                  <button
                    onClick={() => {
                      setIsDefaultBrowser(true);
                      showToast('Glance를 Windows 기본 브라우저로 등록했습니다.');
                    }}
                    className="h-8 px-3.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shrink-0 active:scale-[0.98] transition-transform"
                  >
                    기본 브라우저로 등록
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <label className="text-[12.5px] font-medium text-[var(--text-muted)] block">화면 테마</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => setDarkMode(false)}
                    className={`h-10 rounded-lg text-[12.5px] font-medium inline-flex items-center justify-center gap-2 transition-all ${
                      !darkMode
                        ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>라이트</span>
                  </button>
                  <button
                    onClick={() => setDarkMode(true)}
                    className={`h-10 rounded-lg text-[12.5px] font-medium inline-flex items-center justify-center gap-2 transition-all ${
                      darkMode
                        ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>다크</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 pt-1">
                <div>
                  <p className="text-[13px] font-medium">하단 독 자동 숨김</p>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    평소에는 숨겨두고 마우스를 창 하단에 올릴 때만 표시합니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={dockAutoHide}
                  onChange={(e) => setDockAutoHide(e.target.checked)}
                  className="w-4 h-4 accent-[var(--text-primary)]"
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-[13px] font-medium">항상 위에 고정</p>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    다른 앱 창 위에 브라우저를 고정해 둡니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="w-4 h-4 accent-[var(--text-primary)]"
                />
              </div>
            </div>
          )}

          {section === 'ai' && (
            <div className="max-w-lg space-y-6">
              <h1 className="text-[16px] font-semibold tracking-[-0.02em]">AI 모델</h1>
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-medium">기본 프로바이더</p>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      플로팅 커맨드 바에서 사용할 기본 모델
                    </p>
                  </div>
                  <select
                    value={primaryProvider}
                    onChange={(e) => setPrimaryProvider(e.target.value)}
                    className="h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12.5px] ring-1 ring-inset ring-[var(--ring-subtle)] focus:outline-none"
                  >
                    {Array.from(
                      new Set([
                        primaryProvider,
                        ...syncedProviders.map((p) => p.model),
                        'K-EXAONE 2.5',
                        'Claude 3.7 Sonnet',
                        'Ollama (Local)',
                      ].filter(Boolean))
                    ).map((modelName) => (
                      <option key={modelName} value={modelName}>
                        {modelName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-medium">API 키 연결</p>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      비활성화하면 Ctrl+K AI 모드에서 API 키 미설정 안내를 테스트할 수 있습니다.
                    </p>
                  </div>
                  <button
                    onClick={() => setApiConfigured((v) => !v)}
                    className={`h-8 px-3 rounded-lg text-[12px] font-medium transition-colors ${
                      apiConfigured
                        ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                        : 'bg-[var(--status-danger)] text-white'
                    }`}
                  >
                    {apiConfigured ? '연결됨 (비우기)' : '미등록 (복구)'}
                  </button>
                  {onTestConnection && (
                    <button
                      onClick={() => onTestConnection()}
                      className="h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12px] font-medium hover:opacity-85"
                    >
                      연결 테스트
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-medium">화면 분석 모드 자동 전환</p>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      차트·이미지 질문이나 영역 캡처 시 시각 분석 모드로 자동 전환합니다.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={visionAutoSwitch}
                    onChange={(e) => setVisionAutoSwitch(e.target.checked)}
                    className="w-4 h-4 accent-[var(--text-primary)]"
                  />
                </div>
              </div>
            </div>
          )}

          {section === 'privacy' && (
            <div className="max-w-lg space-y-7">
              <h1 className="text-[16px] font-semibold tracking-[-0.02em]">프라이버시</h1>

              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-medium">방해 요소 숨기기</p>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      웹페이지의 배너, 팝업, 추적 스크립트를 백그라운드에서 조용히 숨깁니다.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={distractionFreeEnabled}
                    onChange={(e) => setDistractionFreeEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[var(--text-primary)]"
                  />
                </div>

                <div className="space-y-2">
                  <p className="text-[12px] font-medium text-[var(--text-muted)]">예외 도메인</p>
                  <div className="flex flex-wrap gap-1.5">
                    {distractionExceptions.map((d) => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[11.5px] font-mono"
                      >
                        {d}
                        <button
                          onClick={() =>
                            setDistractionExceptions((prev) => prev.filter((item) => item !== d))
                          }
                          className="text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                        >
                          <X className="w-3 h-3" strokeWidth={1.5} />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={exceptionInput}
                      onChange={(e) => setExceptionInput(e.target.value)}
                      placeholder="예외 도메인 입력 (예: news.site.com)"
                      className="flex-1 h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12px] focus:outline-none ring-1 ring-inset ring-[var(--ring-subtle)] select-text"
                    />
                    <button
                      onClick={() => {
                        if (!exceptionInput.trim()) return;
                        setDistractionExceptions((prev) => [...prev, exceptionInput.trim()]);
                        setExceptionInput('');
                      }}
                      className="h-8 px-3.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium"
                    >
                      추가
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--ring-subtle)] space-y-3">
                <p className="text-[13.5px] font-semibold">차단 도메인 (AI 수집·접근 거부)</p>
                <div className="flex flex-wrap gap-1.5">
                  {blockedDomains.map((bd) => (
                    <span
                      key={bd.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[11.5px] font-mono"
                    >
                      {bd.domainPattern}
                      <button
                        onClick={() => onDeleteBlockedDomain?.(bd.id)}
                        className="text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                      >
                        <X className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={blockedDomainInput}
                    onChange={(e) => setBlockedDomainInput(e.target.value)}
                    placeholder="차단 도메인 (예: bank.example.com)"
                    className="flex-1 h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12px] focus:outline-none ring-1 ring-inset ring-[var(--ring-subtle)] select-text"
                  />
                  <button
                    onClick={() => {
                      if (!blockedDomainInput.trim()) return;
                      onUpsertBlockedDomain?.(blockedDomainInput.trim(), true);
                      setBlockedDomainInput('');
                    }}
                    className="h-8 px-3.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium"
                  >
                    차단 추가
                  </button>
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--ring-subtle)] space-y-3">
                <p className="text-[13.5px] font-semibold">OS 장치 권한 예외</p>
                <div className="space-y-1.5">
                  {sitePermissions.map((sp) => (
                    <div
                      key={sp.id}
                      className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] text-[11.5px]"
                    >
                      <span className="font-mono">{sp.domain}</span>
                      <span className="text-[var(--text-muted)]">
                        {sp.permissionType} · {sp.decision === 'allow' ? '허용' : '거부'}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={permDomainInput}
                    onChange={(e) => setPermDomainInput(e.target.value)}
                    placeholder="도메인 (예: meet.example.com)"
                    className="flex-1 h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12px] focus:outline-none ring-1 ring-inset ring-[var(--ring-subtle)] select-text"
                  />
                  <select
                    value={permTypeInput}
                    onChange={(e) => setPermTypeInput(e.target.value)}
                    className="h-8 px-2 rounded-lg bg-[var(--bg-subtle)] text-[12px] ring-1 ring-inset ring-[var(--ring-subtle)]"
                  >
                    <option value="camera">카메라</option>
                    <option value="microphone">마이크</option>
                    <option value="geolocation">위치</option>
                    <option value="notifications">알림</option>
                  </select>
                  <select
                    value={permDecisionInput}
                    onChange={(e) => setPermDecisionInput(e.target.value)}
                    className="h-8 px-2 rounded-lg bg-[var(--bg-subtle)] text-[12px] ring-1 ring-inset ring-[var(--ring-subtle)]"
                  >
                    <option value="allow">허용</option>
                    <option value="deny">거부</option>
                  </select>
                  <button
                    onClick={() => {
                      if (!permDomainInput.trim()) return;
                      onUpsertSitePermission?.(
                        permDomainInput.trim(),
                        permTypeInput,
                        permDecisionInput
                      );
                      setPermDomainInput('');
                    }}
                    className="h-8 px-3 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium"
                  >
                    저장
                  </button>
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--ring-subtle)] space-y-4">
                <div>
                  <p className="text-[13.5px] font-semibold">브라우징 데이터 초기화</p>
                  <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                    선택한 로컬 데이터를 즉시 삭제합니다.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {[
                    ['cookies', '쿠키 및 사이트 로그인 세션 (clearCookies)'],
                    ['cache', '임시 캐시 이미지 및 파일 (clearCache)'],
                    ['history', '로컬 방문 기록 및 자동완성 이력 (clearHistory)'],
                  ].map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2.5 text-[12.5px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearOpts[key]}
                        onChange={(e) =>
                          setClearOpts((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="w-4 h-4 accent-[var(--text-primary)]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>

                <button
                  onClick={() => onClearBrowsingData(clearOpts)}
                  disabled={!clearOpts.cookies && !clearOpts.cache && !clearOpts.history}
                  className="h-8 px-4 rounded-lg bg-[var(--status-danger)] text-white text-[12px] font-medium disabled:opacity-35 active:scale-[0.98] transition-transform"
                >
                  선택 항목 초기화
                </button>
              </div>
            </div>
          )}

          {section === 'boosts' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-[16px] font-semibold tracking-[-0.02em]">Boosts</h1>
                  <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                    특정 도메인에 사용자 지정 CSS 및 JS를 주입합니다. (techblog.dev 토글 시 실시간 반영)
                  </p>
                </div>
                <button
                  onClick={handleAddBoost}
                  className="h-8 px-3 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>새 Boost</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-5 space-y-1.5">
                  {boosts.map((b) => (
                    <div
                      key={b.id}
                      onClick={() => setSelectedBoostId(b.id)}
                      className={`p-3 rounded-xl cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                        selectedBoost?.id === b.id
                          ? 'bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--text-primary)]/25'
                          : 'bg-[var(--bg-sidebar)]/60 hover:bg-[var(--bg-sidebar)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate">{b.name}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                          {b.domainPattern}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={b.isEnabled}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const nextEnabled = e.target.checked;
                          onUpsertBoost?.({
                            id: b.id,
                            domainPattern: b.domainPattern,
                            customCss: b.customCss,
                            customJs: b.customJs,
                            isEnabled: nextEnabled,
                          });
                          setBoosts((prev) =>
                            prev.map((item) =>
                              item.id === b.id ? { ...item, isEnabled: nextEnabled } : item
                            )
                          );
                          showToast(
                            `${b.domainPattern} Boost가 ${nextEnabled ? '활성화' : '비활성화'}되었습니다.`
                          );
                        }}
                        className="w-4 h-4 accent-[var(--text-primary)] shrink-0"
                      />
                    </div>
                  ))}
                </div>

                {selectedBoost && (
                  <div className="md:col-span-7 p-4 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={selectedBoost.domainPattern}
                        onChange={(e) => updateSelectedBoost({ domainPattern: e.target.value })}
                        placeholder="도메인 패턴 (예: techblog.dev)"
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] font-mono text-[12px] focus:outline-none select-text"
                      />
                      <button
                        onClick={() => {
                          onUpsertBoost?.(selectedBoost);
                          showToast(`${selectedBoost.domainPattern} Boost를 저장했습니다.`);
                        }}
                        className="h-8 px-3 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shrink-0"
                      >
                        저장
                      </button>
                      <button
                        onClick={() => {
                          onDeleteBoost?.(selectedBoost.id);
                          setBoosts((prev) => prev.filter((b) => b.id !== selectedBoost.id));
                          setSelectedBoostId(null);
                        }}
                        title="Boost 삭제"
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--bg-subtle)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      {['css', 'js'].map((tab) => (
                        <button
                          key={tab}
                          onClick={() => setBoostCodeTab(tab)}
                          className={`h-7 px-3 rounded-lg text-[11.5px] font-mono uppercase transition-colors ${
                            boostCodeTab === tab
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {tab}
                        </button>
                      ))}
                    </div>

                    <textarea
                      rows={7}
                      value={boostCodeTab === 'css' ? selectedBoost.customCss : selectedBoost.customJs}
                      onChange={(e) =>
                        updateSelectedBoost(
                          boostCodeTab === 'css'
                            ? { customCss: e.target.value }
                            : { customJs: e.target.value }
                        )
                      }
                      className="w-full p-3 rounded-lg bg-[var(--bg-subtle)] font-mono text-[11.5px] leading-relaxed text-[var(--text-primary)] focus:outline-none resize-none select-text"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'shortcuts' && (
            <div className="max-w-lg space-y-6">
              <h1 className="text-[16px] font-semibold tracking-[-0.02em]">단축키</h1>
              <div className="divide-y divide-[var(--ring-subtle)]">
                {[
                  ['플로팅 커맨드 바 & AI (Tab/? 전환)', 'Ctrl + K'],
                  ['AI 에디터 줄바꿈 / 멘션 호출', 'Ctrl + Enter / @'],
                  ['주소 입력 및 인라인 자동완성', 'Ctrl + L'],
                  ['비주얼 탭 스위처 (2축 스택 탐색)', 'Ctrl + Tab'],
                  ['새 탭 열기 / 현재 탭 닫기', 'Ctrl + T / Ctrl + W'],
                  ['닫은 탭 복구', 'Ctrl + Shift + T'],
                  ['미니 팝업 프리뷰로 열기', 'Shift + Click'],
                ].map(([label, keys]) => (
                  <div key={label} className="py-2.5 flex items-center justify-between text-[13px]">
                    <span>{label}</span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                      {keys}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 7. 내부 페이지: glance://downloads (취소 / 열기 / 폴더 열기)
// ============================================================================

const DownloadsInternalPage = ({
  downloads,
  onTriggerSampleDownload,
  onCancelDownload,
  onOpenDownload,
  onOpenFolder,
  onRemoveDownload,
  onClearAll,
  onClosePage,
}) => (
  <div className="relative h-full overflow-y-auto bg-[var(--bg-surface)] text-[var(--text-primary)] p-8 md:p-10 pb-24">
    <button
      onClick={onClosePage}
      title="닫기 (Esc)"
      className="absolute top-4 right-5 z-10 h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)]/80 hover:bg-[var(--bg-subtle)] text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors"
    >
      <span>닫기</span>
      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
    </button>

    <div className="max-w-2xl mx-auto space-y-6 pt-4">
      <div className="flex items-center justify-between">
        <h1 className="text-[16px] font-semibold tracking-[-0.02em]">다운로드</h1>
        <div className="flex items-center gap-2">
          {downloads.length > 0 && onClearAll && (
            <button
              onClick={onClearAll}
              className="h-8 px-3 rounded-lg bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12px] font-medium hover:opacity-80"
            >
              목록 비우기
            </button>
          )}
          <button
            onClick={onTriggerSampleDownload}
            className="h-8 px-3.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium active:scale-[0.98] transition-transform"
          >
            샘플 다운로드 시작
          </button>
        </div>
      </div>

      {downloads.length === 0 ? (
        <div className="py-16 text-center text-[13px] text-[var(--text-muted)]">
          다운로드 기록이 없습니다.
        </div>
      ) : (
        <div className="space-y-2.5">
          {downloads.map((dl) => (
            <div
              key={dl.id}
              className="p-4 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-2.5"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium truncate">{dl.filename}</p>
                  <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                    {dl.domain} · {dl.size} ·{' '}
                    {dl.status === 'downloading'
                      ? `${dl.progress}% 진행 중`
                      : dl.status === 'cancelled'
                      ? '취소됨'
                      : dl.time}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {dl.status === 'downloading' && (
                    <button
                      onClick={() => onCancelDownload(dl.id)}
                      className="h-7 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[11.5px] font-medium text-[var(--status-danger)] hover:bg-[var(--bg-subtle)]"
                    >
                      취소
                    </button>
                  )}
                  {dl.status === 'completed' && (
                    <>
                      <button
                        onClick={() => onOpenDownload(dl)}
                        className="h-7 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[11.5px] font-medium hover:bg-[var(--bg-subtle)]"
                      >
                        열기
                      </button>
                      <button
                        onClick={() => onOpenFolder(dl)}
                        className="h-7 px-2.5 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
                      >
                        <FolderOpen className="w-3 h-3" strokeWidth={1.5} />
                        <span>폴더 열기</span>
                      </button>
                    </>
                  )}
                  {dl.status === 'cancelled' && (
                    <button
                      onClick={() => onRemoveDownload(dl.id)}
                      className="h-7 px-2.5 rounded-lg text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      제거
                    </button>
                  )}
                </div>
              </div>

              {dl.status === 'downloading' && (
                <div className="h-1 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    style={{ width: `${dl.progress}%` }}
                    className="h-full bg-[var(--accent-signal)] transition-all duration-300"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  </div>
);

// ============================================================================
// 8. 메인 앱 컴포넌트 (Glance v8.5 — Inline-Chip Multiline AI + Plan + 2-Axis Stack)
// ============================================================================

export default function App({ bindings }: { bindings?: Unit6PublishingBindings } = {}) {
  // --- 전역 설정 ---
  const [darkMode, setDarkMode] = useState(false);
  const [isDefaultBrowser, setIsDefaultBrowser] = useState(false);
  const [dockAutoHide, setDockAutoHide] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [primaryProvider, setPrimaryProvider] = useState('K-EXAONE 2.5');
  const [apiConfigured, setApiConfigured] = useState(true);
  const [visionAutoSwitch, setVisionAutoSwitch] = useState(true);
  const [distractionFreeEnabled, setDistractionFreeEnabled] = useState(true);
  const [distractionExceptions, setDistractionExceptions] = useState(['dashboard.acme.io']);
  const [boosts, setBoosts] = useState(INITIAL_BOOSTS);

  // --- 멀티 탭, 그룹, 닫은 탭, 2분할 ---
  const [tabs, setTabs] = useState(INITIAL_TABS);
  const [groups, setGroups] = useState(INITIAL_GROUPS);
  const [closedTabs, setClosedTabs] = useState([]);
  const [leftTabId, setLeftTabId] = useState('tab-article');
  const [splitTabId, setSplitTabId] = useState(null);
  const [focusedPane, setFocusedPane] = useState('left');
  const [splitRatio, setSplitRatio] = useState(50);
  const [isSplitResizing, setIsSplitResizing] = useState(false);
  const [splitBubblePos, setSplitBubblePos] = useState({ left: null, right: null });
  const [draggingBubblePane, setDraggingBubblePane] = useState(null);
  const [isLoadingPage, setIsLoadingPage] = useState(false);

  // --- 오버레이 상태 ---
  const [tabSwitcherOpen, setTabSwitcherOpen] = useState(false);
  const [switcherViaCtrlTab, setSwitcherViaCtrlTab] = useState(false);
  const [readerTabId, setReaderTabId] = useState(null);
  const [miniPreview, setMiniPreview] = useState(null);

  // --- 하단 플로팅 독 & 인라인 자동완성 (1-A) ---
  const [dockExpanded, setDockExpanded] = useState(false);
  const [addressDraft, setAddressDraft] = useState(INITIAL_TABS[1].url);
  const [suggestionIdx, setSuggestionIdx] = useState(-1);
  const [dockMoreOpen, setDockMoreOpen] = useState(false);
  const [domainHovered, setDomainHovered] = useState(false);
  const [dockRevealed, setDockRevealed] = useState(true);
  const dockHideTimerRef = useRef(null);

  // --- 다운로드 & 찾기 & 자동완성 & 썸네일 ---
  const [downloads, setDownloads] = useState(INITIAL_DOWNLOADS);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [remoteAutocomplete, setRemoteAutocomplete] = useState(null);
  const [tabThumbnails, setTabThumbnails] = useState({});

  // --- 우클릭 메뉴, 영역 캡처, 텍스트 선택 ---
  const [contextMenu, setContextMenu] = useState(null);
  const [capturePane, setCapturePane] = useState(null);
  const [captureRect, setCaptureRect] = useState(null);
  const captureStartRef = useRef(null);
  const captureRectRef = useRef(null);
  const [selectionPopup, setSelectionPopup] = useState(null);
  const [capturedClip, setCapturedClip] = useState(null);

  // ============================================================================
  // v8.5 핵심: 단일 컨테이너 유체 모핑 투명 플로팅 AI 오버레이
  // stage: 'closed' | 'command' | 'plan' | 'interview' | 'status' | 'result'
  // ============================================================================
  const [aiStage, setAiStage] = useState('closed');
  const [aiPos, setAiPos] = useState(null);
  const [isDraggingAi, setIsDraggingAi] = useState(false);

  // 검색 모드 입력값 vs AI 모드 contentEditable 상태
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdAiMode, setCmdAiMode] = useState(false);
  const [aiSweepKey, setAiSweepKey] = useState(0);
  const [cmdSelectedIdx, setCmdSelectedIdx] = useState(0);
  const [editorHasContent, setEditorHasContent] = useState(false);

  // @ 멘션 드롭다운 상태
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false);
  const [mentionFilter, setMentionFilter] = useState('');
  const [mentionSelectedIdx, setMentionSelectedIdx] = useState(0);

  // 보안 보호 모드 (1회 허용)
  const [protectedOneTimeAllowed, setProtectedOneTimeAllowed] = useState(false);

  // 플랜 모드 상태 (프리뷰 카드 + 실행 중 상태바 드롭다운 체크리스트)
  const [planPrompt, setPlanPrompt] = useState('');
  const [planSteps, setPlanSteps] = useState(DEFAULT_PLAN_STEPS);
  const [isRunningPlan, setIsRunningPlan] = useState(false);
  const [statusChecklistOpen, setStatusChecklistOpen] = useState(false);

  // 선택적 인라인 인터뷰 (3-B: 모든 문항 선택 후 [실행] 활성화)
  const [interviewPrompt, setInterviewPrompt] = useState('');
  const [interviewAnswers, setInterviewAnswers] = useState({
    format: null,
    depth: null,
    tone: null,
  });

  // 축소형 상태 표시줄 (340ms 수직 롤링 티커, 최소 1.4s 체류)
  const [statusStep, setStatusStep] = useState({ key: 0, text: '화면 구조 확인 중...' });

  // 컴팩트 마크다운 결과 오버레이 (1-A: 포커스 88% vs 비포커스 10% + 본문 클릭 통과)
  const [resultFocused, setResultFocused] = useState(true);
  const [resultContent, setResultContent] = useState(null);

  // 웹뷰 내 AI 가짜 커서 & 커서 기반 인라인 승인 팝오버 (2-B: 밝은 L2 표면)
  const [aiCursor, setAiCursor] = useState(null);
  const [inlineApproval, setInlineApproval] = useState(null);

  // 오류 및 사용자 중단 복구 상태 (ErrorOrAborted: 부분 응답 + 플랜 상태 + stoppedStepId 유지)
  const [errorOrAborted, setErrorOrAborted] = useState(null);
  const lastRunRef = useRef(null);
  const activeStepRef = useRef({ id: null, label: null });
  const partialBlocksRef = useRef([]);

  // 모의 페이지 상태
  const [mockEmail, setMockEmail] = useState('');
  const [mockFrequency, setMockFrequency] = useState('주간 요약');
  const [toast, setToast] = useState(null);

  const mainStageRef = useRef(null);
  const leftPaneRef = useRef(null);
  const rightPaneRef = useRef(null);
  const addressInputRef = useRef(null);
  const cmdInputRef = useRef(null);
  const richEditorRef = useRef(null);
  const aiContainerRef = useRef(null);
  const targetEmailRef = useRef(null);
  const targetSelectRef = useRef(null);
  const timersRef = useRef([]);
  const rafRef = useRef(null);

  const leftTab = tabs.find((t) => t.id === leftTabId) || tabs[0];
  const rightTab = splitTabId ? tabs.find((t) => t.id === splitTabId) || null : null;
  const activeTab = focusedPane === 'right' && rightTab ? rightTab : leftTab;
  const activeTabId = activeTab.id;

  useEffect(() => {
    if (bindings?.viewportRef) {
      bindings.viewportRef.current = mainStageRef.current;
    }
    bindings?.onActiveUrlChange?.(activeTab?.url);
  }, [bindings, activeTab?.url]);

  useEffect(() => {
    if (bindings?.resolvedTheme) {
      setDarkMode(bindings.resolvedTheme === 'dark');
    }
  }, [bindings?.resolvedTheme]);

  useEffect(() => {
    if (!bindings?.syncedSettings) return;
    setDockAutoHide(bindings.syncedSettings.dockAutoHide);
    setPinned(bindings.syncedSettings.alwaysOnTop);
    setDistractionFreeEnabled(bindings.syncedSettings.adblockEnabled);
  }, [bindings?.syncedSettings]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedDownloads) return;
    setDownloads(
      bindings.syncedDownloads.map((d) => ({
        id: d.id,
        filename: d.fileName,
        domain: (() => {
          try {
            return new URL(d.url).hostname.replace(/^www\./, '');
          } catch {
            return 'download';
          }
        })(),
        size: d.totalBytes ? `${(d.totalBytes / (1024 * 1024)).toFixed(1)} MB` : '진행 중',
        time: d.status === 'in_progress' ? '진행 중' : '완료',
        status: d.status === 'in_progress' ? 'downloading' : d.status,
        progress:
          d.totalBytes && d.totalBytes > 0
            ? Math.round((d.receivedBytes / d.totalBytes) * 100)
            : d.status === 'completed'
              ? 100
              : 0,
      }))
    );
  }, [bindings?.isTauri, bindings?.syncedDownloads]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedGroups) return;
    setGroups(
      bindings.syncedGroups.map((g) => ({
        id: g.id,
        name: g.name,
        color: g.color,
        isCollapsed: g.isCollapsed,
        lastActiveTabId: null,
      }))
    );
  }, [bindings?.isTauri, bindings?.syncedGroups]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedSplitState) return;
    const s = bindings.syncedSplitState;
    if (s.enabled && s.splitTabId) {
      setSplitTabId(s.splitTabId);
      setFocusedPane(s.focusedPane);
      setSplitRatio(Math.round((s.splitRatio || 0.5) * 100));
    } else if (!s.enabled) {
      setSplitTabId(null);
      setFocusedPane('left');
    }
  }, [bindings?.isTauri, bindings?.syncedSplitState]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedBoosts) return;
    setBoosts(
      bindings.syncedBoosts.map((b) => ({
        id: b.id,
        name: b.domainPattern,
        domainPattern: b.domainPattern,
        customCss: b.customCss,
        customJs: b.customJs,
        isEnabled: b.isEnabled,
      }))
    );
  }, [bindings?.isTauri, bindings?.syncedBoosts]);

  useEffect(() => {
    if (!bindings?.isTauri) return;
    if (bindings.miniPreview) {
      setMiniPreview({
        title: bindings.miniPreview.url,
        domain: bindings.miniPreview.url,
        url: bindings.miniPreview.url,
      });
    } else {
      setMiniPreview(null);
    }
  }, [bindings?.isTauri, bindings?.miniPreview]);

  useEffect(() => {
    if (!bindings?.isTauri) return;
    if (!bindings.readerContent) {
      setReaderTabId(null);
    } else if (!readerTabId) {
      setReaderTabId(activeTabId);
    }
  }, [bindings?.isTauri, bindings?.readerContent, activeTabId, readerTabId]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedProviders) return;
    const activeProv = bindings.syncedProviders.find((p) => p.isActive) ?? bindings.syncedProviders[0];
    if (activeProv) {
      setPrimaryProvider(activeProv.model);
      setApiConfigured(activeProv.hasApiKey);
    }
  }, [bindings?.isTauri, bindings?.syncedProviders]);

  const isTauriMode = Boolean(bindings?.isTauri);
  const getTabThumbnails = bindings?.onGetTabThumbnails;
  useEffect(() => {
    if (!isTauriMode || !tabSwitcherOpen || !getTabThumbnails) return;
    let cancelled = false;
    void Promise.resolve(getTabThumbnails()).then((thumbs) => {
      if (!cancelled && thumbs) setTabThumbnails(thumbs);
    });
    return () => {
      cancelled = true;
    };
  }, [isTauriMode, tabSwitcherOpen, getTabThumbnails]);

  useEffect(() => {
    if (!bindings?.isTauri || !bindings?.syncedTabs || bindings.syncedTabs.length === 0) return;
    setTabs(
      bindings.syncedTabs.map((t) => ({
        id: t.id,
        title: t.title || '새 탭',
        domain: (() => {
          if (!t.url) return 'newtab';
          if (t.url.startsWith('glance://')) return t.url;
          try {
            return new URL(t.url).hostname.replace(/^www\./, '');
          } catch {
            return t.url;
          }
        })(),
        url: t.url,
        originalUrl: t.url,
        translated: Boolean(bindings.translatedByTab?.[t.id]),
        pinned: t.isPinned,
        audioPlaying: Boolean(bindings.audibleByTab?.[t.id]),
        muted: t.isMuted,
        groupId: t.groupId ?? null,
        isProtected: false,
        type: t.url.startsWith('glance://settings')
          ? 'settings'
          : t.url.startsWith('glance://downloads')
            ? 'downloads'
            : t.url
              ? 'article'
              : 'newtab',
        previewAccent: '#141413',
      }))
    );
    const active = bindings.syncedTabs.find((t) => t.isActive) ?? bindings.syncedTabs[0];
    if (active) setLeftTabId(active.id);
  }, [bindings?.isTauri, bindings?.syncedTabs, bindings?.translatedByTab, bindings?.audibleByTab]);
  const isProtectedActive = Boolean(activeTab?.isProtected) && !protectedOneTimeAllowed;
  const activeDownload = downloads.find((d) => d.status === 'downloading');

  const showToast = useCallback((message, actionLabel = null, onAction = null) => {
    setToast({ id: Date.now(), message, actionLabel, onAction });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  useEffect(() => {
    if (!activeTab) return;
    setAddressDraft(activeTab.url);
    setSelectionPopup(null);
    setContextMenu(null);
    setProtectedOneTimeAllowed(false);
    // 그룹의 마지막 활성(대표) 탭 기록 갱신
    if (activeTab.groupId) {
      setGroups((prev) =>
        prev.map((g) => (g.id === activeTab.groupId ? { ...g, lastActiveTabId: activeTab.id } : g))
      );
    }
  }, [activeTabId]);

  useEffect(() => {
    if (!dockAutoHide) {
      clearTimeout(dockHideTimerRef.current);
      setDockRevealed(true);
    } else {
      setDockRevealed(false);
    }
  }, [dockAutoHide]);

  const revealDockNow = useCallback(() => {
    clearTimeout(dockHideTimerRef.current);
    setDockRevealed(true);
  }, []);

  const scheduleDockHide = useCallback(() => {
    if (!dockAutoHide || dockExpanded || dockMoreOpen) return;
    clearTimeout(dockHideTimerRef.current);
    dockHideTimerRef.current = setTimeout(() => setDockRevealed(false), 400);
  }, [dockAutoHide, dockExpanded, dockMoreOpen]);

  // 2분할 경계선 리사이즈 (320px 최소 폭 가드 + mouseup 시 백엔드 동기화, splitRatio ref 사용)
  const splitRatioRef = useRef(splitRatio);
  useEffect(() => {
    splitRatioRef.current = splitRatio;
  }, [splitRatio]);

  useEffect(() => {
    if (!isSplitResizing) return;
    let latestRatio = splitRatioRef.current;
    const onMove = (e) => {
      if (!mainStageRef.current) return;
      const rect = mainStageRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const minPct = rect.width >= 640 ? (320 / rect.width) * 100 : 25;
      const maxPct = 100 - minPct;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      latestRatio = Math.min(maxPct, Math.max(minPct, pct));
      setSplitRatio(latestRatio);
    };
    const onUp = () => {
      setIsSplitResizing(false);
      if (splitTabId) {
        void bindings?.onToggleSplitView?.(true, splitTabId, latestRatio / 100);
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isSplitResizing, splitTabId, bindings]);

  // ============================================================================
  // 9. 인라인 칩 리치 에디터(contentEditable) 유틸리티
  // ============================================================================

  // 에디터 입력 유무 및 캡처 칩 삭제 여부(웹뷰 하이라이트 연동) 동기화
  const syncEditorState = useCallback(() => {
    const el = richEditorRef.current;
    if (!el) return;
    const hasChips = el.querySelectorAll('[data-inline-chip]').length > 0;
    const hasText = (el.innerText || '').replace(/\u00A0/g, ' ').trim().length > 0;
    setEditorHasContent(hasChips || hasText);

    // Backspace 등으로 캡처 칩이 지워졌을 때도 화면 하이라이트를 함께 제거
    const hasCaptureChip = Boolean(el.querySelector('[data-inline-chip="capture"]'));
    if (!hasCaptureChip) {
      setCapturedClip((prev) => (prev ? null : prev));
    }
  }, []);

  // contentEditable 내부 현재 커서 위치(또는 끝)에 인라인 칩 DOM 삽입 (앞의 '@' 제거 + 1.5px SVG 아이콘)
  const insertInlineChip = useCallback(
    (kind, rawLabel, meta = '') => {
      const el = richEditorRef.current;
      if (!el) return;
      el.focus();

      const cleanLabel = rawLabel.replace(/^@/, '');

      const chip = document.createElement('span');
      chip.setAttribute('contenteditable', 'false');
      chip.setAttribute('data-inline-chip', kind);
      chip.setAttribute('data-chip-label', cleanLabel);
      chip.className = `glance-inline-chip glance-chip-${kind}`;

      const iconSvgMap = {
        plan: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/></svg>',
        tab: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
        capture: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>',
        quote: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
      };
      if (iconSvgMap[kind]) {
        const iconWrap = document.createElement('span');
        iconWrap.className = 'inline-flex items-center shrink-0 opacity-85';
        iconWrap.innerHTML = iconSvgMap[kind];
        chip.appendChild(iconWrap);
      }

      const textSpan = document.createElement('span');
      textSpan.textContent = cleanLabel;
      chip.appendChild(textSpan);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'glance-chip-remove';
      removeBtn.setAttribute('aria-label', '칩 삭제');
      removeBtn.textContent = '×';
      removeBtn.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
      });
      removeBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        chip.remove();
        if (kind === 'capture') setCapturedClip(null);
        syncEditorState();
        el.focus();
      });
      chip.appendChild(removeBtn);

      const space = document.createTextNode('\u00A0');
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        // 직전에 입력한 '@...' 트리거 텍스트가 있으면 제거
        if (range.startContainer.nodeType === Node.TEXT_NODE) {
          const txt = range.startContainer.textContent || '';
          const beforeCaret = txt.slice(0, range.startOffset);
          const atIdx = beforeCaret.lastIndexOf('@');
          if (atIdx !== -1 && !beforeCaret.slice(atIdx).includes(' ')) {
            range.setStart(range.startContainer, atIdx);
            range.deleteContents();
          }
        }
        range.insertNode(space);
        range.insertNode(chip);
        range.setStartAfter(space);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } else {
        el.appendChild(chip);
        el.appendChild(space);
        const range = document.createRange();
        range.setStartAfter(space);
        range.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(range);
      }

      setMentionMenuOpen(false);
      setMentionFilter('');
      syncEditorState();
    },
    [syncEditorState]
  );

  // 에디터 전체 내용(텍스트 + 칩 정보) 파싱
  const parseRichEditor = useCallback(() => {
    const el = richEditorRef.current;
    if (!el) return { text: '', hasPlan: false, hasCapture: false, tabs: [] };
    const chips = Array.from(el.querySelectorAll('[data-inline-chip]'));
    const hasPlan = chips.some((c) => c.getAttribute('data-inline-chip') === 'plan');
    const hasCapture = chips.some((c) => c.getAttribute('data-inline-chip') === 'capture');
    const tabLabels = chips
      .filter((c) => c.getAttribute('data-inline-chip') === 'tab')
      .map((c) => c.getAttribute('data-chip-label'));

    // 칩의 '×' 문자 및 plan 모드 칩을 제외한 순수 프롬프트 조합
    const clone = el.cloneNode(true);
    clone.querySelectorAll('.glance-chip-remove').forEach((b) => b.remove());
    clone.querySelectorAll('[data-inline-chip="plan"]').forEach((c) => c.remove());
    const text = (clone.innerText || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

    return {
      text: text || (hasPlan ? '페이지 분석 및 이메일 입력' : ''),
      hasPlan: hasPlan || text.includes('@plan'),
      hasCapture,
      tabs: tabLabels,
    };
  }, []);

  const clearRichEditor = useCallback(() => {
    if (richEditorRef.current) {
      richEditorRef.current.innerHTML = '';
    }
    setEditorHasContent(false);
    setMentionMenuOpen(false);
    setMentionFilter('');
  }, []);

  // AI 모드 활성화 + 800ms 광학 엣지 스윕 트리거
  const activateAiMode = useCallback((initialText = '') => {
    setCmdAiMode(true);
    setAiSweepKey((k) => k + 1);
    setTimeout(() => {
      const el = richEditorRef.current;
      if (el) {
        if (initialText) {
          el.textContent = initialText;
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
          setEditorHasContent(true);
        }
        el.focus();
      }
    }, 30);
  }, []);

  useEffect(() => {
    if (aiStage === 'command') {
      setTimeout(() => {
        if (cmdAiMode) richEditorRef.current?.focus();
        else cmdInputRef.current?.focus();
      }, 30);
    }
  }, [aiStage, cmdAiMode]);

  // @ 멘션 드롭다운 항목 (최상단 plan 고정 + 열린 탭 실시간 필터링, 칩 변환 시 '@' 미표시)
  const mentionItems = useMemo(() => {
    const q = mentionFilter.trim().toLowerCase();
    const list = [];
    if (!q || 'plan'.includes(q) || '플랜'.includes(q)) {
      list.push({
        id: 'mention-plan',
        kind: 'plan',
        label: 'plan',
        sub: '실행 전 단계별 계획 검토',
      });
    }
    tabs
      .filter((t) => t.type !== 'settings' && t.type !== 'downloads')
      .filter(
        (t) =>
          !q ||
          (t.domain || '').toLowerCase().includes(q) ||
          t.title.toLowerCase().includes(q)
      )
      .forEach((t) => {
        list.push({
          id: `mention-${t.id}`,
          kind: 'tab',
          label: t.domain,
          sub: t.title,
        });
      });
    return list;
  }, [mentionFilter, tabs]);

  useEffect(() => {
    setMentionSelectedIdx(0);
  }, [mentionFilter, mentionMenuOpen]);

  // 에디터 입력 핸들러 (@ 멘션 감지 + @plan 스페이스 자동 칩 변환)
  const handleRichEditorInput = () => {
    syncEditorState();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const node = sel.anchorNode;
    if (!node || node.nodeType !== Node.TEXT_NODE) {
      setMentionMenuOpen(false);
      return;
    }
    const textBefore = (node.textContent || '').slice(0, sel.anchorOffset);

    // '@plan ' 직접 입력 시 '@' 제거 후 인라인 칩 변환
    if (/(^|\s)@plan\s$/.test(textBefore)) {
      const range = sel.getRangeAt(0);
      const start = textBefore.lastIndexOf('@plan');
      range.setStart(node, start);
      range.deleteContents();
      insertInlineChip('plan', 'plan');
      return;
    }

    const match = textBefore.match(/(?:^|\s)@([^\s]*)$/);
    if (match) {
      setMentionMenuOpen(true);
      setMentionFilter(match[1]);
    } else {
      setMentionMenuOpen(false);
      setMentionFilter('');
    }
  };

  // ============================================================================
  // 10. 자동완성 & 커맨드 바 검색 결과
  // ============================================================================

  const autocompleteData = useMemo(() => {
    const raw = addressDraft.trim().toLowerCase();
    if (bindings?.isTauri && raw && remoteAutocomplete) {
      const mapped = (remoteAutocomplete.items || []).map((item, idx) => ({
        id: `remote-ac-${idx}`,
        title: item.title || item.url,
        url: item.url,
        domain: (() => {
          try {
            return new URL(item.url).hostname.replace(/^www\./, '');
          } catch {
            return item.url;
          }
        })(),
        kind:
          item.kind === 'tab'
            ? '열린 탭'
            : item.kind === 'bookmark'
              ? '북마크'
              : item.kind === 'history'
                ? '방문 기록'
                : '검색',
      }));
      const inline = remoteAutocomplete.inlineSuggestion || '';
      const ghostSuffix = inline.toLowerCase().startsWith(raw) ? inline.slice(raw.length) : '';
      return { list: mapped.slice(0, 5), ghostSuffix };
    }
    const candidates = [
      ...tabs
        .filter((t) => t.url.startsWith('http'))
        .map((t) => ({
          id: `at-${t.id}`,
          title: t.title,
          url: t.url,
          domain: t.domain,
          kind: '열린 탭',
          tabId: t.id,
        })),
      ...LOCAL_BOOKMARKS,
      ...LOCAL_HISTORY,
    ];

    const unique = [];
    const seen = new Set();
    candidates.forEach((c) => {
      if (!seen.has(c.url)) {
        seen.add(c.url);
        unique.push(c);
      }
    });

    const filtered = raw
      ? unique.filter(
          (c) =>
            c.domain.toLowerCase().includes(raw) ||
            c.url.toLowerCase().includes(raw) ||
            c.title.toLowerCase().includes(raw)
        )
      : unique;

    const list = filtered.slice(0, 4);
    if (raw) {
      list.push({
        id: 'search-fallback',
        title: `"${addressDraft.trim()}" 검색`,
        url: `https://www.google.com/search?q=${encodeURIComponent(addressDraft.trim())}`,
        domain: '웹 검색',
        kind: '검색',
      });
    }

    let ghostSuffix = '';
    if (raw && !raw.includes(' ')) {
      const match = unique.find(
        (c) =>
          c.domain.toLowerCase().startsWith(raw) ||
          c.url.replace(/^https?:\/\//, '').toLowerCase().startsWith(raw)
      );
      if (match) {
        const cleanTarget = match.url.replace(/^https?:\/\//, '');
        if (cleanTarget.toLowerCase().startsWith(raw)) {
          ghostSuffix = cleanTarget.slice(raw.length);
        }
      }
    }

    return { list: list.slice(0, 5), ghostSuffix };
  }, [addressDraft, tabs, bindings?.isTauri, remoteAutocomplete]);

  useEffect(() => {
    if (!bindings?.isTauri || !dockExpanded || !addressDraft.trim()) {
      setRemoteAutocomplete(null);
      return;
    }
    let cancelled = false;
    void Promise.resolve(bindings?.onGetAutocomplete?.(addressDraft.trim())).then((res) => {
      if (!cancelled && res) {
        setRemoteAutocomplete(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [bindings, dockExpanded, addressDraft]);

  useEffect(() => {
    bindings?.onOverlayOpenChange?.(
      tabSwitcherOpen ||
        Boolean(miniPreview) ||
        Boolean(readerTabId) ||
        (dockExpanded && autocompleteData.list.length > 0) ||
        Boolean(dockMoreOpen) ||
        Boolean(contextMenu)
    );
  }, [
    bindings,
    tabSwitcherOpen,
    miniPreview,
    readerTabId,
    dockExpanded,
    autocompleteData.list.length,
    dockMoreOpen,
    contextMenu,
  ]);

  const commandSearchItems = useMemo(() => {
    if (cmdAiMode) return [];
    const q = cmdQuery.trim().toLowerCase();

    const browserActions = [
      { id: 'translate', label: activeTab?.translated ? '원문 보기' : '페이지 번역', sub: '브라우저 액션', badge: '실행' },
      { id: 'reader', label: '리더 모드 전환', sub: '브라우저 액션', badge: '실행' },
      { id: 'split', label: '2분할 화면 전환', sub: '브라우저 액션', badge: '실행' },
      { id: 'distraction-exception', label: '방해 요소 숨기기 예외 추가', sub: '브라우저 액션', badge: '실행' },
      { id: 'boosts', label: 'Boosts 실행 및 관리', sub: '브라우저 액션', badge: '실행' },
      { id: 'external', label: '외부 기본 브라우저로 열기', sub: '브라우저 액션', badge: '실행' },
      { id: 'settings', label: '설정 열기', sub: '브라우저 액션', badge: '실행' },
    ];

    const openTabItems = tabs
      .filter((t) => !q || t.title.toLowerCase().includes(q) || (t.domain || '').toLowerCase().includes(q))
      .map((t) => ({
        id: `tab-${t.id}`,
        kind: 'tab',
        tabId: t.id,
        label: t.title,
        sub: t.domain || t.url,
        badge: '열린 탭',
      }));

    const actionItems = browserActions
      .filter((a) => !q || a.label.toLowerCase().includes(q) || a.sub.toLowerCase().includes(q))
      .map((a) => ({
        id: `act-${a.id}`,
        kind: 'action',
        actionId: a.id,
        label: a.label,
        sub: a.sub,
        badge: a.badge,
      }));

    const localItems = [...LOCAL_BOOKMARKS, ...LOCAL_HISTORY]
      .filter((b) => q && (b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)))
      .slice(0, 3)
      .map((b) => ({
        id: `loc-${b.id}`,
        kind: 'url',
        url: b.url,
        label: b.title,
        sub: b.domain,
        badge: b.kind,
      }));

    return [...actionItems.slice(0, 5), ...openTabItems.slice(0, 3), ...localItems];
  }, [cmdQuery, cmdAiMode, tabs, activeTab]);

  useEffect(() => {
    setCmdSelectedIdx(0);
  }, [cmdQuery, cmdAiMode]);

  // 전역 단축키
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (miniPreview) {
          void bindings?.onClosePreview?.();
          setMiniPreview(null);
        } else if (findBarOpen) {
          setFindBarOpen(false);
        } else if (inlineApproval) handleAbortAi('AI 작업을 중단했습니다.');
        else if (mentionMenuOpen) setMentionMenuOpen(false);
        else if (aiStage === 'command' || aiStage === 'interview' || aiStage === 'plan') {
          setAiStage('closed');
        } else if (readerTabId) {
          void bindings?.onCloseReader?.();
          setReaderTabId(null);
        } else if (capturePane) {
          setCapturePane(null);
          setCaptureRect(null);
        } else if (contextMenu) setContextMenu(null);
        else if (dockExpanded) setDockExpanded(false);
        else if (dockMoreOpen) setDockMoreOpen(false);
        else if (activeTab.type === 'settings' || activeTab.type === 'downloads') {
          handleCloseTab(activeTabId);
        } else if (aiStage === 'status') {
          handleAbortAi('AI 작업을 중단했습니다.');
        }
        return;
      }

      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'k') {
          e.preventDefault();
          if (aiStage === 'command') {
            setAiStage('closed');
          } else {
            setAiStage('command');
            setCmdAiMode(false);
            setCmdQuery('');
          }
        } else if (key === 'l') {
          e.preventDefault();
          revealDockNow();
          setDockExpanded(true);
          setTimeout(() => {
            addressInputRef.current?.focus();
            addressInputRef.current?.select();
          }, 25);
        } else if (key === 't' && e.shiftKey) {
          e.preventDefault();
          handleReopenClosedTab();
        } else if (key === 't') {
          e.preventDefault();
          handleNewTab();
        } else if (key === 'w') {
          e.preventDefault();
          if (!activeTab.pinned) handleCloseTab(activeTabId);
        } else if (key === 'j') {
          e.preventDefault();
          openInternalTab('downloads');
        } else if (key === 'f') {
          e.preventDefault();
          setFindBarOpen((prev) => !prev);
        } else if (key === 'r') {
          e.preventDefault();
          handleRefresh();
        } else if (key === 'p') {
          e.preventDefault();
          void bindings?.onPrintPage?.(activeTabId);
        } else if (key === 's') {
          e.preventDefault();
          void bindings?.onSavePage?.(activeTabId);
        } else if (e.key === '\\') {
          e.preventDefault();
          handleToggleSplitMode();
        } else if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          const currentZoom = bindings?.zoomByTab?.[activeTabId] ?? 1.0;
          void bindings?.onSetZoom?.(activeTabId, Math.min(3, currentZoom + 0.1));
        } else if (e.key === '-') {
          e.preventDefault();
          const currentZoom = bindings?.zoomByTab?.[activeTabId] ?? 1.0;
          void bindings?.onSetZoom?.(activeTabId, Math.max(0.25, currentZoom - 0.1));
        } else if (key === '0') {
          e.preventDefault();
          void bindings?.onSetZoom?.(activeTabId, 1.0);
        } else if (key === 'tab' && !tabSwitcherOpen) {
          e.preventDefault();
          revealDockNow();
          setSwitcherViaCtrlTab(true);
          setTabSwitcherOpen(true);
        }
      } else if (e.key === 'F5') {
        e.preventDefault();
        handleRefresh();
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        void bindings?.onHistoryAction?.(activeTabId, 'back');
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        void bindings?.onHistoryAction?.(activeTabId, 'forward');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // ============================================================================
  // 11. 브라우저 · 탭 · 분할 · 다운로드 핸들러
  // ============================================================================

  const triggerLocalLoadingPulse = () => {
    setIsLoadingPage(true);
    const tid = setTimeout(() => setIsLoadingPage(false), 550);
    timersRef.current.push(tid);
  };

  const handleRefresh = () => {
    void bindings?.onHistoryAction?.(activeTabId, 'reload');
    triggerLocalLoadingPulse();
  };

  const assignActivePaneTab = (tabId, skipIpc = false) => {
    if (!skipIpc) {
      void bindings?.onActivateTab?.(tabId);
    }
    setReaderTabId(null);
    if (splitTabId && focusedPane === 'right') {
      if (tabId === leftTabId) setFocusedPane('left');
      else setSplitTabId(tabId);
    } else {
      if (tabId === splitTabId) setFocusedPane('right');
      else setLeftTabId(tabId);
    }
  };

  const handleToggleSplitMode = (targetTabId = null) => {
    setDockMoreOpen(false);
    setContextMenu(null);
    if (targetTabId) {
      if (targetTabId === leftTabId) return;
      void bindings?.onToggleSplitView?.(true, targetTabId, splitRatio / 100);
      setSplitTabId(targetTabId);
      setFocusedPane('right');
      setTabSwitcherOpen(false);
      return;
    }
    if (splitTabId) {
      void bindings?.onToggleSplitView?.(false);
      setSplitTabId(null);
      setFocusedPane('left');
      return;
    }
    const candidate = tabs.find((t) => t.id !== leftTabId);
    if (candidate) {
      void bindings?.onToggleSplitView?.(true, candidate.id, splitRatio / 100);
      setSplitTabId(candidate.id);
      setFocusedPane('right');
    }
  };

  const handleSwapSplitPanes = () => {
    if (!splitTabId) return;
    const prevLeft = leftTabId;
    setLeftTabId(splitTabId);
    setSplitTabId(prevLeft);
    setFocusedPane((p) => (p === 'left' ? 'right' : 'left'));
  };

  const handleCloseSplitPane = (pane) => {
    if (!splitTabId) return;
    void bindings?.onToggleSplitView?.(false);
    if (pane === 'left') setLeftTabId(splitTabId);
    setSplitTabId(null);
    setFocusedPane('left');
  };

  const handleNewTab = (preset = null) => {
    void bindings?.onCreateTab?.(preset?.url);
    const id = `tab-${Date.now()}`;
    const nextTab = preset
      ? {
          id,
          title: preset.title,
          domain: preset.domain,
          url: preset.url,
          originalUrl: preset.url,
          translated: false,
          pinned: false,
          audioPlaying: false,
          muted: false,
          groupId: null,
          isProtected: false,
          type: 'article',
          previewAccent: '#141413',
        }
      : {
          id,
          title: '새 탭',
          domain: 'newtab',
          url: '',
          originalUrl: '',
          translated: false,
          pinned: false,
          audioPlaying: false,
          muted: false,
          groupId: null,
          isProtected: false,
          type: 'newtab',
          previewAccent: '#71716E',
        };
    setTabs((prev) => [...prev, nextTab]);
    assignActivePaneTab(id, Boolean(bindings?.isTauri));
    setTabSwitcherOpen(false);
    if (!preset) {
      revealDockNow();
      setDockExpanded(true);
      setAddressDraft('');
      setTimeout(() => addressInputRef.current?.focus(), 30);
    }
  };

  const handleCloseTab = (tabId) => {
    const target = tabs.find((t) => t.id === tabId);
    if (!target || target.pinned) return;
    void bindings?.onCloseTab?.(tabId);

    const remaining = tabs.filter((t) => t.id !== tabId);
    setClosedTabs((prev) => [target, ...prev].slice(0, 10));

    if (remaining.length === 0) {
      const fallbackId = `tab-${Date.now()}`;
      setTabs([
        {
          id: fallbackId,
          title: '새 탭',
          domain: 'newtab',
          url: '',
          originalUrl: '',
          translated: false,
          pinned: false,
          audioPlaying: false,
          muted: false,
          groupId: null,
          isProtected: false,
          type: 'newtab',
          previewAccent: '#71716E',
        },
      ]);
      setLeftTabId(fallbackId);
      setSplitTabId(null);
      setFocusedPane('left');
      return;
    }

    setTabs(remaining);
    if (readerTabId === tabId) setReaderTabId(null);
    if (splitTabId === tabId) {
      setSplitTabId(null);
      setFocusedPane('left');
    } else if (leftTabId === tabId) {
      if (splitTabId) {
        setLeftTabId(splitTabId);
        setSplitTabId(null);
        setFocusedPane('left');
      } else {
        setLeftTabId(remaining[remaining.length - 1].id);
      }
    }
  };

  const handleReopenClosedTab = () => {
    void bindings?.onReopenClosedTab?.();
    if (closedTabs.length === 0) {
      showToast('복구할 닫은 탭이 없습니다.');
      return;
    }
    const [restored, ...rest] = closedTabs;
    setClosedTabs(rest);
    setTabs((prev) => [...prev, restored]);
    assignActivePaneTab(restored.id);
    setTabSwitcherOpen(false);
    showToast(`"${restored.title}" 탭을 복구했습니다.`);
  };

  const openInternalTab = (kind) => {
    setDockMoreOpen(false);
    setContextMenu(null);
    const existing = tabs.find((t) => t.type === kind);
    if (existing) {
      assignActivePaneTab(existing.id);
      return;
    }
    const id = `tab-${kind}-${Date.now()}`;
    const meta =
      kind === 'settings'
        ? { title: '설정', domain: 'glance://settings', url: 'glance://settings' }
        : { title: '다운로드', domain: 'glance://downloads', url: 'glance://downloads' };
    setTabs((prev) => [
      ...prev,
      {
        id,
        ...meta,
        originalUrl: meta.url,
        translated: false,
        pinned: false,
        audioPlaying: false,
        muted: false,
        groupId: null,
        isProtected: false,
        type: kind,
        previewAccent: '#141413',
      },
    ]);
    void bindings?.onCreateTab?.(meta.url);
    assignActivePaneTab(id, Boolean(bindings?.isTauri));
  };

  const navigateToUrl = (rawUrl) => {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) {
      setDockExpanded(false);
      return;
    }
    void bindings?.onNavigate?.(activeTabId, trimmed);
    if (trimmed === 'glance://settings') {
      openInternalTab('settings');
      setDockExpanded(false);
      return;
    }
    if (trimmed === 'glance://downloads') {
      openInternalTab('downloads');
      setDockExpanded(false);
      return;
    }

    const isUrl = /^https?:\/\//i.test(trimmed) || (trimmed.includes('.') && !trimmed.includes(' '));
    const finalUrl = isUrl
      ? /^https?:\/\//i.test(trimmed)
        ? trimmed
        : `https://${trimmed}`
      : `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;

    let domain = 'google.com';
    try {
      domain = new URL(finalUrl).hostname.replace(/^www\./, '');
    } catch {
      domain = trimmed;
    }

    const isProtected =
      domain.includes('checkout') || domain.includes('stripe') || finalUrl.includes('/pay');

    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTabId
          ? {
              ...t,
              url: finalUrl,
              originalUrl: finalUrl,
              domain,
              title: isUrl ? `${domain} — 페이지` : `${trimmed} - 검색`,
              type: isProtected ? 'checkout' : 'article',
              isProtected,
              translated: false,
            }
          : t
      )
    );
    setDockExpanded(false);
    triggerLocalLoadingPulse();
  };

  const handleToggleTranslate = (tabId) => {
    void bindings?.onToggleTranslate?.(tabId);
    setContextMenu(null);
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, translated: !t.translated } : t))
    );
  };

  const triggerSampleDownload = () => {
    const id = `dl-${Date.now()}`;
    const filename = `glance_report_${Math.floor(Math.random() * 90 + 10)}.pdf`;
    setDownloads((prev) => [
      {
        id,
        filename,
        domain: activeTab.domain || 'glance.dev',
        size: '3.8 MB',
        time: '진행 중',
        status: 'downloading',
        progress: 12,
      },
      ...prev,
    ]);

    let p = 12;
    const step = () => {
      p = Math.min(100, p + 22);
      setDownloads((prev) =>
        prev.map((d) => {
          if (d.id !== id || d.status !== 'downloading') return d;
          return p >= 100
            ? { ...d, progress: 100, status: 'completed', time: '방금 전' }
            : { ...d, progress: p };
        })
      );
      if (p < 100) {
        const tid = setTimeout(step, 500);
        timersRef.current.push(tid);
      } else {
        showToast(`${filename} 다운로드 완료`, '열기', () => openInternalTab('downloads'));
      }
    };
    const tid = setTimeout(step, 500);
    timersRef.current.push(tid);
  };

  const handleDragAiStart = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = aiContainerRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const offsetX = e.clientX - box.left;
    const offsetY = e.clientY - box.top;
    setIsDraggingAi(true);

    const onMove = (mv) => {
      const nextX = Math.min(
        Math.max(12, mv.clientX - offsetX),
        Math.max(12, window.innerWidth - box.width - 12)
      );
      const nextY = Math.min(
        Math.max(12, mv.clientY - offsetY),
        Math.max(12, window.innerHeight - 72)
      );
      setAiPos({ x: nextX, y: nextY });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setIsDraggingAi(false);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleAbortAi = (reason = '사용자 요청으로 AI 작업을 중단했습니다.') => {
    clearTimers();
    setAiCursor(null);
    setInlineApproval(null);

    // 실행 중이거나 승인 대기 중이었다면 부분 응답·플랜 상태·stoppedStepId를 유지해 복구 UI 표시
    if (aiStage === 'status' || inlineApproval) {
      const stoppedId = activeStepRef.current.id || 'step-2';
      const stoppedLabel = activeStepRef.current.label || statusStep.text;
      if (isRunningPlan) {
        setPlanSteps((prev) =>
          prev.map((s) => (s.id === stoppedId || s.status === 'active' ? { ...s, status: 'stopped' } : s))
        );
      }
      setErrorOrAborted({
        kind: 'aborted',
        reason,
        stoppedStepId: stoppedId,
        stoppedStepLabel: stoppedLabel,
      });
      setResultContent((prev) => ({
        title: prev?.title || '작업 중단됨',
        visionSwitched: false,
        blocks:
          partialBlocksRef.current.length > 0
            ? [...partialBlocksRef.current]
            : ['진행 중이던 작업이 중단되었습니다. 이미 완료된 변경 사항은 그대로 유지됩니다.'],
      }));
      setResultFocused(true);
      setAiStage('result');
      return;
    }

    setIsRunningPlan(false);
    setStatusChecklistOpen(false);
    setErrorOrAborted(null);
    setAiStage('closed');
    showToast(reason);
  };

  // 오류 원인별 ErrorOrAborted 전환 (transient -> 재시도, auth_401 -> 설정 열기, context_overflow -> 새 대화)
  const triggerErrorOrAborted = useCallback(
    (kind, reason, stoppedStepId = null, stoppedStepLabel = null, partial = []) => {
      clearTimers();
      setAiCursor(null);
      setInlineApproval(null);

      const finalStoppedId = stoppedStepId || activeStepRef.current.id || 'step-1';
      const finalStoppedLabel = stoppedStepLabel || activeStepRef.current.label || statusStep.text;

      if (isRunningPlan) {
        setPlanSteps((prev) =>
          prev.map((s) =>
            s.id === finalStoppedId || s.status === 'active' ? { ...s, status: 'stopped' } : s
          )
        );
      }

      setErrorOrAborted({
        kind,
        reason,
        stoppedStepId: finalStoppedId,
        stoppedStepLabel: finalStoppedLabel,
      });

      const preservedBlocks =
        partial.length > 0
          ? partial
          : partialBlocksRef.current.length > 0
          ? [...partialBlocksRef.current]
          : ['응답을 생성하던 중 작업이 멈췄습니다.'];

      setResultContent({
        title:
          kind === 'auth_401'
            ? '인증 확인 필요'
            : kind === 'context_overflow'
            ? '대화 길이 초과'
            : kind === 'aborted'
            ? '작업 중단됨'
            : '일시적 오류 발생',
        visionSwitched: false,
        blocks: preservedBlocks,
      });
      setResultFocused(true);
      setAiStage('result');
    },
    [clearTimers, isRunningPlan, statusStep.text]
  );

  const handleResetAiConversation = () => {
    clearTimers();
    setAiCursor(null);
    setInlineApproval(null);
    setResultContent(null);
    setErrorOrAborted(null);
    setCapturedClip(null);
    setIsRunningPlan(false);
    setStatusChecklistOpen(false);
    partialBlocksRef.current = [];
    activeStepRef.current = { id: null, label: null };
    clearRichEditor();
    setAiStage('command');
    activateAiMode('');
    showToast('새 대화를 시작했습니다.');
  };

  // AI 가짜 커서 베지어 곡선 이동 (750ms 이동 + ±5deg 기울기 + 280ms 락온)
  const animateCursorToTarget = useCallback((targetEl, targetId, onArrive) => {
    const rect = targetEl
      ? targetEl.getBoundingClientRect()
      : { left: window.innerWidth * 0.45, top: window.innerHeight * 0.55, width: 220, height: 36 };

    const endX = rect.left + Math.min(rect.width * 0.65, 160);
    const endY = rect.top + rect.height * 0.5;
    const startX = Math.max(80, endX - 260);
    const startY = Math.max(80, endY - 140);
    const ctrlX = (startX + endX) / 2 + 65;
    const ctrlY = Math.min(startY, endY) - 70;

    const duration = 750;
    const startTime = performance.now();

    const frame = (now) => {
      const rawT = Math.min(1, (now - startTime) / duration);
      const t = 1 - Math.pow(1 - rawT, 3);
      const inv = 1 - t;

      const x = inv * inv * startX + 2 * inv * t * ctrlX + t * t * endX;
      const y = inv * inv * startY + 2 * inv * t * ctrlY + t * t * endY;
      const tilt = Math.sin(rawT * Math.PI) * 5;

      setAiCursor({
        x,
        y,
        tilt,
        pressing: false,
        rippleKey: 0,
        targetId: rawT > 0.88 ? targetId : null,
      });

      if (rawT < 1) {
        rafRef.current = requestAnimationFrame(frame);
      } else {
        // 도착 직후 오토포커스 락온(280ms) + 120ms 호흡 후 팝오버 도킹 스냅
        setAiCursor({
          x: endX,
          y: endY,
          tilt: 0,
          pressing: false,
          rippleKey: 0,
          targetId,
        });
        const breath = setTimeout(() => onArrive({ x: endX, y: endY }), 120);
        timersRef.current.push(breath);
      }
    };

    rafRef.current = requestAnimationFrame(frame);
  }, []);

  // 2단계: <select> 드롭다운 선택 도구(select_option) 커서 이동 및 인라인 승인 호출
  const startSelectOptionStep = useCallback(
    (fromPlan = false) => {
      activeStepRef.current = { id: 'step-3', label: '뉴스레터 수신 주기 옵션 선택' };
      if (fromPlan) {
        setPlanSteps((prev) =>
          prev.map((s) =>
            s.id === 'step-2'
              ? { ...s, status: 'done' }
              : s.id === 'step-3'
              ? { ...s, status: 'active' }
              : s
          )
        );
      }
      setStatusStep({ key: Date.now() + 10, text: '수신 주기 드롭다운으로 이동 중...' });

      animateCursorToTarget(targetSelectRef.current, 'target-frequency-select', ({ x, y }) => {
        setStatusStep({ key: Date.now() + 11, text: '옵션 선택 승인 대기 중...' });
        setInlineApproval({
          targetId: 'target-frequency-select',
          action: 'select_option',
          summary: 'AI가 이 요소의 옵션을 선택하려고 합니다',
          fieldLabel: '수신 주기',
          value: '일간 다이제스트',
          options: ['주간 요약', '일간 다이제스트', '주요 속보만'],
          fromPlan,
          x,
          y,
          rejecting: false,
          rejectReason: '',
        });
      });
    },
    [animateCursorToTarget]
  );

  // 브라우저 조작 플로우 (축소형 상태바 1.4s 체류 -> AI 가짜 커서 750ms -> type_text 승인 -> select_option 승인)
  const startCursorActionFlow = useCallback(
    (fromPlan = false, startAtSelectOnly = false) => {
      clearTimers();
      setErrorOrAborted(null);
      lastRunRef.current = () => startCursorActionFlow(fromPlan, startAtSelectOnly);
      partialBlocksRef.current = ['1단계: 현재 페이지의 뉴스레터 구독 폼 구조를 확인했습니다.'];

      if (activeTab.id !== 'tab-article') {
        assignActivePaneTab('tab-article');
      }
      setIsRunningPlan(fromPlan);
      setAiStage('status');

      if (startAtSelectOnly) {
        setStatusStep({ key: Date.now(), text: '수신 주기 선택 요소를 찾는 중...' });
        const tSel = setTimeout(() => startSelectOptionStep(fromPlan), 1000);
        timersRef.current.push(tSel);
        return;
      }

      activeStepRef.current = { id: 'step-1', label: '현재 페이지 구조 및 핵심 본문 분석' };
      if (fromPlan) {
        setPlanSteps((prev) =>
          prev.map((s, idx) =>
            idx === 0 ? { ...s, status: 'active' } : { ...s, status: 'pending' }
          )
        );
      }
      setStatusStep({ key: Date.now(), text: '현재 페이지 구조 및 본문 분석 중...' });

      // 최소 1.4s 체류 후 다음 스텝
      const t1 = setTimeout(() => {
        activeStepRef.current = { id: 'step-2', label: '담당자 이메일 입력' };
        if (fromPlan) {
          setPlanSteps((prev) =>
            prev.map((s, idx) =>
              idx === 0
                ? { ...s, status: 'done' }
                : idx === 1
                ? { ...s, status: 'active' }
                : s
            )
          );
        }
        setStatusStep({ key: Date.now() + 1, text: '담당자 이메일 입력란으로 이동 중...' });

        animateCursorToTarget(targetEmailRef.current, 'target-email-input', ({ x, y }) => {
          setStatusStep({ key: Date.now() + 2, text: '이메일 입력 승인 대기 중...' });
          setInlineApproval({
            targetId: 'target-email-input',
            action: 'type_text',
            summary: 'AI가 이 요소에 입력하려고 합니다',
            fieldLabel: '담당자 이메일',
            value: 'minsu.kim@glance.app',
            fromPlan,
            x,
            y,
            rejecting: false,
            rejectReason: '',
          });
        });
      }, 1400);

      timersRef.current.push(t1);
    },
    [activeTab.id, animateCursorToTarget, clearTimers, startSelectOptionStep]
  );

  // 인라인 승인 [승인] 클릭 -> 550ms 2겹 코발트 클릭 파동 -> type_text/select_option 반영 -> 다음 단계 또는 결과 모핑
  const handleApproveInlineAction = () => {
    if (!inlineApproval) return;
    const { action, value: approvedValue, targetId, fromPlan, x, y } = inlineApproval;
    setInlineApproval(null);

    setAiCursor({
      x,
      y,
      tilt: 0,
      pressing: true,
      rippleKey: Date.now(),
      targetId,
    });

    if (action === 'type_text') {
      setStatusStep({ key: Date.now(), text: '담당자 이메일 값을 입력하는 중...' });

      const t1 = setTimeout(() => {
        setMockEmail(approvedValue);
        partialBlocksRef.current = [
          ...partialBlocksRef.current,
          `2단계: 담당자 이메일란에 ${approvedValue} 값을 입력했습니다.`,
        ];
        setAiCursor((prev) => (prev ? { ...prev, pressing: false } : null));
      }, 320);

      // 이어서 <select> 수신 주기 선택(select_option) 단계로 자연스럽게 이동
      const t2 = setTimeout(() => {
        startSelectOptionStep(fromPlan);
      }, 1100);

      timersRef.current.push(t1, t2);
      return;
    }

    if (action === 'select_option') {
      setStatusStep({ key: Date.now(), text: `수신 주기를 "${approvedValue}"(으)로 선택하는 중...` });

      const t1 = setTimeout(() => {
        setMockFrequency(approvedValue);
        partialBlocksRef.current = [
          ...partialBlocksRef.current,
          `3단계: 수신 주기 드롭다운에서 "${approvedValue}" 옵션을 선택했습니다.`,
        ];
        setAiCursor((prev) => (prev ? { ...prev, pressing: false } : null));
        if (fromPlan || isRunningPlan) {
          setPlanSteps((prev) => prev.map((s) => ({ ...s, status: 'done' })));
        }
      }, 320);

      const t2 = setTimeout(() => {
        setAiCursor(null);
        setIsRunningPlan(false);
        setStatusChecklistOpen(false);
        setErrorOrAborted(null);
        setResultContent({
          title: '뉴스레터 구독 설정 완료',
          visionSwitched: false,
          blocks: [
            ...partialBlocksRef.current,
            '바깥 웹페이지를 클릭하면 이 결과 창이 10% 투명도로 물러나며, 본문이 클릭 통과되어 뒤쪽 화면을 그대로 조작할 수 있습니다.',
          ],
        });
        setResultFocused(true);
        setAiStage('result');
      }, 1300);

      timersRef.current.push(t1, t2);
    }
  };

  const handleRejectInlineAction = (reason) => {
    const stoppedId = activeStepRef.current.id || 'step-2';
    const stoppedLabel = activeStepRef.current.label || inlineApproval?.fieldLabel || '요소 제어';
    triggerErrorOrAborted(
      'aborted',
      reason
        ? `사용자가 작업을 거절했습니다: "${reason}"`
        : '사용자 요청으로 해당 단계를 거절하고 중단했습니다.',
      stoppedId,
      stoppedLabel
    );
  };

  // 오류 복구 UI 테스트용 시뮬레이터 (일시 오류 / 401 인증 실패 / 컨텍스트 초과)
  const simulateErrorFlow = useCallback(
    (errorKind) => {
      clearTimers();
      setErrorOrAborted(null);
      setIsRunningPlan(true);
      setPlanSteps([
        { id: 'step-1', label: '현재 페이지 구조 및 핵심 본문 분석', enabled: true, status: 'done' },
        { id: 'step-2', label: '모델 응답 생성 및 도구 호출', enabled: true, status: 'active' },
        { id: 'step-3', label: '실행 결과 마크다운 요약 생성', enabled: true, status: 'pending' },
      ]);
      activeStepRef.current = { id: 'step-2', label: '모델 응답 생성 및 도구 호출' };
      partialBlocksRef.current = [
        '현재 페이지의 아키텍처 개요와 핵심 수치를 먼저 추출했습니다.',
        '세부 비교 표를 작성하던 중 예기치 않은 상태로 작업이 멈췄습니다.',
      ];
      lastRunRef.current = () => executeResultFlow('페이지 핵심 정리해줘', null, false);

      setAiStage('status');
      setStatusStep({ key: Date.now(), text: '페이지 맥락 분석 및 응답 생성 중...' });

      const t = setTimeout(() => {
        if (errorKind === 'auth_401') {
          triggerErrorOrAborted(
            'auth_401',
            'API 키 인증에 실패했습니다(401). 설정에서 키를 다시 확인해 주세요.',
            'step-2',
            '모델 응답 생성 및 도구 호출'
          );
        } else if (errorKind === 'context_overflow') {
          triggerErrorOrAborted(
            'context_overflow',
            '대화 컨텍스트 한도를 초과했습니다. 새 대화를 시작해 주세요.',
            'step-2',
            '모델 응답 생성 및 도구 호출'
          );
        } else {
          triggerErrorOrAborted(
            'transient',
            '요청 시간이 초과되어 도구 응답을 받지 못했습니다. 잠시 후 다시 시도할 수 있습니다.',
            'step-2',
            '모델 응답 생성 및 도구 호출'
          );
        }
      }, 1100);
      timersRef.current.push(t);
    },
    [clearTimers, triggerErrorOrAborted]
  );

  // 일반 / 인터뷰 마크다운 결과 실행 플로우 (최소 1.4s 체류)
  const executeResultFlow = useCallback(
    (prompt, interviewOpts = null, hadCaptureChip = false) => {
      clearTimers();
      setErrorOrAborted(null);
      lastRunRef.current = () => executeResultFlow(prompt, interviewOpts, hadCaptureChip);
      activeStepRef.current = { id: 'step-1', label: '페이지 핵심 맥락 정리' };
      partialBlocksRef.current = ['요청하신 페이지의 주요 문단을 읽고 요약을 구성하는 중이었습니다.'];

      const usedOneTimeAllow = Boolean(activeTab.isProtected && protectedOneTimeAllowed);
      const blockedContext = Boolean(activeTab.isProtected && !protectedOneTimeAllowed);
      const hadClip = Boolean(!blockedContext && (capturedClip || hadCaptureChip));

      if (usedOneTimeAllow) setProtectedOneTimeAllowed(false);

      const visualKeywords = ['차트', '그래프', '이미지', '캡처', '화면'];
      const shouldSwitchVision =
        !blockedContext &&
        visionAutoSwitch &&
        (hadClip || visualKeywords.some((k) => prompt.includes(k)));

      setCapturedClip(null);
      clearRichEditor();
      setIsRunningPlan(false);

      setAiStage('status');
      setStatusStep({
        key: Date.now(),
        text: blockedContext
          ? '일반 대화 응답 생성 중...'
          : shouldSwitchVision
          ? '화면 분석 모드로 전환됨'
          : '페이지 핵심 맥락 정리 중...',
      });

      const t1 = setTimeout(() => {
        const formatLabel = interviewOpts
          ? `${interviewOpts.format} · ${interviewOpts.depth} · ${interviewOpts.tone}`
          : null;

        const blocks = blockedContext
          ? [
              '보안 보호 모드가 활성화되어 페이지 정보는 0바이트로 차단하고 일반 대화로 응답했습니다.',
              '결제 화면의 내용이 꼭 필요하다면 Ctrl+K를 열어 [1회 허용]을 눌러주세요.',
            ]
          : usedOneTimeAllow
          ? [
              '1회 허용된 결제 화면을 확인했습니다. 월간 구독 금액은 $24.00이며, 전송 완료와 함께 보안 보호 모드로 자동 복귀했습니다.',
            ]
          : shouldSwitchVision
          ? [
              '선택하신 화면 영역의 차트를 분석한 결과, 풀 블리드 전환 후 화면 가용 면적이 96%로 크게 향상되었습니다.',
              '기존 2단 크롬(64%) 및 사이드바 고정형(72%) 대비 압도적인 콘텐츠 몰입도를 제공합니다.',
            ]
          : [
              formatLabel ? `[선택 조건: ${formatLabel}]` : '현재 페이지 핵심 요약입니다.',
              '1. 멀티라인 인라인 칩 에디터: @plan, @탭, 캡처 칩을 문장 중간에 직접 배치해 복합 지시를 자연스럽게 작성합니다.',
              '2. 세로 스택 탭 그룹: 접힌 그룹은 세로 카드로 압축되며 Ctrl+Tab 2축 탐색으로 빠르게 오갑니다.',
              '3. 포커스 기반 투명도: 바깥 웹페이지를 클릭하면 결과 창이 10%로 흐려지며 본문이 클릭 통과됩니다.',
            ];

        setResultContent({
          title: prompt,
          visionSwitched: shouldSwitchVision,
          blocks,
        });
        setResultFocused(true);
        setAiStage('result');
      }, 1450);

      timersRef.current.push(t1);
    },
    [
      activeTab.isProtected,
      capturedClip,
      clearRichEditor,
      clearTimers,
      protectedOneTimeAllowed,
      visionAutoSwitch,
    ]
  );

  // AI 프롬프트 제출 분기 (플랜 모드 / 커서 제어 / 인라인 인터뷰 / 일반 결과)
  const handleSubmitAiPrompt = (overridePrompt = null, forcePlan = false) => {
    if (!apiConfigured) {
      showToast('API 키를 먼저 설정해 주세요.');
      return;
    }

    const parsed = overridePrompt
      ? {
          text: overridePrompt,
          hasPlan: forcePlan || overridePrompt.includes('@plan'),
          hasCapture: false,
        }
      : parseRichEditor();

    const promptText = parsed.text.trim();
    if (!promptText) return;

    // 1) @plan 포함 시 -> 플랜 모드 프리뷰 카드
    if (parsed.hasPlan) {
      setPlanPrompt(promptText.replace(/@plan/g, '').trim() || '페이지 분석 및 이메일 입력');
      setPlanSteps(DEFAULT_PLAN_STEPS.map((s) => ({ ...s, enabled: true, status: 'pending' })));
      setAiStage('plan');
      return;
    }

    // 2) 브라우저 제어 키워드 -> AI 가짜 커서 + 인라인 승인 (이메일 입력 / 수신 주기 선택)
    if (
      promptText.includes('수신 주기') ||
      promptText.includes('옵션') ||
      promptText.includes('드롭다운')
    ) {
      clearRichEditor();
      startCursorActionFlow(false, true);
      return;
    }

    if (
      promptText.includes('이메일') ||
      promptText.includes('입력') ||
      promptText.includes('작성')
    ) {
      clearRichEditor();
      startCursorActionFlow(false, false);
      return;
    }

    // 3) 모호한 정리/요약 명령 -> 선택적 인라인 인터뷰 (3-B)
    if (
      !isProtectedActive &&
      (promptText.includes('정리') || promptText.includes('요약') || promptText.includes('분석'))
    ) {
      setInterviewPrompt(promptText);
      setInterviewAnswers({ format: null, depth: null, tone: null });
      setAiStage('interview');
      return;
    }

    executeResultFlow(promptText, null, parsed.hasCapture);
  };

  // 커맨드 바 검색 항목 실행
  const handleExecuteCommandItem = (item) => {
    if (item.kind === 'tab') {
      assignActivePaneTab(item.tabId);
      setAiStage('closed');
    } else if (item.kind === 'url') {
      navigateToUrl(item.url);
      setAiStage('closed');
    } else if (item.kind === 'action') {
      const id = item.actionId;
      if (id === 'translate') {
        handleToggleTranslate(activeTabId);
        setAiStage('closed');
      } else if (id === 'reader') {
        if (readerTabId) {
          void bindings?.onCloseReader?.();
          setReaderTabId(null);
        } else {
          void bindings?.onOpenReader?.(activeTabId);
          setReaderTabId(activeTabId);
        }
        setAiStage('closed');
      } else if (id === 'split') {
        handleToggleSplitMode();
        setAiStage('closed');
      } else if (id === 'distraction-exception') {
        if (activeTab.domain && !distractionExceptions.includes(activeTab.domain)) {
          setDistractionExceptions((prev) => [...prev, activeTab.domain]);
          showToast(`${activeTab.domain}을(를) 방해 요소 숨기기 예외에 추가했습니다.`);
        }
        setAiStage('closed');
      } else if (id === 'boosts' || id === 'settings') {
        openInternalTab('settings');
        setAiStage('closed');
      } else if (id === 'external') {
        showToast(`외부 기본 브라우저로 ${activeTab.domain}을(를) 열었습니다.`);
        setAiStage('closed');
      }
    }
  };

  // ============================================================================
  // 13. 웹뷰 인터랙션 (우클릭 메뉴, 텍스트 선택, 영역 캡처, 분할 버블)
  // ============================================================================

  const getPaneRef = (pane) => (pane === 'right' ? rightPaneRef : leftPaneRef);

  const handlePaneContextMenu = (e, pane, tab) => {
    if (tab.type === 'settings' || tab.type === 'downloads') return;
    e.preventDefault();
    setFocusedPane(pane);
    const paneEl = getPaneRef(pane).current;
    if (!paneEl) return;
    const isOnImage = Boolean(e.target.closest('[data-saveable-image]'));
    const rect = paneEl.getBoundingClientRect();
    const x = Math.min(e.clientX - rect.left, Math.max(8, rect.width - 230));
    const y = Math.min(e.clientY - rect.top, Math.max(8, rect.height - 390));
    setContextMenu({ pane, x: Math.max(8, x), y: Math.max(8, y), isOnImage });
    setSelectionPopup(null);
  };

  const handlePaneMouseUp = (pane) => {
    if (capturePane) return;
    const sel = window.getSelection();
    const text = sel?.toString().trim();
    const paneEl = getPaneRef(pane).current;
    if (text && text.length > 3 && paneEl && sel.rangeCount > 0) {
      const rangeRect = sel.getRangeAt(0).getBoundingClientRect();
      const paneRect = paneEl.getBoundingClientRect();
      if (
        rangeRect.left >= paneRect.left &&
        rangeRect.right <= paneRect.right + 20 &&
        rangeRect.top >= paneRect.top
      ) {
        setSelectionPopup({
          pane,
          text,
          x: Math.min(
            Math.max(80, rangeRect.left - paneRect.left + rangeRect.width / 2),
            paneRect.width - 80
          ),
          y: Math.max(12, rangeRect.top - paneRect.top - 42),
        });
        return;
      }
    }
    setSelectionPopup(null);
  };

  const handleCaptureMouseDown = (e, pane, tab) => {
    e.preventDefault();
    e.stopPropagation();
    const paneEl = getPaneRef(pane).current;
    if (!paneEl) return;
    const box = paneEl.getBoundingClientRect();
    const startX = Math.min(Math.max(0, e.clientX - box.left), box.width);
    const startY = Math.min(Math.max(0, e.clientY - box.top), box.height);
    captureStartRef.current = { x: startX, y: startY };
    const initial = { x: startX, y: startY, w: 0, h: 0 };
    captureRectRef.current = initial;
    setCaptureRect(initial);

    const onWinMove = (mv) => {
      if (!captureStartRef.current) return;
      const curBox = paneEl.getBoundingClientRect();
      const cx = Math.min(Math.max(0, mv.clientX - curBox.left), curBox.width);
      const cy = Math.min(Math.max(0, mv.clientY - curBox.top), curBox.height);
      const sx = captureStartRef.current.x;
      const sy = captureStartRef.current.y;
      const next = {
        x: Math.min(sx, cx),
        y: Math.min(sy, cy),
        w: Math.abs(cx - sx),
        h: Math.abs(cy - sy),
      };
      captureRectRef.current = next;
      setCaptureRect(next);
    };

    const onWinUp = () => {
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
      const rect = captureRectRef.current;
      captureStartRef.current = null;
      captureRectRef.current = null;
      setCapturePane(null);
      setCaptureRect(null);
      if (rect && rect.w > 8 && rect.h > 8) {
        const label = `영역 캡처 (${Math.round(rect.w)}x${Math.round(rect.h)})`;
        setCapturedClip({ label, domain: tab.domain, pane, tabId: tab.id, rect });
        setAiStage('command');
        activateAiMode('');
        setTimeout(() => insertInlineChip('capture', label), 50);
      }
    };

    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', onWinUp);
  };

  const handleBubbleDragStart = (e, pane) => {
    e.preventDefault();
    e.stopPropagation();
    const paneEl = getPaneRef(pane).current;
    if (!paneEl) return;
    const bubbleEl = e.currentTarget.closest('[data-split-bubble]');
    if (!bubbleEl) return;

    const bubbleBox = bubbleEl.getBoundingClientRect();
    const offsetX = e.clientX - bubbleBox.left;
    const offsetY = e.clientY - bubbleBox.top;

    setDraggingBubblePane(pane);

    const onMove = (mv) => {
      const curPaneBox = paneEl.getBoundingClientRect();
      const maxX = Math.max(8, curPaneBox.width - bubbleBox.width - 8);
      const maxY = Math.max(8, curPaneBox.height - bubbleBox.height - 8);
      const nextX = Math.min(Math.max(8, mv.clientX - curPaneBox.left - offsetX), maxX);
      const nextY = Math.min(Math.max(8, mv.clientY - curPaneBox.top - offsetY), maxY);
      setSplitBubblePos((prev) => ({ ...prev, [pane]: { x: nextX, y: nextY } }));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDraggingBubblePane(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ============================================================================
  // 14. 디자인 토큰
  // ============================================================================

  const themeVars = darkMode
    ? {
        '--bg-frame': '#0D0D0C',
        '--bg-sidebar': '#151514',
        '--bg-surface': '#1F1F1D',
        '--bg-subtle': '#282826',
        '--bg-dock': '#F4F4F2',
        '--bg-reader-sepia': '#1E1B18',
        '--text-primary': '#F4F4F2',
        '--text-on-dock': '#141413',
        '--text-muted': '#8E8E8A',
        '--ring-subtle': 'rgba(244, 244, 242, 0.09)',
        '--accent-signal': '#3B82F6',
        '--status-danger': '#EF4444',
      }
    : {
        '--bg-frame': '#ECECE9',
        '--bg-sidebar': '#F6F6F4',
        '--bg-surface': '#FFFFFF',
        '--bg-subtle': '#EAEAE6',
        '--bg-dock': '#141413',
        '--bg-reader-sepia': '#F5EFE6',
        '--text-primary': '#141413',
        '--text-on-dock': '#F4F4F2',
        '--text-muted': '#71716E',
        '--ring-subtle': 'rgba(20, 20, 19, 0.08)',
        '--accent-signal': '#2563EB',
        '--status-danger': '#DC2626',
      };

  const dockVisible =
    !tabSwitcherOpen && !miniPreview && (!dockAutoHide || dockRevealed || dockExpanded || dockMoreOpen);

  const activeBoostCss = useMemo(() => {
    return boosts
      .filter((b) => b.isEnabled && activeTab?.domain?.includes(b.domainPattern))
      .map((b) => b.customCss)
      .join('\n');
  }, [boosts, activeTab]);

  const allInterviewAnswered = Boolean(
    interviewAnswers.format && interviewAnswers.depth && interviewAnswers.tone
  );

  // ============================================================================
  // 15. 개별 웹뷰 패널 렌더러
  // ============================================================================

  const renderWebViewPane = (pane, tab, paneStyle = {}) => {
    const isFocused = !splitTabId || focusedPane === pane;
    const bubblePos = splitBubblePos[pane];
    const isDraggingThisBubble = draggingBubblePane === pane;
    const isReaderOpenHere = readerTabId === tab.id;

    return (
      <section
        key={pane}
        ref={getPaneRef(pane)}
        style={paneStyle}
        onMouseDown={() => {
          setFocusedPane(pane);
          if (splitTabId) {
            void bindings?.onToggleSplitView?.(true, splitTabId, splitRatio / 100, pane);
          }
          if (aiStage === 'result') setResultFocused(false);
        }}
        onContextMenu={(e) => handlePaneContextMenu(e, pane, tab)}
        onMouseUp={() => handlePaneMouseUp(pane)}
        className="relative min-w-0 bg-[var(--bg-surface)] overflow-hidden flex flex-col group/pane"
      >
        {/* 2분할 버블 통합형 포커스 */}
        {splitTabId && (
          <div
            data-split-bubble
            style={bubblePos ? { left: bubblePos.x, top: bubblePos.y } : { right: 10, top: 10 }}
            className={`absolute z-30 flex items-center gap-1 px-1.5 h-7 rounded-full shadow-md backdrop-blur-sm transition-all duration-150 ${
              isFocused
                ? 'opacity-100 bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                : isDraggingThisBubble
                ? 'opacity-100 bg-[var(--bg-surface)]/95 text-[var(--text-primary)] ring-1 ring-inset ring-[var(--accent-signal)]/50'
                : 'opacity-0 group-hover/pane:opacity-100 bg-[var(--bg-surface)]/95 text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)]'
            }`}
          >
            <div
              onMouseDown={(e) => handleBubbleDragStart(e, pane)}
              title="드래그하여 위치 이동"
              className={`flex items-center gap-1 pl-0.5 pr-1 cursor-grab active:cursor-grabbing ${
                isFocused
                  ? 'opacity-85 hover:opacity-100'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <GripVertical className="w-3 h-3 shrink-0" strokeWidth={1.5} />
              <span className="text-[10.5px] font-medium max-w-[105px] truncate">
                {tab.domain || tab.title}
              </span>
            </div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleSwapSplitPanes();
              }}
              title="좌우 교체"
              className="w-5 h-5 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-white/15"
            >
              <ArrowLeftRight className="w-3 h-3" strokeWidth={1.5} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleCloseSplitPane(pane);
              }}
              title="분할 닫기"
              className="w-5 h-5 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-white/15"
            >
              <X className="w-3 h-3" strokeWidth={1.5} />
            </button>
          </div>
        )}

        {pane === 'left' && pinned && (
          <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[11px] font-medium text-[var(--text-muted)] inline-flex items-center gap-1 pointer-events-none">
            <Pin className="w-3 h-3" strokeWidth={1.5} />
            <span>고정됨</span>
          </div>
        )}

        {/* 텍스트 선택 플로팅 [AI에게 묻기] -> 인라인 인용 칩으로 삽입 */}
        {selectionPopup?.pane === pane && !tab.isProtected && (
          <button
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const snippet =
                selectionPopup.text.length > 26
                  ? `${selectionPopup.text.slice(0, 26)}...`
                  : selectionPopup.text;
              setSelectionPopup(null);
              setAiStage('command');
              activateAiMode('');
              setTimeout(() => insertInlineChip('quote', `인용: ${snippet}`), 50);
              window.getSelection()?.removeAllRanges();
            }}
            style={{ left: selectionPopup.x, top: selectionPopup.y }}
            className="absolute -translate-x-1/2 z-30 h-8 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shadow-lg inline-flex items-center gap-1.5"
          >
            <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>AI에게 묻기</span>
          </button>
        )}

        {bindings?.errorByTab?.[tab.id] && (
          <div
            data-testid="tab-error-fallback"
            className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200"
          >
            <span>{bindings.errorByTab[tab.id]}</span>
            <button
              type="button"
              onClick={() => handleRefresh()}
              className="shrink-0 rounded-lg bg-red-700 px-3 py-1 font-medium text-white hover:bg-red-600"
            >
              다시 시도
            </button>
          </div>
        )}

        {isReaderOpenHere ? (
          <ReaderViewOverlay
            tab={tab}
            remoteContent={bindings?.readerContent}
            onExit={() => {
              void bindings?.onCloseReader?.();
              setReaderTabId(null);
            }}
          />
        ) : (
          <div className={`flex-1 overflow-y-auto select-text ${tabSwitcherOpen ? 'pointer-events-none' : ''}`}>
            {tab.type === 'settings' && (
              <SettingsInternalPage
                isDefaultBrowser={isDefaultBrowser}
                setIsDefaultBrowser={(val) => {
                  if (val) void bindings?.onOpenDefaultBrowserSettings?.();
                  setIsDefaultBrowser(val);
                }}
                darkMode={darkMode}
                setDarkMode={(val) => {
                  void bindings?.onUpdateSettings?.({ theme: val ? 'dark' : 'light' });
                  setDarkMode(val);
                }}
                dockAutoHide={dockAutoHide}
                setDockAutoHide={(val) => {
                  void bindings?.onUpdateSettings?.({ dockAutoHide: val });
                  setDockAutoHide(val);
                }}
                pinned={pinned}
                setPinned={(val) => {
                  void bindings?.onToggleAlwaysOnTop?.(val);
                  setPinned(val);
                }}
                primaryProvider={primaryProvider}
                setPrimaryProvider={(val) => {
                  void bindings?.onSaveProvider?.({
                    providerType: val.toLowerCase().includes('gemini')
                      ? 'gemini'
                      : val.toLowerCase().includes('ollama')
                        ? 'ollama'
                        : 'openai_compat',
                    model: val,
                    setActive: true,
                  });
                  setPrimaryProvider(val);
                }}
                apiConfigured={apiConfigured}
                setApiConfigured={setApiConfigured}
                visionAutoSwitch={visionAutoSwitch}
                setVisionAutoSwitch={(val) => {
                  void bindings?.onUpdateSettings?.({ autoSwitchVision: val });
                  setVisionAutoSwitch(val);
                }}
                distractionFreeEnabled={distractionFreeEnabled}
                setDistractionFreeEnabled={(val) => {
                  void bindings?.onUpdateSettings?.({ adblockEnabled: val });
                  setDistractionFreeEnabled(val);
                }}
                distractionExceptions={distractionExceptions}
                setDistractionExceptions={(val) => {
                  const nextList = typeof val === 'function' ? val(distractionExceptions) : val;
                  void bindings?.onUpdateSettings?.({ adblockExceptions: nextList });
                  setDistractionExceptions(nextList);
                }}
                boosts={boosts}
                setBoosts={setBoosts}
                onClearBrowsingData={(opts) => {
                  void bindings?.onClearBrowsingData?.({
                    clearCookies: Boolean(opts.cookies),
                    clearCache: Boolean(opts.cache),
                    clearHistory: Boolean(opts.history),
                  });
                  const cleared = [
                    opts.cookies && '쿠키',
                    opts.cache && '캐시',
                    opts.history && '방문 기록',
                  ]
                    .filter(Boolean)
                    .join(', ');
                  showToast(`${cleared} 데이터를 초기화했습니다.`);
                }}
                onTestConnection={() => {
                  const providerType = primaryProvider.toLowerCase().includes('gemini')
                    ? 'gemini'
                    : primaryProvider.toLowerCase().includes('ollama')
                      ? 'ollama'
                      : 'openai_compat';
                  void bindings?.onTestProviderConnection?.({
                    providerType,
                    model: primaryProvider,
                  });
                }}
                onUpsertBoost={(boost) => void bindings?.onUpsertBoost?.(boost)}
                onDeleteBoost={(id) => void bindings?.onDeleteBoost?.(id)}
                syncedProviders={bindings?.syncedProviders}
                blockedDomains={bindings?.syncedBlockedDomains}
                onUpsertBlockedDomain={(domainPattern, isEnabled) =>
                  void bindings?.onUpsertBlockedDomain?.(domainPattern, isEnabled)
                }
                onDeleteBlockedDomain={(id) => void bindings?.onDeleteBlockedDomain?.(id)}
                sitePermissions={bindings?.syncedSitePermissions}
                onUpsertSitePermission={(domain, permissionType, decision) =>
                  void bindings?.onUpsertSitePermission?.(domain, permissionType, decision)
                }
                onClosePage={() => handleCloseTab(tab.id)}
                showToast={showToast}
              />
            )}

            {tab.type === 'downloads' && (
              <DownloadsInternalPage
                downloads={downloads}
                onTriggerSampleDownload={triggerSampleDownload}
                onCancelDownload={(id) => {
                  void bindings?.onCancelDownload?.(id);
                  setDownloads((prev) =>
                    prev.map((d) => (d.id === id ? { ...d, status: 'cancelled' } : d))
                  );
                  showToast('다운로드를 취소했습니다.');
                }}
                onOpenDownload={(dl) => {
                  void bindings?.onOpenDownload?.(dl.id);
                  showToast(`${dl.filename} 파일을 열었습니다.`);
                }}
                onOpenFolder={(dl) => {
                  void bindings?.onOpenDownloadFolder?.(dl.id);
                  showToast(`${dl.filename}이(가) 저장된 폴더를 열었습니다.`);
                }}
                onRemoveDownload={(id) => {
                  void bindings?.onRemoveDownload?.(id);
                  setDownloads((prev) => prev.filter((d) => d.id !== id));
                }}
                onClearAll={() => {
                  void bindings?.onClearDownloadHistory?.();
                  setDownloads((prev) => prev.filter((d) => d.status === 'downloading'));
                  showToast('완료된 다운로드 기록을 비웠습니다.');
                }}
                onClosePage={() => handleCloseTab(tab.id)}
              />
            )}

            {tab.type === 'audio-stream' && (
              <div className="h-full flex items-center justify-center p-8 pb-24">
                <div className="w-full max-w-md p-6 rounded-2xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-6">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-[var(--text-muted)]">
                      RADIO.GLANCE.FM · LIVE
                    </span>
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      {tab.muted ? '음소거됨' : '재생 중'}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Ambient Focus Stream</h1>
                    <p className="text-[12.5px] text-[var(--text-muted)]">
                      집중 작업용 로우파이 & 화이트 노이즈 채널 (고정 탭)
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() =>
                        setTabs((prev) =>
                          prev.map((t) =>
                            t.id === tab.id ? { ...t, audioPlaying: !t.audioPlaying } : t
                          )
                        )
                      }
                      className="h-9 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium inline-flex items-center gap-1.5"
                    >
                      {tab.audioPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>일시 정지</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>재생</span>
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => {
                        void bindings?.onToggleMuteTab?.(tab.id);
                        setTabs((prev) =>
                          prev.map((t) => (t.id === tab.id ? { ...t, muted: !t.muted } : t))
                        );
                      }}
                      className="h-9 px-3.5 rounded-full bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[12px] font-medium inline-flex items-center gap-1.5"
                    >
                      {tab.muted ? (
                        <VolumeX className="w-3.5 h-3.5" strokeWidth={1.5} />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      )}
                      <span>{tab.muted ? '음소거 해제' : '음소거'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {tab.type === 'article' && (
              <article className="max-w-2xl mx-auto px-8 pt-12 pb-28 space-y-7">
                <header className="space-y-3">
                  <div className="text-[11px] font-medium text-[var(--text-muted)] tracking-[0.02em]">
                    {tab.domain.toUpperCase()} · ARCHITECTURE
                  </div>
                  <h1 className="boost-article-title text-[26px] font-semibold tracking-[-0.03em] leading-[1.24]">
                    {tab.translated ? 'Next-Generation Desktop Browser Architecture' : tab.title}
                  </h1>
                  <p className="boost-article-lead text-[13.5px] leading-[1.68] text-[var(--text-muted)]">
                    Ctrl+K → Tab으로 멀티라인 AI 에디터를 열고 @plan 또는 @탭을 문장 중간에 넣어보세요.
                    하단 탭 카운터(또는 Ctrl+Tab)에서는 3개 탭이 묶인 '리서치' 세로 스택 그룹을 확인할 수 있습니다.
                  </p>
                </header>

                <div
                  data-saveable-image="true"
                  className="p-5 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-3"
                >
                  <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                    <span>Figure 1. 풀 블리드 전환 후 화면 가용 면적 비교</span>
                    <span className="font-mono">우클릭: 이미지 저장</span>
                  </div>
                  <div className="h-24 flex items-end gap-3 pt-2">
                    {[
                      ['기존 2단 크롬', 64, false],
                      ['사이드바 고정형', 72, false],
                      ['Glance 풀 블리드', 96, true],
                    ].map(([label, pct, highlight]) => (
                      <div key={label} className="flex-1 flex flex-col items-center gap-1.5">
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">{pct}%</span>
                        <div className="w-full h-14 bg-[var(--bg-subtle)] rounded-md flex items-end overflow-hidden">
                          <div
                            style={{ height: `${pct}%` }}
                            className={`w-full rounded-t-md ${
                              highlight ? 'bg-[var(--accent-signal)]' : 'bg-[var(--text-muted)]/40'
                            }`}
                          />
                        </div>
                        <span className="text-[11px] text-[var(--text-muted)]">{label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-3 text-[13.5px] leading-[1.75] text-[var(--text-primary)]/90">
                  <p>
                    고정형 사이드바를 제거하고 투명 플로팅 오버레이로 전환하면, 필요한 순간에만{' '}
                    <button
                      onClick={(e) => {
                        if (e.shiftKey) {
                          e.preventDefault();
                          const previewUrl = 'https://docs.tauri.app/v2/webview-composition';
                          void bindings?.onOpenPreview?.(previewUrl);
                          setMiniPreview({
                            title: 'Tauri v2 WebView2 컴포지션 아키텍처 문서',
                            domain: 'docs.tauri.app',
                            url: previewUrl,
                          });
                        } else {
                          showToast('Shift + 클릭으로 미니 팝업 프리뷰를 열어보세요.');
                        }
                      }}
                      className="underline decoration-[var(--accent-signal)] underline-offset-4 font-medium hover:text-[var(--accent-signal)]"
                    >
                      WebView2 컴포지션 문서 (Shift + 클릭: 미니 프리뷰)
                    </button>
                    를 확인하며 작업을 이어갈 수 있습니다.
                  </p>
                </div>

                {/* AI 가짜 커서 + 오토포커스 락온 + 인라인 승인 대상 입력란 & select_option 드롭다운 */}
                <div className="p-5 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold">아티클 뉴스레터 구독</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => startCursorActionFlow(false, false)}
                        className="h-6 px-2.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-dock)] hover:text-[var(--text-on-dock)] text-[11px] font-medium transition-colors"
                      >
                        AI 입력·선택 데모
                      </button>
                      <button
                        onClick={() => startCursorActionFlow(false, true)}
                        className="h-6 px-2.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-dock)] hover:text-[var(--text-on-dock)] text-[11px] font-medium transition-colors"
                      >
                        옵션 선택만 데모
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div
                      ref={targetEmailRef}
                      className={`rounded-[10px] transition-all ${
                        aiCursor?.targetId === 'target-email-input'
                          ? 'p-2 -m-2 bg-[var(--bg-surface)] glance-optical-frame glance-lock-on'
                          : ''
                      }`}
                    >
                      <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">
                        담당자 이메일
                      </label>
                      <input
                        type="email"
                        value={mockEmail}
                        onChange={(e) => {
                          setMockEmail(e.target.value);
                          if (aiStage === 'status' || inlineApproval) {
                            handleAbortAi('사용자가 웹페이지에 직접 입력하여 AI 작업을 중단했습니다.');
                          }
                        }}
                        placeholder="name@company.com"
                        className="w-full h-9 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[13px] focus:outline-none"
                      />
                    </div>

                    <div
                      ref={targetSelectRef}
                      className={`rounded-[10px] transition-all ${
                        aiCursor?.targetId === 'target-frequency-select'
                          ? 'p-2 -m-2 bg-[var(--bg-surface)] glance-optical-frame glance-lock-on'
                          : ''
                      }`}
                    >
                      <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">
                        수신 주기
                      </label>
                      <select
                        value={mockFrequency}
                        onChange={(e) => {
                          setMockFrequency(e.target.value);
                          if (aiStage === 'status' || inlineApproval) {
                            handleAbortAi('사용자가 웹페이지 옵션을 직접 변경하여 AI 작업을 중단했습니다.');
                          }
                        }}
                        className="w-full h-9 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[13px] focus:outline-none"
                      >
                        <option value="주간 요약">주간 요약</option>
                        <option value="일간 다이제스트">일간 다이제스트</option>
                        <option value="주요 속보만">주요 속보만</option>
                      </select>
                    </div>
                  </div>
                </div>
              </article>
            )}

            {tab.type === 'dashboard' && (
              <div className="max-w-2xl mx-auto px-8 pt-12 pb-28 space-y-7">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">
                      DASHBOARD.ACME.IO · Q4 ANALYTICS
                    </div>
                    <h1 className="text-[23px] font-semibold tracking-[-0.025em] mt-1">
                      분기별 활성 워크스페이스 지표
                    </h1>
                  </div>
                  <button
                    onClick={triggerSampleDownload}
                    className="h-8 px-3.5 rounded-lg bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[12px] font-medium"
                  >
                    CSV 내보내기
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {[
                    ['활성 워크스페이스', '350k'],
                    ['유휴 메모리 절감', '-68%'],
                    ['평균 응답 대기', '180ms'],
                  ].map(([k, v]) => (
                    <div
                      key={k}
                      className="boost-metric-card p-4 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)]"
                    >
                      <div className="text-[11px] text-[var(--text-muted)]">{k}</div>
                      <div className="text-[19px] font-semibold mt-1">{v}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab.type === 'checkout' && (
              <div className="max-w-md mx-auto px-8 pt-14 pb-28 space-y-6">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-muted)]">
                    <Shield className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>CHECKOUT.STRIPE.COM</span>
                  </div>
                  <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Glance Pro 구독 결제</h1>
                  <p className="text-[12.5px] text-[var(--text-muted)]">
                    결제·인증 화면이 감지되었습니다. Ctrl+K → Tab으로 AI 모드를 열면 하단 고정 바에 보안 보호 모드와
                    [1회 허용] 버튼이 표시됩니다.
                  </p>
                </div>

                <div className="p-5 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-4">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-[var(--text-muted)]">월간 구독</span>
                    <span className="font-semibold">$24.00 / 월</span>
                  </div>
                  <div className="space-y-3 pt-2 border-t border-[var(--ring-subtle)]">
                    <div>
                      <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">카드 번호</label>
                      <input
                        type="text"
                        defaultValue="4242 •••• •••• 4242"
                        className="w-full h-9 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] font-mono text-[12.5px] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] text-[var(--text-muted)] mb-1">비밀번호 확인</label>
                      <input
                        type="password"
                        defaultValue="••••••••••••"
                        className="w-full h-9 px-3 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[12.5px] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab.type === 'newtab' && (
              <div className="h-full flex flex-col items-center justify-center p-8 pb-24">
                <div className="w-full max-w-md space-y-5 text-center flex flex-col items-center">
                  <GlanceLogo className="h-9 w-auto" />
                  <p className="text-[12.5px] text-[var(--text-muted)]">
                    Ctrl+L로 주소를 입력하거나 Ctrl+K로 투명 플로팅 AI를 호출해 보세요.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 광학 영역 캡처 드래그 오버레이 (작업 화면 딤 없음, 균일 1.5px 엣지 글로우) */}
        {capturePane === pane && (
          <div
            onMouseDown={(e) => handleCaptureMouseDown(e, pane, tab)}
            className="absolute inset-0 z-40 bg-transparent cursor-crosshair select-none"
          >
            <div className="absolute top-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium shadow-lg pointer-events-none">
              질문할 영역을 드래그하세요 · Esc 취소
            </div>
            {captureRect && (
              <div
                style={{
                  left: captureRect.x,
                  top: captureRect.y,
                  width: captureRect.w,
                  height: captureRect.h,
                }}
                className="absolute glance-optical-frame bg-[#2563EB]/[0.04] pointer-events-none"
              />
            )}
          </div>
        )}

        {splitTabId && capturePane && capturePane !== pane && (
          <div className="absolute inset-0 z-30 bg-[#141413]/[0.16] pointer-events-none" />
        )}

        {capturedClip &&
          capturedClip.pane === pane &&
          capturedClip.tabId === tab.id &&
          capturedClip.rect &&
          !capturePane && (
            <div
              style={{
                left: capturedClip.rect.x,
                top: capturedClip.rect.y,
                width: capturedClip.rect.w,
                height: capturedClip.rect.h,
              }}
              className="absolute z-30 pointer-events-none glance-optical-frame glance-optical-pulse bg-[#2563EB]/[0.05]"
            />
          )}

        {/* 커스텀 우클릭 컨텍스트 메뉴 */}
        {contextMenu?.pane === pane && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="absolute z-40 w-56 p-1.5 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5 text-[12px]"
          >
            <div className="grid grid-cols-4 gap-0.5 pb-1 border-b border-[var(--ring-subtle)]">
              {[
                ['뒤로', ArrowLeft, () => showToast('이전 기록이 없습니다.')],
                ['앞으로', ArrowRight, () => showToast('다음 기록이 없습니다.')],
                ['새로고침', RotateCw, () => handleRefresh()],
                [
                  '링크 복사',
                  Copy,
                  () => {
                    navigator.clipboard?.writeText(tab.url || '').catch(() => {});
                    showToast('링크를 복사했습니다.');
                  },
                ],
              ].map(([label, Icon, fn]) => (
                <button
                  key={label}
                  title={label}
                  onClick={() => {
                    setContextMenu(null);
                    fn();
                  }}
                  className="h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              ))}
            </div>

            <button
              onClick={() => {
                setContextMenu(null);
                handleNewTab({ title: tab.title, domain: tab.domain, url: tab.url });
              }}
              className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>새 탭에서 열기</span>
            </button>
            <button
              onClick={() => {
                setContextMenu(null);
                void bindings?.onOpenPreview?.(tab.url);
                setMiniPreview({ title: tab.title, domain: tab.domain, url: tab.url });
              }}
              className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>미니 프리뷰로 열기</span>
            </button>
            <button
              onClick={() => handleToggleSplitMode()}
              className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
            >
              <Columns className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
              <span>{splitTabId ? '화면 분할 닫기' : '화면 분할'}</span>
            </button>

            <div className="pt-1 border-t border-[var(--ring-subtle)] space-y-0.5">
              <button
                onClick={() => handleToggleTranslate(tab.id)}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <Languages className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>{tab.translated ? '원문 보기' : '페이지 번역'}</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  if (readerTabId === tab.id) {
                    void bindings?.onCloseReader?.();
                    setReaderTabId(null);
                  } else {
                    void bindings?.onOpenReader?.(tab.id);
                    setReaderTabId(tab.id);
                  }
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <BookOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>{readerTabId === tab.id ? '리더 모드 종료' : '리더 모드'}</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  setAiStage('command');
                  activateAiMode('');
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>AI에게 묻기</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  setCapturePane(pane);
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <Crop className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>영역 캡처해서 AI에게 묻기</span>
              </button>
            </div>

            <div className="pt-1 border-t border-[var(--ring-subtle)] space-y-0.5">
              {contextMenu.isOnImage && (
                <button
                  onClick={() => {
                    setContextMenu(null);
                    showToast('이미지를 다운로드 폴더에 저장했습니다.');
                  }}
                  className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  <span>이미지 저장</span>
                </button>
              )}
              <button
                onClick={() => {
                  setContextMenu(null);
                  showToast('페이지를 HTML 파일로 저장했습니다.');
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Save className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  <span>페이지 저장</span>
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+S</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  showToast('인쇄 미리보기를 준비했습니다.');
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Printer className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  <span>인쇄</span>
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+P</span>
              </button>
              <button
                onClick={() => {
                  setContextMenu(null);
                  showToast(`외부 기본 브라우저로 ${tab.domain}을(를) 열었습니다.`);
                }}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>외부 브라우저로 열기</span>
              </button>
              <button
                onClick={() => openInternalTab('settings')}
                className="w-full h-7 px-2.5 rounded-lg flex items-center gap-2.5 hover:bg-[var(--bg-subtle)]"
              >
                <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>설정</span>
              </button>
            </div>
          </div>
        )}
      </section>
    );
  };

  // 플로팅 AI 컨테이너 너비 (450ms 단일 컨테이너 유체 모핑)
  const aiContainerWidth =
    aiStage === 'status' ? 290 : aiStage === 'result' ? 430 : cmdAiMode ? 580 : 540;

  const aiPositionStyle = aiPos
    ? { left: aiPos.x, top: aiPos.y, transform: 'none' }
    : { left: '50%', top: aiStage === 'status' ? 18 : 72, transform: 'translateX(-50%)' };

  const isResultReceded = aiStage === 'result' && !resultFocused;

  return (
    <div
      style={{
        ...themeVars,
        fontFamily: '"Pretendard Variable", "Inter", -apple-system, sans-serif',
      }}
      onClick={() => {
        setContextMenu(null);
        setDockMoreOpen(false);
        setMentionMenuOpen(false);
      }}
      className="h-screen w-screen overflow-hidden flex flex-col bg-[var(--bg-frame)] text-[var(--text-primary)] select-none"
    >
      {/* 전역 커스텀 스크롤바(화살표 제거) + 인라인 칩 스타일 + 튜닝된 6종 애니메이션 */}
      <style>{`
        .glance-root * {
          scrollbar-width: thin;
          scrollbar-color: rgba(113, 113, 110, 0.32) transparent;
        }
        .glance-root *::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        .glance-root *::-webkit-scrollbar-button {
          display: none;
          width: 0;
          height: 0;
        }
        .glance-root *::-webkit-scrollbar-track {
          background: transparent;
        }
        .glance-root *::-webkit-scrollbar-thumb {
          background-color: rgba(113, 113, 110, 0.28);
          border-radius: 9999px;
        }
        /* 인라인 칩 (contentEditable 내부) */
        .glance-inline-chip {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          height: 22px;
          padding: 0 7px;
          margin: 1px 2px;
          border-radius: 9999px;
          font-size: 11.5px;
          font-weight: 500;
          line-height: 1;
          vertical-align: middle;
          user-select: none;
          background: var(--bg-subtle);
          color: var(--text-primary);
          box-shadow: inset 0 0 0 1px var(--ring-subtle);
        }
        .glance-chip-plan {
          background: rgba(37, 99, 235, 0.14);
          color: var(--accent-signal);
          box-shadow: inset 0 0 0 1px rgba(37, 99, 235, 0.32);
        }
        .glance-chip-capture {
          background: rgba(37, 99, 235, 0.1);
          color: var(--accent-signal);
          box-shadow: inset 0 0 0 1px rgba(37, 99, 235, 0.28);
        }
        .glance-chip-remove {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 14px;
          height: 14px;
          border-radius: 9999px;
          font-size: 12px;
          opacity: 0.65;
          cursor: pointer;
          transition: opacity 120ms, background 120ms;
        }
        .glance-chip-remove:hover {
          opacity: 1;
          background: rgba(0, 0, 0, 0.08);
        }
        .glance-optical-frame {
          position: relative;
          border-radius: 10px;
          border: 1.5px solid rgba(37, 99, 235, 0.88);
          box-shadow:
            inset 0 0 0 1px rgba(255, 255, 255, 0.45),
            0 0 14px 1px rgba(37, 99, 235, 0.24),
            0 0 26px 4px rgba(37, 99, 235, 0.12);
        }
        @keyframes glanceLockOn {
          0% { transform: scale(1.03); opacity: 0.55; }
          100% { transform: scale(1); opacity: 1; }
        }
        .glance-lock-on {
          animation: glanceLockOn 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @keyframes glanceOpticalPulse {
          0%, 100% { border-color: rgba(37, 99, 235, 0.78); }
          50% { border-color: rgba(37, 99, 235, 0.98); }
        }
        .glance-optical-pulse {
          animation: glanceOpticalPulse 2.4s ease-in-out infinite;
        }
        /* 800ms 광학 엣지 스윕 + 300ms 잔광 페이드 */
        @keyframes glanceSweep {
          0% { transform: rotate(0deg); opacity: 1; }
          73% { transform: rotate(360deg); opacity: 0.95; }
          100% { transform: rotate(360deg); opacity: 0; }
        }
        .glance-perimeter-sweep::before {
          content: "";
          position: absolute;
          inset: -120%;
          background: conic-gradient(from 0deg, transparent 0deg, transparent 265deg, #2563EB 340deg, rgba(255,255,255,0.92) 360deg);
          animation: glanceSweep 1100ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
          pointer-events: none;
        }
        @keyframes glanceShimmer {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(200%); }
        }
        .glance-top-shimmer {
          animation: glanceShimmer 1.8s linear infinite;
        }
        /* 340ms 수직 롤링 티커 */
        @keyframes glanceTickerIn {
          0% { transform: translateY(12px); opacity: 0; }
          100% { transform: translateY(0); opacity: 1; }
        }
        .glance-ticker-in {
          animation: glanceTickerIn 340ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        /* 60ms 간격 칩 캐스케이드 */
        @keyframes glanceChipCascade {
          0% { transform: translateY(8px); opacity: 0; }
          100% { transform: translateY(0); opacity: 1; }
        }
        .glance-chip-cascade {
          opacity: 0;
          animation: glanceChipCascade 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        /* 550ms 2겹 코발트 클릭 파동 */
        @keyframes glanceRipple {
          0% { transform: translate(-50%, -50%) scale(0.25); opacity: 0.95; }
          100% { transform: translate(-50%, -50%) scale(2.6); opacity: 0; }
        }
        .glance-ripple-1 {
          animation: glanceRipple 550ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .glance-ripple-2 {
          animation: glanceRipple 620ms cubic-bezier(0.22, 1, 0.36, 1) 110ms forwards;
        }
        /* 320ms 커서 도킹 스냅 */
        @keyframes glancePopoverSnap {
          0% { transform: scale(0.9); opacity: 0; }
          100% { transform: scale(1); opacity: 1; }
        }
        .glance-popover-snap {
          transform-origin: top left;
          animation: glancePopoverSnap 320ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        /* 280ms 광학 페이드 스트리밍 */
        @keyframes glanceSoftStream {
          0% { filter: blur(2px); opacity: 0; transform: translateY(4px); }
          100% { filter: blur(0px); opacity: 1; transform: translateY(0); }
        }
        .glance-soft-stream {
          opacity: 0;
          animation: glanceSoftStream 280ms ease-out forwards;
        }
        ${activeBoostCss}
      `}</style>

      {/* 풀 블리드 100% 웹 스테이지 */}
      <div ref={mainStageRef} className="glance-root flex-1 flex min-h-0 relative">
        {splitTabId && rightTab ? (
          <>
            {renderWebViewPane('left', leftTab, { width: `${splitRatio}%`, flexShrink: 0 })}
            <div
              onMouseDown={() => setIsSplitResizing(true)}
              title="드래그하여 분할 비율 조절"
              className="w-1.5 bg-[var(--bg-frame)] flex items-center justify-center cursor-col-resize group shrink-0"
            >
              <div
                className={`w-[2px] h-10 rounded-full transition-all ${
                  isSplitResizing
                    ? 'h-20 bg-[var(--accent-signal)]'
                    : 'bg-transparent group-hover:bg-[var(--text-muted)]/50'
                }`}
              />
            </div>
            {renderWebViewPane('right', rightTab, { flex: 1 })}
          </>
        ) : (
          renderWebViewPane('left', leftTab, { flex: 1 })
        )}

        {/* 비주얼 탭 스위처 (세로 스택 + 2축 Ctrl+Tab 방안 A) */}
        {tabSwitcherOpen && (
          <TabSwitcherOverlay
            tabs={tabs}
            groups={groups}
            closedTabs={closedTabs}
            activeTabId={activeTabId}
            splitTabId={splitTabId}
            thumbnails={tabThumbnails}
            openedViaCtrlTab={switcherViaCtrlTab}
            onSelectTab={(id) => {
              assignActivePaneTab(id);
              setTabSwitcherOpen(false);
              setSwitcherViaCtrlTab(false);
            }}
            onOpenInSplit={(id) => handleToggleSplitMode(id)}
            onCloseTab={handleCloseTab}
            onTogglePinTab={(id) => {
              void bindings?.onTogglePinTab?.(id);
              setTabs((prev) =>
                prev.map((t) =>
                  t.id === id ? { ...t, pinned: !t.pinned, groupId: !t.pinned ? null : t.groupId } : t
                )
              );
            }}
            onToggleMuteTab={(id) => {
              void bindings?.onToggleMuteTab?.(id);
              setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, muted: !t.muted } : t)));
            }}
            onAssignTabGroup={(tabId, groupId) => {
              void bindings?.onAssignTabGroup?.(tabId, groupId);
              setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, groupId } : t)));
            }}
            onCreateGroup={() => {
              const id = `grp-${Date.now()}`;
              const nextName = `새 그룹 ${groups.length + 1}`;
              void bindings?.onUpsertGroup?.({ name: nextName, color: '#D97706' });
              setGroups((prev) => [
                ...prev,
                {
                  id,
                  name: nextName,
                  color: '#D97706',
                  isCollapsed: false,
                  lastActiveTabId: null,
                },
              ]);
            }}
            onUpdateGroup={(id, name, color) => {
              void bindings?.onUpsertGroup?.({ id, name, color });
              setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, name, color } : g)));
            }}
            onDeleteGroup={(id) => {
              void bindings?.onDeleteGroup?.(id);
              setGroups((prev) => prev.filter((g) => g.id !== id));
              setTabs((prev) => prev.map((t) => (t.groupId === id ? { ...t, groupId: null } : t)));
            }}
            onToggleGroupCollapse={(id) => {
              const target = groups.find((g) => g.id === id);
              if (target) {
                void bindings?.onUpsertGroup?.({
                  id,
                  name: target.name,
                  color: target.color,
                  isCollapsed: !target.isCollapsed,
                });
              }
              setGroups((prev) =>
                prev.map((g) => (g.id === id ? { ...g, isCollapsed: !g.isCollapsed } : g))
              );
            }}
            onReopenClosedTab={handleReopenClosedTab}
            onNewTab={() => handleNewTab()}
            onDismiss={() => {
              setTabSwitcherOpen(false);
              setSwitcherViaCtrlTab(false);
            }}
          />
        )}

        {/* 하단 독 자동 숨김 핫존 */}
        {dockAutoHide && !tabSwitcherOpen && (
          <div onMouseEnter={revealDockNow} className="absolute bottom-0 left-0 right-0 h-4 z-30" />
        )}

        {/* ==================== 하단 플로팅 컨트롤 독 & 인라인 자동완성 (1-A) ==================== */}
        <div
          onMouseEnter={revealDockNow}
          onMouseLeave={scheduleDockHide}
          style={{
            transition: 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out',
          }}
          className={`absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center ${
            dockVisible
              ? 'translate-y-0 opacity-100 pointer-events-auto'
              : 'translate-y-[calc(100%+24px)] opacity-0 pointer-events-none'
          }`}
        >
          {/* 1-A: 반전 다크 상향 추천 리스트 */}
          {dockExpanded && autocompleteData.list.length > 0 && (
            <div
              onMouseDown={(e) => e.preventDefault()}
              className="mb-2 w-[360px] sm:w-[420px] p-1.5 rounded-2xl bg-[var(--bg-dock)] text-[var(--text-on-dock)] shadow-2xl space-y-0.5"
            >
              {autocompleteData.list.map((item, idx) => (
                <button
                  key={item.id}
                  onMouseEnter={() => setSuggestionIdx(idx)}
                  onClick={() => {
                    if (item.tabId) {
                      assignActivePaneTab(item.tabId);
                      setDockExpanded(false);
                    } else {
                      navigateToUrl(item.url);
                    }
                  }}
                  className={`w-full px-3 h-9 rounded-xl flex items-center justify-between gap-2.5 text-left transition-colors ${
                    idx === suggestionIdx ? 'bg-white/15' : 'hover:bg-white/10'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    {item.kind === '열린 탭' ? (
                      <Globe className="w-3.5 h-3.5 opacity-60 shrink-0" strokeWidth={1.5} />
                    ) : item.kind === '북마크' ? (
                      <Bookmark className="w-3.5 h-3.5 opacity-60 shrink-0" strokeWidth={1.5} />
                    ) : item.kind === '기록' ? (
                      <Clock className="w-3.5 h-3.5 opacity-60 shrink-0" strokeWidth={1.5} />
                    ) : (
                      <Search className="w-3.5 h-3.5 opacity-60 shrink-0" strokeWidth={1.5} />
                    )}
                    <span className="text-[12px] font-medium truncate">{item.title}</span>
                  </div>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 opacity-75 shrink-0">
                    {item.kind}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* 더보기 팝오버 메뉴 */}
          {dockMoreOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mb-2 self-end w-52 p-1.5 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5 text-[12px]"
            >
              <button
                onClick={() => {
                  setDockMoreOpen(false);
                  handleNewTab();
                }}
                className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Plus className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  새 탭
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+T</span>
              </button>
              <button
                onClick={() => {
                  setDockMoreOpen(false);
                  setAiStage('command');
                  setCmdAiMode(false);
                }}
                className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Command className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  커맨드 바 · AI
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+K</span>
              </button>
              <button
                onClick={() => handleToggleSplitMode()}
                className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Columns className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  화면 분할
                </span>
                {splitTabId && <Check className="w-3.5 h-3.5" strokeWidth={1.5} />}
              </button>
              <button
                onClick={() => {
                  setDockMoreOpen(false);
                  handleReopenClosedTab();
                }}
                className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Undo2 className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  닫은 탭 복구
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">⇧Ctrl+T</span>
              </button>
              <button
                onClick={() => openInternalTab('downloads')}
                className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  다운로드
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+J</span>
              </button>
              <button
                onClick={() => {
                  setDockMoreOpen(false);
                  if (activeTab.url) void bindings?.onOpenExternal?.(activeTab.url);
                  showToast(`외부 기본 브라우저로 ${activeTab.domain}을(를) 열었습니다.`);
                }}
                className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2 hover:bg-[var(--bg-subtle)]"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                <span>외부 브라우저로 열기</span>
              </button>
              <button
                onClick={() => {
                  setDockMoreOpen(false);
                  const nextPinned = !pinned;
                  void bindings?.onToggleAlwaysOnTop?.(nextPinned);
                  setPinned(nextPinned);
                }}
                className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Pin className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  항상 위에 고정
                </span>
                {pinned && <Check className="w-3.5 h-3.5" strokeWidth={1.5} />}
              </button>
              <div className="pt-1 border-t border-[var(--ring-subtle)]">
                <button
                  onClick={() => openInternalTab('settings')}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2 hover:bg-[var(--bg-subtle)]"
                >
                  <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  <span>설정</span>
                </button>
              </div>
            </div>
          )}

          {/* 페이지 내 찾기 (Ctrl+F) 인라인 바 */}
          {findBarOpen && (
            <div
              data-testid="find-in-page-bar"
              className="mb-2 flex items-center gap-2 rounded-full bg-[var(--bg-dock)] px-3 py-1.5 text-xs text-[var(--text-on-dock)] shadow-lg"
            >
              <input
                type="text"
                value={findQuery}
                onChange={(e) => {
                  const q = e.target.value;
                  setFindQuery(q);
                  if (q.trim()) void bindings?.onFindInPage?.(activeTabId, q, true);
                }}
                placeholder="페이지 내 찾기..."
                className="w-40 bg-transparent text-xs outline-none placeholder:text-white/50"
              />
              {bindings?.findResult && bindings.findResult.tabId === activeTabId && (
                <span className="text-[11px] opacity-80">
                  {bindings.findResult.activeMatch}/{bindings.findResult.totalMatches}
                </span>
              )}
              <button
                type="button"
                onClick={() => void bindings?.onFindInPage?.(activeTabId, findQuery, false)}
                className="rounded px-1.5 py-0.5 hover:bg-white/10"
              >
                이전
              </button>
              <button
                type="button"
                onClick={() => void bindings?.onFindInPage?.(activeTabId, findQuery, true)}
                className="rounded px-1.5 py-0.5 hover:bg-white/10"
              >
                다음
              </button>
              <button
                type="button"
                onClick={() => setFindBarOpen(false)}
                className="rounded px-1.5 py-0.5 hover:bg-white/10"
              >
                닫기
              </button>
            </div>
          )}

          {/* 반전 고대비 알약형 독 */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="h-10 px-2 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] shadow-xl flex items-center gap-1"
          >
            <button
              onClick={() => {
                if (bindings?.isTauri) void bindings?.onHistoryAction?.(activeTabId, 'back');
                else showToast('이전 기록이 없습니다.');
              }}
              className="w-7 h-7 rounded-full flex items-center justify-center opacity-70 hover:opacity-100"
              title="뒤로"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
            <button
              onClick={() => {
                if (bindings?.isTauri) void bindings?.onHistoryAction?.(activeTabId, 'forward');
                else showToast('다음 기록이 없습니다.');
              }}
              className="w-7 h-7 rounded-full flex items-center justify-center opacity-70 hover:opacity-100"
              title="앞으로"
            >
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>

            {dockExpanded ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (suggestionIdx >= 0 && autocompleteData.list[suggestionIdx]) {
                    const pick = autocompleteData.list[suggestionIdx];
                    if (pick.tabId) {
                      assignActivePaneTab(pick.tabId);
                      setDockExpanded(false);
                    } else {
                      navigateToUrl(pick.url);
                    }
                  } else {
                    navigateToUrl(addressDraft + autocompleteData.ghostSuffix);
                  }
                }}
                className="relative flex items-center px-1"
              >
                <div className="relative w-64 sm:w-80 h-7 rounded-full bg-white/15 flex items-center px-3 overflow-hidden">
                  <div className="absolute inset-0 px-3 flex items-center pointer-events-none text-[12px] tracking-[-0.01em] whitespace-pre overflow-hidden">
                    <span className="invisible">{addressDraft}</span>
                    <span className="opacity-40">{autocompleteData.ghostSuffix}</span>
                  </div>
                  <input
                    ref={addressInputRef}
                    type="text"
                    value={addressDraft}
                    onChange={(e) => {
                      setAddressDraft(e.target.value);
                      setSuggestionIdx(-1);
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === 'Tab' || e.key === 'ArrowRight') && autocompleteData.ghostSuffix) {
                        e.preventDefault();
                        setAddressDraft((v) => v + autocompleteData.ghostSuffix);
                      } else if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setSuggestionIdx((i) => Math.min(autocompleteData.list.length - 1, i + 1));
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setSuggestionIdx((i) => Math.max(-1, i - 1));
                      }
                    }}
                    onBlur={() => setDockExpanded(false)}
                    placeholder="URL 입력 또는 검색"
                    className="relative z-10 w-full bg-transparent text-[12px] tracking-[-0.01em] text-[var(--text-on-dock)] placeholder:opacity-50 focus:outline-none select-text"
                  />
                </div>
              </form>
            ) : (
              <div
                onMouseEnter={() => setDomainHovered(true)}
                onMouseLeave={() => setDomainHovered(false)}
                className="flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-full hover:bg-white/10 transition-colors"
              >
                <button
                  onClick={() => {
                    setDockExpanded(true);
                    setTimeout(() => {
                      addressInputRef.current?.focus();
                      addressInputRef.current?.select();
                    }, 20);
                  }}
                  className="inline-flex items-center h-6 text-[12px] font-medium leading-none tracking-[-0.01em] max-w-[175px]"
                >
                  <span className="truncate">{activeTab.domain || 'URL 입력'}</span>
                </button>

                {activeTab.translated && (
                  <button
                    onClick={() => handleToggleTranslate(activeTabId)}
                    className="inline-flex items-center h-5 px-1.5 rounded bg-white/15 text-[10.5px] leading-none font-medium hover:bg-white/25"
                  >
                    원문
                  </button>
                )}

                <div className="w-6 h-6 flex items-center justify-center shrink-0">
                  <button
                    onClick={() => (isLoadingPage ? setIsLoadingPage(false) : handleRefresh())}
                    title={isLoadingPage ? '중지' : '새로고침'}
                    className={`w-5 h-5 rounded-full flex items-center justify-center transition-opacity duration-150 ${
                      domainHovered || isLoadingPage
                        ? 'opacity-80 hover:opacity-100 pointer-events-auto'
                        : 'opacity-0 pointer-events-none'
                    }`}
                  >
                    {isLoadingPage ? (
                      <X className="w-3 h-3" strokeWidth={1.75} />
                    ) : (
                      <RotateCw className="w-3 h-3" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>
            )}

            <button
              onClick={() => {
                setAiStage((s) => (s === 'command' ? 'closed' : 'command'));
                setCmdAiMode(false);
              }}
              title="커맨드 바 · AI (Ctrl+K)"
              className="h-6 px-2 rounded-full bg-white/10 hover:bg-white/20 text-[10.5px] font-mono inline-flex items-center gap-1 transition-colors"
            >
              <Command className="w-3 h-3" strokeWidth={1.5} />
              <span>K</span>
            </button>

            <button
              onClick={() => {
                setSwitcherViaCtrlTab(false);
                setTabSwitcherOpen(true);
              }}
              title="탭 스위처 (Ctrl+Tab)"
              className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-white/10"
            >
              <span className="w-[18px] h-[18px] rounded-[5px] border-[1.5px] border-current flex items-center justify-center text-[10.5px] font-semibold leading-none">
                {tabs.length}
              </span>
            </button>

            {(activeDownload || typeof bindings?.dockDownloadProgress === 'number') && (
              <button
                onClick={() => openInternalTab('downloads')}
                title={`다운로드 중 ${
                  typeof bindings?.dockDownloadProgress === 'number'
                    ? Math.round(bindings.dockDownloadProgress * 100)
                    : activeDownload?.progress ?? 0
                }%`}
                className="w-7 h-7 rounded-full flex items-center justify-center"
              >
                <svg className="w-4 h-4 -rotate-90" viewBox="0 0 20 20">
                  <circle
                    cx="10"
                    cy="10"
                    r="7"
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity="0.25"
                    strokeWidth="2"
                  />
                  <circle
                    cx="10"
                    cy="10"
                    r="7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeDasharray={44}
                    strokeDashoffset={
                      44 -
                      44 *
                        (typeof bindings?.dockDownloadProgress === 'number'
                          ? bindings.dockDownloadProgress
                          : (activeDownload?.progress ?? 0) / 100)
                    }
                  />
                </svg>
              </button>
            )}

            <button
              onClick={() => setDockMoreOpen((v) => !v)}
              title="더보기"
              className="w-7 h-7 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-white/10"
            >
              <MoreHorizontal className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================
          v8.5 핵심: 단일 컨테이너 유체 모핑 투명 플로팅 AI 오버레이
          (Ctrl+K 커맨드 바 -> 플랜/인터뷰 -> 축소형 상태 표시줄 -> 마크다운 결과)
         ======================================================================== */}
      {aiStage !== 'closed' && (
        <div
          ref={aiContainerRef}
          onClick={(e) => e.stopPropagation()}
          style={{
            ...aiPositionStyle,
            width: aiContainerWidth,
            maxWidth: 'calc(100vw - 24px)',
            opacity: isResultReceded ? 0.1 : 1,
            transform: isResultReceded
              ? `${aiPos ? '' : 'translateX(-50%) '}scale(0.985)`
              : aiPos
              ? 'scale(1)'
              : 'translateX(-50%) scale(1)',
            transition: isDraggingAi
              ? 'none'
              : 'width 450ms cubic-bezier(0.22, 1, 0.36, 1), opacity 360ms ease-out, transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className={`fixed z-40 ${isResultReceded ? 'pointer-events-none' : 'pointer-events-auto'}`}
        >
          {/* (c) 축소형 상태 표시줄 (+ 플랜 실행 중 실시간 체크리스트 드롭다운) */}
          {aiStage === 'status' && (
            <div className="relative rounded-2xl bg-[var(--bg-dock)] text-[var(--text-on-dock)] shadow-2xl overflow-hidden">
              <div className="absolute top-0 inset-x-0 h-[1.5px] overflow-hidden bg-white/10">
                <div className="w-1/2 h-full bg-gradient-to-r from-transparent via-[#3B82F6] to-transparent glance-top-shimmer" />
              </div>

              <div
                onMouseDown={handleDragAiStart}
                className="h-9 px-3 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-[#3B82F6] animate-pulse shrink-0" />
                  <div className="overflow-hidden h-5 flex items-center min-w-0">
                    <span
                      key={statusStep.key}
                      className="text-[12px] font-medium truncate glance-ticker-in"
                    >
                      {statusStep.text}
                    </span>
                  </div>
                </div>

                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  className="flex items-center gap-1 shrink-0"
                >
                  {isRunningPlan && (
                    <button
                      onClick={() => setStatusChecklistOpen((v) => !v)}
                      title="실행 계획 체크리스트"
                      className="h-6 px-1.5 rounded-full bg-white/10 hover:bg-white/20 text-[10.5px] inline-flex items-center gap-0.5"
                    >
                      <ListChecks className="w-3 h-3" strokeWidth={1.5} />
                      {statusChecklistOpen ? (
                        <ChevronUp className="w-3 h-3" strokeWidth={1.5} />
                      ) : (
                        <ChevronDown className="w-3 h-3" strokeWidth={1.5} />
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => handleAbortAi('상태 표시줄에서 AI 작업을 중단했습니다.')}
                    className="h-6 px-2 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-medium"
                  >
                    중단
                  </button>
                </div>
              </div>

              {isRunningPlan && statusChecklistOpen && (
                <div className="px-3 pb-2.5 pt-1 border-t border-white/10 space-y-1.5 text-[11px]">
                  {planSteps
                    .filter((s) => s.enabled)
                    .map((step, idx) => (
                      <div key={step.id} className="flex items-center gap-2">
                        <span
                          className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] font-semibold shrink-0 ${
                            step.status === 'done'
                              ? 'bg-[#3B82F6] text-white'
                              : step.status === 'active'
                              ? 'bg-white text-[#141413]'
                              : 'bg-white/15 text-white/60'
                          }`}
                        >
                          {step.status === 'done' ? <Check className="w-2.5 h-2.5" strokeWidth={2} /> : idx + 1}
                        </span>
                        <span
                          className={`truncate ${
                            step.status === 'done'
                              ? 'line-through opacity-55'
                              : step.status === 'active'
                              ? 'font-semibold opacity-100'
                              : 'opacity-70'
                          }`}
                        >
                          {step.label}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* (d) 컴팩트 마크다운 결과 오버레이 (+ ErrorOrAborted 부분 응답·플랜 상태·복구 액션) */}
          {aiStage === 'result' && resultContent && (
            <div className="rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl overflow-hidden backdrop-blur-md">
              <div
                onMouseEnter={() => setResultFocused(true)}
                onMouseDown={handleDragAiStart}
                className="pointer-events-auto h-9 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--ring-subtle)] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                  {errorOrAborted && (
                    <AlertCircle
                      className="w-3.5 h-3.5 text-[var(--status-danger)] shrink-0"
                      strokeWidth={1.75}
                    />
                  )}
                  <span className="text-[11.5px] font-semibold truncate">{resultContent.title}</span>
                </div>
                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  className="flex items-center gap-1 shrink-0"
                >
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(resultContent.blocks.join('\n\n')).catch(() => {});
                      showToast('결과를 복사했습니다.');
                    }}
                    title="복사"
                    className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <Copy className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                  <button
                    onClick={handleResetAiConversation}
                    title="새 대화"
                    className="h-6 px-2 rounded-md text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    새 대화
                  </button>
                  <button
                    onClick={() => {
                      setErrorOrAborted(null);
                      setAiStage('closed');
                    }}
                    title="닫기"
                    className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              <div
                onMouseDown={() => setResultFocused(true)}
                className={`p-4 max-h-[340px] overflow-y-auto space-y-3 select-text ${
                  isResultReceded ? 'pointer-events-none' : 'pointer-events-auto'
                }`}
              >
                {resultContent.visionSwitched && (
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    화면 분석 모드로 전환됨
                  </div>
                )}

                {/* 이미 출력된 부분 응답 유지 */}
                <div className="space-y-2">
                  {resultContent.blocks.map((line, idx) => (
                    <p
                      key={idx}
                      style={{ animationDelay: `${idx * 90}ms` }}
                      className="text-[13px] leading-[1.65] text-[var(--text-primary)]/90 glance-soft-stream"
                    >
                      {line}
                    </p>
                  ))}
                </div>

                {/* 플랜 실행 중 중단/오류 시 단계별 진행 상태 유지 */}
                {errorOrAborted && isRunningPlan && (
                  <div className="p-2.5 rounded-lg bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-1.5 text-[11.5px]">
                    <div className="text-[10.5px] font-semibold text-[var(--text-muted)]">
                      플랜 진행 상태
                    </div>
                    {planSteps
                      .filter((s) => s.enabled)
                      .map((step, idx) => (
                        <div key={step.id} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-4 h-4 rounded-full flex items-center justify-center text-[9.5px] font-semibold shrink-0 ${
                                step.status === 'done'
                                  ? 'bg-[var(--accent-signal)] text-white'
                                  : step.status === 'stopped'
                                  ? 'bg-[var(--status-danger)] text-white'
                                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                              }`}
                            >
                              {step.status === 'done' ? (
                                <Check className="w-2.5 h-2.5" strokeWidth={2} />
                              ) : step.status === 'stopped' ? (
                                <X className="w-2.5 h-2.5" strokeWidth={2} />
                              ) : (
                                idx + 1
                              )}
                            </span>
                            <span
                              className={`truncate ${
                                step.status === 'done'
                                  ? 'line-through text-[var(--text-muted)]'
                                  : step.status === 'stopped'
                                  ? 'font-medium text-[var(--status-danger)]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {step.label}
                            </span>
                          </div>
                          {step.status === 'stopped' && (
                            <span className="font-mono text-[10px] text-[var(--status-danger)] shrink-0">
                              {step.id}
                            </span>
                          )}
                        </div>
                      ))}
                  </div>
                )}

                {/* ErrorOrAborted 복구 배너 (stoppedStepId + 평문 사유 + 원인별 액션 버튼) */}
                {errorOrAborted && (
                  <div className="p-3 rounded-lg bg-[var(--status-danger)]/[0.07] ring-1 ring-inset ring-[var(--status-danger)]/25 space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-[var(--status-danger)]">
                          멈춘 단계: {errorOrAborted.stoppedStepLabel}
                        </span>
                        {errorOrAborted.stoppedStepId && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-muted)]">
                            {errorOrAborted.stoppedStepId}
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] leading-relaxed text-[var(--text-primary)]/90">
                        {errorOrAborted.reason}
                      </p>
                    </div>

                    <div className="flex items-center justify-end gap-1.5">
                      {(errorOrAborted.kind === 'transient' || errorOrAborted.kind === 'aborted') && (
                        <button
                          onClick={() => {
                            setErrorOrAborted(null);
                            if (lastRunRef.current) lastRunRef.current();
                            else setAiStage('command');
                          }}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" strokeWidth={1.75} />
                          <span>재시도</span>
                        </button>
                      )}

                      {errorOrAborted.kind === 'auth_401' && (
                        <button
                          onClick={() => {
                            setErrorOrAborted(null);
                            setAiStage('closed');
                            openInternalTab('settings');
                          }}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1"
                        >
                          <Settings className="w-3 h-3" strokeWidth={1.75} />
                          <span>설정 열기</span>
                        </button>
                      )}

                      {errorOrAborted.kind === 'context_overflow' && (
                        <button
                          onClick={handleResetAiConversation}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1"
                        >
                          <span>새 대화</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-[var(--ring-subtle)] flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                  <span>바깥 클릭 시 10% 투명 · 뒤쪽 화면 직접 조작</span>
                  <span className="font-mono">후속 질문: Ctrl+K</span>
                </div>
              </div>
            </div>
          )}

          {/* (a) 플로팅 커맨드 바 / 멀티라인 AI 에디터 / (b) 플랜 프리뷰 / 인라인 인터뷰 */}
          {(aiStage === 'command' || aiStage === 'plan' || aiStage === 'interview') && (
            <div
              key={cmdAiMode ? `ai-box-${aiSweepKey}` : 'search-box'}
              className={`relative p-[1.5px] rounded-xl overflow-visible shadow-2xl ${
                cmdAiMode ? 'bg-[var(--accent-signal)]/35' : 'bg-[var(--ring-subtle)]'
              }`}
            >
              {/* 800ms 광학 엣지 스윕 전용 클립 레이어 */}
              {cmdAiMode && (
                <div className="absolute inset-0 rounded-xl overflow-hidden pointer-events-none glance-perimeter-sweep" />
              )}

              <div className="relative rounded-[10.5px] bg-[var(--bg-surface)] overflow-visible">
                {/* API 키 미설정 안내 배너 */}
                {cmdAiMode && !apiConfigured && (
                  <div className="px-3.5 py-2 rounded-t-[10.5px] bg-[var(--status-danger)]/10 border-b border-[var(--ring-subtle)] flex items-center justify-between gap-2 text-[12px]">
                    <span className="text-[var(--status-danger)] font-medium">
                      API 키가 설정되지 않았습니다.
                    </span>
                    <button
                      onClick={() => {
                        openInternalTab('settings');
                        setAiStage('closed');
                      }}
                      className="h-6 px-2.5 rounded-md bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11px] font-medium"
                    >
                      설정 열기
                    </button>
                  </div>
                )}

                {/* 검색 모드 (1줄) vs AI 모드 (제미나이형 멀티라인 인라인 칩 에디터) */}
                {!cmdAiMode ? (
                  <div className="h-12 px-3 flex items-center gap-2">
                    <div
                      onMouseDown={handleDragAiStart}
                      title="드래그하여 이동"
                      className="p-1 -ml-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-grab active:cursor-grabbing shrink-0"
                    >
                      <GripVertical className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </div>
                    <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                    <input
                      ref={cmdInputRef}
                      type="text"
                      value={cmdQuery}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v.startsWith('? ')) {
                          activateAiMode(v.slice(2));
                        } else {
                          setCmdQuery(v);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Tab') {
                          e.preventDefault();
                          activateAiMode(cmdQuery);
                          return;
                        }
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setCmdSelectedIdx((i) =>
                            Math.min(Math.max(0, commandSearchItems.length - 1), i + 1)
                          );
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setCmdSelectedIdx((i) => Math.max(0, i - 1));
                        } else if (e.key === 'Enter' && commandSearchItems[cmdSelectedIdx]) {
                          e.preventDefault();
                          handleExecuteCommandItem(commandSearchItems[cmdSelectedIdx]);
                        }
                      }}
                      placeholder="탭, 북마크, 명령 검색... (Tab 또는 ? 로 AI 모드)"
                      className="flex-1 bg-transparent text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none select-text"
                    />
                    <button
                      onClick={() => activateAiMode(cmdQuery)}
                      className="h-6 px-2 rounded-md bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
                    >
                      Tab · AI
                    </button>
                  </div>
                ) : (
                  /* AI 모드: 상단 드래그 헤더 + 자동 확장 멀티라인 인라인 칩 에디터 + 고정 하단 액션 바 */
                  <div className="flex flex-col">
                    {/* 컴팩트 상단 드래그 바 */}
                    <div
                      onMouseDown={handleDragAiStart}
                      className="h-8 px-3 rounded-t-[10.5px] bg-[var(--bg-sidebar)]/70 border-b border-[var(--ring-subtle)] flex items-center justify-between cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-1.5">
                        <GripVertical className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--accent-signal)] text-white text-[10px] font-semibold">
                          <Sparkles className="w-2.5 h-2.5" strokeWidth={1.5} />
                          <span>AI</span>
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">{primaryProvider}</span>
                      </div>
                      <button
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          setCmdAiMode(false);
                          setAiStage('command');
                        }}
                        className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        검색으로 전환
                      </button>
                    </div>

                    {/* 1줄 시작 자동 확장 멀티라인 인라인 칩 에디터 (min 28px ~ max 180px) */}
                    <div className="relative px-3.5 py-2.5">
                      {!editorHasContent && (
                        <div className="absolute left-3.5 top-2.5 right-3.5 pointer-events-none text-[13.5px] leading-[1.6] text-[var(--text-muted)] truncate">
                          {isProtectedActive
                            ? '일반 대화를 입력하세요 (페이지 정보 0바이트 차단)...'
                            : '@를 입력해 plan 또는 탭을 멘션하세요... (Ctrl+Enter 줄바꿈)'}
                        </div>
                      )}

                      <div
                        ref={richEditorRef}
                        contentEditable
                        suppressContentEditableWarning
                        onInput={handleRichEditorInput}
                        onKeyDown={(e) => {
                          // 멘션 드롭다운 키보드 탐색
                          if (mentionMenuOpen && mentionItems.length > 0) {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setMentionSelectedIdx((i) => Math.min(mentionItems.length - 1, i + 1));
                              return;
                            }
                            if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setMentionSelectedIdx((i) => Math.max(0, i - 1));
                              return;
                            }
                            if (e.key === 'Enter' || e.key === 'Tab') {
                              e.preventDefault();
                              const picked = mentionItems[mentionSelectedIdx];
                              if (picked) insertInlineChip(picked.kind, picked.label);
                              return;
                            }
                          }

                          // Ctrl+Enter 줄바꿈 (\n)
                          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                            e.preventDefault();
                            document.execCommand('insertLineBreak');
                            syncEditorState();
                            return;
                          }

                          // Enter 제출
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handleSubmitAiPrompt();
                          }
                        }}
                        className="min-h-[28px] max-h-[180px] overflow-y-auto text-[13.5px] leading-[1.6] text-[var(--text-primary)] focus:outline-none select-text whitespace-pre-wrap break-words"
                      />

                      {/* @ 멘션 제미나이형 드롭다운 */}
                      {mentionMenuOpen && mentionItems.length > 0 && (
                        <div
                          onMouseDown={(e) => e.preventDefault()}
                          className="absolute left-3.5 top-full mt-1 z-50 w-72 p-1.5 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl space-y-0.5"
                        >
                          {mentionItems.map((m, idx) => (
                            <button
                              key={m.id}
                              onMouseEnter={() => setMentionSelectedIdx(idx)}
                              onClick={() => insertInlineChip(m.kind, m.label)}
                              className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ${
                                idx === mentionSelectedIdx
                                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                                  : 'hover:bg-[var(--bg-subtle)]/60'
                              }`}
                            >
                              <div className="min-w-0 flex items-center gap-2">
                                {m.kind === 'plan' ? (
                                  <ListChecks
                                    className="w-3.5 h-3.5 text-[var(--accent-signal)] shrink-0"
                                    strokeWidth={1.75}
                                  />
                                ) : (
                                  <Globe
                                    className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0"
                                    strokeWidth={1.5}
                                  />
                                )}
                                <div className="min-w-0">
                                  <div
                                    className={`text-[12px] font-medium truncate ${
                                      m.kind === 'plan' ? 'text-[var(--accent-signal)]' : ''
                                    }`}
                                  >
                                    {m.label}
                                  </div>
                                  <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                                    {m.sub}
                                  </div>
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 빈 에디터 시 빠른 데모 칩 */}
                    {aiStage === 'command' && !editorHasContent && (
                      <div className="px-3.5 pb-2.5 flex flex-wrap gap-1.5">
                        <button
                          onClick={() => {
                            clearRichEditor();
                            insertInlineChip('plan', 'plan');
                            if (richEditorRef.current) {
                              richEditorRef.current.appendChild(
                                document.createTextNode('이메일 입력 및 수신 주기 선택해줘')
                              );
                            }
                            syncEditorState();
                          }}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          플랜 모드: 이메일 입력 및 옵션 선택
                        </button>
                        <button
                          onClick={() => handleSubmitAiPrompt('페이지 핵심 정리해줘')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          인라인 인터뷰: 페이지 핵심 정리
                        </button>
                        <button
                          onClick={() => handleSubmitAiPrompt('수신 주기 옵션 선택해줘')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          커서 선택 승인 데모
                        </button>
                        <button
                          onClick={() => simulateErrorFlow('transient')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          일시 오류 복구
                        </button>
                        <button
                          onClick={() => simulateErrorFlow('auth_401')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          인증 오류 복구
                        </button>
                        <button
                          onClick={() => simulateErrorFlow('context_overflow')}
                          className="h-6 px-2.5 rounded-full bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          대화 초과 복구
                        </button>
                      </div>
                    )}

                    {/* 고정 하단 액션 바 (칩 개수와 무관하게 1px도 밀리지 않음) */}
                    <div className="px-3 py-2 border-t border-[var(--ring-subtle)] bg-[var(--bg-sidebar)]/50 rounded-b-[10.5px] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          disabled={isProtectedActive}
                          onClick={() => {
                            setAiStage('closed');
                            setCapturePane(splitTabId ? focusedPane : 'left');
                          }}
                          className="h-7 px-2 rounded-lg text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 disabled:opacity-35"
                        >
                          <Crop className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>영역 캡처</span>
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setMentionMenuOpen((v) => !v);
                            setMentionFilter('');
                            richEditorRef.current?.focus();
                          }}
                          className="h-7 px-2 rounded-lg text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
                        >
                          <AtSign className="w-3.5 h-3.5" strokeWidth={1.5} />
                          <span>멘션</span>
                        </button>
                        <button
                          onClick={handleResetAiConversation}
                          className="h-7 px-2 rounded-lg text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          새 대화
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {activeTab.isProtected && (
                          <div className="inline-flex items-center gap-1.5 pl-2 pr-1 h-7 rounded-full bg-[var(--bg-subtle)] text-[11px]">
                            <Shield className="w-3 h-3 text-[var(--text-muted)]" strokeWidth={1.5} />
                            <span className="font-medium">
                              {protectedOneTimeAllowed ? '1회 허용됨' : '보안 보호 모드'}
                            </span>
                            {!protectedOneTimeAllowed && (
                              <button
                                onClick={() => setProtectedOneTimeAllowed(true)}
                                className="h-5 px-2 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[10.5px] font-medium"
                              >
                                1회 허용
                              </button>
                            )}
                          </div>
                        )}

                        <button
                          onClick={() => handleSubmitAiPrompt()}
                          disabled={!editorHasContent || !apiConfigured}
                          className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1 disabled:opacity-30"
                        >
                          <span>실행</span>
                          <CornerDownLeft className="w-3 h-3 opacity-75" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* (b-1) 플랜 모드 프리뷰 카드 */}
                {aiStage === 'plan' && (
                  <div className="px-4 py-3.5 border-t border-[var(--ring-subtle)] bg-[var(--bg-sidebar)]/60 rounded-b-[10.5px] space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold">
                        <ListChecks className="w-3.5 h-3.5 text-[var(--accent-signal)]" strokeWidth={1.75} />
                        <span>실행 계획 검토 — {planPrompt}</span>
                      </div>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {planSteps.filter((s) => s.enabled).length}단계 선택됨
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {planSteps.map((step, idx) => (
                        <label
                          key={step.id}
                          style={{ animationDelay: `${idx * 60}ms` }}
                          className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] cursor-pointer text-[12px] glance-chip-cascade"
                        >
                          <input
                            type="checkbox"
                            checked={step.enabled}
                            onChange={(e) =>
                              setPlanSteps((prev) =>
                                prev.map((s) =>
                                  s.id === step.id ? { ...s, enabled: e.target.checked } : s
                                )
                              )
                            }
                            className="w-3.5 h-3.5 accent-[var(--accent-signal)]"
                          />
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">
                            {idx + 1}.
                          </span>
                          <span className={step.enabled ? '' : 'line-through text-[var(--text-muted)]'}>
                            {step.label}
                          </span>
                        </label>
                      ))}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        onClick={() => {
                          setAiStage('command');
                          setTimeout(() => richEditorRef.current?.focus(), 30);
                        }}
                        className="h-7 px-3 rounded-full text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                      >
                        계획 수정
                      </button>
                      <button
                        disabled={!planSteps.some((s) => s.enabled)}
                        onClick={() => {
                          clearRichEditor();
                          startCursorActionFlow(true);
                        }}
                        className="h-7 px-3.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1 disabled:opacity-35"
                      >
                        <span>이대로 실행</span>
                        <CornerDownLeft className="w-3 h-3 opacity-75" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                )}

                {/* (b-2) 선택적 인라인 인터뷰 (3-B: 60ms 캐스케이드 + 전체 선택 후 [실행] 활성화) */}
                {aiStage === 'interview' && (
                  <div className="px-4 py-3.5 border-t border-[var(--ring-subtle)] bg-[var(--bg-sidebar)]/60 rounded-b-[10.5px] space-y-3.5">
                    <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                      "{interviewPrompt}" — 모든 항목을 선택하면 실행할 수 있습니다
                    </div>

                    {INTERVIEW_QUESTIONS.map((q, qIdx) => (
                      <div key={q.id} className="space-y-1.5">
                        <div className="text-[11.5px] text-[var(--text-muted)]">{q.question}</div>
                        <div className="flex flex-wrap gap-1.5">
                          {q.options.map((opt, oIdx) => {
                            const selected = interviewAnswers[q.id] === opt;
                            return (
                              <button
                                key={opt}
                                style={{ animationDelay: `${(qIdx * 3 + oIdx) * 60}ms` }}
                                onClick={() =>
                                  setInterviewAnswers((prev) => ({ ...prev, [q.id]: opt }))
                                }
                                className={`h-7 px-3 rounded-full text-[11.5px] font-medium transition-colors glance-chip-cascade ${
                                  selected
                                    ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                                    : 'bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    <div className="pt-1 flex items-center justify-end gap-2">
                      <button
                        onClick={() => executeResultFlow(interviewPrompt, null)}
                        className="h-7 px-3 rounded-full text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                      >
                        바로 진행
                      </button>
                      <button
                        disabled={!allInterviewAnswered}
                        onClick={() => executeResultFlow(interviewPrompt, interviewAnswers)}
                        className="h-7 px-3.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1 disabled:opacity-30"
                      >
                        <span>실행</span>
                        <CornerDownLeft className="w-3 h-3 opacity-75" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                )}

                {/* (a) 검색 결과 리스트 (검색 모드일 때만) */}
                {aiStage === 'command' && !cmdAiMode && (
                  <div className="border-t border-[var(--ring-subtle)] max-h-[300px] overflow-y-auto p-1.5 space-y-0.5 rounded-b-[10.5px]">
                    {commandSearchItems.length === 0 ? (
                      <div className="py-6 px-3 text-center space-y-1">
                        <div className="text-[12.5px] text-[var(--text-muted)]">일치하는 항목이 없습니다.</div>
                        <button
                          onClick={() => activateAiMode(cmdQuery)}
                          className="text-[12px] font-medium text-[var(--accent-signal)] hover:underline"
                        >
                          Tab 또는 ? 로 AI에게 묻기
                        </button>
                      </div>
                    ) : (
                      commandSearchItems.map((item, idx) => (
                        <button
                          key={item.id}
                          onMouseEnter={() => setCmdSelectedIdx(idx)}
                          onClick={() => handleExecuteCommandItem(item)}
                          className={`w-full px-3 h-9 rounded-lg flex items-center justify-between gap-3 text-left transition-colors ${
                            idx === cmdSelectedIdx
                              ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                              : 'text-[var(--text-primary)]/85 hover:bg-[var(--bg-subtle)]/60'
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            {item.kind === 'tab' ? (
                              <Globe className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                            ) : item.kind === 'action' ? (
                              <Command className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                            ) : (
                              <Bookmark className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.5} />
                            )}
                            <span className="text-[12.5px] font-medium truncate">{item.label}</span>
                          </div>
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded bg-[var(--bg-sidebar)] text-[var(--text-muted)] shrink-0">
                            {item.badge}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================
          v8.5 핵심: 웹뷰 내 AI 가짜 커서 (750ms 베지어) & 커서 기반 인라인 승인 팝오버 (320ms)
         ======================================================================== */}
      {aiCursor && (
        <div className="fixed inset-0 z-50 pointer-events-none">
          {aiCursor.rippleKey > 0 && (
            <React.Fragment key={aiCursor.rippleKey}>
              <span
                style={{ left: aiCursor.x, top: aiCursor.y }}
                className="fixed w-9 h-9 rounded-full border-[1.5px] border-[var(--accent-signal)] glance-ripple-1"
              />
              <span
                style={{ left: aiCursor.x, top: aiCursor.y }}
                className="fixed w-9 h-9 rounded-full border border-[var(--accent-signal)]/60 glance-ripple-2"
              />
            </React.Fragment>
          )}

          <div
            style={{
              left: aiCursor.x,
              top: aiCursor.y,
              transform: `rotate(${aiCursor.tilt}deg) scale(${aiCursor.pressing ? 0.85 : 1})`,
              transition: 'transform 140ms ease-out',
            }}
            className="fixed flex items-start"
          >
            <svg width="20" height="22" viewBox="0 0 20 22" fill="none" className="drop-shadow-md">
              <path
                d="M2 2L17 10.5L10.2 12.2L7 19L2 2Z"
                fill="#2563EB"
                stroke="#FFFFFF"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            <span className="-ml-1 mt-3 px-1.5 py-0.5 rounded bg-[#2563EB] text-white text-[9.5px] font-semibold tracking-wide shadow-sm">
              AI
            </span>
          </div>

          {inlineApproval && (
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                left: Math.min(inlineApproval.x + 18, window.innerWidth - 292),
                top: Math.min(inlineApproval.y + 18, window.innerHeight - 210),
              }}
              className="fixed pointer-events-auto w-[280px] p-3 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl space-y-2.5 glance-popover-snap"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-[12px] font-semibold text-[var(--text-primary)] leading-snug">
                    {inlineApproval.summary}
                  </div>
                  {inlineApproval.fieldLabel && (
                    <div className="text-[10.5px] text-[var(--text-muted)]">
                      대상 요소: {inlineApproval.fieldLabel}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => handleAbortAi('긴급 중단으로 작업을 멈췄습니다.')}
                  className="text-[10.5px] font-medium text-[var(--status-danger)] hover:underline shrink-0"
                >
                  긴급 중단
                </button>
              </div>

              {inlineApproval.action === 'type_text' && !inlineApproval.rejecting && (
                <div className="space-y-1">
                  <label className="block text-[10.5px] text-[var(--text-muted)]">입력 값 (수정 가능)</label>
                  <input
                    type="text"
                    value={inlineApproval.value}
                    onChange={(e) =>
                      setInlineApproval((prev) => ({ ...prev, value: e.target.value }))
                    }
                    className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[12px] font-mono text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-signal)] select-text"
                  />
                </div>
              )}

              {inlineApproval.action === 'select_option' && !inlineApproval.rejecting && (
                <div className="space-y-1">
                  <label className="block text-[10.5px] text-[var(--text-muted)]">선택 값 (수정 가능)</label>
                  <select
                    value={inlineApproval.value}
                    onChange={(e) =>
                      setInlineApproval((prev) => ({ ...prev, value: e.target.value }))
                    }
                    className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[12px] text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-signal)]"
                  >
                    {(inlineApproval.options || []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {inlineApproval.rejecting ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleRejectInlineAction(inlineApproval.rejectReason);
                  }}
                  className="space-y-2"
                >
                  <input
                    autoFocus
                    type="text"
                    value={inlineApproval.rejectReason}
                    onChange={(e) =>
                      setInlineApproval((prev) => ({ ...prev, rejectReason: e.target.value }))
                    }
                    placeholder="거절 사유 입력 후 Enter..."
                    className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[12px] focus:outline-none select-text"
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setInlineApproval((prev) => ({ ...prev, rejecting: false }))}
                      className="h-7 px-2.5 rounded-full text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                    >
                      취소
                    </button>
                    <button
                      type="submit"
                      className="h-7 px-3 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium"
                    >
                      거절 확정
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center justify-end gap-1.5 pt-0.5">
                  <button
                    onClick={() => setInlineApproval((prev) => ({ ...prev, rejecting: true }))}
                    className="h-7 px-2.5 rounded-full text-[11.5px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                  >
                    거절
                  </button>
                  <button
                    onClick={handleApproveInlineAction}
                    className="h-7 px-3.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1"
                  >
                    <span>승인</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 미니 팝업 프리뷰 (4-B) */}
      <MiniPopupPreviewOverlay
        preview={miniPreview}
        onClose={() => {
          void bindings?.onClosePreview?.();
          setMiniPreview(null);
        }}
        onPromoteToTab={(preview) => {
          if (bindings?.isTauri) {
            void bindings?.onPromotePreview?.();
          } else {
            void bindings?.onPromotePreview?.();
            handleNewTab(preview);
          }
          setMiniPreview(null);
          showToast('정식 탭으로 승격했습니다.');
        }}
      />

      {/* 비차단 토스트 */}
      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 h-9 px-4 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] shadow-xl text-[12px] font-medium flex items-center gap-3">
          <span>{toast.message}</span>
          {toast.actionLabel && (
            <button
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
              className="underline opacity-85 hover:opacity-100"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}