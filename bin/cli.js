#!/usr/bin/env node
/* Claude Cert Prep — local server. No dependencies.
   Serves public/ at /, resources/ at /resources/, and lists resources/videos/ at /__videos.
   Usage: claude-cert-prep [--port 4321] [--host 127.0.0.1] [--no-open] */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { exec } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const RESOURCES = path.join(ROOT, 'resources');
const VIDEOS = path.join(RESOURCES, 'videos');
const VIDEO_EXT = /\.(mp4|webm|m4v|mov|ogg)$/i;

const args = process.argv.slice(2);
function arg(name, def) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
}
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: claude-cert-prep [--port 4321] [--host 127.0.0.1] [--no-open]');
  process.exit(0);
}
const PORT = Number(arg('--port', process.env.PORT || 4321));
const HOST = arg('--host', '127.0.0.1');
const OPEN = !args.includes('--no-open');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.md': 'text/markdown; charset=utf-8',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.ogg': 'video/ogg',
  '.vtt': 'text/vtt; charset=utf-8'
};

/* Resolve a URL path inside a base folder, refusing anything that escapes it. */
function safeJoin(base, urlPath) {
  const p = path.normalize(path.join(base, decodeURIComponent(urlPath)));
  return p === base || p.startsWith(base + path.sep) ? p : null;
}

function listVideos() {
  try {
    return fs.readdirSync(VIDEOS, { withFileTypes: true })
      .filter(e => e.isFile() && VIDEO_EXT.test(e.name))
      .map(e => {
        const st = fs.statSync(path.join(VIDEOS, e.name));
        return { name: e.name, size: st.size, modified: st.mtime.toISOString() };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    // Range requests let the browser seek inside videos without downloading them whole.
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1], 10) : 0;
      let end = m && m[2] ? parseInt(m[2], 10) : st.size - 1;
      if (m && !m[1] && m[2]) { start = Math.max(0, st.size - parseInt(m[2], 10)); end = st.size - 1; }
      if (start >= st.size || end >= st.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, {
        'Content-Type': type, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Cache-Control': 'no-store'
      });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  const urlPath = new URL(req.url, 'http://localhost').pathname;
  if (urlPath === '/__videos') return send(res, 200, JSON.stringify({ files: listVideos() }), MIME['.json']);
  if (urlPath.startsWith('/resources/')) {
    const file = safeJoin(RESOURCES, urlPath.slice('/resources/'.length));
    return file ? serveFile(req, res, file) : send(res, 403, 'Forbidden');
  }
  const file = safeJoin(PUBLIC, urlPath === '/' ? 'index.html' : urlPath.slice(1));
  return file ? serveFile(req, res, file) : send(res, 403, 'Forbidden');
});

function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? `open "${url}"`
    : process.platform === 'win32' ? `start "" "${url}"`
    : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Is the app already running? Otherwise start it with --port <another port>.`);
    console.error('Note: progress is stored per address, so a different port starts with empty progress (use Insights → Export/Import to move it).');
  } else {
    console.error(err.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const url = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/`;
  console.log(`Claude Cert Prep is running at ${url}`);
  console.log(`Videos folder: ${VIDEOS} (${listVideos().length} video file(s))`);
  console.log('Press Ctrl+C to stop.');
  if (OPEN) openBrowser(url);
});
