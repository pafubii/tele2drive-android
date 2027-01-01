'use strict';
/* Offline integration test for the Tele2Drive Android backend.
   Runs the real HTTP server + MobileEngine in-process against an in-memory fake of src/telegram.js. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');

const PROJ = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'nodejs-project');
const fake = require('./fake-telegram');
const tgPath = require.resolve(path.join(PROJ, 'src', 'telegram.js'));
require.cache[tgPath] = { id: tgPath, filename: tgPath, loaded: true, exports: fake };

// Temp data dir (override with T2D_TEST_DATA); wiped on every run.
const dataDir = process.env.T2D_TEST_DATA || path.join(os.tmpdir(), 'tele2drive-test-data');
fs.rmSync(dataDir, { recursive: true, force: true });
const PORT = 47991;
const TOKEN = 'test-token-123';
process.argv = ['node', 'main.js', '--data', dataDir, '--port', String(PORT), '--token', TOKEN];

const { server, engine } = require(path.join(PROJ, 'main.js'));
const cifra = require(path.join(PROJ, 'src', 'cifra.js'));
const BASE = `http://127.0.0.1:${PORT}`;

async function call(method, pathname, { body, raw, token = TOKEN, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h['x-t2d-token'] = token;
  let payload;
  if (raw !== undefined) payload = raw;
  else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
  const res = await fetch(BASE + pathname, { method, headers: h, body: payload });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, headers: res.headers };
}
const get = (p, o) => call('GET', p, o);
const post = (p, body, o) => call('POST', p, { body: body || {}, ...o });

async function upload(folder, name, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  return call('PUT', `/api/upload?path=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}&size=${buf.length}`, { raw: buf });
}
async function download(p) {
  const r = await get('/api/download?path=' + encodeURIComponent(p));
  return { status: r.status, buf: Buffer.isBuffer(r.data) ? r.data : Buffer.alloc(0), data: r.data, headers: r.headers };
}

const results = [];
async function step(name, fn) {
  try { await fn(); results.push({ ok: true, name }); console.log('  ok  -', name); }
  catch (e) {
    // Point at the failing assertion line (the stack's first frame inside this file).
    const where = ((e.stack || '').split('\n').find((l) => /test-all\.js|test\\test-all/.test(l)) || (e.stack || '').split('\n')[1] || '').trim();
    const msg = String(e.message || e).replace(/\s*\n\s*/g, ' ');
    results.push({ ok: false, name, err: msg + (where ? ' @ ' + where : '') });
    console.log('  FAIL-', name, '::', msg, where ? '@ ' + where : '');
  }
}

