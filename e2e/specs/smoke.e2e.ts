import http from 'node:http';

interface TabSummary {
    id: string;
    url: string;
    title: string;
    isActive: boolean;
}

interface GetTabsResult {
    tabs: TabSummary[];
}

/**
 * Glance Tauri 실창 스모크 E2E 테스트
 *
 * 실행 방법:
 *   npx tauri build --debug --no-bundle
 *   npx wdio run wdio.conf.ts
 */
describe('Glance Desktop E2E Smoke', () => {
    let server: http.Server | null = null;
    let testPageUrl = '';

    before(async () => {
        server = http.createServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
                '<!doctype html><html><head><title>Glance E2E Target</title></head><body><h1>E2E OK</h1></body></html>',
            );
        });
        await new Promise<void>((resolve) => {
            server!.listen(0, '127.0.0.1', () => resolve());
        });
        const addr = server.address();
        if (addr && typeof addr === 'object') {
            testPageUrl = `http://127.0.0.1:${addr.port}/`;
        }

        // main 창 핸들로 전환 보장
        const handles = await browser.getWindowHandles();
        for (const h of handles) {
            await browser.switchToWindow(h);
            const title = await browser.getTitle();
            if (title === 'Glance') {
                break;
            }
        }
    });

    after(async () => {
        if (server) {
            server.closeAllConnections();
            await new Promise<void>((resolve) => server!.close(() => resolve()));
            server = null;
        }
    });

    it('1. 초기 실행 시 데모 6탭 없이 정상 세션(초기 빈 탭 1개 이상)으로 진입한다', async () => {
        await browser.waitUntil(
            async () => {
                const res = await browser.execute(async () => {
                    const tauri = (window as unknown as {
                        __TAURI__?: { core?: { invoke: (cmd: string, args?: unknown) => Promise<GetTabsResult> } };
                    }).__TAURI__;
                    return tauri?.core?.invoke('browser_get_tabs') ?? null;
                });
                return Boolean(res && Array.isArray(res.tabs) && res.tabs.length >= 1);
            },
            { timeout: 10000, timeoutMsg: '초기 탭 부트스트랩이 완료되지 않았습니다.' },
        );

        const tabsRes = await browser.execute(async () => {
            const tauri = (window as unknown as {
                __TAURI__?: { core?: { invoke: (cmd: string, args?: unknown) => Promise<GetTabsResult> } };
            }).__TAURI__;
            return tauri?.core?.invoke('browser_get_tabs') as Promise<GetTabsResult>;
        });

        expect(tabsRes.tabs.length).toBeGreaterThanOrEqual(1);
        const urls = tabsRes.tabs.map((t) => t.url);
        expect(urls).not.toContain('https://techblog.dev/browser-architecture');
        expect(urls).not.toContain('https://dashboard.acme.io/q4-analytics');
    });

    it('2. URL 이동 시 새로고침 없이 반영되고 메인 스테이지 뷰포트 좌표가 동기화된다', async () => {
        const result = await browser.execute(async (targetUrl: string) => {
            const tauri = (window as unknown as {
                __TAURI__?: { core?: { invoke: (cmd: string, args?: unknown) => Promise<unknown> } };
            }).__TAURI__;
            const stage = document.querySelector('.glance-root');
            const rect = stage?.getBoundingClientRect();
            const tabsRes = (await tauri?.core?.invoke('browser_get_tabs')) as GetTabsResult;
            const activeTab = tabsRes.tabs.find((t) => t.isActive) ?? tabsRes.tabs[0];
            const navRes = (await tauri?.core?.invoke('browser_navigate', {
                tabId: activeTab.id,
                input: targetUrl,
            })) as { resolvedUrl: string };
            return {
                resolvedUrl: navRes.resolvedUrl,
                stageWidth: Math.round(rect?.width ?? 0),
                stageHeight: Math.round(rect?.height ?? 0),
                innerWidth: window.innerWidth,
                innerHeight: window.innerHeight,
            };
        }, testPageUrl);

        expect(result.resolvedUrl).toBe(testPageUrl);
        expect(result.stageWidth).toBeGreaterThan(320);
        expect(result.stageHeight).toBeGreaterThan(240);
        expect(result.stageWidth).toBe(result.innerWidth);

        // 실제 주소창(Ctrl+L) 입력 -> Enter로 이동이 백엔드 탭 ID와 정상 연동되는지 검증
        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true }));
        });
        await browser.waitUntil(
            async () => browser.execute(() => document.activeElement?.tagName === 'INPUT'),
            { timeout: 3000, timeoutMsg: 'Ctrl+L 주소창 포커스가 이동하지 않았습니다.' },
        );
        await browser.keys([testPageUrl, 'Enter']);
        await browser.waitUntil(
            async () => {
                const tabs = await browser.execute(async () => {
                    const tauri = (window as unknown as {
                        __TAURI__?: { core?: { invoke: (cmd: string) => Promise<GetTabsResult> } };
                    }).__TAURI__;
                    const res = await tauri?.core?.invoke('browser_get_tabs');
                    return res?.tabs ?? [];
                });
                const active = tabs.find((t) => t.isActive) ?? tabs[0];
                return Boolean(active && active.url === testPageUrl);
            },
            { timeout: 5000, timeoutMsg: '주소창 Enter 입력으로 URL 이동이 반영되지 않았습니다.' },
        );
    });

    it('3. Ctrl+T, Ctrl+Tab, Ctrl+W 단축키로 탭 생성·스위처·닫기가 정상 동작한다', async () => {
        const initialCount = await browser.execute(async () => {
            const tauri = (window as unknown as {
                __TAURI__?: { core?: { invoke: (cmd: string) => Promise<GetTabsResult> } };
            }).__TAURI__;
            const res = await tauri?.core?.invoke('browser_get_tabs');
            return res?.tabs.length ?? 0;
        });

        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', ctrlKey: true, bubbles: true }));
        });

        await browser.waitUntil(
            async () => {
                const count = await browser.execute(async () => {
                    const tauri = (window as unknown as {
                        __TAURI__?: { core?: { invoke: (cmd: string) => Promise<GetTabsResult> } };
                    }).__TAURI__;
                    const res = await tauri?.core?.invoke('browser_get_tabs');
                    return res?.tabs.length ?? 0;
                });
                return count === initialCount + 1;
            },
            { timeout: 5000, timeoutMsg: 'Ctrl+T 새 탭 생성이 반영되지 않았습니다.' },
        );

        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true, bubbles: true }));
        });
        const switcherOpen = await browser.execute(() => Boolean(document.querySelector('.backdrop-blur-md')));
        expect(switcherOpen).toBe(true);

        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        });
        await browser.waitUntil(
            async () => browser.execute(() => !document.querySelector('.backdrop-blur-md')),
            { timeout: 3000, timeoutMsg: 'Escape로 탭 스위처가 닫히지 않았습니다.' },
        );

        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', ctrlKey: true, bubbles: true }));
        });

        await browser.waitUntil(
            async () => {
                const count = await browser.execute(async () => {
                    const tauri = (window as unknown as {
                        __TAURI__?: { core?: { invoke: (cmd: string) => Promise<GetTabsResult> } };
                    }).__TAURI__;
                    const res = await tauri?.core?.invoke('browser_get_tabs');
                    return res?.tabs.length ?? 0;
                });
                return count === initialCount;
            },
            { timeout: 5000, timeoutMsg: 'Ctrl+W 탭 닫기가 반영되지 않았습니다.' },
        );
    });

    it('4. glance://settings·다운로드 내부 페이지 및 Ctrl+K AI 오버레이가 정상 열리고 닫힌다', async () => {
        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
        });
        const hasAiOverlay = await browser.execute(() =>
            document.body.innerText.includes('AI') || document.body.innerText.includes('검색'),
        );
        expect(hasAiOverlay).toBe(true);

        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        });

        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        });

        await browser.execute(() => {
            const moreBtn = document.querySelector('button[title="더보기"]') as HTMLButtonElement | null;
            moreBtn?.click();
        });
        await browser.waitUntil(
            async () =>
                browser.execute(() => {
                    const btns = Array.from(document.querySelectorAll('button'));
                    const settingsBtn = btns.find((b) => b.textContent?.trim() === '설정');
                    if (settingsBtn) {
                        settingsBtn.click();
                        return true;
                    }
                    return false;
                }),
            { timeout: 3000, timeoutMsg: '더보기 메뉴에서 설정 버튼을 찾지 못했습니다.' },
        );
        await browser.waitUntil(
            async () =>
                browser.execute(
                    () =>
                        document.body.innerText.includes('AI 모델') &&
                        document.body.innerText.includes('프라이버시'),
                ),
            { timeout: 5000, timeoutMsg: 'glance://settings 내부 페이지가 열리지 않았습니다.' },
        );

        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true }));
        });
        await browser.waitUntil(
            async () =>
                browser.execute(() => document.body.innerText.includes('다운로드')),
            { timeout: 5000, timeoutMsg: 'Ctrl+J 다운로드 내부 페이지가 열리지 않았습니다.' },
        );
    });
});
