'use strict';
// Local backend for the Tele2Drive Android companion.
// Runs inside nodejs-mobile (or plain Node.js for development), serves the WebView UI from ./www
// and exposes a token-protected JSON API on 127.0.0.1. Nothing listens on the network.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { MobileEngine } = require('./src/mobile-engine');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}
const DATA_DIR = arg('data', path.join(__dirname, '..', 'tele2drive-data'));
const PORT = Number(arg('port', process.env.T2D_PORT || 47821));
const HOST = arg('host', '127.0.0.1');
const TOKEN = String(arg('token', process.env.T2D_TOKEN || crypto.randomBytes(24).toString('hex')));
const WEB_DIR = path.join(__dirname, 'www');

function logcat(...a) {
  const line = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  console.log(line);
}

const engine = new MobileEngine({ dataDir: DATA_DIR, log: logcat });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.map': 'application/json',
};

function json(res, status, obj) {
  if (res.headersSent) { try { res.end(); } catch {} return; }
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function tokenOk(req, url) {
  const supplied = req.headers['x-t2d-token'] || url.searchParams.get('t') || '';
  const a = Buffer.from(String(supplied));
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function readJson(req, limit = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Request too large.'), { status: 413 });
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON.'), { status: 400 }); }
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return json(res, 400, { error: 'Bad path' }); }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.resolve(WEB_DIR, '.' + rel);
  if (file !== WEB_DIR && !file.startsWith(WEB_DIR + path.sep)) return json(res, 403, { error: 'Forbidden' });
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return json(res, 404, { error: 'Not found' });
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => { try { res.destroy(); } catch {} }).pipe(res);
  });
}

