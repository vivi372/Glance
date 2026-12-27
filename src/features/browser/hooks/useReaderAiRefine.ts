import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listenEvent } from '../../../shared/api/tauriClient';
import type { ReaderContentDto } from '../../../shared/types/ipc';
import { createTraceId, isTauriRuntime } from '../../../shared/utils/runtime';
import { browserApi } from '../api/browserApi';
import { parseReaderRefineStream } from '../helpers/readerStreamParser';

export type ReaderRefineStatus = 'idle' | 'refining' | 'refined';
export type ReaderViewMode = 'original' | 'refined';

interface ReaderRefineChunkPayload {
  requestId: string;
  tabId: string;
  delta: string;
  traceId: string;
}

interface ReaderRefineDonePayload {
  requestId: string;
  tabId: string;
  traceId: string;
  usedFallback: boolean;
  notice?: string;
}

interface ReaderRefineErrorPayload {
  requestId: string;
  tabId: string;
  traceId: string;
  message: string;
}

interface CachedRefineEntry {
  cacheKey: string;
  rawText: string;
}

function buildRefineCacheKey(tabId: string, content: ReaderContentDto | null | undefined): string {
  if (!tabId || !content?.contentHtml) return '';
  return `${tabId}::${content.title}::${content.contentHtml.length}::${content.contentHtml.slice(0, 120)}`;
}

/**
 * 리더 모드 본문의 실시간 스트리밍 AI 보정 실행·취소·원본/보정 토글 및 탭 단위 로컬 캐시를 관리합니다.
 */
