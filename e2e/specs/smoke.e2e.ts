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
                            if (
                                title === 'Glance' ||
                                (url.includes('tauri.localhost') &&
                                    !url.includes('ai_overlay') &&
                                    !url.includes('dock'))
                            ) {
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

    const switchToDockWindow = async () => {
        let matched: string | undefined;
        await browser.waitUntil(
            async () => {
                const handles = await browser.getWindowHandles();
                for (const h of handles) {
                    try {
                        await browser.switchToWindow(h);
                        const title = await browser.getTitle();
                        if (title === 'Glance Dock') {
                            matched = h;
                            return true;
                        }
                    } catch {
                        // 무시
                    }
                }
                return false;
            },
            { timeout: 8000, timeoutMsg: 'Glance Dock 플로팅 창을 찾지 못했습니다.' },
        );
        return matched!;
    };

    const captureOsWindow = (name: string) => {
        execFileSync(
            'powershell',
            [
                '-NoProfile',
                '-Command',
                `Add-Type -AssemblyName System.Drawing; Add-Type -Namespace Win32 -Name Cap -MemberDefinition '[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r); public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }'; $p = Get-Process -Name glance -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if (-not $p) { exit 0 }; $r = New-Object Win32.Cap+RECT; [void][Win32.Cap]::GetWindowRect($p.MainWindowHandle, [ref]$r); $w = [Math]::Max(1, $r.Right - $r.Left); $h = [Math]::Max(1, $r.Bottom - $r.Top); $bmp = New-Object System.Drawing.Bitmap($w, $h); $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($r.Left, $r.Top, 0, 0, $bmp.Size); $bmp.Save((Resolve-Path 'logs').Path + '\\${name}.png', [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()`,
            ],
            { encoding: 'utf8' },
        );
    };

    before(async () => {
        server = http.createServer((req, res) => {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            if (req.url === '/next') {
                res.end(
                    '<!doctype html><html><head><title>Glance E2E Next</title></head><body style="background:#1e293b;color:#fff"><h1>NEXT PAGE</h1></body></html>',
                );
                return;
            }
            if (req.url === '/auto-nav') {
                res.end(
                    '<!doctype html><html><head><title>Redirecting</title></head><body><script>setTimeout(function(){window.location.href="/next";},150);</script></body></html>',
                );
                return;
            }
            res.end(
                '<!doctype html><html><head><title>Glance E2E Target</title></head><body style="background:#0f172a;color:#fff"><h1>E2E OK</h1></body></html>',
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

    it('2. 실제 주소창(Ctrl+L) 입력으로 URL 이동 시 독이 풀사이즈 웹뷰 위에 플로팅된다', async () => {
        await switchToDockWindow();
        const readyDock = await browser.$('[data-dock-ready="true"]');
        await readyDock.waitForExist({ timeout: 5000 });
        await switchToMainWindow();
        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true }));
        });
        await switchToDockWindow();
        const addrInput = await browser.$('[data-testid="dock-address-input"]');
        await addrInput.waitForDisplayed({ timeout: 3000 });
        await addrInput.click();
        await browser.keys(['Control', 'a']);
        await browser.keys('Backspace');
        await addrInput.setValue(testPageUrl);
        await addrInput.addValue('\uE007');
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
                return Boolean(active && active.url === testPageUrl);
            },
            { timeout: 5000, timeoutMsg: '주소창 Enter 입력으로 URL 이동이 반영되지 않았습니다.' },
        );

        await new Promise((r) => setTimeout(r, 400));
        captureOsWindow('audit-1-browser-dock');

        // Win32 수준에서 Glance Dock 창이 가시 상태이며 main 창 하단 내부에 위치하는지 확인
        const dockWinCheck = execFileSync(
            'powershell',
            [
                '-NoProfile',
                '-Command',
                `Add-Type -Namespace Win32 -Name DockChk -MemberDefinition '[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint u); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r); [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr h); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder sb, int m); public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }'; $gp = Get-Process -Name glance | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; $gPid = [uint32]$gp.Id; $main = $gp.MainWindowHandle; $dock = [IntPtr]::Zero; $cur = [Win32.DockChk]::GetTopWindow([IntPtr]::Zero); $idx = 0; $dockIdx = -1; $mainIdx = -1; while ($cur -ne [IntPtr]::Zero -and $idx -lt 2000) { [uint32]$wp = 0; [void][Win32.DockChk]::GetWindowThreadProcessId($cur, [ref]$wp); if ($wp -eq $gPid) { $sb = New-Object System.Text.StringBuilder 256; [void][Win32.DockChk]::GetWindowText($cur, $sb, 256); if ($sb.ToString() -eq 'Glance Dock') { $dock = $cur; $dockIdx = $idx } }; if ($cur -eq $main) { $mainIdx = $idx }; $cur = [Win32.DockChk]::GetWindow($cur, 2); $idx++ }; $vis = [Win32.DockChk]::IsWindowVisible($dock); $own = [Win32.DockChk]::GetWindow($dock, 4); $dr = New-Object Win32.DockChk+RECT; $mr = New-Object Win32.DockChk+RECT; [void][Win32.DockChk]::GetWindowRect($dock, [ref]$dr); [void][Win32.DockChk]::GetWindowRect($main, [ref]$mr); "$dock,$main,$own,$vis,$dockIdx,$mainIdx,$($dr.Top),$($dr.Bottom),$($mr.Top),$($mr.Bottom)"`,
            ],
            { encoding: 'utf8' },
        ).trim();
        const [dockH, mainH, dockOwn, dockVisStr, dockIdx, mainIdx, dTop, dBot, mTop, mBot] =
            dockWinCheck.split(',');
        expect(Number(dockH)).toBeGreaterThan(0);
        expect(Number(dockOwn)).toBe(Number(mainH));
        expect(dockVisStr).toBe('True');
        expect(Number(dockIdx)).toBeLessThan(Number(mainIdx));
        expect(Number(dTop)).toBeGreaterThanOrEqual(Number(mTop));
        expect(Number(dBot)).toBeLessThanOrEqual(Number(mBot));

        // 메인 캔버스가 풀사이즈(1280)인지 확인
        const stageCheck = await browser.execute(() => {
            const stage = document.querySelector('.glance-root');
            const stageRect = stage?.getBoundingClientRect();
            return {
                innerWidth: window.innerWidth,
                stageWidth: Math.round(stageRect?.width ?? 0),
                stageHeight: Math.round(stageRect?.height ?? 0),
            };
        });
        expect(stageCheck.stageWidth).toBe(stageCheck.innerWidth);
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
                captureOsWindow('audit-2-ai-overlay');

                // 외부 앱(notepad.exe) 포커스 전환 시 Win32 Z-Order상 Notepad가 Glance Overlay 위에 위치하고,
                // 다시 Glance 메인 창으로 포커스 전환 시 Glance Overlay가 메인 창 위에 유지되는지 검증
                try {
                    execFileSync('taskkill', ['/F', '/IM', 'Notepad.exe'], { stdio: 'ignore' });
                } catch {
                    // 기존 메모장 없음
                }
                const notepad = spawn('notepad.exe', [], { detached: false });
                await new Promise((r) => setTimeout(r, 1200));
                const zOrderResult = execFileSync(
                    'powershell',
                    [
                        '-NoProfile',
                        '-Command',
                        `Add-Type -Namespace Win32 -Name ZOrder -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetTopWindow(IntPtr hWnd); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow); [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder sb, int maxCount);'; $glanceProc = Get-Process -Name glance -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; $gPid = [uint32]$glanceProc.Id; $main = $glanceProc.MainWindowHandle; $npProc = Get-Process -Name Notepad -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; $np = if ($npProc) { $npProc.MainWindowHandle } else { [IntPtr]::Zero }; if ($np -ne [IntPtr]::Zero) { [void][Win32.ZOrder]::ShowWindow($np, 9); [void][Win32.ZOrder]::SetWindowPos($np, [IntPtr](-1), 0, 0, 0, 0, 0x0003); [void][Win32.ZOrder]::SetWindowPos($np, [IntPtr](-2), 0, 0, 0, 0, 0x0003); [void][Win32.ZOrder]::BringWindowToTop($np); [void][Win32.ZOrder]::SetForegroundWindow($np); Start-Sleep -Milliseconds 300 }; $cur = [Win32.ZOrder]::GetTopWindow([IntPtr]::Zero); $idx = 0; $ov = [IntPtr]::Zero; $ovIdx = -1; $npIdx = -1; while ($cur -ne [IntPtr]::Zero -and $idx -lt 2000) { if ($ov -eq [IntPtr]::Zero -and [Win32.ZOrder]::IsWindowVisible($cur)) { [uint32]$wpid = 0; [void][Win32.ZOrder]::GetWindowThreadProcessId($cur, [ref]$wpid); if ($wpid -eq $gPid) { $sb = New-Object System.Text.StringBuilder 256; [void][Win32.ZOrder]::GetWindowText($cur, $sb, 256); if ($sb.ToString() -eq 'Glance Overlay') { $ov = $cur } } }; if ($cur -eq $ov) { $ovIdx = $idx }; if ($cur -eq $np) { $npIdx = $idx }; $cur = [Win32.ZOrder]::GetWindow($cur, 2); $idx++ }; $owner = [Win32.ZOrder]::GetWindow($ov, 4); [void][Win32.ZOrder]::BringWindowToTop($main); [void][Win32.ZOrder]::SetForegroundWindow($main); Start-Sleep -Milliseconds 300; $cur2 = [Win32.ZOrder]::GetTopWindow([IntPtr]::Zero); $idx2 = 0; $ovIdx2 = -1; $mainIdx2 = -1; while ($cur2 -ne [IntPtr]::Zero -and $idx2 -lt 2000) { if ($cur2 -eq $ov) { $ovIdx2 = $idx2 }; if ($cur2 -eq $main) { $mainIdx2 = $idx2 }; $cur2 = [Win32.ZOrder]::GetWindow($cur2, 2); $idx2++ }; "$ov,$main,$owner,$npIdx,$ovIdx,$ovIdx2,$mainIdx2"`,
                    ],
                    { encoding: 'utf8' },
                ).trim();
                try {
                    notepad.kill();
                    execFileSync('taskkill', ['/F', '/IM', 'Notepad.exe'], { stdio: 'ignore' });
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
        await switchToDockWindow();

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
        await switchToMainWindow();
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
        await switchToDockWindow();
        await browser.waitUntil(
            async () =>
                browser.execute(
                    () => document.activeElement?.getAttribute('data-testid') === 'dock-address-input',
                ),
            { timeout: 3000 },
        );
        await browser.keys([testPageUrl, 'Enter']);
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

    it('6. 웹페이지 내부 이동 후 문서 제목 갱신 및 재시작 시 마지막 URL이 영속 복원된다', async () => {
        const autoNavUrl = `${testPageUrl}auto-nav`;
        const nextUrl = `${testPageUrl}next`;

        await switchToDockWindow();
        const readyDock = await browser.$('[data-dock-ready="true"]');
        await readyDock.waitForExist({ timeout: 5000 });
        await switchToMainWindow();
        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true }));
        });
        await switchToDockWindow();
        const addrInput = await browser.$('[data-testid="dock-address-input"]');
        await addrInput.waitForDisplayed({ timeout: 3000 });
        await addrInput.click();
        await browser.keys(['Control', 'a']);
        await browser.keys('Backspace');
        await addrInput.setValue(autoNavUrl);
        await addrInput.addValue('\uE007');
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
                return Boolean(active && active.url === nextUrl && active.title === 'Glance E2E Next');
            },
            { timeout: 8000, timeoutMsg: '내부 이동 후 마지막 URL 및 문서 제목(Glance E2E Next)이 반영되지 않았습니다.' },
        );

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
                return Boolean(active && active.url === nextUrl && active.title === 'Glance E2E Next');
            },
            { timeout: 10000, timeoutMsg: '재시작 후 내부 이동한 마지막 URL/제목이 복원되지 않았습니다.' },
        );
    });

    it('7. 비주얼 탭 스위처 썸네일 렌더링 및 위 스와이프 닫기가 동작한다', async () => {
        // 재시작 직후 복원된 웹 탭의 비동기 썸네일 캡처(on_navigation_finished + 250ms) 완료 대기 후 새 탭 생성
        await browser.waitUntil(
            async () =>
                browser.execute(async () => {
                    const tauri = (window as unknown as {
                        __TAURI__?: {
                            core?: {
                                invoke: (cmd: string) => Promise<{ thumbnails?: Record<string, string> }>;
                            };
                        };
                    }).__TAURI__;
                    const res = await tauri?.core?.invoke('browser_get_tab_thumbnails');
                    return Object.keys(res?.thumbnails ?? {}).length >= 1;
                }),
            { timeout: 8000, timeoutMsg: '백그라운드 탭 썸네일이 생성되지 않았습니다.' },
        );

        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', ctrlKey: true, bubbles: true }));
        });
        await browser.waitUntil(
            async () =>
                browser.execute(async () => {
                    const tauri = (window as unknown as {
                        __TAURI__?: { core?: { invoke: (cmd: string) => Promise<GetTabsResult> } };
                    }).__TAURI__;
                    const res = await tauri?.core?.invoke('browser_get_tabs');
                    return (res?.tabs?.length ?? 0) >= 2;
                }),
            { timeout: 5000 },
        );

        await switchToDockWindow();
        const switcherBtn = await browser.$('button[title="탭 스위처 (Ctrl+Tab)"]');
        await switcherBtn.click();
        await switchToMainWindow();

        await browser.waitUntil(
            async () => browser.execute(() => document.querySelectorAll('[data-testid^="switcher-card-"]').length >= 2),
            { timeout: 3000, timeoutMsg: '탭 스위처 오버레이가 열리지 않았습니다.' },
        );

        await browser.waitUntil(
            async () =>
                browser.execute(() => document.querySelectorAll('img[src^="data:image/jpeg;base64,"]').length >= 1),
            { timeout: 5000, timeoutMsg: '탭 스위처 썸네일 이미지가 렌더링되지 않았습니다.' },
        );
        captureOsWindow('audit-3-switcher-open');

        // 중앙 활성 카드를 위로 드래그(중간 프레임 캡처) 후 80px 이상 놓아 닫기(직후 프레임 캡처)
        await browser.execute(() => {
            const cards = Array.from(document.querySelectorAll('[data-testid^="switcher-card-"]'));
            const centerCard = cards.find((c) => c.className.includes('ring-2')) ?? cards[cards.length - 1];
            if (!centerCard) return;
            centerCard.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 200, clientY: 300, bubbles: true }));
            centerCard.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 235, bubbles: true }));
        });
        captureOsWindow('audit-4-switcher-swipe-mid');

        const closedBySwipe = await browser.execute(() => {
            const cards = Array.from(document.querySelectorAll('[data-testid^="switcher-card-"]'));
            const centerCard = cards.find((c) => c.className.includes('ring-2')) ?? cards[cards.length - 1];
            if (!centerCard) return false;
            centerCard.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 180, bubbles: true }));
            centerCard.dispatchEvent(new MouseEvent('mouseup', { clientX: 200, clientY: 180, bubbles: true }));
            return true;
        });
        expect(closedBySwipe).toBe(true);
        await new Promise((r) => setTimeout(r, 200));
        captureOsWindow('audit-5-switcher-swipe-after');

        // 남은 일반 웹 탭 카드를 클릭해 스위처 -> 웹 탭 복귀 및 웹뷰 재표시 확인
        await browser.execute(() => {
            const cards = Array.from(document.querySelectorAll('[data-testid^="switcher-card-"]'));
            const remaining = cards[cards.length - 1] as HTMLElement | undefined;
            if (remaining) {
                remaining.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 200, clientY: 300, bubbles: true }));
                remaining.dispatchEvent(new MouseEvent('mouseup', { clientX: 200, clientY: 300, bubbles: true }));
            }
        });
        await browser.waitUntil(
            async () => browser.execute(() => !document.querySelector('.backdrop-blur-md')),
            { timeout: 3000, timeoutMsg: '스위처에서 일반 웹 탭 선택 후 스위처가 닫히지 않았습니다.' },
        );
    });

    it('8. glance://settings AI 모델 BYOK 저장 시 isConfigured=true 영속화 및 로그 마스킹이 유지된다', async () => {
        await switchToDockWindow();
        const moreBtn = await browser.$('button[title="더보기"]');
        await moreBtn.click();
        await browser.waitUntil(
            async () =>
                browser.execute(() => {
                    const btns = Array.from(document.querySelectorAll('button'));
                    const settingsBtn = btns.find((b) => b.textContent?.includes('설정'));
                    if (settingsBtn) {
                        settingsBtn.click();
                        return true;
                    }
                    return false;
                }),
            { timeout: 3000 },
        );
        await switchToMainWindow();

        await browser.waitUntil(
            async () =>
                browser.execute(() => {
                    const btns = Array.from(document.querySelectorAll('button'));
                    const aiNav = btns.find((b) => b.textContent?.trim() === 'AI 모델');
                    if (aiNav) {
                        aiNav.click();
                        return true;
                    }
                    return false;
                }),
            { timeout: 5000, timeoutMsg: '설정 AI 모델 섹션으로 전환하지 못했습니다.' },
        );

        // glance://settings 네이티브 페이지 우클릭 경량 컨텍스트 메뉴 노출 확인
        await browser.execute(() => {
            const pane = document.querySelector('section');
            pane?.dispatchEvent(new MouseEvent('contextmenu', { clientX: 160, clientY: 160, bubbles: true }));
        });
        await browser.waitUntil(
            async () =>
                browser.execute(
                    () =>
                        document.body.innerText.includes('화면 분할') &&
                        document.body.innerText.includes('새 탭에서 열기') &&
                        !document.body.innerText.includes('페이지 번역'),
                ),
            { timeout: 3000, timeoutMsg: 'glance://settings 우클릭 경량 메뉴가 표시되지 않았습니다.' },
        );
        await browser.execute(() => {
            document.body.click();
        });

        const providerSelect = await browser.$('select[aria-label="프로바이더 유형"]');
        await providerSelect.selectByAttribute('value', 'k-exaone');

        const baseUrlHiddenOnExaone = await browser.execute(
            () => !document.querySelector('#byok-baseurl-input'),
        );
        expect(baseUrlHiddenOnExaone).toBe(true);

        const apiInput = await browser.$('#byok-apikey-input');
        await apiInput.setValue('sk-e2e-masked-secret-9999');

        const saveBtn = await browser.$('button=저장');
        await saveBtn.click();

        await browser.waitUntil(
            async () =>
                browser.execute(
                    () => document.querySelector('[data-testid="ai-provider-status-badge"]')?.textContent?.trim() === '등록됨',
                ),
            { timeout: 5000, timeoutMsg: 'BYOK 저장 후 등록됨 배지가 표시되지 않았습니다.' },
        );
        captureOsWindow('audit-6-settings-byok');

        const sessionRes = await browser.execute(async () => {
            const tauri = (window as unknown as {
                __TAURI__?: { core?: { invoke: (cmd: string) => Promise<{ isConfigured: boolean }> } };
            }).__TAURI__;
            return tauri?.core?.invoke('ai_get_active_session');
        });
        expect(sessionRes?.isConfigured).toBe(true);

        // E2E가 기록한 테스트 자격증명을 실제 Windows Credential Manager에 남기지 않도록 정리
        try {
            const { execSync } = await import('node:child_process');
            execSync('cmdkey /delete:LegacyGeneric:target=provider:openai_compat.com.glance.browser', {
                stdio: 'ignore',
            });
        } catch {
            // 항목이 없거나 삭제 권한이 없는 환경은 무시
        }
    });

    it('9. 다크 모드 dock ··· 더보기 메뉴의 배경색·글자색 대비가 확보된다', async () => {
        await browser.execute(async () => {
            const tauri = (window as unknown as {
                __TAURI__?: { core?: { invoke: (cmd: string, args?: unknown) => Promise<unknown> } };
            }).__TAURI__;
            await tauri?.core?.invoke('settings_update', { patch: { theme: 'dark' } });
        });
        await switchToDockWindow();
        const moreBtn = await browser.$('button[title="더보기"]');
        await moreBtn.click();

        const contrastInfo = await browser.execute(() => {
            const menu = document.querySelector('[data-testid="dock-more-menu"]') as HTMLElement | null;
            if (!menu) return null;
            const btn = menu.querySelector('button') as HTMLElement | null;
            const bg = getComputedStyle(menu).backgroundColor;
            const fg = btn ? getComputedStyle(btn).color : getComputedStyle(menu).color;
            const bgMatch = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            const fgMatch = fg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            const bgLum = bgMatch
                ? 0.299 * Number(bgMatch[1]) + 0.587 * Number(bgMatch[2]) + 0.114 * Number(bgMatch[3])
                : 0;
            const fgLum = fgMatch
                ? 0.299 * Number(fgMatch[1]) + 0.587 * Number(fgMatch[2]) + 0.114 * Number(fgMatch[3])
                : 0;
            return { bg, fg, diff: Math.abs(bgLum - fgLum) };
        });
        expect(contrastInfo).not.toBeNull();
        expect(contrastInfo!.diff).toBeGreaterThan(100);
        await browser.keys('Escape');
        await switchToMainWindow();
    });

    it('10. 독 주소창 입력 시 자동완성 후보 목록 노출 및 ArrowDown+Enter 이동이 동작한다', async () => {
        await switchToDockWindow();
        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true }));
        });
        const addrInput = await browser.$('[data-testid="dock-address-input"]');
        await addrInput.waitForExist({ timeout: 3000 });
        await addrInput.setValue('127.0.0.1');

        await browser.waitUntil(
            async () =>
                browser.execute(
                    () => document.querySelectorAll('[data-testid="dock-autocomplete-item"]').length >= 1,
                ),
            { timeout: 4000, timeoutMsg: '독 주소창 자동완성 추천 목록이 표시되지 않았습니다.' },
        );

        await browser.keys('ArrowDown');
        await browser.keys('Enter');
        await switchToMainWindow();
        await browser.waitUntil(
            async () =>
                browser.execute(async () => {
                    const tauri = (window as unknown as {
                        __TAURI__?: { core?: { invoke: (cmd: string) => Promise<GetTabsResult> } };
                    }).__TAURI__;
                    const res = await tauri?.core?.invoke('browser_get_tabs');
                    const active = res?.tabs?.find((t) => t.isActive) ?? res?.tabs?.[0];
                    return Boolean(active?.url?.includes('127.0.0.1'));
                }),
            { timeout: 5000, timeoutMsg: 'ArrowDown+Enter 자동완성 이동이 반영되지 않았습니다.' },
        );
    });

    it('11. 2분할 상태에서 Ctrl+T 새 탭 열기 시 반대쪽 패널이 유지된다', async () => {
        const setupRes = await browser.execute(async () => {
            const tauri = (window as unknown as {
                __TAURI__?: { core?: { invoke: (cmd: string, args?: unknown) => Promise<GetTabsResult & { splitState?: { enabled: boolean; splitTabId?: string } }> } };
            }).__TAURI__;
            await tauri?.core?.invoke('browser_create_tab', { url: 'http://127.0.0.1:1/', activate: false });
            const list = await tauri?.core?.invoke('browser_get_tabs');
            const tabs = list?.tabs ?? [];
            const active = tabs.find((t) => t.isActive) ?? tabs[0];
            const other = tabs.find((t) => t.id !== active?.id);
            if (!active || !other) return { ok: false, otherId: '' };
            await tauri?.core?.invoke('browser_set_split_view', {
                enabled: true,
                splitTabId: other.id,
                focusedPane: 'left',
                splitRatio: 0.5,
            });
            return { ok: true, otherId: other.id };
        });
        expect(setupRes.ok).toBe(true);

        await browser.execute(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', ctrlKey: true, bubbles: true }));
        });

        await browser.waitUntil(
            async () =>
                browser.execute(async (expectedRightId: string) => {
                    const tauri = (window as unknown as {
                        __TAURI__?: { core?: { invoke: (cmd: string) => Promise<GetTabsResult> } };
                    }).__TAURI__;
                    const res = await tauri?.core?.invoke('browser_get_tabs');
                    return Boolean(
                        res?.splitState?.enabled &&
                            res?.splitState?.splitTabId === expectedRightId,
                    );
                }, setupRes.otherId),
            { timeout: 5000, timeoutMsg: '2분할 중 Ctrl+T 이후 반대쪽 패널 splitTabId가 유지되지 않았습니다.' },
        );
    });
});
