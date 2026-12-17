import { Shield, Play, Pause, Volume2, VolumeX } from 'lucide-react';
import { GlanceLogo } from '../../../shared/ui/GlanceLogo';

interface DemoWebViewPagesProps {
  tab: any;
  mockEmail: string;
  mockFrequency: string;
  aiCursor: any;
  aiStage: string;
  inlineApproval: any;
  targetEmailRef: React.RefObject<HTMLDivElement | null>;
  targetSelectRef: React.RefObject<HTMLDivElement | null>;
  onToggleAudioPlaying: (tabId: string) => void;
  onToggleMuteTab: (tabId: string) => void;
  onOpenShiftPreview: (previewUrl: string) => void;
  onShowToast: (msg: string) => void;
  onStartCursorActionFlow: (fromPlan: boolean, startAtSelectOnly: boolean) => void;
  onChangeMockEmail: (value: string) => void;
  onChangeMockFrequency: (value: string) => void;
  onAbortAi: (reason: string) => void;
  onTriggerSampleDownload: () => void;
}

/**
 * `!isTauri` 단독 브라우저 미리보기 모드에서 표시되는 데모 웹뷰 페이지(`audio-stream`, `article`, `dashboard`, `checkout`, `newtab`)를 렌더링한다.
 */
export function DemoWebViewPages({
  tab,
  mockEmail,
  mockFrequency,
  aiCursor,
  aiStage,
  inlineApproval,
  targetEmailRef,
  targetSelectRef,
  onToggleAudioPlaying,
  onToggleMuteTab,
  onOpenShiftPreview,
  onShowToast,
  onStartCursorActionFlow,
  onChangeMockEmail,
  onChangeMockFrequency,
  onAbortAi,
  onTriggerSampleDownload,
}: DemoWebViewPagesProps) {
  const handleArticleLinkClick = (e: React.MouseEvent) => {
    if (e.shiftKey) {
      e.preventDefault();
      onOpenShiftPreview('https://docs.tauri.app/v2/webview-composition');
    } else {
      onShowToast('Shift + 클릭으로 미니 팝업 프리뷰를 열어보세요.');
    }
  };

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChangeMockEmail(e.target.value);
    if (aiStage === 'status' || inlineApproval) {
      onAbortAi('사용자가 웹페이지에 직접 입력하여 AI 작업을 중단했습니다.');
    }
  };

  const handleFrequencyChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onChangeMockFrequency(e.target.value);
    if (aiStage === 'status' || inlineApproval) {
      onAbortAi('사용자가 웹페이지 옵션을 직접 변경하여 AI 작업을 중단했습니다.');
    }
  };

  return (
    <>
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
                onClick={() => onToggleAudioPlaying(tab.id)}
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
                onClick={() => onToggleMuteTab(tab.id)}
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
              ].map(([label, pct, highlight]: any) => (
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
                onClick={handleArticleLinkClick}
                className="underline decoration-[var(--accent-signal)] underline-offset-4 font-medium hover:text-[var(--accent-signal)]"
              >
                WebView2 컴포지션 문서 (Shift + 클릭: 미니 프리뷰)
              </button>
              를 확인하며 작업을 이어갈 수 있습니다.
            </p>
          </div>

          <div className="p-5 rounded-xl bg-[var(--bg-sidebar)] ring-1 ring-inset ring-[var(--ring-subtle)] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold">아티클 뉴스레터 구독</span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => onStartCursorActionFlow(false, false)}
                  className="h-6 px-2.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-dock)] hover:text-[var(--text-on-dock)] text-[11px] font-medium transition-colors"
                >
                  AI 입력·선택 데모
                </button>
                <button
                  onClick={() => onStartCursorActionFlow(false, true)}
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
                  onChange={handleEmailChange}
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
                  onChange={handleFrequencyChange}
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
              onClick={onTriggerSampleDownload}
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
    </>
  );
}
