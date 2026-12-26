import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function resolveLogPath() {
  if (process.env.GLANCE_RUNTIME_LOG) {
    return process.env.GLANCE_RUNTIME_LOG;
  }
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'com.glance.browser', 'logs', 'glance-runtime.log');
}

function parseEntries(logPath) {
  if (!fs.existsSync(logPath)) {
    console.error(`[eval:report] 로그 파일을 찾을 수 없습니다: ${logPath}`);
    process.exit(1);
  }
  const raw = fs.readFileSync(logPath, 'utf8');
  const entries = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // 손상된 단일 줄은 건너뜀
    }
  }
  return entries;
}

function summarizeTrace(entries, targetTraceId) {
  const byTrace = entries.filter((e) => e.traceId === targetTraceId);
  const startMs = byTrace.length ? Date.parse(byTrace[0].timestamp) : 0;
  const endMs = byTrace.length ? Date.parse(byTrace[byTrace.length - 1].timestamp) : 0;

  let taskId = null;
  for (const e of byTrace) {
    const m = String(e.message || '').match(/taskId=([0-9a-f-]+)/i);
    if (m) {
      taskId = m[1];
      break;
    }
  }

  const related = taskId
    ? entries.filter((e) => e.traceId === targetTraceId || e.traceId === taskId || String(e.message || '').includes(taskId))
    : byTrace;

  let status = 'completed/unknown';
  const tools = [];
  const coordSources = new Set();
  const hitlDecisions = [];

  for (const e of related) {
    const msg = String(e.message || '');
    if (msg.includes('stage=SecurityGate') && msg.includes('code=PROTECTED')) {
      status = 'Protected';
    } else if (msg.includes('stage=StreamAborted') || msg.includes('stage=CancelTokenTriggered')) {
      status = 'aborted';
    } else if (msg.includes('stage=ErrorOrAborted')) {
      status = 'error/aborted';
    }

    const toolMatch = msg.match(/도구 실행 시작 .*?tool=([^\s]+)/);
    if (toolMatch) tools.push(toolMatch[1]);

    const coordMatch = msg.match(/coordSource=([^\s]+)/);
    if (coordMatch) coordSources.add(coordMatch[1]);

    const hitlMatch = msg.match(/HITL 응답 수신 .*?decision=([^\s]+)/);
    if (hitlMatch) hitlDecisions.push(hitlMatch[1]);
  }

  const relStart = related.length ? Date.parse(related[0].timestamp) : startMs;
  const relEnd = related.length ? Date.parse(related[related.length - 1].timestamp) : endMs;
  const durationMs = Number.isFinite(relEnd - relStart) ? Math.max(0, relEnd - relStart) : 0;

  return {
    traceId: targetTraceId,
    status,
    steps: tools.length,
    tools: tools.length ? tools.join(', ') : '-',
    durationMs,
    hitl: hitlDecisions.length ? hitlDecisions.join(', ') : '-',
    coordSource: coordSources.size ? Array.from(coordSources).join(', ') : '-',
  };
}

function main() {
  const argTrace = process.argv[2];
  const logPath = resolveLogPath();
  const entries = parseEntries(logPath);

  let traceIds = [];
  if (argTrace && argTrace.trim()) {
    traceIds = [argTrace.trim()];
  } else {
    const seen = new Set();
    for (let i = entries.length - 1; i >= 0 && traceIds.length < 5; i -= 1) {
      const e = entries[i];
      if (e.target === 'ai_agent::controller' && String(e.message || '').includes('ai_send_message')) {
        if (e.traceId && !seen.has(e.traceId)) {
          seen.add(e.traceId);
          traceIds.push(e.traceId);
        }
      }
    }
  }

  if (traceIds.length === 0) {
    console.log('[eval:report] 요약할 AI traceId 이력이 없습니다.');
    return;
  }

  const rows = traceIds.map((id) => summarizeTrace(entries, id));
  console.table(rows);
}

main();