const routes = {
  'GET /api/health': async () => ({ ok: true, engine: 'tele2drive-mobile', version: engine.state().version }),
  'GET /api/state': async () => engine.state(),
  'POST /api/key': async (req) => {
    const b = await readJson(req);
    const r = await engine.setApiKey(b.apiId, b.apiHash);
    return { ok: true, ...r, state: engine.state() };
  },
  'POST /api/login/send-code': async (req) => {
    const b = await readJson(req);
    const r = await engine.sendCode(b.phone);
    return { ok: true, viaApp: !!r.viaApp, state: engine.state() };
  },
  'POST /api/login/sign-in': async (req) => {
    const b = await readJson(req);
    const r = await engine.signIn(b.code);
    return { ok: true, needPassword: !!r.needPassword, state: engine.state() };
  },
  'POST /api/login/password': async (req) => {
    const b = await readJson(req);
    await engine.checkPassword(b.password);
    return { ok: true, state: engine.state() };
  },
  'POST /api/login/qr/start': async () => {
    engine.startQr();
    return { ok: true, state: engine.state() };
  },
  'POST /api/login/qr/cancel': async () => {
    engine.cancelQr();
    return { ok: true, state: engine.state() };
  },
  'POST /api/logout': async () => {
    await engine.logout();
    return { ok: true, state: engine.state() };
  },
  'POST /api/refresh': async () => {
    let r = await engine.refreshAll();
    return { ok: true, ...r, state: engine.state() };
  },
  'POST /api/vault/unlock': async (req) => {
    const b = await readJson(req);
    await engine.unlockVault(b.password);
    return { ok: true, state: engine.state() };
  },
  'POST /api/vault/lock': async () => {
    engine.lockVault();
    return { ok: true, state: engine.state() };
  },
  'GET /api/list': async (req, url) => engine.list(url.searchParams.get('path') || '/'),
  'GET /api/search': async (req, url) => engine.search(url.searchParams.get('q') || ''),
  'POST /api/folder': async (req) => {
    const b = await readJson(req);
    const r = await engine.createFolder(b.parent || '/', b.name);
    return { ok: true, ...r };
  },
  'POST /api/rename': async (req) => {
    const b = await readJson(req);
    const r = await engine.rename(b.path, b.newName);
    return { ok: true, ...r };
  },
  'POST /api/delete': async (req) => {
    const b = await readJson(req);
    const r = await engine.remove(b.path);
    return { ok: true, ...r };
  },
  'POST /api/restore': async (req) => {
    const b = await readJson(req);
    const r = await engine.restoreFolder(String(b.key || ''));
    return { ok: true, ...r };
  },
  'GET /api/transfers': async () => ({ transfers: engine.transfers.slice(0, 30) }),
  'POST /api/transfers/dismiss': async (req) => {
    const b = await readJson(req);
    return { ok: engine.dismissTransfer(b.id) };
  },
};

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://127.0.0.1'); }
  catch { return json(res, 400, { error: 'Bad URL' }); }

  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);

  const key = `${req.method} ${url.pathname}`;

  // Streaming endpoints: auth and errors are handled here because headers may already be sent.
  if (key === 'PUT /api/upload') {
    if (!tokenOk(req, url)) return json(res, 401, { error: 'Unauthorized' });
    try {
      const r = await engine.uploadStream(req, url.searchParams.get('path') || '/', url.searchParams.get('name') || '', url.searchParams.get('size'));
      return json(res, 200, r);
    } catch (e) {
      if (res.headersSent) { try { res.destroy(); } catch {} return; }
      return json(res, e.status || (e.cancelled ? 499 : 500), { error: e.errorMessage || e.message || 'Upload failed' });
    }
  }
  // /api/download = file for DownloadManager (attachment); /api/stream = media stream for the in-app
  // player (inline, Content-Type by extension). Both join/decrypt Telegram parts on the fly and
  // support Range requests, so the player can start at once and seek. HEAD is allowed too.
  if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/api/download' || url.pathname === '/api/stream')) {
    if (!tokenOk(req, url)) return json(res, 401, { error: 'Unauthorized' });
    try { await engine.streamFile(url.searchParams.get('path') || '/', req, res, { inline: url.pathname === '/api/stream' }); }
    catch (e) {
      if (res.headersSent) { try { res.destroy(); } catch {} return; }
      json(res, e.status || 500, { error: e.errorMessage || e.message || 'Download failed' });
    }
    return;
  }
  // Album art for the audio player: 200 image, 204 when the song has no cover, JSON error otherwise.
  if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname === '/api/cover') {
    if (!tokenOk(req, url)) return json(res, 401, { error: 'Unauthorized' });
    try { await engine.coverFile(url.searchParams.get('path') || '/', req, res, { refresh: url.searchParams.get('refresh') === '1' }); }
    catch (e) {
      if (res.headersSent) { try { res.destroy(); } catch {} return; }
      json(res, e.status || 500, { error: e.errorMessage || e.message || 'Cover lookup failed' });
    }
    return;
  }

  if (key === 'GET /api/health') return json(res, 200, await routes[key]());
  if (!tokenOk(req, url)) return json(res, 401, { error: 'Unauthorized' });

  const fn = routes[key];
  if (!fn) return json(res, 404, { error: 'Unknown API endpoint' });
  try {
    const out = await fn(req, url);
    json(res, 200, out);
  } catch (e) {
    logcat('API error', key, '-', e.errorMessage || e.message);
    json(res, e.status || 400, { error: e.errorMessage || e.message || 'Request failed' });
  }
});

server.on('clientError', (err, socket) => { try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch {} });

server.listen(PORT, HOST, () => {
  logcat(`Tele2Drive backend v${engine.state().version} listening on http://${HOST}:${PORT} (data: ${DATA_DIR})`);
  engine.resume();
});

server.on('error', (e) => { logcat('HTTP server error:', e.message); });

async function bye() {
  try { await engine.shutdown(); } catch {}
  try { server.close(); } catch {}
  setTimeout(() => process.exit(0), 250);
}
process.on('SIGINT', bye);
process.on('SIGTERM', bye);
process.on('unhandledRejection', (e) => logcat('Unhandled rejection:', (e && e.stack) || e));
process.on('uncaughtException', (e) => logcat('Uncaught exception:', (e && e.stack) || e));

// Exposed for the offline test harness (and harmless when run by nodejs-mobile).
module.exports = { server, engine, TOKEN, PORT };
