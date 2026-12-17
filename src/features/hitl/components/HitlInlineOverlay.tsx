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

export function HitlInlineOverlay({
  aiCursor,
  handleAbortAi,
  handleApproveInlineAction,
  handleRejectInlineAction,
  inlineApproval,
  setInlineApproval,
}) {
  return (
    <>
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
    </>
  );
}
