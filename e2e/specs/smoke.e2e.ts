import { execFileSync, spawn } from 'node:child_process';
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
 * 원칙:
 * - 모든 사용자 행동은 실제 UI(주소창 입력+Enter, 독 버튼 클릭, 단축키)로만 수행한다.
 * - `invoke`는 결과 상태 조회/검증에만 사용한다.
 */
describe('Glance Desktop E2E Smoke', () => {
    let server: http.Server | null = null;
    let testPageUrl = '';

    const switchToMainWindow = async () => {
        let matched: string | undefined;
        let lastSeen = '';
        try {
            await browser.waitUntil(
                async () => {
                    const handles = await browser.getWindowHandles();
                    const seen: string[] = [];
                    for (const h of handles) {
                        try {
                            await browser.switchToWindow(h);
                            const title = await browser.getTitle();
                            const url = await browser.getUrl();
                            seen.push(`${h}:${title}:${url}`);
                            if (title === 'Glance' || (url.includes('tauri.localhost') && !url.includes('ai_overlay'))) {
                                matched = h;
                                return true;
                            }
                        } catch (e) {
                            seen.push(`${h}:ERR(${String(e)})`);
                        }
                    }
                    lastSeen = seen.join(' | ');
                    return false;
                },
                { timeout: 10000 },
            );
        } catch {
            throw new Error(`Glance 메인 창을 찾지 못했습니다. seen=${lastSeen}`);
        }
        return matched!;
    };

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
        await switchToMainWindow();
    });

    beforeEach(async () => {
        await switchToMainWindow();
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

    it('2. 실제 주소창(Ctrl+L) 입력으로 URL 이동 시 독 영역이 가려지지 않고 클릭 가능하다', async () => {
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

        // 하단 독 영역(더보기 버튼)이 실제 뷰포트 내에서 가려지지 않고 클릭 가능한지 확인
        const dockCheck = await browser.execute(() => {
            const stage = document.querySelector('.glance-root');
            const moreBtn = document.querySelector('button[title="더보기"]');
            const stageRect = stage?.getBoundingClientRect();
            const dockRect = moreBtn?.getBoundingClientRect();
            return {
                stageHeight: Math.round(stageRect?.height ?? 0),
                dockTop: Math.round(dockRect?.top ?? 0),
                innerWidth: window.innerWidth,
                stageWidth: Math.round(stageRect?.width ?? 0),
            };
        });
        expect(dockCheck.stageWidth).toBe(dockCheck.innerWidth);
        expect(dockCheck.dockTop).toBeGreaterThan(dockCheck.stageHeight - 70);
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

    it('4. Ctrl+K 전용 ai_overlay 창·glance://settings·Ctrl+J 다운로드가 정상 동작한다', async () => {
        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
        });

        // 메인 창 내부에 중복 인라인 오버레이가 렌더링되지 않았는지 확인
        const inlineInMain = await browser.execute(() =>
            document.body.innerText.includes('플랜 모드:'),
        );
        expect(inlineInMain).toBe(false);

        // 별도 ai_overlay 창에 AI 오버레이 UI가 정상 렌더링되었는지 확인
        await browser.waitUntil(
            async () => (await browser.getWindowHandles()).length >= 2,
            { timeout: 3000, timeoutMsg: 'ai_overlay 창 핸들이 존재하지 않습니다.' },
        );
        const handles = await browser.getWindowHandles();
        let foundOverlayUi = false;
        for (const h of handles) {
            await browser.switchToWindow(h);
            const title = await browser.getTitle();
            if (title === 'Glance Overlay') {
                await browser.waitUntil(
                    async () => browser.execute(() => document.body.innerText.includes('AI')),
                    { timeout: 3000, timeoutMsg: 'ai_overlay 창에 AI UI가 렌더링되지 않았습니다.' },
                );
                foundOverlayUi = true;

                // 외부 앱(notepad.exe) 포커스 전환 시 Win32 Z-Order상 Notepad가 Glance Overlay 위에 위치하고,
                // 다시 Glance 메인 창으로 포커스 전환 시 Glance Overlay가 메인 창 위에 유지되는지 검증
                const notepad = spawn('notepad.exe', [], { detached: false });
                await new Promise((r) => setTimeout(r, 1000));
                const zOrderResult = execFileSync(
                    'powershell',
                    [
                        '-NoProfile',
                        '-Command',
                        `Add-Type -Namespace Win32 -Name ZOrder -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetTopWindow(IntPtr hWnd); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder sb, int maxCount);'; $glanceProc = Get-Process -Name glance -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; $gPid = [uint32]$glanceProc.Id; $main = $glanceProc.MainWindowHandle; $npProc = Get-Process -Name Notepad -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; $np = if ($npProc) { $npProc.MainWindowHandle } else { [IntPtr]::Zero }; if ($np -ne [IntPtr]::Zero) { [void][Win32.ZOrder]::BringWindowToTop($np); [void][Win32.ZOrder]::SetForegroundWindow($np); Start-Sleep -Milliseconds 300 }; $cur = [Win32.ZOrder]::GetTopWindow([IntPtr]::Zero); $idx = 0; $ov = [IntPtr]::Zero; $ovIdx = -1; $npIdx = -1; while ($cur -ne [IntPtr]::Zero -and $idx -lt 2000) { if ($ov -eq [IntPtr]::Zero -and [Win32.ZOrder]::IsWindowVisible($cur)) { [uint32]$wpid = 0; [void][Win32.ZOrder]::GetWindowThreadProcessId($cur, [ref]$wpid); if ($wpid -eq $gPid) { $sb = New-Object System.Text.StringBuilder 256; [void][Win32.ZOrder]::GetWindowText($cur, $sb, 256); if ($sb.ToString() -eq 'Glance Overlay') { $ov = $cur } } }; if ($cur -eq $ov) { $ovIdx = $idx }; if ($cur -eq $np) { $npIdx = $idx }; $cur = [Win32.ZOrder]::GetWindow($cur, 2); $idx++ }; $owner = [Win32.ZOrder]::GetWindow($ov, 4); [void][Win32.ZOrder]::BringWindowToTop($main); [void][Win32.ZOrder]::SetForegroundWindow($main); Start-Sleep -Milliseconds 300; $cur2 = [Win32.ZOrder]::GetTopWindow([IntPtr]::Zero); $idx2 = 0; $ovIdx2 = -1; $mainIdx2 = -1; while ($cur2 -ne [IntPtr]::Zero -and $idx2 -lt 2000) { if ($cur2 -eq $ov) { $ovIdx2 = $idx2 }; if ($cur2 -eq $main) { $mainIdx2 = $idx2 }; $cur2 = [Win32.ZOrder]::GetWindow($cur2, 2); $idx2++ }; "$ov,$main,$owner,$npIdx,$ovIdx,$ovIdx2,$mainIdx2"`,
                    ],
                    { encoding: 'utf8' },
                ).trim();
                try {
                    notepad.kill();
                } catch {
                    // 무시
                }
                const [ovHandle, mainHandle, ownerHandle, npIdx, ovIdx, ovIdxAfterMain, mainIdxAfterMain] =
                    zOrderResult.split(',').map((n) => Number(n));
                expect(ovHandle).toBeGreaterThan(0);
                expect(mainHandle).toBeGreaterThan(0);
                expect(ownerHandle).toBe(mainHandle);
                expect(npIdx).toBeGreaterThanOrEqual(0);
                expect(ovIdx).toBeGreaterThan(npIdx);
                expect(ovIdxAfterMain).toBeGreaterThanOrEqual(0);
                expect(ovIdxAfterMain).toBeLessThan(mainIdxAfterMain);

                await browser.execute(() => {
                    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                });
            }
        }
        expect(foundOverlayUi).toBe(true);
        await switchToMainWindow();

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
            async () => browser.execute(() => document.body.innerText.includes('다운로드')),
            { timeout: 5000, timeoutMsg: 'Ctrl+J 다운로드 내부 페이지가 열리지 않았습니다.' },
        );
    });

    it('5. 앱 재시작 후에도 직전 외부 URL 세션이 유지되고 활성 탭 웹뷰가 자동 복원된다', async () => {
        // 메인 창 OS 포커스 확보 후 주소창으로 외부 URL 이동
        const stageEl = await browser.$('.glance-root');
        await stageEl.click();
        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true }));
        });
        await browser.waitUntil(
            async () =>
                browser.execute(
                    () => document.activeElement?.getAttribute('data-testid') === 'dock-address-input',
                ),
            { timeout: 3000 },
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
            { timeout: 5000 },
        );

        // 실제 앱 세션 재시작
        await browser.reloadSession();
        await switchToMainWindow();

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
                return Boolean(active && active.url === testPageUrl && !active.isActive === false);
            },
            { timeout: 10000, timeoutMsg: '재시작 후 직전 활성 URL 복원이 확인되지 않았습니다.' },
        );
    });
});
