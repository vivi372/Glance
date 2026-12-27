import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SkillDefinition } from '../../../shared/types/ipc';
import {
  insertChipElementAtSelection,
  parseRichEditorElement,
} from '../helpers/richEditorHelpers';

export interface MentionableTabItem {
  id: string;
  type?: string;
  domain?: string;
  title: string;
}

interface UseAiRichEditorOptions {
  aiStage: string;
  cmdAiMode: boolean;
  tabs: MentionableTabItem[];
  skills?: SkillDefinition[];
  setCmdAiMode: (v: boolean) => void;
  setAiSweepKey: (updater: (k: number) => number) => void;
  onClearCapturedClip: () => void;
}

/**
 * AI 커맨드 바의 `contentEditable` 인라인 칩 리치 에디터와 `@` 멘션 드롭다운을 관리한다.
 */
export function useAiRichEditor({
  aiStage,
  cmdAiMode,
  tabs,
  skills = [],
  setCmdAiMode,
  setAiSweepKey,
  onClearCapturedClip,
}: UseAiRichEditorOptions) {
  const cmdInputRef = useRef<HTMLInputElement | null>(null);
  const richEditorRef = useRef<HTMLDivElement | null>(null);
  const [editorHasContent, setEditorHasContent] = useState(false);
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false);
  const [mentionFilter, setMentionFilter] = useState('');
  const [mentionSelectedIdx, setMentionSelectedIdx] = useState(0);

  const syncEditorState = useCallback(() => {
    const el = richEditorRef.current;
    if (!el) return;
    const hasChips = el.querySelectorAll('[data-inline-chip]').length > 0;
    const hasText = (el.innerText || '').replace(/\u00A0/g, ' ').trim().length > 0;
    setEditorHasContent(hasChips || hasText);

    const hasCaptureChip = Boolean(el.querySelector('[data-inline-chip="capture"]'));
    if (!hasCaptureChip) {
      onClearCapturedClip();
    }
  }, [onClearCapturedClip]);

  const insertInlineChip = useCallback(
    (kind: string, rawLabel: string, meta = ''): boolean => {
      const el = richEditorRef.current;
      if (!el) return false;
      insertChipElementAtSelection(el, kind, rawLabel, meta, onClearCapturedClip, syncEditorState);
      setMentionMenuOpen(false);
      setMentionFilter('');
      syncEditorState();
      return true;
    },
    [onClearCapturedClip, syncEditorState],
  );

  const parseRichEditor = useCallback(
    () => parseRichEditorElement(richEditorRef.current, tabs),
    [tabs],
  );

  const closeMentionMenu = useCallback(() => {
    setMentionMenuOpen(false);
    setMentionFilter('');
    setMentionSelectedIdx(0);
  }, []);

  const clearRichEditor = useCallback(() => {
    if (richEditorRef.current) {
      richEditorRef.current.innerHTML = '';
    }
    setEditorHasContent(false);
    closeMentionMenu();
  }, [closeMentionMenu]);

  const activateAiMode = useCallback(
    (initialText = '') => {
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
    },
    [setAiSweepKey, setCmdAiMode],
  );

  useEffect(() => {
    if (aiStage === 'command') {
      setTimeout(() => {
        if (cmdAiMode) richEditorRef.current?.focus();
        else cmdInputRef.current?.focus();
      }, 30);
    }
  }, [aiStage, cmdAiMode]);

  const mentionItems = useMemo(() => {
    const q = mentionFilter.trim().toLowerCase();
    const list: Array<{
      id: string;
      tabId?: string;
      kind: 'plan' | 'popup' | 'skill' | 'tab';
      group: '명령' | '스킬' | '열린 탭';
      label: string;
      sub: string;
      description?: string;
      skillName?: string;
    }> = [];
    if (!q || 'plan'.includes(q) || '플랜'.includes(q)) {
      list.push({
        id: 'mention-plan',
        kind: 'plan',
        group: '명령',
        label: 'plan',
        sub: '실행 전 단계별 계획 검토',
      });
    }
    if (!q || 'popup'.includes(q) || '팝업'.includes(q)) {
      list.push({
        id: 'mention-popup',
        kind: 'popup',
        group: '명령',
        label: 'popup',
        sub: '팝업 창에서 메인 탭 방해 없이 실행',
      });
    }
    skills
      .filter(
        (s) =>
          !q ||
          s.slug.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          (s.description || '').toLowerCase().includes(q),
      )
      .forEach((s) => {
        list.push({
          id: `mention-skill-${s.id}`,
          kind: 'skill',
          group: '스킬',
          label: s.slug,
          sub: s.description || s.name,
          description: s.description || s.name,
          skillName: s.name,
        });
      });
    tabs
      .filter((t) => t.type !== 'settings' && t.type !== 'downloads')
      .filter(
        (t) =>
          !q ||
          (t.domain || '').toLowerCase().includes(q) ||
          t.title.toLowerCase().includes(q),
      )
      .forEach((t) => {
        list.push({
          id: `mention-${t.id}`,
          tabId: t.id,
          kind: 'tab',
          group: '열린 탭',
          label: t.domain || '',
          sub: t.title,
        });
      });
    return list;
  }, [mentionFilter, skills, tabs]);

  useEffect(() => {
    if (aiStage === 'closed' || !cmdAiMode) {
      closeMentionMenu();
    }
  }, [aiStage, cmdAiMode, closeMentionMenu]);

  useEffect(() => {
    setMentionSelectedIdx(0);
  }, [mentionFilter, mentionMenuOpen]);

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

    if (/(^|\s)@plan\s$/.test(textBefore)) {
      const range = sel.getRangeAt(0);
      const start = textBefore.lastIndexOf('@plan');
      range.setStart(node, start);
      range.deleteContents();
      insertInlineChip('plan', 'plan');
      return;
    }

    if (/(^|\s)@popup\s$/.test(textBefore)) {
      const range = sel.getRangeAt(0);
      const start = textBefore.lastIndexOf('@popup');
      range.setStart(node, start);
      range.deleteContents();
      insertInlineChip('popup', 'popup');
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

  return {
    cmdInputRef,
    richEditorRef,
    editorHasContent,
    mentionMenuOpen,
    setMentionMenuOpen,
    mentionFilter,
    setMentionFilter,
    mentionSelectedIdx,
    setMentionSelectedIdx,
    mentionItems,
    closeMentionMenu,
    syncEditorState,
    insertInlineChip,
    parseRichEditor,
    clearRichEditor,
    activateAiMode,
    handleRichEditorInput,
  };
}
