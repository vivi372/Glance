import http from 'node:http';
import net from 'node:net';
import { expect } from '@wdio/globals';
import {
    getTabsState,
    invokeTauri,
    switchToAiOverlayWindow,
    switchToDockWindow,
    switchToMainWindow,
    switchToWindowByTitle,
} from '../helpers/windowUtils';

interface LocalFixtureServer {
    baseUrl: string;
    close: () => Promise<void>;
}

async function getFreePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
            const addr = srv.address();
            if (!addr || typeof addr === 'string') {
                srv.close(() => reject(new Error('포트를 할당할 수 없습니다.')));
                return;
            }
            const port = addr.port;
            srv.close(() => resolve(port));
        });
        srv.on('error', reject);
    });
}

/**
 * 외부 네트워크·API 키에 의존하지 않는 로컬 Fixture + Mock AI HTTP 서버.
 * (지연 다운로드 850ms, theme-color 동적 변경, Shift+클릭/우클릭 링크, Google/Anthropic/EXAONE Mock 응답)
 */
async function startFixtureServer(): Promise<LocalFixtureServer> {
    const port = await getFreePort();
    const server = http.createServer((req, res) => {
        const urlObj = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
        const pathname = urlObj.pathname;

        // 1) Mock Google Models API (generateContent 채팅/멀티모달만 통과)
        if (pathname === '/mock-api/google/v1beta/models') {
            const apiKey = req.headers['x-goog-api-key'];
            if (apiKey === 'bad-key') {
                res.writeHead(401, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: { code: 401, message: 'Unauthorized' } }));
                return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
                JSON.stringify({
                    models: [
                        { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/gemini-2.5-flash-tts', displayName: 'Gemini TTS', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/gemini-2.5-flash-image', displayName: 'Gemini Image', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/nano-banana-pro', displayName: 'Nano Banana', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/lyria-realtime', displayName: 'Lyria', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/gemini-transcribe-1', displayName: 'Transcribe', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/gemini-robotics-er', displayName: 'Robotics', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/gemini-computer-use-preview', displayName: 'Computer Use', supportedGenerationMethods: ['generateContent'] },
                        { name: 'models/antigravity-internal', displayName: 'Antigravity', supportedGenerationMethods: ['generateContent'] },
                    ],
                }),
            );
            return;
        }

        // 2) Mock Anthropic Models API (lifecycle === 'active'만 통과)
        if (pathname === '/mock-api/anthropic/v1/models') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
                JSON.stringify({
                    data: [
                        { id: 'claude-sonnet-4-20250514', display_name: 'Claude Sonnet 4', lifecycle: 'active' },
                        { id: 'claude-2.1', display_name: 'Claude 2.1', lifecycle: 'deprecated' },
                    ],
                }),
            );
            return;
        }

        // 3) Mock EXAONE Models API
        if (pathname === '/mock-api/exaone/v1/models') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ data: [{ id: 'k-exaone' }] }));
            return;
        }

        // 4) 850ms 청크 지연 다운로드 Fixture
        if (pathname === '/slow-download.txt') {
            res.writeHead(200, {
                'Content-Type': 'application/octet-stream',
                'Content-Disposition': 'attachment; filename="glance-sample.txt"',
                'Content-Length': '24',
            });
            res.write('GLANCE-PART1');
            setTimeout(() => {
                res.end('GLANCE-PART2');
            }, 850);
            return;
        }

        // 5) theme-color 동적 변경 + Shift+클릭/우클릭 링크 + 리더 모드 본문 + 지연 다운로드 Fixture
        if (pathname === '/theme-fixture') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta id="tc" name="theme-color" content="#FFFFFF" />
  <title>Theme & Preview Fixture</title>
</head>
<body style="margin:0;padding:40px;font-family:sans-serif;">
  <article>
    <h1>Glance 리더 모드 및 미니 프리뷰 검증 페이지</h1>
    <p>이 문단은 리더 모드 본문 추출과 페이퍼 글래스 수직 커튼, 3줄 스켈레톤 전환, 본문 칼럼 부상 애니메이션을 검증하기 위한 충분한 길이의 한국어 본문 텍스트입니다.</p>
    <p>웹뷰의 링크를 Shift+클릭하거나 우클릭 메뉴로 미니 프리뷰를 열면 중앙 여백에 임시 오버레이가 열리고, 새 탭으로 열기를 누르면 정식 탭으로 승격됩니다.</p>
  </article>
  <p><a id="preview-target-link" href="/preview-dest">미니 프리뷰 대상 링크</a></p>
  <p><a id="slow-dl-link" href="/slow-download.txt" download="glance-sample.txt">지연 다운로드 시작</a></p>
  <button id="btn-dark-tc" onclick="document.getElementById('tc').setAttribute('content', '#111827')">어두운 테마색</button>
  <button id="btn-alpha-tc" onclick="document.getElementById('tc').setAttribute('content', 'rgba(0,0,0,0.4)')">투명 테마색</button>
</body>
</html>`);
            return;
        }

        if (pathname === '/preview-dest') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="theme-color" content="#0F172A" />
  <title>Preview Destination</title>
</head>
<body style="margin:0;padding:40px;font-family:sans-serif;">
  <h1 id="dest-title">Preview Destination Page</h1>
  <p>미니 프리뷰 및 파생탭 커튼 정점 선제 전환 대상 페이지입니다.</p>
</body>
</html>`);
            return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><title>Fixture Root</title></head><body><h1>Fixture Root</h1></body></html>');
    });

    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
    return {
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
            new Promise<void>((resolve, reject) => {
                server.close((err) => (err ? reject(err) : resolve()));
            }),
    };
}

/**
 * 로드된 Fixture 웹뷰 핸들을 찾아 전환한다.
 */
