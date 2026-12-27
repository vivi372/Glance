import http from 'node:http';
import net from 'node:net';

export interface AuditTestServer {
    baseUrl: string;
    port: number;
    closedPort: number;
    close: () => Promise<void>;
}

async function getUnusedPort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.listen(0, '127.0.0.1', () => {
            const addr = srv.address();
            if (!addr || typeof addr === 'string') {
                srv.close(() => reject(new Error('미사용 포트를 확보할 수 없습니다.')));
                return;
            }
            const port = addr.port;
            srv.close(() => resolve(port));
        });
        srv.on('error', reject);
    });
}

export async function startAuditTestServer(): Promise<AuditTestServer> {
    const closedPort = await getUnusedPort();
    const server = http.createServer((req, res) => {
        const reqUrl = (req.url ?? '/').split('?')[0];

        if (reqUrl === '/redirect') {
            res.writeHead(302, { Location: '/next' });
            res.end();
            return;
        }

        if (reqUrl === '/500') {
            res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<!doctype html><title>Glance Error 500</title><h1>Internal Server Error</h1>');
            return;
        }

        if (reqUrl === '/next') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>Glance Audit Next</title></head>
<body style="margin:0;padding:40px;font-family:sans-serif;background:#eef2ff;color:#1e293b;">
  <h1 id="next-heading">Audit Next Page</h1>
  <p>두 번째 테스트 페이지입니다.</p>
  <a id="back-home" href="/">홈으로 이동</a>
</body>
</html>`);
            return;
        }

        if (reqUrl === '/csp-trusted') {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8',
                'Content-Security-Policy': "require-trusted-types-for 'script'",
            });
            res.end(`<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>Glance Trusted Types CSP</title></head>
<body style="margin:0;padding:40px;font-family:sans-serif;background:#f0fdf4;color:#14532d;">
  <h1 id="csp-heading">Trusted Types CSP Page</h1>
  <p>강력한 Trusted Types CSP 환경에서 주입 스크립트 동작 확인용 페이지입니다.</p>
  <a id="csp-link" href="/next">다음 페이지 링크</a>
</body>
</html>`);
            return;
        }

        if (reqUrl === '/boost-target') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>Glance Boost Target</title></head>
<body style="margin:0;padding:40px;background:#ffffff;color:#111111;">
  <h1 id="boost-heading">Boost Target Page</h1>
  <div id="boost-marker">before-boost</div>
</body>
</html>`);
            return;
        }

        if (reqUrl === '/image.svg') {
            res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
            res.end('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#2563eb"/><text x="16" y="46" fill="#fff" font-size="16">Glance</text></svg>');
            return;
        }

        if (reqUrl === '/ad-script.js') {
            res.writeHead(200, { 'Content-Type': 'application/javascript' });
            res.end('window.__GLANCE_AD_LOADED__ = true;');
            return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html lang="ko">
<head><meta charset="utf-8"><title>Glance Audit Home</title></head>
<body style="margin:0;padding:40px;font-family:sans-serif;background:#f8fafc;color:#0f172a;">
  <h1 id="home-heading">Glance Audit Home</h1>
  <p id="click-counter">clicks:0</p>
  <button id="click-btn" onclick="var el=document.getElementById('click-counter'); var n=parseInt(el.textContent.split(':')[1]||'0',10)+1; el.textContent='clicks:'+n;">클릭 테스트</button>
  <p id="selectable-text">드래그 인용 테스트 문장입니다. Glance Audit Selection.</p>
  <p><a id="next-link" href="/next">다음 페이지로 이동</a></p>
  <p><img id="sample-img" src="/image.svg" alt="샘플 이미지" width="120" height="80" /></p>
  <script>
    window.__lastKeyDown = null;
    window.addEventListener('keydown', function(e) {
      window.__lastKeyDown = e.key + (e.ctrlKey ? '+Ctrl' : '');
    });
  </script>
</body>
</html>`);
    });

    await new Promise<void>((resolve, reject) => {
        server.listen(0, '127.0.0.1', () => resolve());
        server.on('error', reject);
    });

    const addr = server.address();
    if (!addr || typeof addr === 'string') {
        throw new Error('로컬 테스트 서버 주소를 확인할 수 없습니다.');
    }

    return {
        baseUrl: `http://127.0.0.1:${addr.port}`,
        port: addr.port,
        closedPort,
        close: () =>
            new Promise<void>((resolve) => {
                server.closeAllConnections?.();
                server.close(() => resolve());
            }),
    };
}
