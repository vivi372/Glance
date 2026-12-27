import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = '127.0.0.1';
const PORT = Number(process.env.EVAL_PORT || 4173);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const ROUTE_ALIASES = {
  '/': 'index.html',
  '/checkout': 'sensitive_checkout.html',
  '/checkout/': 'sensitive_checkout.html',
};

function resolveFixturePath(reqUrl) {
  const cleanPath = (reqUrl || '/').split('?')[0];
  const mapped = ROUTE_ALIASES[cleanPath] || cleanPath.replace(/^\/+/, '');
  const resolved = path.resolve(FIXTURES_DIR, mapped);
  if (!resolved.startsWith(FIXTURES_DIR)) {
    return null;
  }
  return resolved;
}

const server = http.createServer((req, res) => {
  const filePath = resolveFixturePath(req.url);
  if (!filePath) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[eval:serve] 포트 ${PORT}이(가) 이미 사용 중입니다. 기존 프로세스를 종료하거나 EVAL_PORT를 지정하세요.`);
    process.exit(1);
  }
  console.error('[eval:serve] 서버 오류:', err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`[eval:serve] Glance 평가 하네스 서버 실행 중: http://${HOST}:${PORT}/`);
});

process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