export function useReaderAiRefine(
  tabId: string | undefined,
  remoteContent: ReaderContentDto | null | undefined,
) {
  const [status, setStatus] = useState<ReaderRefineStatus>('idle');
  const [viewMode, setViewMode] = useState<ReaderViewMode>('original');
  const [rawStreamText, setRawStreamText] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const cacheRef = useRef<Map<string, CachedRefineEntry>>(new Map());
  const activeRequestIdRef = useRef<string>('');
  const activeCacheKeyRef = useRef<string>('');
  const rawStreamRef = useRef<string>('');
  const statusRef = useRef<ReaderRefineStatus>(status);
  statusRef.current = status;

  const cacheKey = buildRefineCacheKey(tabId ?? '', remoteContent);
  activeCacheKeyRef.current = cacheKey;

  useEffect(() => {
    setErrorMessage(null);
    activeRequestIdRef.current = '';
    rawStreamRef.current = '';
    if (!cacheKey) {
      setStatus('idle');
      setViewMode('original');
      setRawStreamText('');
      return;
    }
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      rawStreamRef.current = cached.rawText;
      setRawStreamText(cached.rawText);
      setStatus('refined');
      setViewMode('refined');
      return;
    }
    setStatus('idle');
    setViewMode('original');
    setRawStreamText('');
  }, [cacheKey]);

  // 실시간 스트리밍 청크/완료/오류 이벤트 구독
  useEffect(() => {
    if (!isTauriRuntime()) return undefined;
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    const bind = async () => {
      const uChunk = await listenEvent<ReaderRefineChunkPayload>(
        'reader:refine_chunk',
        (payload) => {
          if (disposed || !payload || payload.requestId !== activeRequestIdRef.current) return;
          if (!payload.delta) return;
          rawStreamRef.current += payload.delta;
          setRawStreamText(rawStreamRef.current);
          setViewMode('refined');
        },
      );
      const uDone = await listenEvent<ReaderRefineDonePayload>('reader:refine_done', (payload) => {
        if (disposed || !payload || payload.requestId !== activeRequestIdRef.current) return;
        if (payload.usedFallback) {
          setStatus('idle');
          setViewMode('original');
          setErrorMessage(payload.notice ?? 'AI 보정을 적용하지 못해 원본을 유지했습니다.');
          return;
        }
        const finalRaw = rawStreamRef.current;
        if (activeCacheKeyRef.current && finalRaw.trim()) {
          cacheRef.current.set(activeCacheKeyRef.current, {
            cacheKey: activeCacheKeyRef.current,
            rawText: finalRaw,
          });
        }
        setStatus('refined');
        setViewMode('refined');
      });
      const uErr = await listenEvent<ReaderRefineErrorPayload>('reader:refine_error', (payload) => {
        if (disposed || !payload || payload.requestId !== activeRequestIdRef.current) return;
        setStatus('idle');
        setViewMode('original');
        setErrorMessage(payload.message || '리더 모드 AI 보정 중 오류가 발생했습니다.');
      });
      if (disposed) {
        uChunk();
        uDone();
        uErr();
        return;
      }
      unlisteners.push(uChunk, uDone, uErr);
    };

    void bind();
    return () => {
      disposed = true;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  // 탭 변경 또는 리더모드 종료(언마운트) 시 진행 중 보정 요청 취소
  useEffect(() => {
    const currentTabId = tabId ?? '';
    return () => {
      activeRequestIdRef.current = '';
      if (currentTabId && statusRef.current === 'refining' && isTauriRuntime()) {
        void browserApi.cancelReaderRefine(currentTabId, { suppressAutoFeedback: true }).catch(() => {});
      }
    };
  }, [tabId]);

  const startRefine = useCallback(async () => {
    if (!tabId || !remoteContent?.contentHtml) return;
    const targetKey = buildRefineCacheKey(tabId, remoteContent);
    const cached = cacheRef.current.get(targetKey);
    if (cached) {
      rawStreamRef.current = cached.rawText;
      setRawStreamText(cached.rawText);
      setStatus('refined');
      setViewMode('refined');
      return;
    }

    const requestId = createTraceId();
    activeRequestIdRef.current = requestId;
    rawStreamRef.current = '';
    setRawStreamText('');
    setErrorMessage(null);
    setStatus('refining');

    try {
      const res = await browserApi.refineReaderContent(
        {
          tabId,
          requestId,
          title: remoteContent.title || '',
          byline: remoteContent.byline,
          siteName: remoteContent.siteName,
          contentHtml: remoteContent.contentHtml,
        },
        { suppressAutoFeedback: true },
      );
      if (activeRequestIdRef.current !== requestId || activeCacheKeyRef.current !== targetKey) {
        return;
      }
      if (res.usedFallback) {
        setStatus('idle');
        setViewMode('original');
        setErrorMessage(res.notice ?? 'AI 보정을 적용하지 못해 원본을 유지했습니다.');
        return;
      }
      const finalRaw = rawStreamRef.current.trim() ? rawStreamRef.current : res.refinedContentHtml;
      rawStreamRef.current = finalRaw;
      setRawStreamText(finalRaw);
      cacheRef.current.set(targetKey, { cacheKey: targetKey, rawText: finalRaw });
      setStatus('refined');
      setViewMode('refined');
    } catch (err) {
      if (activeRequestIdRef.current !== requestId || activeCacheKeyRef.current !== targetKey) {
        return;
      }
      setStatus('idle');
      setViewMode('original');
      const msg = err instanceof Error ? err.message : '리더 모드 AI 보정 중 오류가 발생했습니다.';
      if (!msg.includes('중단')) {
        setErrorMessage(msg);
      }
    }
  }, [tabId, remoteContent]);

  const cancelRefine = useCallback(() => {
    if (!tabId) return;
    activeRequestIdRef.current = '';
    rawStreamRef.current = '';
    setRawStreamText('');
    setStatus('idle');
    setViewMode('original');
    if (isTauriRuntime()) {
      void browserApi.cancelReaderRefine(tabId, { suppressAutoFeedback: true }).catch(() => {});
    }
  }, [tabId]);

  const toggleViewMode = useCallback(() => {
    setViewMode((prev) => (prev === 'refined' ? 'original' : 'refined'));
  }, []);

  const parsedStream = useMemo(() => parseReaderRefineStream(rawStreamText), [rawStreamText]);
  const isRefinedView =
    viewMode === 'refined' && (status === 'refined' || (status === 'refining' && rawStreamText.length > 0));

  return {
    status,
    viewMode,
    parsedStream,
    errorMessage,
    isRefinedView,
    startRefine,
    cancelRefine,
    toggleViewMode,
  };
}
