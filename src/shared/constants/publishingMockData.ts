// 비-Tauri 프리뷰 및 초기 데모용 공용 목업 상수

export const GROUP_COLORS = [
  { name: '코발트', value: '#2563EB' },
  { name: '에메랄드', value: '#059669' },
  { name: '앰버', value: '#D97706' },
  { name: '로즈', value: '#E11D48' },
  { name: '슬레이트', value: '#52525B' },
];

export const INITIAL_GROUPS = [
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

export const INITIAL_TABS = [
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

export const LOCAL_BOOKMARKS = [
  { id: 'bm-1', title: 'Tauri v2 공식 가이드', url: 'https://docs.tauri.app/v2/webview', domain: 'docs.tauri.app', kind: '북마크' },
  { id: 'bm-2', title: 'Linear 디자인 시스템 노트', url: 'https://linear.app/method', domain: 'linear.app', kind: '북마크' },
  { id: 'bm-3', title: 'Rust Async 런타임 비교', url: 'https://techblog.dev/rust-async-2026', domain: 'techblog.dev', kind: '북마크' },
];

export const LOCAL_HISTORY = [
  { id: 'his-1', title: 'WebView2 Composition 가이드', url: 'https://learn.microsoft.com/webview2', domain: 'learn.microsoft.com', kind: '기록' },
  { id: 'his-2', title: 'Q4 제품 지표 분석 — Acme Dashboard', url: 'https://dashboard.acme.io/q4-analytics', domain: 'dashboard.acme.io', kind: '기록' },
  { id: 'his-3', title: '차세대 데스크톱 브라우저 아키텍처 설계기', url: 'https://techblog.dev/browser-architecture', domain: 'techblog.dev', kind: '기록' },
];

export const INITIAL_DOWNLOADS = [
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

export const INITIAL_BOOSTS = [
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

export const INTERVIEW_QUESTIONS = [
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

export const DEFAULT_PLAN_STEPS = [
  { id: 'step-1', label: '현재 페이지 구조 및 핵심 본문 분석', enabled: true, status: 'pending' },
  { id: 'step-2', label: '담당자 이메일 입력 (승인 대기)', enabled: true, status: 'pending' },
  { id: 'step-3', label: '뉴스레터 수신 주기 옵션 선택 (승인 대기)', enabled: true, status: 'pending' },
  { id: 'step-4', label: '실행 결과 마크다운 요약 생성', enabled: true, status: 'pending' },
];
