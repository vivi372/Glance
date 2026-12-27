import { useState } from 'react';
import { ArrowUpRight, Check, Download } from 'lucide-react';
import { launcherApi } from '../../../shared/api/launcherApi';
import type {
  BrowserImportResult,
  ImportSourceDto,
  NewTabMode,
  ThemePreference,
} from '../../../shared/types/ipc';
import { SEARCH_ENGINE_OPTIONS } from './settingsConstants';
import {
  GlanceDropdown,
  MiniBrowserPreview,
  SlidingSegmentedControl,
  SquashSwitch,
} from './SettingsControls';

interface SettingsGeneralSectionProps {
  theme: ThemePreference;
  isDarkResolved: boolean;
  onChangeTheme: (theme: ThemePreference) => void;
  dockAutoHide: boolean;
  onChangeDockAutoHide: (val: boolean) => void;
  alwaysOnTop: boolean;
  onChangeAlwaysOnTop: (val: boolean) => void;
  defaultSearchEngine: string;
  onChangeSearchEngine: (engine: string) => void;
  newTabMode?: NewTabMode;
  newTabCustomUrl?: string;
  onChangeNewTabSetting?: (mode: NewTabMode, customUrl?: string) => void;
  isDefaultBrowser: boolean;
  onOpenDefaultBrowser: () => void;
  onClearBrowsingData: (targets: {
    clearCookies: boolean;
    clearCache: boolean;
    clearHistory: boolean;
  }) => void;
}

/**
 * 일반 설정 섹션: 실시간 동기화 미니 브라우저 프리뷰 + 외관/창 동작/기본 브라우저/2단계 데이터 초기화.
 */