(async () => {
  // wait for the server
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }

  let state;
  const refresh = async () => { state = (await get('/api/state')).data; return state; };

  await step('static UI is served', async () => {
    const r = await fetch(BASE + '/');
    assert.strictEqual(r.status, 200);
    const html = await r.text();
    assert.ok(html.includes('<title>Tele2Drive</title>'));
    assert.ok(html.includes('/app.js'));
    const js = await fetch(BASE + '/app.js'); assert.strictEqual(js.status, 200);
    const css = await fetch(BASE + '/style.css'); assert.strictEqual(css.status, 200);
    const ico = await fetch(BASE + '/icon.png'); assert.strictEqual(ico.status, 200);
    const bad = await fetch(BASE + '/..%2f..%2fpackage.json'); assert.ok([403, 404].includes(bad.status));
  });

  await step('API requires the session token', async () => {
    assert.strictEqual((await get('/api/state', { token: '' })).status, 401);
    assert.strictEqual((await get('/api/state', { token: 'nope' })).status, 401);
    assert.strictEqual((await get('/api/list?path=/', { token: '' })).status, 401);
    assert.strictEqual((await call('PUT', '/api/upload?path=/&name=x.txt&size=1', { raw: Buffer.from('x'), token: '' })).status, 401);
    assert.strictEqual((await get('/api/download?path=/x.txt', { token: '' })).status, 401);
  });

  await step('fresh state', async () => {
    await refresh();
    assert.strictEqual(state.status, 'disconnected');
    assert.strictEqual(state.hasApi, false);
    assert.strictEqual(state.stats.files, 0);
  });

  await step('API key validation', async () => {
    assert.strictEqual((await post('/api/key', { apiId: 'abc', apiHash: 'x' })).status, 400);
    assert.strictEqual((await post('/api/key', { apiId: '123456', apiHash: 'zz' })).status, 400);
    const r = await post('/api/key', { apiId: '123456', apiHash: 'ABCDEF0123456789abcdef0123456789' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.state.hasApi, true);
  });

  await step('login: send code, wrong code rejected, right code connects', async () => {
    const a = await post('/api/login/send-code', { phone: '+1 (555) 000-0000' });
    assert.strictEqual(a.status, 200, JSON.stringify(a.data));
    assert.strictEqual(a.data.state.status, 'awaiting_code');
    assert.strictEqual((await post('/api/login/sign-in', { code: '00000' })).status, 400);
    const b = await post('/api/login/sign-in', { code: '12345' });
    assert.strictEqual(b.status, 200, JSON.stringify(b.data));
    assert.strictEqual(b.data.state.status, 'connected');
    assert.strictEqual(b.data.state.user.name, 'Test User');
    assert.strictEqual(b.data.state.channel.title, 'Tele2Drive');
    assert.strictEqual(b.data.state.locked, false);
  });

  await step('root folder listing', async () => {
    const r = await get('/api/list?path=/');
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.deepStrictEqual(r.data.items, []);
    assert.strictEqual(r.data.breadcrumbs.length, 1);
    assert.strictEqual((await get('/api/list?path=/nope')).status, 404);
  });

  await step('create folders', async () => {
    const a = await post('/api/folder', { parent: '/', name: 'Docs' });
    assert.strictEqual(a.status, 200, JSON.stringify(a.data));
    assert.strictEqual(a.data.path, '/Docs');
    assert.strictEqual((await post('/api/folder', { parent: '/', name: 'Docs' })).status, 400);
    assert.strictEqual((await post('/api/folder', { parent: '/Docs', name: 'sub' })).data.path, '/Docs/sub');
    assert.strictEqual((await post('/api/folder', { parent: '/Docs', name: '..' })).status, 400);
    assert.strictEqual((await post('/api/folder', { parent: '/missing', name: 'x' })).status, 400);
    const r = await get('/api/list?path=/');
    assert.strictEqual(r.data.items.length, 1);
    assert.strictEqual(r.data.items[0].name, 'Docs');
    assert.strictEqual(r.data.items[0].type, 'dir');
    assert.strictEqual(r.data.items[0].children, 1);
  });

  await step('upload a file into a folder (streams to the folder channel)', async () => {
    const r = await upload('/Docs', 'hello.txt', 'hello world');
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.path, '/Docs/hello.txt');
    assert.strictEqual(r.data.size, 11);
    assert.strictEqual(r.data.replaced, false);
    const node = engine.index.get('/Docs/hello.txt');
    const ent = engine.pastas.entrada('/Docs');
    assert.ok(ent && ent.ref, 'folder channel entry exists');
    assert.strictEqual(node.parts.length, 1);
    assert.strictEqual(node.parts[0].chat.id, ent.ref.id, 'part stored in the folder channel');
    assert.strictEqual(node.parts[0].dono, true);
    const l = await get('/api/list?path=/Docs');
    const item = l.data.items.find((x) => x.name === 'hello.txt');
    assert.ok(item, 'listed');
    assert.strictEqual(item.size, 11);
    assert.strictEqual(item.parts, 1);
    assert.strictEqual(item.encrypted, false);
    assert.strictEqual(item.type, 'file');
    assert.strictEqual(l.data.breadcrumbs.map((b) => b.name).join('/'), 'Tele2Drive/Docs');
  });

  await step('download returns the exact bytes', async () => {
    const d = await download('/Docs/hello.txt');
    assert.strictEqual(d.status, 200);
    assert.strictEqual(d.buf.toString('utf8'), 'hello world');
    assert.ok(String(d.headers.get('content-disposition')).includes('attachment'));
  });

  await step('upload nested file, binary and unicode names', async () => {
    const a = await upload('/Docs/sub', 'note.txt', 'abc');
    assert.strictEqual(a.status, 200, JSON.stringify(a.data));
    assert.strictEqual(a.data.path, '/Docs/sub/note.txt');
    const bin = Buffer.alloc(70000); for (let i = 0; i < bin.length; i++) bin[i] = (i * 31) & 255;
    const b = await upload('/', 'olá mundo.bin', bin);
    assert.strictEqual(b.status, 200, JSON.stringify(b.data));
    assert.strictEqual(b.data.path, '/olá mundo.bin');
    const d = await download('/olá mundo.bin');
    assert.strictEqual(d.status, 200);
    assert.ok(d.buf.equals(bin), 'binary content matches');
    assert.strictEqual(engine.index.get('/olá mundo.bin').parts[0].chat, undefined, 'root file lives in the main channel');
    assert.strictEqual(engine.index.get('/Docs/sub/note.txt').parts[0].chat.id, engine.index.get('/Docs/hello.txt').parts[0].chat.id);
  });

  await step('empty file: indexed without a Telegram message', async () => {
    const before = fake.__state.msgs.size;
    const a = await upload('/Docs', 'empty.txt', '');
    assert.strictEqual(a.status, 200, JSON.stringify(a.data));
    assert.strictEqual(a.data.size, 0);
    assert.strictEqual(fake.__state.msgs.size, before, 'no message sent');
    const l = await get('/api/list?path=/Docs');
    const item = l.data.items.find((x) => x.name === 'empty.txt');
    assert.strictEqual(item.empty, true);
    assert.strictEqual(item.parts, 0);
    const d = await download('/Docs/empty.txt');
    assert.strictEqual(d.status, 200);
    assert.strictEqual(d.buf.length, 0);
  });

  await step('upload replaces an existing file and deletes the old message', async () => {
    const oldMsg = engine.index.get('/Docs/hello.txt').parts[0].msgId;
    const key = 'c' + engine.pastas.entrada('/Docs').ref.id + ':' + oldMsg;
    assert.ok(fake.__state.msgs.has(key));
    const r = await upload('/Docs', 'hello.txt', 'HELLO WORLD');
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.replaced, true);
    assert.ok(!fake.__state.msgs.has(key), 'old message removed');
    assert.strictEqual((await download('/Docs/hello.txt')).buf.toString(), 'HELLO WORLD');
    const l = await get('/api/list?path=/Docs');
    assert.strictEqual(l.data.items.filter((x) => x.name === 'hello.txt').length, 1);
  });

  await step('upload validation errors', async () => {
    assert.strictEqual((await upload('/missing', 'a.txt', 'x')).status, 409);
    assert.strictEqual((await upload('/Docs', 'sub', 'x')).status, 409); // name of an existing folder
    assert.strictEqual((await upload('/Docs', '../evil.txt', 'x')).status, 400);
    assert.strictEqual((await upload('/Docs', '', 'x')).status, 400);
    const bad = await call('PUT', '/api/upload?path=/Docs&name=cut.txt&size=100', { raw: Buffer.from('short') });
    assert.strictEqual(bad.status, 500);
    assert.strictEqual(engine.index.get('/Docs/cut.txt'), null, 'failed upload leaves no index entry');
    assert.ok(![...fake.__state.msgs.values()].some((m) => m.name === 'cut.txt'), 'failed upload leaves no message');
  });

  await step('search', async () => {
    const r = await get('/api/search?q=note');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.items.length, 1);
    assert.strictEqual(r.data.items[0].path, '/Docs/sub/note.txt');
    const r2 = await get('/api/search?q=' + encodeURIComponent('MUNDO'));
    assert.strictEqual(r2.data.items.length, 1);
    assert.strictEqual((await get('/api/search?q=o')).data.items.length, 0);
  });

  await step('rename a file (index only, no re-upload)', async () => {
    const msgBefore = fake.__state.msgs.size;
    const r = await post('/api/rename', { path: '/Docs/hello.txt', newName: 'hi.txt' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.path, '/Docs/hi.txt');
    assert.strictEqual(fake.__state.msgs.size, msgBefore);
    assert.strictEqual((await download('/Docs/hi.txt')).buf.toString(), 'HELLO WORLD');
    assert.strictEqual((await download('/Docs/hello.txt')).status, 404);
    assert.strictEqual((await post('/api/rename', { path: '/Docs/hi.txt', newName: 'sub' })).status, 400);
  });

  await step('rename a top-level folder keeps its channel and files', async () => {
    const refId = engine.pastas.entrada('/Docs').ref.id;
    const r = await post('/api/rename', { path: '/Docs', newName: 'Documents' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.path, '/Documents');
    assert.strictEqual((await download('/Documents/hi.txt')).buf.toString(), 'HELLO WORLD');
    const a = await upload('/Documents', 'after.txt', 'after rename');
    assert.strictEqual(a.status, 200, JSON.stringify(a.data));
    assert.strictEqual(engine.index.get('/Documents/after.txt').parts[0].chat.id, refId, 'still the same folder channel');
  });

  await step('delete a file removes it from the index and Telegram', async () => {
    const part = engine.index.get('/Documents/after.txt').parts[0];
    const key = 'c' + part.chat.id + ':' + part.msgId;
    assert.ok(fake.__state.msgs.has(key));
    const r = await post('/api/delete', { path: '/Documents/after.txt' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.keptOnTelegram, false);
    assert.ok(!fake.__state.msgs.has(key), 'message deleted');
    assert.strictEqual((await download('/Documents/after.txt')).status, 404);
    assert.strictEqual((await post('/api/delete', { path: '/' })).status, 400);
  });

  await step('removing a top-level folder keeps the channel and can be restored', async () => {
    const refId = engine.pastas.entrada('/Documents').ref.id;
    const r = await post('/api/delete', { path: '/Documents' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.keptOnTelegram, true);
    assert.strictEqual((await get('/api/list?path=/Documents')).status, 404);
    await refresh();
    assert.ok(state.remotos.some((f) => f.path === '/Documents' && f.chave === '/documents'));
    assert.ok([...fake.__state.msgs.values()].some((m) => m.ref && String(m.ref.id) === String(refId)), 'files still on Telegram');
    const k = state.remotos[0].chave;
    const rr = await post('/api/restore', { key: k });
    assert.strictEqual(rr.status, 200, JSON.stringify(rr.data));
    assert.strictEqual((await get('/api/list?path=/Documents')).status, 200);
    await refresh();
    assert.ok(!state.remotos.some((f) => f.path === '/Documents'));
    // the background rescan of the restored channel brings the files back into the folder
    // Plain files uploaded by the drive carry a "📁 /original/path" caption: once they are older
    // than 10 minutes the folder rescan puts them back at that relative path from the caption.
    let names = [];
    for (let i = 0; i < 40; i++) {
      const l = await get('/api/list?path=/Documents');
      names = (l.data.items || []).map((x) => x.name).sort();
      if (names.includes('hello.txt') && names.includes('sub')) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.deepStrictEqual(names, ['hello.txt', 'sub']);
    assert.strictEqual((await download('/Documents/hello.txt')).buf.toString(), 'HELLO WORLD', 'imported message points at the original upload');
    const sub = await get('/api/list?path=/Documents/sub');
    assert.deepStrictEqual(sub.data.items.map((x) => x.name), ['note.txt'], 'original relative path recovered from the caption');
    assert.strictEqual((await download('/Documents/sub/note.txt')).buf.toString(), 'abc');
  });

  await step('refresh (folder cycle) runs cleanly', async () => {
    const r = await post('/api/refresh');
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    assert.strictEqual(r.data.ok, true);
    assert.strictEqual(typeof r.data.imported, 'number');
  });

  let beforeLogoutFiles = 0;
  await step('index is backed up to the channel and restored after a fresh sign-in', async () => {
    await engine.flushBackups();
    assert.ok(engine.config.lastBackupMsgId, 'backup id saved');
    assert.ok(fake.__state.index && fake.__state.index.json.nodes.length > 1, 'snapshot stored in the channel');
    beforeLogoutFiles = engine.index.stats().files;
    const out = await post('/api/logout');
    assert.strictEqual(out.status, 200, JSON.stringify(out.data));
    assert.strictEqual(out.data.state.status, 'disconnected');
    assert.strictEqual(out.data.state.hasApi, true, 'API key kept after logout');
    assert.strictEqual(out.data.state.stats.files, 0);
    assert.strictEqual((await get('/api/list?path=/Documents')).status, 404, 'index is empty after sign out');
    assert.strictEqual((await get('/api/list?path=/')).data.items.length, 0);
    // sign in again: index must come back from the channel snapshot
    await post('/api/login/send-code', { phone: '+15550000000' });
    const b = await post('/api/login/sign-in', { code: '12345' });
    assert.strictEqual(b.status, 200, JSON.stringify(b.data));
    assert.strictEqual(b.data.state.status, 'connected');
    assert.strictEqual(b.data.state.stats.files, beforeLogoutFiles, 'files restored from Telegram');
    assert.strictEqual(beforeLogoutFiles, 3);
    const l = await get('/api/list?path=/Documents');
    assert.deepStrictEqual(l.data.items.map((x) => x.name).sort(), ['hello.txt', 'sub']);
    assert.strictEqual((await download('/Documents/hello.txt')).buf.toString(), 'HELLO WORLD');
    assert.strictEqual((await download('/Documents/sub/note.txt')).buf.toString(), 'abc');
    assert.strictEqual((await download('/olá mundo.bin')).status, 200);
  });

  await step('stream: inline playback, HEAD and byte ranges (single, open, suffix, unsatisfiable)', async () => {
    const mp4 = Buffer.alloc(600000); for (let i = 0; i < mp4.length; i++) mp4[i] = (i * 7 + (i >> 8)) & 255;
    const up = await upload('/Documents', 'clip.mp4', mp4);
    assert.strictEqual(up.status, 200, JSON.stringify(up.data));
    const S = '/api/stream?path=' + encodeURIComponent('/Documents/clip.mp4');
    assert.strictEqual((await get(S, { token: '' })).status, 401, 'stream needs the token');
    const full = await get(S);
    assert.strictEqual(full.status, 200);
    assert.strictEqual(full.headers.get('content-type'), 'video/mp4');
    assert.strictEqual(full.headers.get('accept-ranges'), 'bytes');
    assert.ok(String(full.headers.get('content-disposition')).startsWith('inline;'), 'inline disposition: ' + full.headers.get('content-disposition'));
    assert.strictEqual(full.headers.get('content-length'), String(mp4.length));
    assert.ok(full.data.equals(mp4), 'full stream equals the upload');
    // a single range in the middle (crosses the fake backend's 256 KiB read chunks)
    const mid = await get(S, { headers: { Range: 'bytes=262000-524400' } });
    assert.strictEqual(mid.status, 206);
    assert.strictEqual(mid.headers.get('content-range'), `bytes 262000-524400/${mp4.length}`);
    assert.strictEqual(mid.headers.get('content-length'), String(524400 - 262000 + 1));
    assert.ok(mid.data.equals(mp4.subarray(262000, 524401)), '206 body is the requested slice');
    // start-only (what the player asks for first), suffix and end-past-EOF ranges
    const open = await get(S, { headers: { Range: 'bytes=599990-' } });
    assert.strictEqual(open.status, 206);
    assert.strictEqual(open.headers.get('content-range'), `bytes 599990-599999/${mp4.length}`);
    assert.ok(open.data.equals(mp4.subarray(599990)));
    const suffix = await get(S, { headers: { Range: 'bytes=-500' } });
    assert.strictEqual(suffix.status, 206);
    assert.strictEqual(suffix.headers.get('content-range'), `bytes ${mp4.length - 500}-${mp4.length - 1}/${mp4.length}`);
    assert.ok(suffix.data.equals(mp4.subarray(mp4.length - 500)));
    const clamped = await get(S, { headers: { Range: 'bytes=599990-999999999' } });
    assert.strictEqual(clamped.status, 206);
    assert.ok(clamped.data.equals(mp4.subarray(599990)), 'end past EOF is clamped');
    // unsatisfiable and unsupported range headers
    const bad = await get(S, { headers: { Range: 'bytes=600000-' } });
    assert.strictEqual(bad.status, 416);
    assert.strictEqual(bad.headers.get('content-range'), `bytes */${mp4.length}`);
    const multi = await get(S, { headers: { Range: 'bytes=0-1,5-6' } });
    assert.strictEqual(multi.status, 200);
    assert.ok(multi.data.equals(mp4), 'multi-range header ignored: whole file');
    // HEAD reports headers without a body
    const head = await fetch(BASE + S, { method: 'HEAD', headers: { Range: 'bytes=10-19', 'x-t2d-token': TOKEN } });
    assert.strictEqual(head.status, 206);
    assert.strictEqual(head.headers.get('content-length'), '10');
    assert.strictEqual(head.headers.get('content-range'), `bytes 10-19/${mp4.length}`);
    assert.strictEqual((await head.arrayBuffer()).byteLength, 0);
    // downloads honour Range too (DownloadManager resumes) and stay attachments
    const dl = await get('/api/download?path=' + encodeURIComponent('/Documents/clip.mp4'), { headers: { Range: 'bytes=0-9' } });
    assert.strictEqual(dl.status, 206);
    assert.strictEqual(dl.headers.get('content-type'), 'application/octet-stream');
    assert.ok(String(dl.headers.get('content-disposition')).startsWith('attachment;'));
    assert.ok(dl.data.equals(mp4.subarray(0, 10)));
    // audio type, unknown type, empty file, errors
    assert.strictEqual((await upload('/Documents', 'song.mp3', Buffer.alloc(2000, 3))).status, 200);
    const song = await get('/api/stream?path=' + encodeURIComponent('/Documents/song.mp3'));
    assert.strictEqual(song.headers.get('content-type'), 'audio/mpeg');
    assert.ok(song.data.equals(Buffer.alloc(2000, 3)));
    assert.strictEqual((await get('/api/stream?path=' + encodeURIComponent('/Documents/sub/note.txt'))).headers.get('content-type'), 'application/octet-stream');
    assert.strictEqual((await upload('/Documents', 'blank.mp4', '')).status, 200);
    const blank = await get('/api/stream?path=' + encodeURIComponent('/Documents/blank.mp4'));
    assert.strictEqual(blank.status, 200);
    assert.strictEqual(blank.headers.get('content-length'), '0');
    assert.strictEqual((await get('/api/stream?path=' + encodeURIComponent('/Documents/blank.mp4'), { headers: { Range: 'bytes=0-' } })).status, 416);
    assert.strictEqual((await get('/api/stream?path=' + encodeURIComponent('/Documents/missing.mp4'))).status, 404);
    assert.strictEqual((await get('/api/stream?path=' + encodeURIComponent('/Documents'))).status, 400);
    // player streams are not listed as downloads in Transfers; the /api/download above is
    const dls = engine.transfers.filter((t) => t.type === 'download' && t.name === 'clip.mp4');
    assert.strictEqual(dls.length, 1, 'only the DownloadManager file is a transfer: ' + JSON.stringify(dls));
  });

  await step('stream: byte ranges across several Telegram parts and seeks inside a later part', async () => {
    const p1 = Buffer.alloc(600000), p2 = Buffer.alloc(300000);
    for (let i = 0; i < p1.length; i++) p1[i] = (i * 13 + 1) & 255;
    for (let i = 0; i < p2.length; i++) p2[i] = (i * 5 + 200) & 255;
    const id1 = ++fake.__state.nextMsgId, id2 = ++fake.__state.nextMsgId;
    fake.__state.msgs.set('tdc:' + id1, { data: p1, caption: 'part 1', name: 'two.bin.parte001', ref: null, plainSize: p1.length, at: Date.now() });
    fake.__state.msgs.set('tdc:' + id2, { data: p2, caption: 'part 2', name: 'two.bin.parte002', ref: null, plainSize: p2.length, at: Date.now() });
    engine.index.putFile('/Documents/two.bin', { size: p1.length + p2.length, mtime: Date.now(), parts: [{ msgId: id1, size: p1.length }, { msgId: id2, size: p2.length }] });
    engine.index.saveNow();
    const whole = Buffer.concat([p1, p2]);
    const S = '/api/stream?path=' + encodeURIComponent('/Documents/two.bin');
    const full = await get(S);
    assert.strictEqual(full.status, 200);
    assert.strictEqual(full.headers.get('content-type'), 'application/octet-stream');
    assert.strictEqual(full.headers.get('content-length'), String(whole.length));
    assert.ok(full.data.equals(whole), 'parts are joined in order');
    const cross = await get(S, { headers: { Range: 'bytes=599985-600020' } });
    assert.strictEqual(cross.status, 206);
    assert.strictEqual(cross.headers.get('content-range'), `bytes 599985-600020/${whole.length}`);
    assert.ok(cross.data.equals(whole.subarray(599985, 600021)), 'range crossing a part boundary');
    const second = await get(S, { headers: { Range: 'bytes=700000-700099' } });
    assert.strictEqual(second.status, 206);
    assert.strictEqual(second.headers.get('content-range'), `bytes 700000-700099/${whole.length}`);
    assert.ok(second.data.equals(p2.subarray(100000, 100100)), 'range inside the second part maps to its own offset');
    const tail = await get(S, { headers: { Range: 'bytes=-100' } });
    assert.strictEqual(tail.status, 206);
    assert.ok(tail.data.equals(p2.subarray(p2.length - 100)), 'suffix range lands in the last part');
    const last = await get(S, { headers: { Range: 'bytes=899999-' } });
    assert.ok(last.data.equals(whole.subarray(899999)));
    assert.strictEqual((await get(S, { headers: { Range: 'bytes=900000-' } })).status, 416);
  });

  await step('vault: locked drive refuses uploads and downloads', async () => {
    const { cofre } = cifra.criarCofre('vault-pass-1');
    engine.index.meta.cifra = cofre; engine.index.changed(); engine.index.saveNow();
    engine.tg.chave = null; engine.config.chaveCifra = ''; engine.saveConfig(); engine.locked = true;
    await refresh();
    assert.strictEqual(state.locked, true);
    assert.strictEqual(state.vault.exists, true);
    assert.strictEqual(state.vault.unlocked, false);
    assert.strictEqual((await upload('/Documents', 'blocked.txt', 'x')).status, 403);
    assert.strictEqual((await download('/Documents/hello.txt')).status, 403);
    assert.strictEqual((await post('/api/vault/unlock', { password: 'nope' })).status, 400);
    assert.strictEqual((await get('/api/state')).data.locked, true, 'still locked after a wrong password');
    const ok = await post('/api/vault/unlock', { password: 'vault-pass-1' });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.data));
    assert.strictEqual(ok.data.state.locked, false);
    assert.strictEqual(ok.data.state.vault.unlocked, true);
  });

  await step('vault: uploads are encrypted in Telegram and decrypt on download', async () => {
    const plain = 'top secret payload '.repeat(50);
    const r = await upload('/Documents', 'secret.txt', plain);
    assert.strictEqual(r.status, 200, JSON.stringify(r.data));
    const node = engine.index.get('/Documents/secret.txt');
    assert.ok(node.parts[0].cx, 'part carries the CTR IV');
    const item = (await get('/api/list?path=/Documents')).data.items.find((x) => x.name === 'secret.txt');
    assert.strictEqual(item.encrypted, true);
    const msg = fake.__state.msgs.get('c' + node.parts[0].chat.id + ':' + node.parts[0].msgId);
    assert.ok(msg && msg.data.length >= plain.length);
    assert.ok(!msg.data.toString('latin1').includes('top secret payload'), 'Telegram only gets ciphertext');
    const d = await download('/Documents/secret.txt');
    assert.strictEqual(d.status, 200);
    assert.strictEqual(d.buf.toString('utf8'), plain, 'download decrypts to the original bytes');
    await engine.flushBackups();
    assert.ok(fake.__state.index.json.meta.cifra, 'encrypted index snapshot kept');
  });

  await step('vault: encrypted media streams and seeks (decrypted from the requested byte offset)', async () => {
    const plain = Buffer.alloc(700000); for (let i = 0; i < plain.length; i++) plain[i] = (i * 29 + (i >> 7) + 5) & 255;
    const up = await upload('/Documents', 'secret.mp4', plain);
    assert.strictEqual(up.status, 200, JSON.stringify(up.data));
    const node = engine.index.get('/Documents/secret.mp4');
    assert.ok(node.parts[0].cx, 'stored encrypted');
    const S = '/api/stream?path=' + encodeURIComponent('/Documents/secret.mp4');
    const full = await get(S);
    assert.strictEqual(full.status, 200);
    assert.strictEqual(full.headers.get('content-type'), 'video/mp4');
    assert.ok(full.data.equals(plain), 'encrypted file decrypts to the original bytes when streamed');
    for (const [a, b] of [[0, 15], [1, 16], [17, 33], [300000, 450000], [262100, 262200], [699950, 699999]]) {
      const r = await get(S, { headers: { Range: `bytes=${a}-${b}` } });
      assert.strictEqual(r.status, 206, `range ${a}-${b}`);
      assert.strictEqual(r.headers.get('content-range'), `bytes ${a}-${b}/${plain.length}`);
      assert.ok(r.data.equals(plain.subarray(a, b + 1)), `decrypted range ${a}-${b} matches the plaintext`);
    }
    const tail = await get(S, { headers: { Range: 'bytes=-64' } });
    assert.ok(tail.data.equals(plain.subarray(plain.length - 64)), 'suffix range on an encrypted file');
    const head = await fetch(BASE + S, { method: 'HEAD', headers: { 'x-t2d-token': TOKEN } });
    assert.strictEqual(head.status, 200);
    assert.strictEqual(head.headers.get('content-length'), String(plain.length));
    // locking the vault closes the stream endpoint as well
    const l = await post('/api/vault/lock');
    assert.strictEqual(l.data.state.locked, true);
    assert.strictEqual((await get(S)).status, 403);
    assert.strictEqual((await get(S, { headers: { Range: 'bytes=0-9' } })).status, 403);
    const u = await post('/api/vault/unlock', { password: 'vault-pass-1' });
    assert.strictEqual(u.status, 200);
    assert.ok((await get(S, { headers: { Range: 'bytes=500000-500099' } })).data.equals(plain.subarray(500000, 500100)), 'streams again after unlocking');
  });

  await step('vault: locking hides files again; unlocking works a second time', async () => {
    const l = await post('/api/vault/lock');
    assert.strictEqual(l.data.state.locked, true);
    assert.strictEqual((await upload('/Documents', 'blocked2.txt', 'x')).status, 403);
    assert.strictEqual((await download('/Documents/secret.txt')).status, 403);
    const u = await post('/api/vault/unlock', { password: 'vault-pass-1' });
    assert.strictEqual(u.status, 200);
    assert.strictEqual((await download('/Documents/secret.txt')).buf.toString(), 'top secret payload '.repeat(50));
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) for (const f of failed) console.log('FAILED:', f.name, '::', f.err);
  try { await engine.shutdown(); } catch {}
  server.close();
  setTimeout(() => process.exit(failed.length ? 1 : 0), 150);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
