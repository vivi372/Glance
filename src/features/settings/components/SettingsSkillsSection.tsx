import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Eye,
  Globe,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { launcherApi } from '../../../shared/api/launcherApi';
import { skillsApi } from '../../../shared/api/skillsApi';
import { listenEvent } from '../../../shared/api/tauriClient';
import type { SkillDefinition, TabDto } from '../../../shared/types/ipc';
import { RecessedInput, SquashSwitch } from './SettingsControls';

const RESERVED_SLUGS = new Set(['plan', 'help', 'reset', 'clear', 'settings']);
const MAX_PROMPT_LENGTH = 4000;
const MAX_TARGET_URLS = 5;

interface SkillDraft {
  id?: string;
  slug: string;
  name: string;
  description: string;
  prompt: string;
  targetUrls: string[];
  usePlanMode: boolean;
}

function createEmptyDraft(): SkillDraft {
  return {
    slug: '',
    name: '',
    description: '',
    prompt: '',
    targetUrls: [],
    usePlanMode: false,
  };
}

function normalizeSlugInput(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9가-힣_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function validateSlug(
  slug: string,
  skills: SkillDefinition[],
  editingId?: string,
): string | null {
  if (!slug) return '호출명(@slug)을 입력해 주세요.';
  if (RESERVED_SLUGS.has(slug)) {
    return `'${slug}'은(는) 시스템 예약어라 사용할 수 없습니다.`;
  }
  const duplicated = skills.some(
    (s) => s.slug.toLowerCase() === slug && s.id !== editingId,
  );
  if (duplicated) return `이미 사용 중인 호출명(@${slug})입니다.`;
  return null;
}

function formatLastUsed(ts?: number | null): string {
  if (!ts) return '미사용';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '미사용';
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function renderMarkdownPreviewBlocks(content: string) {
  if (!content.trim()) {
    return (
      <div className="text-[12px] text-[var(--text-muted)]">
        미리볼 내용이 없습니다.
      </div>
    );
  }
  return content.split('\n').map((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('### ')) {
      return (
        <h4 key={idx} className="text-[12.5px] font-semibold mt-2 mb-0.5">
          {trimmed.slice(4)}
        </h4>
      );
    }
    if (trimmed.startsWith('## ')) {
      return (
        <h3 key={idx} className="text-[13.5px] font-semibold mt-2.5 mb-1">
          {trimmed.slice(3)}
        </h3>
      );
    }
    if (trimmed.startsWith('# ')) {
      return (
        <h2 key={idx} className="text-[14.5px] font-bold mt-2.5 mb-1">
          {trimmed.slice(2)}
        </h2>
      );
    }
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      return (
        <div key={idx} className="flex gap-1.5 text-[12px] leading-relaxed pl-1">
          <span className="text-[var(--text-muted)]">•</span>
          <span>{trimmed.slice(2)}</span>
        </div>
      );
    }
    if (!trimmed) {
      return <div key={idx} className="h-2" />;
    }
    return (
      <p key={idx} className="text-[12px] leading-relaxed">
        {line}
      </p>
    );
  });
}

/**
 * 설정 > 스킬 관리 마스터-디테일 섹션.
 * - 좌측 목록(검색, 새 스킬, 복제/삭제, 사용 통계)
 * - 우측 에디터(슬러그 검증, @plan 기본, targetUrls, 편집/미리보기, 4,000자 카운터)
 */
