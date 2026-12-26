import React, { useEffect, useRef } from 'react';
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
  Check,
  Columns,
  ExternalLink,
  Search,
  Undo2,
  Globe,
  Command,
  Bookmark,
  Clock,
  BookOpen,
  Moon,
} from 'lucide-react';

export function FloatingDock({
  floatingWindowMode = false,
  darkMode = false,
  activeDownload,
  activeTab,
  activeTabId,
  addressDraft,
  addressInputRef,
  assignActivePaneTab,
  autocompleteData,
  bindings,
  dockExpanded,
  dockMoreOpen,
  dockVisible,
  domainHovered,
  findBarOpen,
  findQuery,
  handleNewTab,
  handleRefresh,
  handleReopenClosedTab,
  handleToggleSplitMode,
  isLoadingPage,
  isBookmarked = false,
  isDarkModeExcluded = false,
  navigateToUrl,
  onToggleBookmark,
  onToggleDarkModeException,
  onToggleReaderMode,
  openInternalTab,
  pinned,
  readerActive = false,
  revealDockNow,
  scheduleDockHide,
  setAddressDraft,
  setAiStage,
  setCmdAiMode,
  setDockExpanded,
  setDockMoreOpen,
  setDomainHovered,
  setFindBarOpen,
  setFindQuery,
  setIsLoadingPage,
  setPinned,
  setSuggestionIdx,
  setSwitcherViaCtrlTab,
  setTabSwitcherOpen,
  showToast,
  splitTabId,
  suggestionIdx,
  tabs,
}: any) {
  const findInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!findBarOpen) return;
    const id = window.setTimeout(() => {
      window.focus();
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }, 20);
    return () => window.clearTimeout(id);
  }, [findBarOpen]);

  const handleAddressKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Tab' || e.key === 'ArrowRight') && autocompleteData.ghostSuffix) {
      e.preventDefault();
      setAddressDraft((v: any) => v + autocompleteData.ghostSuffix);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSuggestionIdx((i: any) => Math.min(autocompleteData.list.length - 1, i + 1));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSuggestionIdx((i: any) => Math.max(-1, i - 1));
      return;
    }
    if (e.key === 'Enter') {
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
        navigateToUrl(e.currentTarget.value + autocompleteData.ghostSuffix);
      }
    }
  };

  const handleAddressBlur = () => {
    if (!floatingWindowMode) {
      setDockExpanded(false);
    }
  };

  return (
        <div
          onMouseEnter={revealDockNow}
          onMouseLeave={scheduleDockHide}
          style={{
            transition: 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out',
          }}
          className={`${
            floatingWindowMode
              ? 'relative flex flex-col items-center'
              : 'absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center'
          } ${
            dockVisible
              ? 'translate-y-0 opacity-100 pointer-events-auto'
              : 'translate-y-[calc(100%+24px)] opacity-0 pointer-events-none'
          }`}
        >
          {/* 1-A: 반전 다크 상향 추천 리스트 */}
          {dockExpanded && autocompleteData.list.length > 0 && (
            <div
              data-testid="dock-autocomplete-list"
              onMouseDown={(e) => e.preventDefault()}
              className="mb-2 w-[360px] sm:w-[420px] p-1.5 rounded-2xl bg-[var(--bg-dock)] text-[var(--text-on-dock)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-2xl space-y-0.5"
            >
              {autocompleteData.list.map((item: any, idx: any) => (
                <button
                  key={item.id}
                  data-testid="dock-autocomplete-item"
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
                    idx === suggestionIdx
                      ? 'bg-[var(--text-on-dock)]/15'
                      : 'hover:bg-[var(--text-on-dock)]/10'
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
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--text-on-dock)]/10 opacity-75 shrink-0">
                    {item.kind}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* 더보기 팝오버 메뉴 */}
          {dockMoreOpen && (
            <div
              data-testid="dock-more-menu"
              onClick={(e) => e.stopPropagation()}
              className="mb-2 self-end w-52 p-1.5 rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5 text-[12px]"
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
                onClick={() => {
                  setDockMoreOpen(false);
                  onToggleReaderMode?.();
                }}
                className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
              >
                <span className="inline-flex items-center gap-2">
                  <BookOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                  {readerActive ? '리더 모드 끄기' : '리더 모드'}
                </span>
              </button>
              {onToggleBookmark && /^https?:\/\//i.test(activeTab?.url ?? '') && (
                <button
                  onClick={() => {
                    setDockMoreOpen(false);
                    onToggleBookmark();
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
                >
                  <span className="inline-flex items-center gap-2">
                    <Bookmark className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                    {isBookmarked ? '북마크 해제' : '북마크 추가'}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">Ctrl+D</span>
                </button>
              )}
              {/* 화면 분할(2-Pane) 임시 비활성화 */}
              {false && (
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
              )}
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
              {activeTab?.type === 'web' && activeTab?.domain && onToggleDarkModeException && (
                <button
                  type="button"
                  data-testid="dock-toggle-dark-mode-exception"
                  onClick={() => {
                    setDockMoreOpen(false);
                    onToggleDarkModeException(activeTab.domain);
                  }}
                  className="w-full h-8 px-2.5 rounded-lg flex items-center justify-between hover:bg-[var(--bg-subtle)]"
                >
                  <span className="inline-flex items-center gap-2">
                    <Moon className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                    {isDarkModeExcluded ? '이 사이트 다크 모드 켜기' : '이 사이트 다크 모드 끄기'}
                  </span>
                  {isDarkModeExcluded && <Check className="w-3.5 h-3.5" strokeWidth={1.5} />}
                </button>
              )}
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
              className={`mb-2 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs ${
                darkMode ? 'glance-glass-smoke' : 'glance-glass-dock-light'
              }`}
            >
              <input
                ref={findInputRef}
                type="text"
                value={findQuery}
                onChange={(e) => {
                  const q = e.target.value;
                  setFindQuery(q);
                  void bindings?.onFindInPage?.(activeTabId, q, true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (findQuery.trim()) {
                      void bindings?.onFindInPage?.(activeTabId, findQuery, !e.shiftKey);
                    }
                  }
                }}
                placeholder="페이지 내 찾기..."
                className="w-40 bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
              />
              {bindings?.findResult && bindings.findResult.tabId === activeTabId && (
                <span className="text-[11px] opacity-80">
                  {bindings.findResult.activeMatch}/{bindings.findResult.totalMatches}
                </span>
              )}
              <button
                type="button"
                onClick={() => void bindings?.onFindInPage?.(activeTabId, findQuery, false)}
                className="rounded px-1.5 py-0.5 hover:bg-[var(--bg-subtle)]"
              >
                이전
              </button>
              <button
                type="button"
                onClick={() => void bindings?.onFindInPage?.(activeTabId, findQuery, true)}
                className="rounded px-1.5 py-0.5 hover:bg-[var(--bg-subtle)]"
              >
                다음
              </button>
              <button
                type="button"
                onClick={() => setFindBarOpen(false)}
                className="rounded px-1.5 py-0.5 hover:bg-[var(--bg-subtle)]"
              >
                닫기
              </button>
            </div>
          )}

          {/* 라이트 프로스트 / 다크 스모크 반전 알약형 독 */}
          <div
            data-testid="floating-dock-pill"
            data-unread-dl={bindings?.hasUnreadCompletedDownload ? 'true' : 'false'}
            onClick={(e) => e.stopPropagation()}
            className={`h-10 px-2 rounded-full flex items-center gap-1 transition-transform duration-200 hover:-translate-y-1 ${
              darkMode ? 'glance-glass-smoke' : 'glance-glass-dock-light'
            }`}
          >
            <button
              type="button"
              data-testid="dock-back-btn"
              disabled={bindings?.isTauri ? !activeTab?.canGoBack : false}
              onClick={() => {
                if (bindings?.isTauri) {
                  if (!activeTab?.canGoBack) return;
                  void bindings?.onHistoryAction?.(activeTabId, 'back');
                } else {
                  showToast('이전 기록이 없습니다.');
                }
              }}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-opacity ${
                bindings?.isTauri && !activeTab?.canGoBack
                  ? 'opacity-25 cursor-not-allowed'
                  : 'opacity-70 hover:opacity-100 cursor-pointer'
              }`}
              title="뒤로"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              data-testid="dock-forward-btn"
              disabled={bindings?.isTauri ? !activeTab?.canGoForward : false}
              onClick={() => {
                if (bindings?.isTauri) {
                  if (!activeTab?.canGoForward) return;
                  void bindings?.onHistoryAction?.(activeTabId, 'forward');
                } else {
                  showToast('다음 기록이 없습니다.');
                }
              }}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-opacity ${
                bindings?.isTauri && !activeTab?.canGoForward
                  ? 'opacity-25 cursor-not-allowed'
                  : 'opacity-70 hover:opacity-100 cursor-pointer'
              }`}
              title="앞으로"
            >
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>

            {dockExpanded ? (
              <form
                data-testid="dock-address-expand"
                style={{
                  transition: 'width 280ms cubic-bezier(0.34, 1.45, 0.64, 1)',
                }}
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
                <div className="relative w-64 sm:w-80 h-7 rounded-full bg-[var(--bg-subtle)] flex items-center px-3 overflow-hidden">
                  <div className="absolute inset-0 px-3 flex items-center pointer-events-none text-[12px] tracking-[-0.01em] whitespace-pre overflow-hidden">
                    <span className="invisible">{addressDraft}</span>
                    <span className="opacity-40">{autocompleteData.ghostSuffix}</span>
                  </div>
                  <input
                    data-testid="dock-address-input"
                    ref={addressInputRef}
                    type="text"
                    value={addressDraft}
                    onChange={(e) => {
                      setAddressDraft(e.target.value);
                      setSuggestionIdx(-1);
                    }}
                    onKeyDown={handleAddressKeyDown}
                    onFocus={(e) => {
                      e.currentTarget.select();
                    }}
                    onBlur={handleAddressBlur}
                    placeholder="URL 입력 또는 검색"
                    className="relative z-10 w-full bg-transparent text-[12px] tracking-[-0.01em] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none select-text"
                  />
                </div>
                <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
              </form>
            ) : (
              <div
                onMouseEnter={() => setDomainHovered(true)}
                onMouseLeave={() => setDomainHovered(false)}
                className="flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-full hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <button
                  onClick={() => {
                    setDockExpanded(true);
                    setTimeout(() => {
                      addressInputRef.current?.focus();
                      addressInputRef.current?.select();
                    }, 20);
                  }}
                  className="inline-flex items-center h-7 text-[12px] font-medium leading-tight tracking-[-0.01em] max-w-[175px]"
                >
                  <span className="truncate">{activeTab.domain || 'URL 입력'}</span>
                </button>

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
                if (bindings?.isTauri && bindings?.aiOverlay) {
                  const next =
                    bindings.aiOverlay.overlayState === 'Idle' ? 'Launcher' : 'Idle';
                  bindings.aiOverlay.onSetOverlayState(next);
                  return;
                }
                setAiStage((s: any) => (s === 'command' ? 'closed' : 'command'));
                setCmdAiMode(false);
              }}
              title="커맨드 바 · AI (Ctrl+K)"
              className="h-6 px-2 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--ring-subtle)] text-[10.5px] font-mono inline-flex items-center gap-1 transition-colors"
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
              className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--bg-subtle)]"
            >
              <span
                data-testid="dock-tab-counter"
                style={{ fontVariantNumeric: 'tabular-nums' }}
                className="w-[18px] h-[18px] rounded-[5px] border-[1.5px] border-current flex items-center justify-center text-[10.5px] font-semibold leading-none tabular-nums overflow-hidden"
              >
                <span key={tabs.length} className="glance-tab-slot-roll inline-block tabular-nums">
                  {tabs.length}
                </span>
              </span>
            </button>

            {activeDownload || typeof bindings?.dockDownloadProgress === 'number' ? (
              <button
                data-testid="dock-download-progress-btn"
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
            ) : bindings?.hasUnreadCompletedDownload ? (
              <button
                data-testid="dock-download-unread-btn"
                onClick={() => {
                  bindings?.onClearUnreadDownload?.();
                  openInternalTab('downloads');
                }}
                title="다운로드 완료 (클릭하여 확인)"
                className="relative w-7 h-7 rounded-full flex items-center justify-center opacity-85 hover:opacity-100 hover:bg-[var(--bg-subtle)] active:scale-[0.95] transition-transform cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span
                  data-testid="dock-download-unread-dot"
                  className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#2563EB]"
                />
              </button>
            ) : null}

            <button
              onClick={() => setDockMoreOpen((v: any) => !v)}
              title="더보기"
              className="w-7 h-7 rounded-full flex items-center justify-center opacity-75 hover:opacity-100 hover:bg-[var(--bg-subtle)]"
            >
              <MoreHorizontal className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>
  );
}
