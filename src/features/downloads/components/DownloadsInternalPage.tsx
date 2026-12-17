// @ts-nocheck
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

export 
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