export function SettingsGeneralSection({
  theme,
  isDarkResolved,
  onChangeTheme,
  dockAutoHide,
  onChangeDockAutoHide,
  alwaysOnTop,
  onChangeAlwaysOnTop,
  defaultSearchEngine,
  onChangeSearchEngine,
  newTabMode = 'glance',
  newTabCustomUrl = '',
  onChangeNewTabSetting,
  isDefaultBrowser,
  onOpenDefaultBrowser,
  onClearBrowsingData,
}: SettingsGeneralSectionProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearCookies, setClearCookies] = useState(true);
  const [clearCache, setClearCache] = useState(true);
  const [clearHistory, setClearHistory] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importSources, setImportSources] = useState<ImportSourceDto[]>([]);
  const [detectingSources, setDetectingSources] = useState(false);
  const [selectedSourceKey, setSelectedSourceKey] = useState('');
  const [importBookmarks, setImportBookmarks] = useState(true);
  const [importHistory, setImportHistory] = useState(true);
  const [importingData, setImportingData] = useState(false);
  const [importResult, setImportResult] = useState<BrowserImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isEditingCustomUrl, setIsEditingCustomUrl] = useState(false);
  const [customUrlDraft, setCustomUrlDraft] = useState<string | null>(null);
  const [customUrlError, setCustomUrlError] = useState<string | null>(null);

  const displayedCustomUrl = customUrlDraft ?? newTabCustomUrl;
  const isCustomModeActive = newTabMode === 'custom' || isEditingCustomUrl;

  const handleSelectNewTabMode = (nextMode: NewTabMode) => {
    setCustomUrlError(null);
    if (nextMode !== 'custom') {
      setIsEditingCustomUrl(false);
      setCustomUrlDraft(null);
      onChangeNewTabSetting?.(nextMode);
      return;
    }
    setIsEditingCustomUrl(true);
    const trimmed = displayedCustomUrl.trim();
    if (trimmed) {
      const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      try {
        const parsed = new URL(candidate);
        if (parsed.hostname) {
          setCustomUrlDraft(null);
          setIsEditingCustomUrl(false);
          onChangeNewTabSetting?.('custom', parsed.toString());
          return;
        }
      } catch {
        // 직접 입력창에서 수정하도록 대기
      }
    }
  };

  const handleSaveCustomNewTabUrl = () => {
    const raw = displayedCustomUrl.trim();
    if (!raw) {
      setCustomUrlError('새 탭에서 열 URL을 입력해 주세요.');
      return;
    }
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const parsed = new URL(withScheme);
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
        setCustomUrlError('올바른 http:// 또는 https:// 주소를 입력해 주세요.');
        return;
      }
      const normalized = parsed.toString();
      setCustomUrlError(null);
      setCustomUrlDraft(null);
      setIsEditingCustomUrl(false);
      onChangeNewTabSetting?.('custom', normalized);
    } catch {
      setCustomUrlError('올바른 웹 주소를 입력해 주세요. (예: naver.com)');
    }
  };

  const handleCustomUrlChange = (value: string) => {
    setCustomUrlDraft(value);
    if (customUrlError) setCustomUrlError(null);
  };

  const handleCustomUrlKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveCustomNewTabUrl();
    }
  };

  const selectedSource =
    importSources.find((s) => `${s.browserId}:${s.profileDir}` === selectedSourceKey) ?? null;

  const handleToggleImportPanel = async () => {
    const nextOpen = !importOpen;
    setImportOpen(nextOpen);
    if (!nextOpen) return;
    setImportError(null);
    setImportResult(null);
    setDetectingSources(true);
    try {
      const list = await launcherApi.detectImportSources({ suppressAutoFeedback: true });
      const safeList = Array.isArray(list) ? list : [];
      setImportSources(safeList);
      if (safeList.length > 0) {
        const first = safeList[0];
        setSelectedSourceKey(`${first.browserId}:${first.profileDir}`);
        setImportBookmarks(first.hasBookmarks);
        setImportHistory(first.hasHistory);
      } else {
        setSelectedSourceKey('');
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '브라우저 목록을 불러오지 못했습니다.');
    } finally {
      setDetectingSources(false);
    }
  };

  const handleSelectSource = (nextKey: string) => {
    setSelectedSourceKey(nextKey);
    const found = importSources.find((s) => `${s.browserId}:${s.profileDir}` === nextKey);
    if (found) {
      setImportBookmarks(found.hasBookmarks);
      setImportHistory(found.hasHistory);
    }
    setImportResult(null);
    setImportError(null);
  };

  const handleRunImport = async () => {
    if (!selectedSource) return;
    setImportingData(true);
    setImportError(null);
    setImportResult(null);
    try {
      const res = await launcherApi.importBrowserData(
        {
          browserId: selectedSource.browserId,
          profileDir: selectedSource.profileDir,
          importBookmarks: importBookmarks && selectedSource.hasBookmarks,
          importHistory: importHistory && selectedSource.hasHistory,
        },
        { suppressAutoFeedback: true },
      );
      setImportResult(res);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '데이터 가져오기에 실패했습니다.');
    } finally {
      setImportingData(false);
    }
  };

  const activeSearchMeta =
    SEARCH_ENGINE_OPTIONS.find((s) => s.value === defaultSearchEngine) ??
    SEARCH_ENGINE_OPTIONS[0];

  const handleConfirmClear = () => {
    onClearBrowsingData({ clearCookies, clearCache, clearHistory });
    setConfirmClear(false);
  };

  return (
    <div className="space-y-6">
      <MiniBrowserPreview
        isDarkPreview={isDarkResolved}
        dockAutoHide={dockAutoHide}
        alwaysOnTop={alwaysOnTop}
        searchDomain={activeSearchMeta.domain}
      />

      <div className="rounded-[20px] p-1.5 space-y-0.5 glance-tactile-card">
        <div className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium">테마</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              시스템 설정을 따르거나 라이트 · 다크 외관을 고정합니다.
            </p>
          </div>
          <SlidingSegmentedControl
            variant="tray"
            value={theme}
            onChange={(next) => onChangeTheme(next as ThemePreference)}
            options={[
              { value: 'system', label: '시스템' },
              { value: 'light', label: '라이트' },
              { value: 'dark', label: '다크' },
            ]}
          />
        </div>

        <div className="mx-4 h-px bg-[var(--ring-subtle)]" />

        <div className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium">하단 독 자동 숨김</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              하단 가장자리에 마우스를 올릴 때만 플로팅 독이 나타납니다.
            </p>
          </div>
          <SquashSwitch
            checked={dockAutoHide}
            onChange={onChangeDockAutoHide}
            ariaLabel="하단 독 자동 숨김"
          />
        </div>

        <div className="mx-4 h-px bg-[var(--ring-subtle)]" />

        <div className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium">항상 위에 고정</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              다른 창 위로 Glance 브라우저 창을 항상 유지합니다.
            </p>
          </div>
          <SquashSwitch
            checked={alwaysOnTop}
            onChange={onChangeAlwaysOnTop}
            ariaLabel="항상 위에 고정"
          />
        </div>

        <div className="mx-4 h-px bg-[var(--ring-subtle)]" />

        <div className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium">기본 검색엔진</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              주소창에 검색어를 입력할 때 사용할 검색엔진입니다.
            </p>
          </div>
          <GlanceDropdown
            value={defaultSearchEngine}
            onChange={onChangeSearchEngine}
            options={SEARCH_ENGINE_OPTIONS}
            widthClass="w-40"
          />
        </div>

        <div className="mx-4 h-px bg-[var(--ring-subtle)]" />

        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[13.5px] font-medium">새 탭 기본 페이지</p>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                새 탭을 열 때 바로 이동할 기본 사이트를 선택합니다.
              </p>
            </div>
            <SlidingSegmentedControl
              variant="tray"
              value={isCustomModeActive ? 'custom' : newTabMode}
              onChange={(next) => handleSelectNewTabMode(next as NewTabMode)}
              options={[
                { value: 'glance', label: 'Glance 홈' },
                { value: 'naver', label: '네이버' },
                { value: 'google', label: '구글' },
                { value: 'custom', label: '직접 입력' },
              ]}
            />
          </div>
          {isCustomModeActive && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={displayedCustomUrl}
                  onChange={(e) => handleCustomUrlChange(e.target.value)}
                  onKeyDown={handleCustomUrlKeyDown}
                  placeholder="https://example.com"
                  className="flex-1 h-8 px-3 rounded-[10px] bg-[var(--bg-subtle)] text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--ring-strong)]"
                />
                <button
                  type="button"
                  onClick={handleSaveCustomNewTabUrl}
                  className="h-8 px-3.5 rounded-[10px] bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer shrink-0"
                >
                  적용
                </button>
              </div>
              {customUrlError && (
                <p className="text-[11.5px] text-[var(--status-danger)]">{customUrlError}</p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="rounded-[20px] p-1.5 space-y-0.5 glance-tactile-card">
        <div className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] font-medium">기본 브라우저</p>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              외부 링크를 Glance로 바로 열 수 있도록 OS 설정을 엽니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenDefaultBrowser}
            className="h-8 px-3.5 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12px] font-medium hover:opacity-90 active:scale-[0.98] transition-all inline-flex items-center gap-1.5 glance-tactile-btn cursor-pointer"
          >
            {isDefaultBrowser ? (
              <>
                <Check className="w-3.5 h-3.5 text-[var(--accent-signal)]" strokeWidth={1.75} />
                <span>기본 브라우저로 설정됨</span>
              </>
            ) : (
              <>
                <span>기본 브라우저로 설정</span>
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </>
            )}
          </button>
        </div>

        <div className="mx-4 h-px bg-[var(--ring-subtle)]" />

        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[13.5px] font-medium">다른 브라우저에서 가져오기</p>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                Chrome · Edge · Whale · Brave의 북마크와 최근 방문 기록을 가져옵니다.
              </p>
            </div>
            <button
              type="button"
              data-testid="settings-import-toggle-btn"
              onClick={() => void handleToggleImportPanel()}
              className="h-8 px-3.5 rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[12px] font-medium hover:opacity-90 active:scale-[0.98] transition-all inline-flex items-center gap-1.5 glance-tactile-btn cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{importOpen ? '닫기' : '가져오기'}</span>
            </button>
          </div>

          <div className="glance-fold" data-open={importOpen ? 'true' : 'false'}>
            <div>
              <div className="mt-3 p-3.5 rounded-[14px] bg-[var(--bg-subtle)] space-y-3">
                {detectingSources && (
                  <p className="text-[12px] text-[var(--text-muted)]">
                    설치된 브라우저 프로필을 탐색하는 중...
                  </p>
                )}

                {!detectingSources && importSources.length === 0 && (
                  <p
                    data-testid="settings-import-empty"
                    className="text-[12px] text-[var(--text-muted)]"
                  >
                    가져올 수 있는 Chromium 브라우저(Chrome · Edge · Whale · Brave) 프로필이 탐지되지 않았습니다.
                  </p>
                )}

                {!detectingSources && importSources.length > 0 && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-[11.5px] font-medium text-[var(--text-muted)]">
                        브라우저 및 프로필 선택
                      </label>
                      <select
                        data-testid="settings-import-source-select"
                        value={selectedSourceKey}
                        onChange={(e) => handleSelectSource(e.target.value)}
                        className="w-full h-9 px-3 rounded-[10px] bg-[var(--bg-surface)] text-[12.5px] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)] focus:outline-none"
                      >
                        {importSources.map((src) => {
                          const key = `${src.browserId}:${src.profileDir}`;
                          return (
                            <option key={key} value={key}>
                              {src.browserName} ({src.profileName})
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {selectedSource && (
                      <div className="flex flex-wrap items-center gap-4 text-[12px]">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            data-testid="settings-import-bookmarks-checkbox"
                            disabled={!selectedSource.hasBookmarks}
                            checked={importBookmarks && selectedSource.hasBookmarks}
                            onChange={(e) => setImportBookmarks(e.target.checked)}
                            className="w-3.5 h-3.5 accent-[var(--accent-signal)]"
                          />
                          <span className={selectedSource.hasBookmarks ? '' : 'opacity-40'}>
                            북마크
                          </span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            data-testid="settings-import-history-checkbox"
                            disabled={!selectedSource.hasHistory}
                            checked={importHistory && selectedSource.hasHistory}
                            onChange={(e) => setImportHistory(e.target.checked)}
                            className="w-3.5 h-3.5 accent-[var(--accent-signal)]"
                          />
                          <span className={selectedSource.hasHistory ? '' : 'opacity-40'}>
                            방문 기록 (최근 90일, 최대 2,000건)
                          </span>
                        </label>
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        data-testid="settings-import-run-btn"
                        disabled={
                          importingData ||
                          !selectedSource ||
                          (!(importBookmarks && selectedSource.hasBookmarks) &&
                            !(importHistory && selectedSource.hasHistory))
                        }
                        onClick={() => void handleRunImport()}
                        className="h-8 px-3.5 rounded-full bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium disabled:opacity-40 active:scale-[0.98] transition-all cursor-pointer"
                      >
                        {importingData ? '가져오는 중...' : '가져오기'}
                      </button>
                    </div>
                  </>
                )}

                {importError && (
                  <p className="text-[12px] font-medium text-[var(--status-danger)]">
                    {importError}
                  </p>
                )}

                {importResult && (
                  <p
                    data-testid="settings-import-summary"
                    className="text-[12px] font-medium text-[var(--accent-signal)]"
                  >
                    {`북마크 ${importResult.bookmarksImported}건 추가(중복 ${importResult.bookmarksSkipped}건 건너뜀) · 방문 기록 ${importResult.historyImported}건 반영`}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="mx-4 h-px bg-[var(--ring-subtle)]" />

        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[13.5px] font-medium">데이터 · 캐시 초기화</p>
              <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                쿠키, 캐시, 탭 썸네일 캐시 및 방문 기록을 선택해 삭제합니다.
              </p>
            </div>
            {!confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="h-8 px-3.5 rounded-full bg-[var(--bg-subtle)] text-[var(--status-danger)] text-[12px] font-medium hover:bg-red-500/10 active:scale-[0.98] transition-all cursor-pointer"
              >
                초기화
              </button>
            )}
          </div>

          <div className="glance-fold" data-open={confirmClear ? 'true' : 'false'}>
            <div>
              <div className="mt-3 p-3.5 rounded-[14px] bg-[var(--bg-subtle)] space-y-3">
                <div className="flex flex-wrap items-center gap-4 text-[12px]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <SquashSwitch
                      checked={clearCookies}
                      onChange={setClearCookies}
                      ariaLabel="쿠키 삭제"
                    />
                    <span>쿠키</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <SquashSwitch
                      checked={clearCache}
                      onChange={setClearCache}
                      ariaLabel="캐시 및 썸네일 삭제"
                    />
                    <span>캐시 · 썸네일</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <SquashSwitch
                      checked={clearHistory}
                      onChange={setClearHistory}
                      ariaLabel="방문 기록 삭제"
                    />
                    <span>방문 기록</span>
                  </label>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="h-8 px-3 rounded-full text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    disabled={!clearCookies && !clearCache && !clearHistory}
                    onClick={handleConfirmClear}
                    className="h-8 px-3.5 rounded-full bg-[var(--status-danger)] text-white text-[12px] font-medium disabled:opacity-40 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    선택 항목 삭제 확인
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
