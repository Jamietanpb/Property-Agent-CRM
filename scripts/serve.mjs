// Static dev server for app/ (spec §2.3). Uses only node:http, node:fs and node:path.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'app');
const PORT = Number(process.env.PORT) || 5173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache', ...headers });
  res.end(body);
}

function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  const rawPath = (req.url || '/').split('?')[0].split('#')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return send(res, 400, 'Bad request');
  }
  // Reject traversal attempts outright (raw or encoded "..", backslashes, NUL).
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').includes('..')) {
    return send(res, 403, 'Forbidden');
  }
  const rel = decoded === '/' ? '/index.html' : decoded;
  const filePath = path.resolve(ROOT, '.' + rel);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden');

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, 'Not found');
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
  });
}

// Bind to 127.0.0.1 and to whatever "localhost" resolves to (often ::1 as well).
const hosts = ['127.0.0.1', '::1'];
for (const host of hosts) {
  const server = http.createServer(handler);
  server.on('error', (e) => {
    if (host === '127.0.0.1') {
      console.error(`Cannot listen on ${host}:${PORT}: ${e.message}`);
      process.exit(1);
    }
    // IPv6 loopback unavailable: ignore, 127.0.0.1 is enough.
  });
  server.listen(PORT, host, () => {
    if (host === '127.0.0.1') console.log(`Serving app/ at http://localhost:${PORT}`);
  });
}
