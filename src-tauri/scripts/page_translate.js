(() => {
  if (window.__GLANCE_TRANSLATE_API__) return;

  const TOKEN = '__GLANCE_CTX_TOKEN__';
  const EXCLUDED_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'CODE',
    'PRE',
    'KBD',
    'SAMP',
    'SVG',
    'TEXTAREA',
    'INPUT',
    'SELECT',
    'OPTION',
  ]);
  const MAX_BATCH_ITEMS = 14;
  const MAX_BATCH_CHARS = 1800;
  const MAX_CONCURRENT_BATCHES = 2;

  let enabled = false;
  let isMutating = false;
  let nodeCache = new WeakMap();
  let textCache = new Map();
  let trackedNodes = new Set();
  let observedElements = new WeakSet();
  let pendingNodes = [];
  let inFlightBatches = 0;
  let pendingRequests = new Map();
  let seq = 0;
  let intersectionObs = null;
  let mutationObs = null;
  let flushScheduled = false;

  function shouldSkipText(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return true;
    const letters = trimmed.match(/\p{L}/gu);
    if (!letters || letters.length === 0) return true;
    const hangul = trimmed.match(/[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/g);
    const hangulRatio = (hangul ? hangul.length : 0) / letters.length;
    return hangulRatio >= 0.5;
  }

  function isExcludedElement(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (EXCLUDED_TAGS.has(cur.tagName)) return true;
      if (cur.hasAttribute && cur.hasAttribute('data-glance-shadow')) return true;
      const ce = cur.getAttribute ? cur.getAttribute('contenteditable') : null;
      if (ce === 'true' || ce === '') return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function collectTextNodes(root) {
    const targetRoot = root || document.body;
    if (!targetRoot) return [];
    const results = [];
    const walker = document.createTreeWalker(targetRoot, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || isExcludedElement(parent)) continue;
      const cached = nodeCache.get(node);
      const original = cached ? cached.original : node.nodeValue || '';
      if (shouldSkipText(original)) continue;
      results.push(node);
    }
    return results;
  }

  function applyTranslationToNode(node, translatedText) {
    if (!node || !node.parentElement) return;
    const entry = nodeCache.get(node);
    if (!entry) return;
    entry.translated = translatedText;
    textCache.set(entry.original.trim(), translatedText);
    if (!enabled) return;
    isMutating = true;
    try {
      node.nodeValue = translatedText;
    } finally {
      isMutating = false;
    }
  }

  function enqueueNode(node) {
    const entry = nodeCache.get(node);
    if (!entry) return;
    const key = entry.original.trim();
    if (entry.translated !== null) {
      applyTranslationToNode(node, entry.translated);
      return;
    }
    const cachedText = textCache.get(key);
    if (cachedText !== undefined) {
      applyTranslationToNode(node, cachedText);
      return;
    }
    if (!pendingNodes.includes(node)) {
      pendingNodes.push(node);
    }
    scheduleFlush();
  }

  function scheduleFlush() {
    if (flushScheduled || !enabled) return;
    flushScheduled = true;
    setTimeout(() => {
      flushScheduled = false;
      flushQueue();
    }, 30);
  }

  function flushQueue() {
    if (!enabled) return;
    while (inFlightBatches < MAX_CONCURRENT_BATCHES && pendingNodes.length > 0) {
      const batchNodes = [];
      const items = [];
      let totalChars = 0;

      while (pendingNodes.length > 0 && batchNodes.length < MAX_BATCH_ITEMS) {
        const node = pendingNodes.shift();
        if (!node || !node.parentElement) continue;
        const entry = nodeCache.get(node);
        if (!entry) continue;
        const key = entry.original.trim();
        const cachedText = entry.translated ?? textCache.get(key);
        if (cachedText !== undefined) {
          applyTranslationToNode(node, cachedText);
          continue;
        }
        if (items.length > 0 && totalChars + key.length > MAX_BATCH_CHARS) {
          pendingNodes.unshift(node);
          break;
        }
        const id = String(batchNodes.length);
        batchNodes.push(node);
        items.push({ id, text: entry.original });
        totalChars += key.length;
      }

      if (items.length === 0) continue;

      const requestId = `tr-${++seq}-${Date.now()}`;
      inFlightBatches += 1;
      pendingRequests.set(requestId, batchNodes);
      window.chrome?.webview?.postMessage?.(
        JSON.stringify({
          type: 'glance-translate-batch',
          token: TOKEN,
          requestId,
          items,
        }),
      );
    }
  }

  function setupObservers() {
    if (typeof IntersectionObserver !== 'undefined' && !intersectionObs) {
      intersectionObs = new IntersectionObserver(
        (entries) => {
          if (!enabled) return;
          for (const ioEntry of entries) {
            if (!ioEntry.isIntersecting) continue;
            intersectionObs.unobserve(ioEntry.target);
            const nodes = collectTextNodes(ioEntry.target);
            for (const n of nodes) {
              registerAndQueueNode(n);
            }
          }
        },
        { rootMargin: '400px 0px' },
      );
    }

    if (typeof MutationObserver !== 'undefined' && !mutationObs && document.body) {
      mutationObs = new MutationObserver((mutations) => {
        if (!enabled || isMutating) return;
        for (const mut of mutations) {
          for (const added of mut.addedNodes) {
            if (added.nodeType === 3 || added.nodeType === 1) {
              pendingMutationNodes.add(added);
            }
          }
        }
        if (pendingMutationNodes.size > 0 && mutationDebounceTimer === null) {
          mutationDebounceTimer = setTimeout(flushPendingMutations, 80);
        }
      });
      mutationObs.observe(document.body, { childList: true, subtree: true });
    }
  }

  let pendingMutationNodes = new Set();
  let mutationDebounceTimer = null;

  function flushPendingMutations() {
    mutationDebounceTimer = null;
    if (!enabled || pendingMutationNodes.size === 0) {
      pendingMutationNodes.clear();
      return;
    }
    const batch = Array.from(pendingMutationNodes);
    pendingMutationNodes.clear();
    for (const added of batch) {
      if (!added || !added.isConnected) continue;
      if (added.nodeType === 3) {
        const parent = added.parentElement;
        if (parent && !isExcludedElement(parent)) {
          const text = added.nodeValue || '';
          if (!shouldSkipText(text)) registerAndQueueNode(added);
        }
      } else if (added.nodeType === 1) {
        const nodes = collectTextNodes(added);
        for (const n of nodes) registerAndQueueNode(n);
      }
    }
  }

  function registerAndQueueNode(node) {
    if (!nodeCache.has(node)) {
      nodeCache.set(node, { original: node.nodeValue || '', translated: null });
      trackedNodes.add(node);
    }
    const entry = nodeCache.get(node);
    const key = entry.original.trim();
    const cachedText = entry.translated ?? textCache.get(key);
    if (cachedText !== undefined) {
      applyTranslationToNode(node, cachedText);
      return;
    }
    const parent = node.parentElement;
    if (intersectionObs && parent && !observedElements.has(parent)) {
      observedElements.add(parent);
      intersectionObs.observe(parent);
      // 초기 뷰포트 내 노드는 즉시 큐잉
      const rect = parent.getBoundingClientRect ? parent.getBoundingClientRect() : null;
      if (!rect || (rect.top <= window.innerHeight + 400 && rect.bottom >= -400)) {
        enqueueNode(node);
      }
    } else {
      enqueueNode(node);
    }
  }

  function enable() {
    enabled = true;
    window.__GLANCE_TRANSLATED__ = true;
    setupObservers();
    const nodes = collectTextNodes(document.body);
    for (const node of nodes) {
      registerAndQueueNode(node);
    }
    flushQueue();
  }

  function disable() {
    enabled = false;
    window.__GLANCE_TRANSLATED__ = false;
    pendingNodes = [];
    pendingRequests.clear();
    inFlightBatches = 0;
    if (intersectionObs) {
      intersectionObs.disconnect();
      intersectionObs = null;
    }
    if (mutationDebounceTimer !== null) {
      clearTimeout(mutationDebounceTimer);
      mutationDebounceTimer = null;
    }
    pendingMutationNodes.clear();
    if (mutationObs) {
      mutationObs.disconnect();
      mutationObs = null;
    }
    observedElements = new WeakSet();
    isMutating = true;
    try {
      for (const node of trackedNodes) {
        const entry = nodeCache.get(node);
        if (entry && node.parentElement) {
          node.nodeValue = entry.original;
        }
      }
    } finally {
      isMutating = false;
    }
  }

  function onBatchResult(payload) {
    if (!payload || !payload.requestId) return;
    const batchNodes = pendingRequests.get(payload.requestId);
    pendingRequests.delete(payload.requestId);
    inFlightBatches = Math.max(0, inFlightBatches - 1);

    if (enabled && batchNodes && Array.isArray(payload.items)) {
      for (const item of payload.items) {
        const idx = Number(item.id);
        const node = Number.isInteger(idx) ? batchNodes[idx] : null;
        if (node && typeof item.translated === 'string') {
          applyTranslationToNode(node, item.translated);
        }
      }
    }
    if (enabled) {
      flushQueue();
    }
  }

  window.addEventListener('pagehide', () => {
    disable();
    nodeCache = new WeakMap();
    textCache = new Map();
    trackedNodes.clear();
  });

  window.__GLANCE_TRANSLATE_API__ = {
    enable,
    disable,
    onBatchResult,
    isEnabled: () => enabled,
    shouldSkipText,
    collectTextNodes,
  };
})();
