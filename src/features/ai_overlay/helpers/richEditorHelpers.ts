const CHIP_ICON_SVG: Record<string, string> = {
  plan: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/></svg>',
  popup: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><rect x="10" y="10" width="8" height="8" rx="1.5"/></svg>',
  skill: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.8h6.1l-4.9 3.6 1.9 5.8-5-3.6-5 3.6 1.9-5.8-4.9-3.6h6.1z"/></svg>',
  tab: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
  capture: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>',
  quote: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
};

export interface ParsedRichEditor {
  text: string;
  hasPlan: boolean;
  hasPopup: boolean;
  hasCapture: boolean;
  tabs: (string | null)[];
  mentionedTabIds: string[];
  skillSlug?: string;
}

/**
 * contentEditable 리치 에디터에 인라인 칩 DOM 노드를 생성·삽입한다.
 */
export function insertChipElementAtSelection(
  el: HTMLDivElement,
  kind: string,
  rawLabel: string,
  meta: string,
  onRemoveCapture: () => void,
  onSync: () => void,
): void {
  el.focus();
  const cleanLabel = rawLabel.replace(/^@/, '');

  const chip = document.createElement('span');
  chip.setAttribute('contenteditable', 'false');
  chip.setAttribute('data-inline-chip', kind);
  chip.setAttribute('data-chip-label', cleanLabel);
  if (kind === 'tab' && meta) {
    chip.setAttribute('data-tab-id', meta);
  }
  if (kind === 'skill') {
    chip.setAttribute('data-skill-slug', cleanLabel);
    if (meta) {
      chip.setAttribute('title', meta);
    }
  }
  chip.className = `glance-inline-chip glance-chip-${kind}`;

  if (CHIP_ICON_SVG[kind]) {
    const iconWrap = document.createElement('span');
    iconWrap.className = 'inline-flex items-center shrink-0 opacity-85';
    iconWrap.innerHTML = CHIP_ICON_SVG[kind];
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
    if (kind === 'capture') onRemoveCapture();
    onSync();
    el.focus();
  });
  chip.appendChild(removeBtn);

  const space = document.createTextNode('\u00A0');
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
    const range = sel.getRangeAt(0);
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
}

/**
 * contentEditable 리치 에디터에서 칩 정보와 순수 프롬프트 텍스트를 파싱한다.
 */
export function parseRichEditorElement(
  el: HTMLDivElement | null,
  tabs: Array<{ id: string; domain?: string }>,
): ParsedRichEditor {
  if (!el) return { text: '', hasPlan: false, hasPopup: false, hasCapture: false, tabs: [], mentionedTabIds: [] };
  const chips = Array.from(el.querySelectorAll('[data-inline-chip]'));
  const hasPlan = chips.some((c) => c.getAttribute('data-inline-chip') === 'plan');
  const hasPopup = chips.some((c) => c.getAttribute('data-inline-chip') === 'popup');
  const hasCapture = chips.some((c) => c.getAttribute('data-inline-chip') === 'capture');
  const skillChip = chips.find((c) => c.getAttribute('data-inline-chip') === 'skill');
  const skillSlug = skillChip
    ? (skillChip.getAttribute('data-skill-slug') || skillChip.getAttribute('data-chip-label') || undefined)
    : undefined;
  const tabChips = chips.filter((c) => c.getAttribute('data-inline-chip') === 'tab');
  const tabLabels = tabChips.map((c) => c.getAttribute('data-chip-label'));
  const mentionedTabIds = tabChips
    .map((c) => {
      const explicitId = c.getAttribute('data-tab-id');
      if (explicitId) return explicitId;
      const label = c.getAttribute('data-chip-label');
      return tabs.find((t) => t.domain === label)?.id ?? null;
    })
    .filter((id): id is string => Boolean(id));

  const clone = el.cloneNode(true) as HTMLDivElement;
  clone.querySelectorAll('.glance-chip-remove').forEach((b) => b.remove());
  clone.querySelectorAll('[data-inline-chip="plan"]').forEach((c) => c.remove());
  clone.querySelectorAll('[data-inline-chip="popup"]').forEach((c) => c.remove());
  clone.querySelectorAll('[data-inline-chip="skill"]').forEach((c) => c.remove());
  const text = (clone.innerText ?? clone.textContent ?? '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    text: text || (hasPlan && !skillSlug ? '페이지 분석 및 이메일 입력' : ''),
    hasPlan: hasPlan || text.includes('@plan'),
    hasPopup: hasPopup || text.includes('@popup'),
    hasCapture,
    tabs: tabLabels,
    mentionedTabIds,
    skillSlug,
  };
}
