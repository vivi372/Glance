import fs from 'node:fs';
import { getRuntimeLogPath } from './dbIsolation';

export interface TabSummary {
    id: string;
    url: string;
    title: string;
    isActive: boolean;
    isSleeping?: boolean;
    isPinned?: boolean;
    isMuted?: boolean;
    groupId?: string | null;
}

export interface TabGroupSummary {
    id: string;
    name: string;
    color?: string;
    isCollapsed?: boolean;
    lastActiveTabId?: string | null;
}

export interface GetTabsPayload {
    tabs: TabSummary[];
    groups: TabGroupSummary[];
    splitState?: {
        enabled: boolean;
        splitTabId?: string | null;
        focusedPane?: 'left' | 'right';
        splitRatio?: number;
    };
}

export async function switchToWindowByTitle(targetTitle: string): Promise<boolean> {
    const handles = await browser.getWindowHandles();
    for (const h of handles) {
        await browser.switchToWindow(h);
        const title = await browser.getTitle().catch(() => '');
        if (title === targetTitle) {
            return true;
        }
    }
    return false;
}

export async function switchToMainWindow(): Promise<boolean> {
    return switchToWindowByTitle('Glance');
}

export async function switchToDockWindow(): Promise<boolean> {
    return switchToWindowByTitle('Glance Dock');
}

export async function switchToAiOverlayWindow(): Promise<boolean> {
    return switchToWindowByTitle('Glance Overlay');
}

export async function switchToSplitBarRightWindow(): Promise<boolean> {
    return switchToWindowByTitle('Glance Split Bar Right');
}

export async function invokeTauri<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T> {
    return browser.execute(
        async (cmd: string, payload: Record<string, unknown> | undefined) => {
            const tauri = (window as unknown as {
                __TAURI__?: { core?: { invoke: (c: string, a?: unknown) => Promise<unknown> } };
            }).__TAURI__;
            if (!tauri?.core?.invoke) {
                throw new Error('window.__TAURI__.core.invoke 를 사용할 수 없습니다.');
            }
            return tauri.core.invoke(cmd, payload);
        },
        command,
        args,
    ) as Promise<T>;
}

export async function getTabsState(): Promise<GetTabsPayload> {
    const res = await invokeTauri<GetTabsPayload>('browser_get_tabs');
    return res ?? { tabs: [], groups: [] };
}

export function readRuntimeLogLines(): string[] {
    const logPath = getRuntimeLogPath();
    if (!fs.existsSync(logPath)) return [];
    const raw = fs.readFileSync(logPath, 'utf8');
    return raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
}

export function analyzeRuntimeLogsSince(startLineCount: number): {
    newLines: number;
    errorLines: string[];
    boundsSpamCount: number;
    dockSyncSpamCount: number;
    unmaskedSecretHits: number;
    hasTraceId: boolean;
    hasParamsResultElapsed: boolean;
} {
    const lines = readRuntimeLogLines().slice(startLineCount);
    const errorLines: string[] = [];
    let boundsSpamCount = 0;
    let dockSyncSpamCount = 0;
    let unmaskedSecretHits = 0;
    let hasTraceId = false;
    let hasParamsResultElapsed = false;

    for (const line of lines) {
        if (line.includes('"level":"ERROR"')) errorLines.push(line);
        if (line.includes('browser_set_viewport_bounds')) boundsSpamCount += 1;
        if (line.includes('browser_sync_dock_window')) dockSyncSpamCount += 1;
        if (/sk-[A-Za-z0-9\-_]{10,}|AIza[0-9A-Za-z\-_]{10,}/.test(line)) unmaskedSecretHits += 1;
        if (line.includes('"traceId"')) hasTraceId = true;
        if (line.includes('params=') && line.includes('result=') && line.includes('elapsedMs=')) {
            hasParamsResultElapsed = true;
        }
    }

    return {
        newLines: lines.length,
        errorLines,
        boundsSpamCount,
        dockSyncSpamCount,
        unmaskedSecretHits,
        hasTraceId,
        hasParamsResultElapsed,
    };
}