export function SettingsSkillsSection() {
  const [skills, setSkills] = useState<SkillDefinition[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<SkillDraft>(createEmptyDraft);
  const [slugManual, setSlugManual] = useState(false);
  const [slugEditing, setSlugEditing] = useState(false);
  const [promptMode, setPromptMode] = useState<'edit' | 'preview'>('edit');
  const [manualUrlInput, setManualUrlInput] = useState('');
  const [tabPopoverOpen, setTabPopoverOpen] = useState(false);
  const [openHttpTabs, setOpenHttpTabs] = useState<TabDto[]>([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadSkills = useCallback(async () => {
    try {
      const list = await skillsApi.listSkills({ suppressAutoFeedback: true });
      setSkills(Array.isArray(list) ? list : []);
    } catch {
      // 초기 로드 실패 시 빈 목록 유지
    }
  }, []);

  useEffect(() => {
    void loadSkills();
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listenEvent('skills:changed', () => {
      if (!cancelled) void loadSkills();
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [loadSkills]);

  const filteredSkills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.slug.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q),
    );
  }, [searchQuery, skills]);

  const normalizedSlug = useMemo(() => normalizeSlugInput(draft.slug), [draft.slug]);
  const slugError = useMemo(
    () => validateSlug(normalizedSlug, skills, draft.id),
    [draft.id, normalizedSlug, skills],
  );

  const handleSelectSkill = (skill: SkillDefinition) => {
    setSelectedId(skill.id);
    setDraft({
      id: skill.id,
      slug: skill.slug,
      name: skill.name,
      description: skill.description,
      prompt: skill.prompt,
      targetUrls: [...skill.targetUrls],
      usePlanMode: skill.usePlanMode,
    });
    setSlugManual(true);
    setSlugEditing(false);
    setPromptMode('edit');
    setFeedback(null);
    setTabPopoverOpen(false);
  };

  const handleStartNew = () => {
    setSelectedId(null);
    setDraft(createEmptyDraft());
    setSlugManual(false);
    setSlugEditing(false);
    setPromptMode('edit');
    setFeedback(null);
    setTabPopoverOpen(false);
  };

  const handleDuplicate = (skill: SkillDefinition) => {
    const baseSlug = `${skill.slug}-copy`;
    setSelectedId(null);
    setDraft({
      slug: baseSlug,
      name: `${skill.name} (복제)`,
      description: skill.description,
      prompt: skill.prompt,
      targetUrls: [...skill.targetUrls],
      usePlanMode: skill.usePlanMode,
    });
    setSlugManual(true);
    setSlugEditing(false);
    setPromptMode('edit');
    setFeedback(null);
  };

  const handleNameChange = (nextName: string) => {
    setDraft((prev) => ({
      ...prev,
      name: nextName,
      slug: slugManual ? prev.slug : normalizeSlugInput(nextName),
    }));
  };

  const handleSlugChange = (nextSlug: string) => {
    setSlugManual(true);
    setDraft((prev) => ({ ...prev, slug: nextSlug }));
  };

  const handleDelete = async (id: string) => {
    try {
      await skillsApi.deleteSkill(id, { suppressAutoFeedback: true });
      if (selectedId === id || draft.id === id) {
        handleStartNew();
      }
      await loadSkills();
      setFeedback({ type: 'ok', text: '스킬을 삭제했습니다.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '스킬 삭제에 실패했습니다.',
      });
    }
  };

  const handleSave = async () => {
    if (slugError) {
      setFeedback({ type: 'err', text: slugError });
      return;
    }
    if (!draft.name.trim()) {
      setFeedback({ type: 'err', text: '스킬 이름을 입력해 주세요.' });
      return;
    }
    if (!draft.prompt.trim()) {
      setFeedback({ type: 'err', text: '스킬 본문(프롬프트)을 입력해 주세요.' });
      return;
    }
    if (draft.prompt.length > MAX_PROMPT_LENGTH) {
      setFeedback({ type: 'err', text: `프롬프트는 최대 ${MAX_PROMPT_LENGTH}자까지 가능합니다.` });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const saved = await skillsApi.upsertSkill(
        {
          id: draft.id,
          slug: normalizedSlug,
          name: draft.name.trim(),
          description: draft.description.trim(),
          prompt: draft.prompt,
          targetUrls: draft.targetUrls.slice(0, MAX_TARGET_URLS),
          usePlanMode: draft.usePlanMode,
        },
        { suppressAutoFeedback: true },
      );
      await loadSkills();
      handleSelectSkill(saved);
      setFeedback({ type: 'ok', text: '스킬을 저장했습니다.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '스킬 저장에 실패했습니다.',
      });
    } finally {
      setSaving(false);
    }
  };

  const addTargetUrl = (rawUrl: string) => {
    const clean = rawUrl.trim();
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
      setFeedback({ type: 'err', text: 'http:// 또는 https:// URL만 추가할 수 있습니다.' });
      return;
    }
    if (draft.targetUrls.includes(clean)) {
      return;
    }
    if (draft.targetUrls.length >= MAX_TARGET_URLS) {
      setFeedback({ type: 'err', text: `대상 URL은 최대 ${MAX_TARGET_URLS}개까지 추가할 수 있습니다.` });
      return;
    }
    setDraft((prev) => ({ ...prev, targetUrls: [...prev.targetUrls, clean] }));
    setFeedback(null);
  };

  const handleOpenTabPopover = async () => {
    if (tabPopoverOpen) {
      setTabPopoverOpen(false);
      return;
    }
    try {
      const res = await launcherApi.getTabs({ suppressAutoFeedback: true });
      const filtered = (res.tabs ?? []).filter(
        (t) => t.url.startsWith('http://') || t.url.startsWith('https://'),
      );
      setOpenHttpTabs(filtered);
      setTabPopoverOpen(true);
    } catch {
      setOpenHttpTabs([]);
      setTabPopoverOpen(true);
    }
  };

  const handleAddManualUrl = () => {
    if (!manualUrlInput.trim()) return;
    addTargetUrl(manualUrlInput);
    setManualUrlInput('');
  };

  const handleRemoveUrl = (url: string) => {
    setDraft((prev) => ({
      ...prev,
      targetUrls: prev.targetUrls.filter((u) => u !== url),
    }));
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[18px] font-semibold tracking-tight">스킬 관리</h2>
        <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
          자주 쓰는 <code>@탭</code> 조합과 지시 프롬프트를 <code>@스킬명</code>으로 저장하고 AI 커맨드 바에서 원클릭으로 실행합니다.
        </p>
      </div>

      <div className="flex flex-col md:flex-row gap-4 items-stretch min-h-[520px]">
        {/* 좌측 마스터 목록 */}
        <aside className="w-full md:w-[270px] shrink-0 rounded-2xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] p-3 flex flex-col gap-2.5">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="스킬 검색..."
                className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[var(--bg-subtle)] text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
            </div>
            <button
              type="button"
              data-testid="skills-new-btn"
              onClick={handleStartNew}
              className="h-8 px-2.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[11.5px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>새 스킬</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
            {filteredSkills.length === 0 ? (
              <div className="py-10 px-3 text-center space-y-1.5">
                <Sparkles className="w-5 h-5 mx-auto text-[var(--text-muted)]" />
                <div className="text-[12px] font-medium text-[var(--text-primary)]">
                  {skills.length === 0 ? '등록된 스킬이 없습니다' : '검색 결과가 없습니다'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  우측 에디터에서 새 스킬을 만들거나 AI에게 &quot;이 작업 스킬로 저장해줘&quot;라고 요청해 보세요.
                </div>
              </div>
            ) : (
              filteredSkills.map((skill) => {
                const isSelected = selectedId === skill.id;
                return (
                  <div
                    key={skill.id}
                    data-testid={`skill-card-${skill.slug}`}
                    onClick={() => handleSelectSkill(skill)}
                    className={`group p-2.5 rounded-xl cursor-pointer transition-colors ring-1 ring-inset ${
                      isSelected
                        ? 'bg-[var(--bg-subtle)] ring-[var(--accent-signal)]/40'
                        : 'bg-[var(--bg-frame)]/50 ring-transparent hover:bg-[var(--bg-subtle)]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold truncate">{skill.name}</div>
                        <div className="text-[11px] font-mono text-[var(--accent-signal)] truncate">
                          @{skill.slug}
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          title="복제"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDuplicate(skill);
                          }}
                          className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="삭제"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(skill.id);
                          }}
                          className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--status-danger)]/10 hover:text-[var(--status-danger)]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {skill.description && (
                      <div className="mt-1 text-[11px] text-[var(--text-muted)] truncate">
                        {skill.description}
                      </div>
                    )}

                    <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                      <div className="flex items-center gap-1">
                        {skill.usePlanMode && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--accent-signal)]/10 text-[var(--accent-signal)] font-medium">
                            @plan
                          </span>
                        )}
                        {skill.targetUrls.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)]">
                            탭 {skill.targetUrls.length}개
                          </span>
                        )}
                      </div>
                      <span>
                        {skill.useCount}회 · {formatLastUsed(skill.lastUsedAt)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* 우측 디테일 에디터 */}
        <section className="flex-1 min-w-0 rounded-2xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] p-4 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--ring-subtle)]">
            <div className="text-[13.5px] font-semibold">
              {draft.id ? '스킬 편집' : '새 스킬 작성'}
            </div>
            <div className="flex items-center gap-2">
              {draft.id && (
                <button
                  type="button"
                  onClick={() => draft.id && void handleDelete(draft.id)}
                  className="h-8 px-3 rounded-lg text-[12px] font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 cursor-pointer"
                >
                  삭제
                </button>
              )}
              <button
                type="button"
                onClick={handleStartNew}
                className="h-8 px-3 rounded-lg text-[12px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                초기화
              </button>
              <button
                type="button"
                data-testid="skills-save-btn"
                disabled={saving || Boolean(slugError)}
                onClick={() => void handleSave()}
                className="h-8 px-3.5 rounded-lg bg-[var(--bg-dock)] text-[var(--text-on-dock)] text-[12px] font-medium disabled:opacity-40 cursor-pointer"
              >
                {saving ? '저장 중...' : '저장'}
              </button>
            </div>
          </div>

          {feedback && (
            <div
              data-testid="skills-feedback"
              className={`px-3 py-2 rounded-lg text-[12px] font-medium ${
                feedback.type === 'err'
                  ? 'bg-[var(--status-danger)]/10 text-[var(--status-danger)]'
                  : 'bg-[var(--accent-signal)]/10 text-[var(--accent-signal)]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[11.5px] font-medium text-[var(--text-muted)]">
              스킬 이름
            </label>
            <RecessedInput
              value={draft.name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="예: 네이버 뉴스 요약"
            />
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11.5px]">
              <span className="text-[var(--text-muted)]">호출명:</span>
              {!slugEditing ? (
                <>
                  <code
                    data-testid="skills-derived-slug"
                    className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] font-mono text-[var(--accent-signal)]"
                  >
                    @{normalizedSlug || '자동생성'}
                  </code>
                  <button
                    type="button"
                    data-testid="skills-edit-slug-btn"
                    onClick={() => setSlugEditing(true)}
                    className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] underline cursor-pointer"
                  >
                    수정
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                  <div className="flex-1 min-w-0">
                    <RecessedInput
                      value={draft.slug}
                      onChange={(e) => handleSlugChange(e.target.value)}
                      placeholder="예: news-summary"
                    />
                  </div>
                  <button
                    type="button"
                    data-testid="skills-done-slug-btn"
                    onClick={() => setSlugEditing(false)}
                    className="h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[11px] font-medium cursor-pointer"
                  >
                    완료
                  </button>
                </div>
              )}
              {slugError && normalizedSlug !== '' && (
                <span className="text-[11px] text-[var(--status-danger)]">{slugError}</span>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11.5px] font-medium text-[var(--text-muted)]">
              1줄 설명 (@ 자동완성 및 칩 호버 표시)
            </label>
            <RecessedInput
              value={draft.description}
              onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
              placeholder="예: 지정한 뉴스 페이지의 핵심 헤드라인 3가지를 요약합니다."
            />
          </div>

          <div className="flex items-center justify-between py-1">
            <div>
              <div className="text-[12.5px] font-medium">@plan 기본 적용</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                스킬 실행 시 단계별 실행 계획 검토를 기본으로 켭니다.
              </div>
            </div>
            <SquashSwitch
              checked={draft.usePlanMode}
              onChange={(checked) => setDraft((prev) => ({ ...prev, usePlanMode: checked }))}
            />
          </div>

          {/* 대상 탭 URL */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 relative">
              <label className="text-[11.5px] font-medium text-[var(--text-muted)]">
                연결할 페이지 URL ({draft.targetUrls.length} / {MAX_TARGET_URLS})
              </label>
              <button
                type="button"
                data-testid="skills-add-open-tab-btn"
                onClick={() => void handleOpenTabPopover()}
                className="h-7 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--bg-subtle)]/80 text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Globe className="w-3 h-3" />
                <span>+ 현재 열린 탭에서 추가</span>
              </button>

              {tabPopoverOpen && (
                <div
                  data-testid="skills-open-tabs-popover"
                  className="absolute right-0 top-full mt-1 z-30 w-72 max-h-48 overflow-y-auto p-1.5 rounded-xl bg-[var(--bg-surface)] ring-1 ring-inset ring-[var(--ring-subtle)] shadow-xl space-y-0.5"
                >
                  {openHttpTabs.length === 0 ? (
                    <div className="px-2.5 py-2 text-[11.5px] text-[var(--text-muted)]">
                      추가 가능한 http(s) 열린 탭이 없습니다.
                    </div>
                  ) : (
                    openHttpTabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          addTargetUrl(tab.url);
                          setTabPopoverOpen(false);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-[var(--bg-subtle)] space-y-0.5"
                      >
                        <div className="text-[11.5px] font-medium truncate">
                          {tab.title || tab.url}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)] truncate">
                          {tab.url}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {draft.targetUrls.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {draft.targetUrls.map((url) => (
                  <span
                    key={url}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--bg-subtle)] text-[11px] max-w-[280px]"
                  >
                    <span className="truncate">{url}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveUrl(url)}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2 w-full">
              <div className="flex-1 min-w-0">
                <RecessedInput
                  value={manualUrlInput}
                  onChange={(e) => setManualUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddManualUrl();
                    }
                  }}
                  placeholder="https://example.com 직접 입력 후 추가"
                />
              </div>
              <button
                type="button"
                onClick={handleAddManualUrl}
                className="h-9 px-3 rounded-lg bg-[var(--bg-subtle)] text-[12px] font-medium shrink-0 cursor-pointer"
              >
                추가
              </button>
            </div>
          </div>

          {/* 프롬프트 에디터 + 미리보기 */}
          <div className="space-y-1.5 flex-1 flex flex-col">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="skills-prompt-mode-edit"
                  onClick={() => setPromptMode('edit')}
                  className={`h-7 px-2.5 rounded-lg text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                    promptMode === 'edit'
                      ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <Pencil className="w-3 h-3" />
                  <span>편집</span>
                </button>
                <button
                  type="button"
                  data-testid="skills-prompt-mode-preview"
                  onClick={() => setPromptMode('preview')}
                  className={`h-7 px-2.5 rounded-lg text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                    promptMode === 'preview'
                      ? 'bg-[var(--bg-dock)] text-[var(--text-on-dock)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>미리보기</span>
                </button>
              </div>
              <span
                className={`text-[11px] font-mono ${
                  draft.prompt.length > MAX_PROMPT_LENGTH
                    ? 'text-[var(--status-danger)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {draft.prompt.length.toLocaleString()} / {MAX_PROMPT_LENGTH.toLocaleString()}자
              </span>
            </div>

            {promptMode === 'edit' ? (
              <textarea
                data-testid="skills-prompt-textarea"
                value={draft.prompt}
                maxLength={MAX_PROMPT_LENGTH}
                onChange={(e) => setDraft((prev) => ({ ...prev, prompt: e.target.value }))}
                rows={14}
                placeholder="AI가 수행할 작업 지침을 마크다운으로 작성하세요..."
                className="w-full min-h-[340px] flex-1 p-3 rounded-xl bg-[var(--bg-subtle)] text-[12.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none resize-y"
              />
            ) : (
              <div
                data-testid="skills-prompt-preview"
                className="min-h-[340px] flex-1 max-h-[480px] overflow-y-auto p-3 rounded-xl bg-[var(--bg-subtle)] space-y-1"
              >
                {renderMarkdownPreviewBlocks(draft.prompt)}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