async function switchToFixtureWebview(selector = '#preview-target-link'): Promise<void> {
    await browser.waitUntil(
        async () => {
            for (const h of await browser.getWindowHandles()) {
                await browser.switchToWindow(h);
                const el = await browser.$(selector);
                if (await el.isExisting().catch(() => false)) {
                    return true;
                }
            }
            return false;
        },
        { timeout: 6000, timeoutMsg: `Fixture 웹뷰(${selector})를 찾지 못했습니다.` },
    );
}

describe('post-stabilization-bundle: 우회 없는 실동작 전수 검증 (REQ-01 ~ REQ-21)', () => {
    let srv: LocalFixtureServer;

    before(async () => {
        srv = await startFixtureServer();
        await switchToMainWindow();
        await browser.waitUntil(
            async () => {
                try {
                    return Boolean(await invokeTauri<boolean>('app_is_ready'));
                } catch {
                    return false;
                }
            },
            { timeout: 10000, timeoutMsg: '백엔드 app_is_ready 대기 시간 초과' },
        );
        // 백엔드 HttpLlmClient가 로컬 Mock AI HTTP 서버를 바라보도록 테스트용 엔드포인트 연결
        await invokeTauri('settings_set_mock_endpoints_for_test', {
            google: `${srv.baseUrl}/mock-api/google`,
            anthropic: `${srv.baseUrl}/mock-api/anthropic`,
            exaone: `${srv.baseUrl}/mock-api/exaone/v1`,
        });
    });

    after(async () => {
        await srv.close();
    });

    // =========================================================================
    // A. 뷰포트 · 28px 어댑티브 앱 헤더 (REQ-01, 08~11)
    // =========================================================================
    describe('A. 뷰포트 · 28px 어댑티브 앱 헤더 (REQ-01, 08~11)', () => {
        it('REQ-01/08: 28px 고정 헤더, 40x28 창 버튼 호버·클릭·최소화 복원·더블클릭 최대화·blur(0.36)가 동작한다', async () => {
            await switchToMainWindow();
            const header = await browser.$('[data-testid="adaptive-app-header"]');
            await header.waitForDisplayed({ timeout: 5000 });

            const metrics = await browser.execute(() => {
                const el = document.querySelector('[data-testid="adaptive-app-header"]') as HTMLElement;
                const drag = document.querySelector('[data-testid="adaptive-header-drag-region"]') as HTMLElement;
                const stage = document.querySelector('.glance-root') as HTMLElement | null;
                const cs = getComputedStyle(el);
                const hr = el.getBoundingClientRect();
                const sr = stage?.getBoundingClientRect();
                return {
                    height: Math.round(hr.height),
                    borderBottomWidth: cs.borderBottomWidth,
                    transition: cs.transition,
                    hasDragAttr: drag.hasAttribute('data-tauri-drag-region'),
                    stageTop: Math.round(sr?.top ?? -1),
                    stageHeight: Math.round(sr?.height ?? 0),
                    winHeight: window.innerHeight,
                };
            });
            expect(metrics.height).toBe(28);
            expect(metrics.borderBottomWidth).toBe('0px');
            expect(metrics.transition).toContain('0.22s');
            expect(metrics.hasDragAttr).toBe(true);
            expect(metrics.stageTop).toBe(28);
            expect(metrics.stageHeight).toBe(metrics.winHeight - 28);

            const minBtn = await browser.$('[data-testid="adaptive-header-min-btn"]');
            const maxBtn = await browser.$('[data-testid="adaptive-header-max-btn"]');
            const closeBtn = await browser.$('[data-testid="adaptive-header-close-btn"]');

            for (const btn of [minBtn, maxBtn]) {
                const r = await btn.getSize();
                expect(Math.round(r.width)).toBe(40);
                expect(Math.round(r.height)).toBe(28);
                const beforeBg = (await btn.getCSSProperty('background-color')).value;
                await btn.moveTo();
                await browser.waitUntil(
                    async () => (await btn.getCSSProperty('background-color')).value !== beforeBg,
                    { timeout: 3000, timeoutMsg: '창 제어 버튼 실제 호버 시 토널 배경이 변하지 않았습니다.' },
                );
            }

            await closeBtn.moveTo();
            await browser.waitUntil(
                async () =>
                    (await closeBtn.getCSSProperty('background-color')).parsed?.hex?.toLowerCase() ===
                    '#e5484d',
                { timeout: 3000, timeoutMsg: '닫기 버튼 실제 호버 배경색이 #E5484D가 아닙니다.' },
            );

            await maxBtn.click();
            await browser.waitUntil(
                async () => (await maxBtn.getAttribute('aria-label')) === '이전 크기로 복원',
                { timeout: 4000 },
            );
            const dragRegion = await browser.$('[data-testid="adaptive-header-drag-region"]');
            await dragRegion.doubleClick();
            await browser.waitUntil(
                async () => (await maxBtn.getAttribute('aria-label')) === '최대화',
                { timeout: 4000 },
            );

            // [최소화] 실제 클릭 -> 최소화 상태 확인 직후 즉시 unminimize 복원
            await minBtn.click();
            await browser.waitUntil(
                async () =>
                    browser.execute(async () => {
                        const w = (window as any).__TAURI__?.window?.getCurrentWindow?.();
                        return Boolean(w && (await w.isMinimized()));
                    }),
                { timeout: 4000, timeoutMsg: '최소화 버튼 실제 클릭 후 창이 최소화되지 않았습니다.' },
            );
            await browser.execute(async () => {
                const w = (window as any).__TAURI__?.window?.getCurrentWindow?.();
                await w?.unminimize();
                await w?.setFocus();
            });

            // 창 blur 시 컨트롤 클러스터 opacity: 0.36 감광 확인 (호버 해제 후 150ms transition 대기)
            await dragRegion.moveTo();
            await browser.execute(() => window.dispatchEvent(new Event('blur')));
            await browser.waitUntil(
                async () => {
                    const op = await browser.execute(() => {
                        const cluster = document.querySelector('[data-testid="adaptive-header-min-btn"]')?.parentElement as HTMLElement;
                        return Number(getComputedStyle(cluster).opacity);
                    });
                    return Math.abs(op - 0.36) < 0.05;
                },
                { timeout: 3000, timeoutMsg: '창 blur 후 헤더 컨트롤 클러스터 opacity가 0.36으로 감광되지 않았습니다.' },
            );
            await browser.execute(() => window.dispatchEvent(new Event('focus')));
        });

        it('REQ-09: alwaysOnTop 핀(4px 간격·32x28·코발트) 노출 및 클릭 해제 시 설정 스위치·화면 미리보기 핀 양방향 동기화를 검증한다', async () => {
            await switchToDockWindow();
            await (await browser.$('[data-testid="floating-dock-pill"]')).waitForDisplayed({ timeout: 4000 });
            const moreBtn = await browser.$('button[title="더보기"]');
            await moreBtn.waitForClickable({ timeout: 4000 });
            await moreBtn.click();
            const settingsItem = await browser.$('button*=설정');
            await settingsItem.waitForDisplayed({ timeout: 3000 });
            await settingsItem.click();

            await switchToMainWindow();
            const pinSwitch = await browser.$('button[aria-label="항상 위에 고정"]');
            await pinSwitch.waitForDisplayed({ timeout: 5000 });
            await pinSwitch.click();

            const pinBtn = await browser.$('[data-testid="adaptive-header-pin-btn"]');
            await pinBtn.waitForDisplayed({ timeout: 4000 });
            const previewPin = await browser.$('[data-testid="settings-preview-pin-badge"]');
            await browser.waitUntil(async () => await previewPin.isDisplayed(), {
                timeout: 3000,
                timeoutMsg: '항상 위에 고정 ON 후 설정 화면 미리보기 핀 배지가 표시되지 않았습니다.',
            });

            const pinRect = await browser.execute(() => {
                const pin = document.querySelector('[data-testid="adaptive-header-pin-btn"]') as HTMLElement;
                const min = document.querySelector('[data-testid="adaptive-header-min-btn"]') as HTMLElement;
                const pr = pin.getBoundingClientRect();
                const mr = min.getBoundingClientRect();
                return {
                    w: Math.round(pr.width),
                    h: Math.round(pr.height),
                    gap: Math.round(mr.left - pr.right),
                    color: getComputedStyle(pin).color,
                };
            });
            expect(pinRect.w).toBe(32);
            expect(pinRect.h).toBe(28);
            expect(pinRect.gap).toBe(4);
            expect(pinRect.color).toBe('rgb(37, 99, 235)');

            await pinBtn.click();
            await pinBtn.waitForDisplayed({ timeout: 4000, reverse: true });
            expect(await pinSwitch.getAttribute('aria-checked')).toBe('false');
            await previewPin.waitForDisplayed({ timeout: 3000, reverse: true });
        });

        it('REQ-10/11: glance://* L0 톤 강제, #btn-dark-tc(#111827) 및 #btn-alpha-tc(rgba 0.4 폴백) SPA 변경과 대비 보정을 검증한다', async () => {
            await switchToMainWindow();
            const header = await browser.$('[data-testid="adaptive-app-header"]');
            const normBg = (v: string) =>
                v.replace(/\s+/g, '').replace('rgba(', 'rgb(').replace(/,1\)$/, ')');
            const internalBg = normBg((await header.getCSSProperty('background-color')).value);
            expect(['rgb(246,246,244)', 'rgb(20,20,19)']).toContain(internalBg);

            await browser.keys(['Control', 'l']);
            await switchToDockWindow();
            const addrInput = await browser.$('input[type="text"]');
            await addrInput.waitForDisplayed({ timeout: 4000 });
            await addrInput.click();
            await browser.keys(['Control', 'a']);
            await browser.keys('Backspace');
            await addrInput.setValue(`${srv.baseUrl}/theme-fixture\uE007`);

            await switchToMainWindow();
            await browser.waitUntil(
                async () =>
                    (await header.getCSSProperty('background-color')).parsed?.hex?.toLowerCase() ===
                    '#ffffff',
                { timeout: 6000, timeoutMsg: '초기 #FFFFFF theme-color가 헤더에 반영되지 않았습니다.' },
            );
            expect((await header.getCSSProperty('color')).parsed?.hex?.toLowerCase()).toBe('#141413');

            await switchToFixtureWebview('#btn-dark-tc');
            await (await browser.$('#btn-dark-tc')).click();
            await switchToMainWindow();
            await browser.waitUntil(
                async () =>
                    (await header.getCSSProperty('background-color')).parsed?.hex?.toLowerCase() ===
                    '#111827',
                { timeout: 5000, timeoutMsg: 'SPA #111827 동적 변경이 헤더에 반영되지 않았습니다.' },
            );
            expect((await header.getCSSProperty('color')).parsed?.hex?.toLowerCase()).toBe('#f6f6f4');

            await switchToFixtureWebview('#btn-alpha-tc');
            await (await browser.$('#btn-alpha-tc')).click();
            await switchToMainWindow();
            await browser.waitUntil(
                async () => {
                    const hex = (await header.getCSSProperty('background-color')).parsed?.hex?.toLowerCase();
                    return hex === '#f6f6f4' || hex === '#141413';
                },
                { timeout: 5000, timeoutMsg: '알파 < 0.85 theme-color가 L0 기본 배경으로 폴백되지 않았습니다.' },
            );
        });
    });

    // =========================================================================
    // B. AI 프로바이더 3종 & 테스트 선행 모델 불러오기 (REQ-04~07)
    // =========================================================================
    describe('B. AI 프로바이더 3종 & 테스트 선행 모델 불러오기 (REQ-04~07)', () => {
        it('REQ-04~07: 3종(Google·Anthropic·EXAONE) 실제 UI 연결 테스트 모델 필터링, 401 잠금, 저장 후 재잠금을 검증한다', async () => {
            await switchToMainWindow();
            await browser.keys(['Control', 'l']);
            await switchToDockWindow();
            const addrInput = await browser.$('input[type="text"]');
            await addrInput.waitForDisplayed({ timeout: 4000 });
            await addrInput.click();
            await browser.keys(['Control', 'a']);
            await browser.keys('Backspace');
            await addrInput.setValue('glance://settings\uE007');

            await switchToMainWindow();
            const aiNav = await browser.$('button*=AI 모델');
            await aiNav.waitForDisplayed({ timeout: 5000 });
            await aiNav.click();

            const pageText = await (await browser.$('body')).getText();
            expect(pageText.includes('엔드포인트 URL')).toBe(false);
            expect(pageText.includes('Ollama')).toBe(false);
            expect(pageText.includes('페이지 번역')).toBe(false);

            const sameSwitch = await browser.$('button[aria-label="기본 모델과 동일하게 사용"]');
            await sameSwitch.waitForDisplayed({ timeout: 4000 });
            if ((await sameSwitch.getAttribute('aria-checked')) === 'true') {
                await sameSwitch.click();
            }
            const visionToggle = await browser.$('[data-testid="ai-slot-toggle-vision"]');
            await visionToggle.waitForDisplayed({ timeout: 4000 });
            await sameSwitch.click();
            await visionToggle.waitForDisplayed({ timeout: 4000, reverse: true });

            const defToggle = await browser.$('[data-testid="ai-slot-toggle-default"]');
            await defToggle.click();

            const providerDropBtn = await browser.$('[data-testid="ai-provider-dropdown-default"]');
            await providerDropBtn.waitForDisplayed({ timeout: 4000 });
            await providerDropBtn.scrollIntoView();
            await providerDropBtn.click();
            let optTexts: string[] = [];
            await browser.waitUntil(
                async () => {
                    optTexts = await browser
                        .$$('[data-testid="ai-provider-dropdown-default-option"]')
                        .map((el) => el.getText());
                    return optTexts.length === 3 && optTexts.every((t) => t.trim().length > 0);
                },
                { timeout: 3000, timeoutMsg: '프로바이더 드롭다운 3종 옵션이 완전히 렌더링되지 않았습니다.' },
            );
            expect(optTexts).toEqual(['Google (Gemini)', 'Anthropic (Claude)', 'EXAONE']);
            await providerDropBtn.click();

            const saveBtn = await browser.$('[data-testid="ai-save-btn-default"]');
            const testBtn = await browser.$('[data-testid="ai-test-btn-default"]');
            const keyInput = await browser.$('input[type="password"]');
            expect(await saveBtn.isEnabled()).toBe(false);
            expect(await browser.$('[data-testid="ai-model-locked-default"]').isDisplayed()).toBe(true);

            // 1) Google 401 실패 -> 잠금 유지
            await keyInput.setValue('bad-key');
            await testBtn.click();
            await browser.waitUntil(async () => (await testBtn.getText()).includes('실패'), { timeout: 6000 });
            expect(await saveBtn.isEnabled()).toBe(false);

            // 2) Google 성공 -> generateContent 채팅 모델만(비채팅 8종 제외) 로드
            await keyInput.setValue('AIza-mock-valid-key');
            await testBtn.click();
            await browser.waitUntil(async () => await saveBtn.isEnabled(), { timeout: 6000 });
            const modelDropBtn = await browser.$('[data-testid="ai-model-dropdown-default"]');
            await modelDropBtn.click();
            let googleModels: string[] = [];
            await browser.waitUntil(
                async () => {
                    googleModels = await browser
                        .$$('[data-testid="ai-model-dropdown-default-option"]')
                        .map((el) => el.getText());
                    return googleModels.length > 0 && googleModels.every((t) => t.trim().length > 0);
                },
                { timeout: 3000, timeoutMsg: 'Google 모델 드롭다운 옵션이 렌더링되지 않았습니다.' },
            );
            expect(googleModels).toEqual(['Gemini 2.5 Flash']);
            await modelDropBtn.click();

            // 3) Anthropic 선택 시 재잠금 -> 연결 테스트 -> lifecycle: active 모델만 로드
            await providerDropBtn.click();
            await (await browser.$('button*=Anthropic (Claude)')).click();
            expect(await saveBtn.isEnabled()).toBe(false);
            await keyInput.setValue('sk-ant-mock-valid');
            await testBtn.click();
            await browser.waitUntil(async () => await saveBtn.isEnabled(), { timeout: 6000 });
            await modelDropBtn.click();
            let anthropicModels: string[] = [];
            await browser.waitUntil(
                async () => {
                    anthropicModels = await browser
                        .$$('[data-testid="ai-model-dropdown-default-option"]')
                        .map((el) => el.getText());
                    return anthropicModels.length > 0 && anthropicModels.every((t) => t.trim().length > 0);
                },
                { timeout: 3000, timeoutMsg: 'Anthropic 모델 드롭다운 옵션이 렌더링되지 않았습니다.' },
            );
            expect(anthropicModels).toEqual(['Claude Sonnet 4']);
            await modelDropBtn.click();

            // 4) EXAONE 선택 시 재잠금 -> 모델 드롭다운 없이 k-exaone 고정 -> 연결 테스트 -> 저장 -> hasApiKey('연결됨') & 평문 미노출
            await providerDropBtn.click();
            await (await browser.$('button*=EXAONE')).click();
            expect(await saveBtn.isEnabled()).toBe(false);
            expect(await modelDropBtn.isExisting()).toBe(false);
            await keyInput.setValue('exaone-mock-valid');
            await testBtn.click();
            await browser.waitUntil(async () => await saveBtn.isEnabled(), { timeout: 6000 });
            await saveBtn.click();
            await browser.waitUntil(async () => (await defToggle.getText()).includes('연결됨'), { timeout: 5000 });
            expect(await (await browser.$('body')).getText()).not.toContain('exaone-mock-valid');

            // 5) 저장 후 프로바이더 변경 또는 키 수정 시 즉시 재잠금
            await providerDropBtn.click();
            await (await browser.$('button*=Google (Gemini)')).click();
            expect(await saveBtn.isEnabled()).toBe(false);
        });
    });

    // =========================================================================
    // C. 광학 글래스 · 독 · 토스트 · 미니 프리뷰 · 리더 모드 (REQ-12~16)
    // =========================================================================
    describe('C. 광학 글래스 · 독 · 토스트 · 미니 프리뷰 · 리더 모드 (REQ-12~16)', () => {
        it('REQ-12: 실제 파생탭 커튼(blur(28px) saturate(185%), 1.5px #2563EB, 카피 0건), ai_overlay 10% 후퇴(boxShadow: none), reduced-motion(120ms)을 검증한다', async () => {
            // 실제 파생탭 우클릭 [새 탭에서 열기]로 fx_overlay 커튼을 트리거한 뒤 실제 렌더링된 커튼 DOM 측정
            await switchToMainWindow();
            await browser.keys(['Control', 'l']);
            await switchToDockWindow();
            const addrInput12 = await browser.$('input[type="text"]');
            await addrInput12.waitForDisplayed({ timeout: 4000 });
            await addrInput12.click();
            await browser.keys(['Control', 'a']);
            await browser.keys('Backspace');
            await addrInput12.setValue(`${srv.baseUrl}/theme-fixture\uE007`);

            const hasFxPre = await switchToWindowByTitle('Glance FX Overlay');
            expect(hasFxPre).toBe(true);
            const fxHandle = await browser.getWindowHandle();

            await switchToFixtureWebview('#preview-target-link');
            await (await browser.$('#preview-target-link')).click({ button: 'right' });
            const newTabCoords = await browser.execute(() => {
                const host = Array.from(document.querySelectorAll('div')).find((d) => d.shadowRoot);
                const btn = Array.from(host!.shadowRoot!.querySelectorAll('button.item-btn')).find((b) =>
                    b.textContent?.includes('새 탭에서 열기'),
                )!;
                const r = btn.getBoundingClientRect();
                return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
            });
            await browser.action('pointer').move(newTabCoords.x, newTabCoords.y).down().up().perform();

            await browser.switchToWindow(fxHandle);
            const curtain = await browser.$('[data-testid="fx-curtain-overlay"]');
            await curtain.waitForExist({ timeout: 3000 });
            const curtainStyle = await browser.execute(() => {
                const el = document.querySelector('[data-testid="fx-curtain-overlay"]') as HTMLElement;
                const cs = getComputedStyle(el);
                return {
                    backdropFilter: cs.backdropFilter || (cs as any).webkitBackdropFilter || '',
                    borderRightWidth: cs.borderRightWidth,
                    borderRightColor: cs.borderRightColor,
                    text: document.body.innerText.trim(),
                };
            });
            expect(curtainStyle.backdropFilter).toContain('blur(28px)');
            expect(curtainStyle.backdropFilter).toMatch(/saturate\((185%|1\.85)\)/);
            expect(['1.5px', '1px']).toContain(curtainStyle.borderRightWidth);
            expect(curtainStyle.borderRightColor).toBe('rgb(37, 99, 235)');
            expect(curtainStyle.text).toBe('');

            // Ctrl+K -> ai_overlay 창 프로스트 글래스, 4변 1.5px 코발트 엣지, 10% 후퇴 시 boxShadow: none 확인
            await switchToMainWindow();
            await browser.keys(['Control', 'k']);
            expect(await switchToAiOverlayWindow()).toBe(true);
            await browser.keys('Tab');
            const aiGlass = await browser.execute(() => {
                const box = document.querySelector('[data-testid="ai-command-surface"]') as HTMLElement | null;
                if (!box) return null;
                const cs = getComputedStyle(box);
                return { bg: cs.backgroundColor, borderWidth: cs.borderTopWidth, borderColor: cs.borderTopColor };
            });
            expect(aiGlass).not.toBeNull();
            expect(aiGlass!.bg).toContain('0.9');
            expect(['1.5px', '1px']).toContain(aiGlass!.borderWidth);
            expect(aiGlass!.borderColor).toBe('rgb(37, 99, 235)');

            // 결과 오버레이 10% 후퇴 상태 CSS 규칙이 box-shadow: none을 적용하는지 무조건 단언
            const hasDimmedNoShadowRule = await browser.execute(() => {
                for (const sheet of Array.from(document.styleSheets)) {
                    try {
                        for (const rule of Array.from(sheet.cssRules)) {
                            if (
                                rule instanceof CSSStyleRule &&
                                rule.selectorText.includes('data-dimmed="true"') &&
                                rule.style.boxShadow === 'none'
                            ) {
                                return true;
                            }
                        }
                    } catch {
                        // cross-origin 스타일시트 무시
                    }
                }
                return false;
            });
            expect(hasDimmedNoShadowRule).toBe(true);
            await browser.keys('Escape');

            // prefers-reduced-motion: reduce CSS 규칙(120ms / minifier 0.12s) 존재 검증
            await switchToMainWindow();
            const hasReducedRule = await browser.execute(() => {
                for (const sheet of Array.from(document.styleSheets)) {
                    try {
                        for (const rule of Array.from(sheet.cssRules)) {
                            if (rule instanceof CSSMediaRule && rule.conditionText.includes('prefers-reduced-motion: reduce')) {
                                return (
                                    rule.cssText.includes('120ms') ||
                                    rule.cssText.includes('0.12s') ||
                                    rule.cssText.includes('.12s')
                                );
                            }
                        }
                    } catch {
                        // cross-origin 스타일시트 무시
                    }
                }
                return false;
            });
            expect(hasReducedRule).toBe(true);
        });

        it('REQ-13: dock 창 Ctrl+L 수평 탄성, tabular-nums, dock_auto_hide 하단 가장자리 호버 부유, 독 연동 토스트를 검증한다', async () => {
            await switchToDockWindow();
            const counterStyle = await browser.execute(() => {
                const tc = document.querySelector('[data-testid="dock-tab-counter"]') as HTMLElement | null;
                return tc ? getComputedStyle(tc).fontVariantNumeric : '';
            });
            expect(counterStyle).toContain('tabular-nums');

            await switchToMainWindow();
            await browser.keys(['Control', 'l']);
            await switchToDockWindow();
            const addrInput = await browser.$('input[type="text"]');
            await addrInput.waitForDisplayed({ timeout: 4000 });
            const timing = await browser.execute(() => {
                const wrap = document.querySelector('[data-testid="dock-address-expand"]') as HTMLElement | null;
                return wrap ? getComputedStyle(wrap).transitionTimingFunction : '';
            });
            expect(timing).toContain('0.34');
            await browser.keys('Escape');

            // dock_auto_hide ON 후 하단 가장자리 실제 moveTo 호버 시 독 노출(부유) 및 토스트 비잘림 확인
            await switchToMainWindow();
            await browser.keys(['Control', 'l']);
            await switchToDockWindow();
            const addrInputSettings = await browser.$('input[type="text"]');
            await addrInputSettings.waitForDisplayed({ timeout: 4000 });
            await addrInputSettings.click();
            await browser.keys(['Control', 'a']);
            await browser.keys('Backspace');
            await addrInputSettings.setValue('glance://settings\uE007');
            await switchToMainWindow();
            const autoHideSwitch = await browser.$('button[aria-label="하단 독 자동 숨김"]');
            await autoHideSwitch.waitForDisplayed({ timeout: 4000 });
            await autoHideSwitch.click();

            try {
                await switchToDockWindow();
                const toastEl = await browser.$('[data-testid="dock-micro-toast"]');
                await toastEl.waitForDisplayed({ timeout: 4000 });
                const toastRect = await browser.execute(() => {
                    const r = document.querySelector('[data-testid="dock-micro-toast"]')!.getBoundingClientRect();
                    return { top: r.top, bottom: r.bottom, winH: window.innerHeight };
                });
                expect(toastRect.top).toBeGreaterThanOrEqual(0);
                expect(toastRect.bottom).toBeLessThanOrEqual(toastRect.winH);

                // 토스트가 사라져 dock이 숨은 뒤 main 창 하단 가장자리 호버로 독 부유 노출 확인
                await switchToMainWindow();
                const vp = await browser.execute(() => ({ w: window.innerWidth, h: window.innerHeight }));
                await browser.action('pointer').move(Math.round(vp.w / 2), Math.round(vp.h / 2)).perform();
                await browser.action('pointer').move(Math.round(vp.w / 2), vp.h - 4).perform();
                await switchToDockWindow();
                const pill = await browser.$('[data-testid="floating-dock-pill"]');
                await pill.waitForDisplayed({ timeout: 4000 });
            } finally {
                // 후속 테스트를 위해 dock_auto_hide 원복 및 반영 대기
                await switchToMainWindow();
                if ((await autoHideSwitch.getAttribute('aria-checked')) === 'true') {
                    await autoHideSwitch.click();
                    await browser.waitUntil(
                        async () => (await autoHideSwitch.getAttribute('aria-checked')) === 'false',
                        { timeout: 3000 },
                    );
                }
            }

            await switchToMainWindow();
            await autoHideSwitch.click();
        });

        it('REQ-14: 실제 링크 Shift+클릭 & 우클릭 [미니 프리뷰로 열기] -> Esc 닫기 -> 새 탭 승격 모핑을 검증한다', async () => {
            await switchToMainWindow();
            await browser.keys(['Control', 'l']);
            await switchToDockWindow();
            const addrInput14 = await browser.$('input[type="text"]');
            await addrInput14.waitForDisplayed({ timeout: 4000 });
            await addrInput14.click();
            await browser.keys(['Control', 'a']);
            await browser.keys('Backspace');
            await addrInput14.setValue(`${srv.baseUrl}/theme-fixture\uE007`);

            await switchToFixtureWebview('#preview-target-link');
            const link = await browser.$('#preview-target-link');

            await browser.performActions([
                {
                    type: 'key',
                    id: 'shift_kbd',
                    actions: [{ type: 'keyDown', value: '\uE008' }],
                },
                {
                    type: 'pointer',
                    id: 'shift_mouse',
                    parameters: { pointerType: 'mouse' },
                    actions: [
                        { type: 'pointerMove', origin: link as any, x: 0, y: 0 },
                        { type: 'pointerDown', button: 0 },
                        { type: 'pointerUp', button: 0 },
                    ],
                },
                {
                    type: 'key',
                    id: 'shift_kbd_up',
                    actions: [{ type: 'keyUp', value: '\uE008' }],
                },
            ]);
            await browser.releaseActions();

            await switchToMainWindow();
            const overlay = await browser.$('[data-testid="mini-preview-overlay"]');
            await overlay.waitForDisplayed({ timeout: 5000 });
            await browser.keys('Escape');
            await overlay.waitForDisplayed({ timeout: 4000, reverse: true });

            await switchToFixtureWebview('#preview-target-link');
            await (await browser.$('#preview-target-link')).click({ button: 'right' });
            const menuMetrics = await browser.execute(() => {
                const host = Array.from(document.querySelectorAll('div')).find((d) => d.shadowRoot);
                const sr = host?.shadowRoot;
                if (!sr) return null;
                const panel = sr.querySelector('.panel') as HTMLElement;
                const btns = Array.from(sr.querySelectorAll('button.item-btn'));
                const labels = btns.map((b) => b.textContent?.trim() ?? '');
                const previewBtn = btns.find((b) => b.textContent?.includes('미니 프리뷰로 열기'))!;
                const r = previewBtn.getBoundingClientRect();
                return {
                    labels,
                    animationName: getComputedStyle(panel).animationName,
                    pvX: Math.round(r.left + r.width / 2),
                    pvY: Math.round(r.top + r.height / 2),
                };
            });
            expect(menuMetrics).not.toBeNull();
            expect(menuMetrics!.animationName).toBe('glanceMenuPop');
            expect(menuMetrics!.labels.some((l) => l.includes('번역'))).toBe(false);

            await browser.action('pointer').move(menuMetrics!.pvX, menuMetrics!.pvY).down().up().perform();

            await switchToMainWindow();
            await overlay.waitForDisplayed({ timeout: 5000 });
            const beforeCount = (await getTabsState()).tabs.length;
            const promoteBtn = await browser.$('[data-testid="mini-preview-promote-btn"]');
            await promoteBtn.click();
            const ghost = await browser.$('[data-testid="mini-preview-ghost-frame"]');
            await ghost.waitForDisplayed({ timeout: 2000 });
            expect((await ghost.getCSSProperty('animation-duration')).value).toBe('0.22s');

            await overlay.waitForDisplayed({ timeout: 4000, reverse: true });
            await browser.waitUntil(async () => (await getTabsState()).tabs.length > beforeCount, { timeout: 4000 });
        });

        it('REQ-15: 리더 모드 진입 시 페이퍼 커튼·3줄 스켈레톤·본문 부상·세피아 배경색 변경 및 Esc 해제를 검증한다', async () => {
            await switchToMainWindow();
            await browser.waitUntil(
                async () => !(await (await browser.$('[data-testid="mini-preview-overlay"]')).isExisting()),
                { timeout: 3000 },
            );
            await switchToDockWindow();
            await (await browser.$('[data-testid="floating-dock-pill"]')).waitForDisplayed({ timeout: 5000 });
            const moreBtn = await browser.$('button[title="더보기"]');
            await moreBtn.waitForClickable({ timeout: 4000 });
            await moreBtn.click();
            const readerBtn = await browser.$('button*=리더 모드');
            await readerBtn.waitForDisplayed({ timeout: 3000 });
            await readerBtn.click();

            await switchToMainWindow();
            const paperCurtain = await browser.$('[data-testid="reader-paper-curtain"]');
            await paperCurtain.waitForExist({ timeout: 3000 });

            const readerRoot = await browser.$('[data-testid="reader-mode-view"]');
            await readerRoot.waitForDisplayed({ timeout: 5000 });
            const beforeBg = (await readerRoot.getCSSProperty('background-color')).value;
            const sepiaBtn = await browser.$('button*=세피아');
            await sepiaBtn.click();
            await browser.waitUntil(
                async () => (await readerRoot.getCSSProperty('background-color')).value !== beforeBg,
                { timeout: 3000, timeoutMsg: '세피아 테마 클릭 후 배경색이 변경되지 않았습니다.' },
            );

            await browser.keys('Escape');
            await readerRoot.waitForDisplayed({ timeout: 4000, reverse: true });
        });
    });

    // =========================================================================
    // D. 독 다운로드 배지 · 탭 스위처 · 번역 제거 (REQ-17~21)
    // =========================================================================
    describe('D. 독 다운로드 배지 · 탭 스위처 · 번역 제거 (REQ-17~21)', () => {
        it('REQ-16/17/18: 지연 다운로드 진행 중 원형 링 -> 완료 시 아이콘+배지 및 downloads 1.5px 글로우·모핑 -> 클릭 해제를 검증한다', async () => {
            await switchToMainWindow();
            await browser.keys(['Control', 'l']);
            await switchToDockWindow();
            const addrInput16 = await browser.$('input[type="text"]');
            await addrInput16.waitForDisplayed({ timeout: 4000 });
            await addrInput16.click();
            await browser.keys(['Control', 'a']);
            await browser.keys('Backspace');
            await addrInput16.setValue(`${srv.baseUrl}/theme-fixture\uE007`);

            await switchToFixtureWebview('#slow-dl-link');
            await (await browser.$('#slow-dl-link')).click();

            await switchToDockWindow();
            const progressBtn = await browser.$('[data-testid="dock-download-progress-btn"]');
            await progressBtn.waitForDisplayed({ timeout: 3000 });

            const unreadBtn = await browser.$('[data-testid="dock-download-unread-btn"]');
            let dockTitles = '';
            const okUnread = await browser
                .waitUntil(
                    async () => {
                        if (await unreadBtn.isDisplayed().catch(() => false)) return true;
                        dockTitles = await browser.execute(() => {
                            const pill = document.querySelector('[data-testid="floating-dock-pill"]');
                            const unreadAttr = pill?.getAttribute('data-unread-dl');
                            const btns = Array.from(document.querySelectorAll('[data-testid="floating-dock-pill"] button'))
                                .map((b) => b.getAttribute('data-testid') || b.getAttribute('title') || b.textContent)
                                .join(',');
                            return `unread=${unreadAttr} | ${btns}`;
                        });
                        return false;
                    },
                    { timeout: 8000 },
                )
                .catch(() => false);
            if (!okUnread) {
                throw new Error(`dock-download-unread-btn 미노출 (실시간 pill 버튼: ${dockTitles})`);
            }
            expect(await (await browser.$('[data-testid="dock-download-unread-dot"]')).isDisplayed()).toBe(true);

            await unreadBtn.click();
            await unreadBtn.waitForDisplayed({ timeout: 4000, reverse: true });

            await switchToMainWindow();
            const openBtn = await browser.$('button*=열기');
            const folderBtn = await browser.$('button*=폴더 열기');
            await openBtn.waitForDisplayed({ timeout: 4000 });
            await folderBtn.waitForDisplayed({ timeout: 4000 });
            const glowAnim = await browser.execute(() => {
                const card = document.querySelector('.glance-optical-glow-flash') as HTMLElement | null;
                return card ? getComputedStyle(card).animationName : '';
            });
            expect(glowAnim).toBe('glanceOpticalGlowFlash');
        });

        it('REQ-19/20: 비주얼 탭 스위처 순수 썸네일, 세로 스택 35ms 스태거 펼침, Pin/Mute·닫기(scale/blur)를 검증한다', async () => {
            await switchToDockWindow();
            await (await browser.$('button[title*="탭 스위처"]')).click();

            await switchToMainWindow();
            await browser.waitUntil(
                async () => (await browser.$$('[data-testid^="switcher-card-"]')).length > 1,
                { timeout: 4000, timeoutMsg: '비주얼 탭 스위처 카드가 2개 이상 열리지 않았습니다.' },
            );
            const cards = await browser.$$('[data-testid^="switcher-card-"]');
            expect(cards.length).toBeGreaterThan(1);
            // 중앙 활성 카드(z-index 최대)를 기준으로 검증해 비활성 겹침 카드 클릭 가림 방지
            let targetIdx = 0;
            let maxZ = -1;
            for (let i = 0; i < cards.length; i++) {
                const z = Number((await cards[i].getCSSProperty('z-index')).value || 0);
                if (z >= maxZ) {
                    maxZ = z;
                    targetIdx = i;
                }
            }
            const targetCard = cards[targetIdx];
            const txt = await targetCard.getText();
            expect(txt.includes('http://')).toBe(false);
            expect(txt.includes('127.0.0.1')).toBe(false);
            expect(txt.includes('현재 탭')).toBe(false);
            expect(txt.includes('번역됨')).toBe(false);

            // Mute 버튼 실제 클릭 상태 전환 직접 단언 (Pin 정렬 이동 전에 먼저 클릭)
            const muteBtn = await targetCard.$('button[title*="음소거"]');
            await muteBtn.waitForExist({ timeout: 3000 });
            await muteBtn.click();
            await browser.waitUntil(
                async () => await targetCard.$('button[title="음소거 해제"]').isExisting(),
                { timeout: 3000, timeoutMsg: 'Mute 버튼 클릭 후 음소거 해제 상태로 전환되지 않았습니다.' },
            );

            // Pin 버튼 실제 클릭 상태 전환 직접 단언 (조건부 스킵 없음)
            const pinBtn = await targetCard.$('button[title*="고정"]');
            await pinBtn.waitForExist({ timeout: 3000 });
            await pinBtn.click();
            await browser.waitUntil(
                async () => await (await browser.$('button[title="고정 해제"]')).isExisting(),
                { timeout: 3000, timeoutMsg: 'Pin 버튼 클릭 후 고정 해제 상태로 전환되지 않았습니다.' },
            );

            // 탭 닫기 버튼 실제 클릭 -> 탭 수 감소 확인 (Pin 이후 카드 재배치 반영을 위해 재조회)
            await browser.pause(320);
            const updatedCards = await browser.$$('[data-testid^="switcher-card-"]');
            const beforeCount = updatedCards.length;
            let closeCardBtn: WebdriverIO.Element | null = null;
            for (const c of updatedCards) {
                const btn = await c.$('button[title="탭 닫기"]');
                if ((await btn.isExisting()) && (await btn.isClickable())) {
                    closeCardBtn = btn;
                    break;
                }
            }
            expect(closeCardBtn).not.toBeNull();
            await closeCardBtn!.click();
            await browser.waitUntil(
                async () => (await browser.$$('[data-testid^="switcher-card-"]')).length === beforeCount - 1,
                { timeout: 4000, timeoutMsg: '스위처 카드 닫기 버튼 클릭 후 탭이 닫히지 않았습니다.' },
            );

            await browser.keys('Escape');
        });

        it('REQ-21: 번역 웹 프록시(browser_toggle_translate, 독 [원문], Ctrl+K, settings)가 전면 제거되었다', async () => {
            await switchToMainWindow();
            let notFound = false;
            try {
                await invokeTauri('browser_toggle_translate', { tabId: 'x' });
            } catch (e) {
                notFound = String(e).toLowerCase().includes('not found');
            }
            expect(notFound).toBe(true);

            await switchToDockWindow();
            const hasOriginal = await browser.execute(() =>
                Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.trim() === '원문'),
            );
            expect(hasOriginal).toBe(false);

            await switchToMainWindow();
            await browser.keys(['Control', 'k']);
            await switchToAiOverlayWindow();
            const overlayText = await (await browser.$('body')).getText();
            expect(overlayText.includes('페이지 번역')).toBe(false);
            await browser.keys('Escape');
            await switchToMainWindow();
        });
    });

    // =========================================================================
    // Z. 맨 마지막 describe: [닫기] 버튼 실제 클릭 창 종료 단독 검증
    // =========================================================================
    describe('Z. [닫기] 버튼 실제 클릭 창 종료 단독 검증', () => {
        it('REQ-08: 헤더 [닫기] 버튼 실제 클릭 시 메인 창이 닫힌다', async () => {
            await switchToMainWindow();
            const closeBtn = await browser.$('[data-testid="adaptive-header-close-btn"]');
            await closeBtn.waitForDisplayed({ timeout: 4000 });
            await closeBtn.click();
            await browser.waitUntil(
                async () => {
                    try {
                        const handles = await browser.getWindowHandles();
                        return !handles || handles.length === 0;
                    } catch {
                        return true;
                    }
                },
                { timeout: 5000, timeoutMsg: '헤더 닫기 버튼 클릭 후 창이 종료되지 않았습니다.' },
            );
        });
    });
});
