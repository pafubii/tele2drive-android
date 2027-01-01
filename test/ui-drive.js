'use strict';
/* Drives the real Tele2Drive web UI in headless Chrome (CDP over the built-in WebSocket) against
   the local backend served by serve-ui.js (fake Telegram). Takes phone-sized screenshots and
   reports console errors / failed requests. */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Chrome/Chromium executable: set CHROME_PATH if it is not in the default Windows location.
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const CDP_PORT = 9333;
const APP_URL = 'http://127.0.0.1:47995/?t=uitest';
const SHOTS = path.join(__dirname, '.out', 'shots');
fs.rmSync(SHOTS, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const PROFILE = path.join(os.tmpdir(), 't2d-chrome-profile-' + Date.now());

// Test upload files
const tmpDir = path.join(__dirname, '.out', 'upload');
fs.rmSync(tmpDir, { recursive: true, force: true });
fs.mkdirSync(tmpDir, { recursive: true });
fs.writeFileSync(path.join(tmpDir, 'hello.txt'), 'hello from the phone UI\n'.repeat(40));
fs.writeFileSync(path.join(tmpDir, 'vacation photo.jpg'), Buffer.alloc(30000, 0x41));
// A real playable file for the player test: 3 s of 440 Hz mono 16-bit PCM WAV (Chrome decodes PCM WAV itself).
// Long enough that an uploaded song does not end by itself while a test is still clicking around it.
function makeWav(seconds = 3, rate = 8000, freq = 440) {
  const n = Math.floor(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / rate) * 9000), 44 + i * 2);
  return buf;
}
fs.writeFileSync(path.join(tmpDir, 'tone.wav'), makeWav());
// A second playable song whose name the stub "catalogue" knows (serve-ui.js), so the player gets a cover.
fs.writeFileSync(path.join(tmpDir, 'Daft Punk - Get Lucky.wav'), makeWav(6, 8000, 660));
// Songs for the playlist test: uploaded out of order, they must be listed and played in track order.
// "01 - First" is short so the auto-play to the second song happens quickly; "02 - Second" and
// "10 - Tenth" leave room to click around before they end.
fs.writeFileSync(path.join(tmpDir, '01 - First.wav'), makeWav(0.4, 8000, 480));
fs.writeFileSync(path.join(tmpDir, '02 - Second.wav'), makeWav(3, 8000, 520));
fs.writeFileSync(path.join(tmpDir, '10 - Tenth.wav'), makeWav(2.5, 8000, 600));
// Unnumbered song in the "Artist - Title" form: it must be ordered by its title ("Aardvark", before
// "Get Lucky" and "tone.wav"), so numbering is not needed for a sensible playlist.
fs.writeFileSync(path.join(tmpDir, 'Zz Top - Aardvark.wav'), makeWav(2, 8000, 560));
// Real, decodable pictures for the photo viewer (built in memory; see media-fixtures.js).
const fx = require('./media-fixtures');
// Album-tagged songs for the playlist test (M4A files built in memory, not decodable audio but
// with real album / track tags): their file names say nothing about the album order, which must
// come from the tags inside the files. Album "Discovery" by Daft Punk: track 3 and track 10.
fs.writeFileSync(path.join(tmpDir, 'Aerodynamic.m4a'), fx.m4a({ title: 'Aerodynamic', artist: 'Daft Punk', album: 'Discovery', albumArtist: 'Daft Punk', track: 3, total: 14 }));
fs.writeFileSync(path.join(tmpDir, 'Too Long.m4a'), fx.m4a({ title: 'Too Long', artist: 'Daft Punk', album: 'Discovery', albumArtist: 'Daft Punk', track: 10, total: 14 }));
fs.writeFileSync(path.join(tmpDir, '01-sunset.png'), fx.png(160, 120, [250, 140, 60]));
fs.writeFileSync(path.join(tmpDir, '02-beach.png'), fx.png(120, 160, [40, 180, 230]));
// A file the WebView cannot decode: the viewer must explain it and point at Download.
fs.writeFileSync(path.join(tmpDir, '03-broken.heic'), Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic', 'latin1'), Buffer.alloc(500, 0x5A)]));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const consoleErrors = [];
const failedRequests = [];
const streamResponses = []; // HTTP statuses seen for /api/stream (the in-app player and photo viewer)
const streamUrls = [];
const coverResponses = []; // { status, url } seen for /api/cover (album art)

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-component-update',
  '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=' + PROFILE, '--window-size=412,915', 'about:blank',
], { stdio: 'ignore' });

let ws;
let seq = 0;
const pending = new Map();

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function js(expression, awaitPromise = true) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error('page eval failed: ' + ((d.exception && d.exception.description) || d.text));
  }
  return r.result ? r.result.value : undefined;
}
async function waitFor(expr, timeout = 10000, label) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try { last = await js(expr); if (last) return last; } catch (e) { last = e.message; }
    await sleep(120);
  }
  throw new Error('timeout waiting for ' + (label || expr) + ' (last=' + JSON.stringify(last) + ')');
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name + '.png'), Buffer.from(r.data, 'base64'));
}
const fill = (sel, value) => js(`(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  if (!el) return 'missing';
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return el.value;
})()`);
const submit = (sel) => js(`(() => { const f = document.querySelector(${JSON.stringify(sel)}); if (!f) return 'missing'; f.requestSubmit(); return 'ok'; })()`);
const clickText = (containerSel, text) => js(`(() => {
  const el = [...document.querySelectorAll(${JSON.stringify(containerSel)})].find((b) => b.textContent.includes(${JSON.stringify(text)}));
  if (!el) return 'missing';
  el.click(); return 'ok';
})()`);
const visible = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0; })()`);
const text = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.innerText : ''; })()`);

async function step(name, fn) {
  try { await fn(); results.push({ ok: true, name }); console.log('  ok  -', name); }
  catch (e) { results.push({ ok: false, name, err: e.message }); console.log('  FAIL-', name, '::', e.message); }
}

async function waitJson(url, timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch {}
    await sleep(150);
  }
  throw new Error('timeout waiting for ' + url);
}

(async () => {
  const version = await waitJson(`http://127.0.0.1:${CDP_PORT}/json/version`);
  console.log('browser:', version.Browser);
  const targets = await waitJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
  const page = targets.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = (e) => rej(new Error('ws error')); });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(p.method + ': ' + m.error.message)); else p.resolve(m.result);
      return;
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      consoleErrors.push('EXCEPTION ' + ((d.exception && d.exception.description) || d.text));
    } else if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      consoleErrors.push(m.params.type.toUpperCase() + ' ' + m.params.args.map((a) => a.value || a.description || '').join(' '));
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      consoleErrors.push('LOG ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
    } else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) {
      failedRequests.push(m.params.response.status + ' ' + m.params.response.url);
      if (m.params.response.url.includes('/api/stream')) { streamResponses.push(m.params.response.status); streamUrls.push(m.params.response.url); }
    } else if (m.method === 'Network.responseReceived' && m.params.response.url.includes('/api/stream')) {
      streamResponses.push(m.params.response.status); streamUrls.push(m.params.response.url);
    } else if (m.method === 'Network.responseReceived' && m.params.response.url.includes('/api/cover')) {
      coverResponses.push({ status: m.params.response.status, url: m.params.response.url });
    } else if (m.method === 'Network.loadingFailed' && !m.params.canceled) {
      failedRequests.push('FAILED ' + m.params.errorText + ' ' + (m.params.requestId || ''));
    }
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('DOM.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });

  // A stub for the Android bridge so the download / external-link / keep-awake / playback calls can be verified.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.T2D = { calls: [], startDownload(u, n, k) { this.calls.push({ fn: 'startDownload', u, n, k }); }, openExternal(u) { this.calls.push({ fn: 'openExternal', u }); }, setKeepAwake(on) { this.calls.push({ fn: 'setKeepAwake', on }); }, setPlayback(j) { let p = {}; try { p = JSON.parse(j); } catch (e) {} this.calls.push({ fn: 'setPlayback', p }); }, stopPlayback() { this.calls.push({ fn: 'stopPlayback' }); }, platform() { return 'android'; } };` });

  await send('Page.navigate', { url: APP_URL });

  await step('first run shows the API key form', async () => {
    await waitFor(`!!document.querySelector('#keyForm')`, 8000, 'key form');
    assert(await visible('#authScreen'), 'auth screen visible');
    const t = await text('#authCard');
    for (const s of ['Connect your Telegram app', 'api_id', 'api_hash']) assert(t.includes(s), 'missing text ' + s);
    const computed = await js(`(() => { const el = document.querySelector('#apiIdInput'); const cs = getComputedStyle(el); return cs.borderRadius + '|' + cs.backgroundColor + '|' + cs.height; })()`);
    assert(computed.startsWith('14px'), 'api key input is styled: ' + computed);
    await shot('01-api-key');
    // the "Open my.telegram.org" link must go through the Android bridge, not navigate the WebView away
    await js(`window.T2D.calls = []`);
    await js(`document.querySelector('[data-auth="open-mytelegram"]').click()`);
    await sleep(150);
    const calls = await js(`window.T2D.calls`);
    assert(calls.length === 1 && calls[0].fn === 'openExternal' && calls[0].u === 'https://my.telegram.org/apps', 'external link via bridge: ' + JSON.stringify(calls));
    assert((await js(`location.pathname`)) === '/', 'page did not navigate away');
  });

  await step('typing in the API key field survives the 1.5 s state poll', async () => {
    await js(`(() => { const el = document.querySelector('#apiIdInput'); el.__mark = 1; el.focus(); return 1; })()`);
    await send('Input.insertText', { text: '987654' });
    assert((await js(`document.querySelector('#apiIdInput').value`)) === '987654', 'typed text landed in the field');
    await sleep(3800);
    const st = await js(`(() => { const el = document.querySelector('#apiIdInput'); return el ? { same: el.__mark === 1, focused: document.activeElement === el, value: el.value } : { gone: true }; })()`);
    assert(st.same, 'api_id input was not replaced by a re-render: ' + JSON.stringify(st));
    assert(st.focused, 'api_id input kept focus while polling: ' + JSON.stringify(st));
    assert(st.value === '987654', 'typed api_id kept: ' + JSON.stringify(st));
  });

  await step('API key: invalid input shows an error, valid input moves to phone form', async () => {
    await fill('#apiIdInput', 'abc');
    await fill('#apiHashInput', 'xyz');
    await submit('#keyForm');
    await waitFor(`document.querySelector('#authCard .form-error') && !document.querySelector('#authCard .form-error').classList.contains('hidden')`, 5000, 'key error');
    const err = await text('#authCard .form-error');
    assert(err.length > 5, 'error text shown');
    await fill('#apiIdInput', '123456');
    await fill('#apiHashInput', 'ABCDEF0123456789abcdef0123456789');
    await submit('#keyForm');
    await waitFor(`!!document.querySelector('#phoneForm')`, 5000, 'phone form');
    await shot('02-phone');
  });

  await step('typing in the phone field survives the 1.5 s state poll', async () => {
    await fill('#phoneInput', '');
    await js(`(() => { const el = document.querySelector('#phoneInput'); el.__mark = 1; el.focus(); return 1; })()`);
    await send('Input.insertText', { text: '+1 555' });
    await sleep(3800);
    const st = await js(`(() => { const el = document.querySelector('#phoneInput'); return el ? { same: el.__mark === 1, focused: document.activeElement === el, value: el.value } : { gone: true }; })()`);
    assert(st.same, 'phone input was not replaced by a re-render: ' + JSON.stringify(st));
    assert(st.focused, 'phone input kept focus while polling: ' + JSON.stringify(st));
    assert(st.value === '+1 555', 'typed phone kept: ' + JSON.stringify(st));
    await js(`document.querySelector('#phoneInput').blur()`);
  });

  await step('phone sign-in: code screen, wrong code error, right code opens the drive', async () => {
    const phoneStyle = await js(`(() => { const el = document.querySelector('#phoneInput'); const cs = getComputedStyle(el); return cs.borderRadius + '|' + cs.backgroundColor; })()`);
    assert(phoneStyle.startsWith('14px'), 'phone input is styled: ' + phoneStyle);
    await fill('#phoneInput', '+1 (555) 000-0000');
    await submit('#phoneForm');
    await waitFor(`!!document.querySelector('#codeForm')`, 5000, 'code form');
    await shot('03-code');
    // Typing must survive the 1.5 s state poll: replacing the focused input closes the Android keyboard.
    await js(`(() => { const el = document.querySelector('#codeInput'); el.__mark = 1; el.focus(); return 1; })()`);
    await send('Input.insertText', { text: '123' });
    await sleep(3800);
    const cs = await js(`(() => { const el = document.querySelector('#codeInput'); return el ? { same: el.__mark === 1, focused: document.activeElement === el, value: el.value } : { gone: true }; })()`);
    assert(cs.same, 'code input was not replaced by a re-render: ' + JSON.stringify(cs));
    assert(cs.focused, 'code input kept focus while polling: ' + JSON.stringify(cs));
    assert(cs.value === '123', 'typed code kept: ' + JSON.stringify(cs));
    await fill('#codeInput', '00000');
    await submit('#codeForm');
    await waitFor(`document.querySelector('#authCard .form-error') && !document.querySelector('#authCard .form-error').classList.contains('hidden')`, 5000, 'wrong code error');
    // The error rebuilds the card (template key changes); the field must be focused again with what was typed.
    await waitFor(`(() => { const el = document.querySelector('#codeInput'); return !!el && document.activeElement === el; })()`, 5000, 'code input re-focused after error');
    const afterErr = await js(`(() => { const el = document.querySelector('#codeInput'); return { fresh: el.__mark !== 1, value: el.value }; })()`);
    assert(afterErr.fresh, 'error rebuilt the card');
    assert(afterErr.value === '00000', 'typed code kept after error rebuild: ' + JSON.stringify(afterErr));
    await fill('#codeInput', '12345');
    await submit('#codeForm');
    await waitFor(`!document.querySelector('#appScreen').classList.contains('hidden') && !!document.querySelector('#emptyState') && !document.querySelector('#emptyState').classList.contains('hidden')`, 8000, 'app screen');
    assert(!(await visible('#authScreen')), 'auth hidden');
    assert((await visible('#fab')), 'fab visible');
    assert((await text('#statusText')) === 'Connected', 'status connected');
  });

  await step('empty drive shows the empty state and stats', async () => {
    assert((await text('#heroFiles')) === '0', 'files 0');
    assert((await text('#heroChannel')) === 'Tele2Drive', 'channel title');
    await shot('04-empty');
  });

  await step('FAB -> New folder -> modal creates /Docs', async () => {
    await js(`document.querySelector('#fab').click()`);
    await waitFor(`document.querySelector('#sheetOverlay') && !document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'sheet');
    const items = await text('#sheetItems');
    assert(items.includes('Upload files') && items.includes('New folder'), 'sheet items');
    await shot('05-fab-sheet');
    assert((await clickText('#sheetItems button', 'New folder')) === 'ok', 'click new folder');
    await waitFor(`!document.querySelector('#modalOverlay').classList.contains('hidden')`, 3000, 'modal');
    await shot('06-new-folder-modal');
    await fill('#modalInput', 'Docs');
    await js(`document.querySelector('#modalOk').click()`);
    await waitFor(`document.querySelector('#fileList').innerText.includes('Docs')`, 8000, 'folder in list');
    const row = await text('#fileList');
    assert(/Docs\s*\n\s*0 items/.test(row), 'folder row shows name and item count: ' + JSON.stringify(row));
    await waitFor(`document.querySelector('#heroFolders').textContent === '1'`, 8000, 'hero folders 1');
  });

  await step('upload a file into the drive root using the file input (as the WebView chooser would)', async () => {
    const doc = await send('DOM.getDocument', { depth: 1 });
    const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#fileInput' });
    assert(node.nodeId, 'file input found');
    await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(tmpDir, 'vacation photo.jpg')] });
    await waitFor(`document.querySelector('#fileList').innerText.includes('vacation photo.jpg')`, 10000, 'uploaded file in list');
    await waitFor(`!document.querySelector('#uploadMini') || document.querySelector('#uploadMini').classList.contains('hidden')`, 10000, 'upload finished');
    await waitFor(`document.querySelector('#heroFiles').textContent === '1'`, 8000, 'hero files 1');
    await waitFor(`document.querySelector('#heroBytes').textContent.includes('29.3 KB')`, 8000, 'hero bytes 29.3 KB');
    assert((await text('#fileList')).includes('vacation photo.jpg') && (await text('#fileList')).includes('Docs'), 'root list keeps both entries');
  });

  await step('open the folder and upload a second file into it', async () => {
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('Docs')).click()`);
    await waitFor(`!document.querySelector('#emptyState').classList.contains('hidden') && /this folder is empty/i.test(document.querySelector('#emptyState').innerText)`, 5000, 'empty folder');
    assert((await text('#crumbs')).includes('Docs'), 'breadcrumb shows Docs');
    assert((await text('#itemCount')) === '0 items', 'item count 0');
    const doc = await send('DOM.getDocument', { depth: 1 });
    const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#fileInput' });
    await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(tmpDir, 'hello.txt')] });
    await waitFor(`document.querySelector('#fileList').innerText.includes('hello.txt')`, 10000, 'uploaded file in folder');
    await waitFor(`!document.querySelector('#uploadMini') || document.querySelector('#uploadMini').classList.contains('hidden')`, 10000, 'upload finished');
    await sleep(400);
    await shot('07-folder-with-file');
  });

  await step('item sheet: Download calls the Android bridge with the expected URL', async () => {
    await js(`window.T2D.calls = []`);
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('hello.txt')).click()`);
    await waitFor(`!document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'item sheet');
    const st = await text('#sheet');
    for (const s of ['Download', 'Rename', 'Delete']) assert(st.includes(s), 'sheet has ' + s);
    await shot('08-item-sheet');
    assert((await clickText('#sheetItems button', 'Download')) === 'ok', 'click download');
    await sleep(300);
    const calls = await js(`window.T2D.calls`);
    assert(calls.length === 1 && calls[0].fn === 'startDownload', 'bridge startDownload called: ' + JSON.stringify(calls));
    assert(calls[0].u.startsWith('/api/download?path=%2FDocs%2Fhello.txt'), 'download url: ' + calls[0].u);
    assert(calls[0].u.includes('t=uitest'), 'token in url');
    assert(calls[0].n === 'hello.txt', 'name'); assert(calls[0].k === 'doc', 'kind: ' + calls[0].k);
    const ext = await js(`(() => { const c = window.T2D.calls; return c; })()`);
    assert(ext.length === 1, 'no extra calls');
  });

  await step('player: audio file streams from /api/stream, plays without downloading, and closes with back', async () => {
    const doc = await send('DOM.getDocument', { depth: 1 });
    const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#fileInput' });
    await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(tmpDir, 'tone.wav')] });
    await waitFor(`document.querySelector('#fileList').innerText.includes('tone.wav')`, 10000, 'tone.wav uploaded');
    await waitFor(`!document.querySelector('#uploadMini') || document.querySelector('#uploadMini').classList.contains('hidden')`, 10000, 'upload finished');
    await sleep(300);
    await js(`window.T2D.calls = []`);
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('tone.wav')).click()`);
    await waitFor(`!document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'item sheet');
    const st = await text('#sheet');
    for (const s of ['Play audio', 'Streams from Telegram', 'Download', 'Rename', 'Delete']) assert(st.includes(s), 'audio sheet missing "' + s + '": ' + st);
    await waitFor(`document.querySelector('#toast').classList.contains('hidden')`, 6000, 'upload toast gone before the screenshot');
    await shot('08a-item-sheet-audio');
    assert((await clickText('#sheetItems button', 'Play audio')) === 'ok', 'click play audio');
    await waitFor(`!document.querySelector('#playerOverlay').classList.contains('hidden') && !!document.querySelector('#playerOverlay audio.player-el')`, 4000, 'player overlay with an audio element');
    const info = await js(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return { src: a.getAttribute('src'), controls: a.controls, title: document.querySelector('#playerName').textContent, sub: document.querySelector('#playerSub').textContent }; })()`);
    assert(info.src === '/api/stream?path=%2FDocs%2Ftone.wav&t=uitest', 'stream url: ' + info.src);
    assert(info.controls, 'native audio controls are shown');
    assert(info.title === 'tone.wav', 'player title: ' + info.title);
    assert(/streaming from Telegram/.test(info.sub), 'player subtitle: ' + info.sub);
    let calls = await js(`window.T2D.calls`);
    assert(calls.some((c) => c.fn === 'setKeepAwake' && c.on === true), 'screen is kept awake while the player is open: ' + JSON.stringify(calls));
    // The media element pulls real bytes from /api/stream and decodes them: metadata arrives and playback advances.
    await waitFor(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return !!a && a.readyState >= 2 && Math.abs(a.duration - 3) < 0.05; })()`, 8000, 'audio metadata loaded from the stream (duration ~3 s)');
    await js(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); a.muted = true; return a.play().then(() => 'playing', (e) => 'blocked: ' + e.message); })()`);
    await waitFor(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return !!a && !a.paused && a.currentTime > 0.25; })()`, 8000, 'playback advancing (currentTime > 0.25 s)');
    assert((await js(`document.querySelector('#playerMsg').classList.contains('hidden')`)), 'no status/error message while playing: ' + (await text('#playerMsg')));
    // tone.wav is not in the stub catalogue and carries no tags: no cover is found (204), so the
    // music-note art stays as the fallback.
    await sleep(400);
    assert(await js(`!document.querySelector('.player-art').classList.contains('has-cover') && !!document.querySelector('.player-art svg') && !document.querySelector('.player-art img')`), 'music-note fallback stays when the song has no cover');
    await waitFor(`document.querySelector('#toast').classList.contains('hidden')`, 6000, 'upload toast gone before the player screenshot');
    await shot('08b-player-audio');
    // Download from inside the player goes through the Android bridge; the player stays open.
    await js(`window.T2D.calls = []`);
    await js(`document.querySelector('#playerDownload').click()`);
    await sleep(250);
    calls = await js(`window.T2D.calls`);
    assert(calls.length === 1 && calls[0].fn === 'startDownload' && calls[0].u.startsWith('/api/download?path=%2FDocs%2Ftone.wav') && calls[0].u.includes('t=uitest') && calls[0].n === 'tone.wav' && calls[0].k === 'audio', 'download from the player: ' + JSON.stringify(calls));
    assert(!(await js(`document.querySelector('#playerOverlay').classList.contains('hidden')`)), 'player stays open after asking for a download');
    // Phone back button (history back) closes the player, stops the stream and releases the screen.
    await js(`history.back()`);
    await waitFor(`document.querySelector('#playerOverlay').classList.contains('hidden') && !document.querySelector('#playerOverlay audio')`, 4000, 'player closed by back');
    calls = await js(`window.T2D.calls`);
    assert(calls.some((c) => c.fn === 'setKeepAwake' && c.on === false), 'keep-awake released when the player closes: ' + JSON.stringify(calls));
    await waitFor(`document.querySelector('#fileList').innerText.includes('tone.wav')`, 5000, 'folder list restored after closing the player');
    // The X button closes the player too and leaves no player entry in history.
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('tone.wav')).click()`);
    await waitFor(`!document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'item sheet again');
    await clickText('#sheetItems button', 'Play audio');
    await waitFor(`!document.querySelector('#playerOverlay').classList.contains('hidden') && !!document.querySelector('#playerOverlay audio.player-el')`, 4000, 'player reopened');
    await js(`document.querySelector('#playerClose').click()`);
    await waitFor(`document.querySelector('#playerOverlay').classList.contains('hidden') && !document.querySelector('#playerOverlay audio')`, 4000, 'player closed by its X button');
    await waitFor(`history.state && history.state.t2d !== 'player'`, 4000, 'player history entry removed');
    await waitFor(`document.querySelector('#fileList').innerText.includes('tone.wav')`, 5000, 'folder list restored after closing with X');
    // The item card for the audio file and a text file stay untouched by the player.
    assert(!(await js(`!!document.querySelector('#playerOverlay audio')`)), 'audio element removed from the page');
  });

  await step('player: video file opens the inline player; a clip the phone cannot decode says so', async () => {
    fs.writeFileSync(path.join(tmpDir, 'clip.mp4'), Buffer.alloc(6000, 0x22));
    const doc = await send('DOM.getDocument', { depth: 1 });
    const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#fileInput' });
    await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(tmpDir, 'clip.mp4')] });
    await waitFor(`document.querySelector('#fileList').innerText.includes('clip.mp4')`, 10000, 'clip.mp4 uploaded');
    await waitFor(`!document.querySelector('#uploadMini') || document.querySelector('#uploadMini').classList.contains('hidden')`, 10000, 'upload finished');
    await sleep(300);
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('clip.mp4')).click()`);
    await waitFor(`!document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'item sheet');
    const st = await text('#sheet');
    assert(st.includes('Play video') && st.includes('Streams from Telegram'), 'video sheet offers streaming: ' + st);
    await clickText('#sheetItems button', 'Play video');
    await waitFor(`!document.querySelector('#playerOverlay').classList.contains('hidden') && !!document.querySelector('#playerOverlay video.player-el')`, 4000, 'video player opened');
    const info = await js(`(() => { const v = document.querySelector('#playerOverlay video.player-el'); return { src: v.getAttribute('src'), controls: v.controls, inline: v.hasAttribute('playsinline'), title: document.querySelector('#playerName').textContent, audio: document.querySelector('#playerStage').classList.contains('audio') }; })()`);
    assert(info.src === '/api/stream?path=%2FDocs%2Fclip.mp4&t=uitest', 'video stream url: ' + info.src);
    assert(info.controls && info.inline && !info.audio && info.title === 'clip.mp4', 'video element attributes: ' + JSON.stringify(info));
    // The bytes are not a real video, so the decoder rejects them: the player must explain that
    // (and point at Download) instead of leaving a black screen. Real codecs are not tested here.
    await waitFor(`(() => { const m = document.querySelector('#playerMsg'); return !m.classList.contains('hidden') && /can't be played here/.test(m.textContent); })()`, 8000, 'unsupported-format message shown');
    const msg = await text('#playerMsg');
    assert(/download/i.test(msg), 'error message points at the Download button: ' + msg);
    await waitFor(`document.querySelector('#toast').classList.contains('hidden')`, 6000, 'toast gone');
    await shot('08c-player-video-unsupported');
    await js(`document.querySelector('#playerClose').click()`);
    await waitFor(`document.querySelector('#playerOverlay').classList.contains('hidden') && !document.querySelector('#playerOverlay video')`, 4000, 'video player closed');
    await waitFor(`document.querySelector('#fileList').innerText.includes('clip.mp4')`, 5000, 'folder list restored after the video player');
  });

  await step('player: album cover is looked up for a song and shown on the now-playing card', async () => {
    const doc = await send('DOM.getDocument', { depth: 1 });
    const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#fileInput' });
    await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(tmpDir, 'Daft Punk - Get Lucky.wav')] });
    await waitFor(`document.querySelector('#fileList').innerText.includes('Daft Punk - Get Lucky.wav')`, 10000, 'song uploaded');
    await waitFor(`!document.querySelector('#uploadMini') || document.querySelector('#uploadMini').classList.contains('hidden')`, 10000, 'upload finished');
    await sleep(300);
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('Daft Punk - Get Lucky.wav')).click()`);
    await waitFor(`!document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'item sheet');
    await clickText('#sheetItems button', 'Play audio');
    await waitFor(`!document.querySelector('#playerOverlay').classList.contains('hidden') && !!document.querySelector('#playerOverlay audio.player-el')`, 4000, 'audio player opened');
    // the cover is fetched from /api/cover (serve-ui.js stubs the "online catalogue") and fades in over the music note
    await waitFor(`(() => { const a = document.querySelector('.player-art'); const i = a && a.querySelector('img.player-cover'); return !!i && i.complete && i.naturalWidth === 96 && a.classList.contains('has-cover'); })()`, 8000, 'cover image loaded into the player art');
    const cover = await js(`(() => { const a = document.querySelector('.player-art'); const i = a.querySelector('img.player-cover'); const cs = getComputedStyle(i); return { w: i.naturalWidth, h: i.naturalHeight, fit: cs.objectFit, opacity: cs.opacity, blob: i.src.slice(0, 5), noteStillThere: !!a.querySelector('svg'), title: document.querySelector('#playerName').textContent }; })()`);
    assert(cover.w === 96 && cover.h === 96, 'cover picture dimensions: ' + JSON.stringify(cover));
    assert(cover.fit === 'cover' && cover.blob === 'blob:', 'cover fills the art box: ' + JSON.stringify(cover));
    assert(cover.noteStillThere && cover.title === 'Daft Punk - Get Lucky.wav', 'note icon kept underneath / title unchanged: ' + JSON.stringify(cover));
    const req = coverResponses.find((c) => c.url.includes('Get%20Lucky.wav'));
    assert(req && req.status === 200 && req.url.includes('/api/cover?path=%2FDocs%2FDaft%20Punk%20-%20Get%20Lucky.wav') && req.url.includes('t=uitest'), 'cover request: ' + JSON.stringify(coverResponses));
    assert(coverResponses.some((c) => c.url.includes('tone.wav') && c.status === 204), 'tone.wav had no cover (204): ' + JSON.stringify(coverResponses));
    // (The stub in serve-ui.js only answers for artist "Daft Punk" / title "Get Lucky", so getting
    // a cover at all shows the file name was parsed into artist and title before the lookup.)
    // real audio still arrives and plays while the cover is displayed
    await waitFor(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return !!a && a.readyState >= 2 && Math.abs(a.duration - 6) < 0.05; })()`, 8000, 'audio metadata loaded');
    await js(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); a.muted = true; return a.play().then(() => 'playing', (e) => 'blocked: ' + e.message); })()`);
    await waitFor(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return !!a && !a.paused && a.currentTime > 0.2; })()`, 8000, 'playback advancing');
    await waitFor(`document.querySelector('#toast').classList.contains('hidden')`, 6000, 'upload toast gone before the cover screenshot');
    await sleep(300);
    await shot('08d-player-cover');
    await js(`document.querySelector('#playerClose').click()`);
    await waitFor(`document.querySelector('#playerOverlay').classList.contains('hidden') && !document.querySelector('#playerOverlay audio')`, 4000, 'player closed');
    await waitFor(`history.state && history.state.t2d !== 'player'`, 4000, 'player history entry removed');
    // With a second song in the folder ("tone.wav" sorts after "Daft Punk") the cover song is 1 of 2.
    assert((await js(`window.T2D.calls.filter((c) => c.fn === 'stopPlayback').length >= 1`)), 'closing the player told the shell to stop background playback');
  });

  await step('player: songs play as a playlist in album order from their tags (album, track), the next song starts by itself, and the notification controls drive the player', async () => {
    const doc = await send('DOM.getDocument', { depth: 1 });
    const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#fileInput' });
    await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(tmpDir, '02 - Second.wav'), path.join(tmpDir, '10 - Tenth.wav'), path.join(tmpDir, 'Zz Top - Aardvark.wav'), path.join(tmpDir, 'Too Long.m4a'), path.join(tmpDir, 'Aerodynamic.m4a'), path.join(tmpDir, '01 - First.wav')] });
    await waitFor(`(() => { const t = document.querySelector('#fileList').innerText; return t.includes('01 - First.wav') && t.includes('02 - Second.wav') && t.includes('10 - Tenth.wav') && t.includes('Zz Top - Aardvark.wav') && t.includes('Aerodynamic.m4a') && t.includes('Too Long.m4a'); })()`, 12000, 'songs uploaded');
    await waitFor(`!document.querySelector('#uploadMini') || document.querySelector('#uploadMini').classList.contains('hidden')`, 10000, 'upload finished');
    await sleep(400);
    // Folder order: album-tagged songs first, in album track order (Aerodynamic = track 3, Too Long =
    // track 10 — from the tags inside the files, not from their names: "Aerodynamic" < "Too Long" only
    // by chance, so "Too Long" is listed by its track number), then the numbered file names in track
    // order ("02" before "10"), then the unnumbered ones by title — "Zz Top - Aardvark" is listed under
    // "A", so the artist part does not decide the order.
    const listText = await text('#fileList');
    const order = ['Aerodynamic.m4a', 'Too Long.m4a', '01 - First.wav', '02 - Second.wav', '10 - Tenth.wav', 'Zz Top - Aardvark.wav', 'Daft Punk - Get Lucky.wav', 'tone.wav'];
    const where = order.map((n) => listText.indexOf(n));
    assert(where.every((p) => p >= 0) && where.every((p, i) => i === 0 || p > where[i - 1]), 'songs listed in playlist order: ' + JSON.stringify(where) + ' for ' + JSON.stringify(order));
    // The tags really come from inside the files: the listing API reports them.
    const apiList = await js(`fetch('/api/list?path=%2FDocs&t=uitest').then((r) => r.json()).then((j) => j.items.filter((x) => /\\.m4a$/.test(x.name)).map((x) => ({ name: x.name, album: x.album, track: x.track, title: x.title })))`);
    assert(JSON.stringify(apiList) === JSON.stringify([{ name: 'Aerodynamic.m4a', album: 'Discovery', track: 3, title: 'Aerodynamic' }, { name: 'Too Long.m4a', album: 'Discovery', track: 10, title: 'Too Long' }]), 'album tags on the listing items: ' + JSON.stringify(apiList));
    await js(`window.T2D.calls = []`);
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('01 - First.wav')).click()`);
    await waitFor(`!document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'item sheet');
    await clickText('#sheetItems button', 'Play audio');
    await waitFor(`!document.querySelector('#playerOverlay').classList.contains('hidden') && !!document.querySelector('#playerOverlay audio.player-el')`, 4000, 'player open');
    // Mute the (single) audio element so Chrome's autoplay policy never gets in the way of the automatic advance.
    const st = await js(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); a.muted = true; const q = (s) => document.querySelector(s); return { title: q('#playerName').textContent, sub: q('#playerSub').textContent, src: a.getAttribute('src'), buttons: q('.player-nav') ? q('.player-nav').querySelectorAll('button').length : 0, prevDisabled: q('.player-nav [data-skip="-1"]').disabled, nextDisabled: q('.player-nav [data-skip="1"]').disabled }; })()`);
    // Subtitle: "Docs 1/6" = first of the six untagged songs of the folder (after the two Discovery tracks).
    assert(st.title === '01 - First.wav' && st.sub.startsWith('Docs 1/6'), 'opening "01 - First.wav" starts at the first folder song (song 3 of 8; the two Discovery tracks come first): ' + JSON.stringify(st));
    assert(st.src === '/api/stream?path=%2FDocs%2F01%20-%20First.wav&t=uitest', 'first stream url: ' + st.src);
    assert(st.buttons === 3 && st.prevDisabled === false && st.nextDisabled === false, 'previous (goes back to the album songs) and next are enabled: ' + JSON.stringify(st));
    await waitFor(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return !a.paused && a.currentTime > 0.05; })()`, 8000, 'first song playing');
    await waitFor(`document.querySelector('.player-nav [data-toggle]').getAttribute('aria-label') === 'Pause'`, 3000, 'toggle offers Pause while playing');
    let pb = (await js(`window.T2D.calls`)).filter((c) => c.fn === 'setPlayback').map((c) => c.p);
    const first = pb[pb.length - 1];
    assert(first && first.state === 'playing' && first.title === '01 - First' && first.artist === 'Tele2Drive \u00b7 Docs 1/6' && first.hasNext === true && first.hasPrev === true, 'native playback state for song 3: ' + JSON.stringify(first));
    // "01 - First.wav" is 0.4 s long: when it ends the next song of the playlist starts by itself.
    await waitFor(`document.querySelector('#playerName').textContent === '02 - Second.wav' && document.querySelector('#playerSub').textContent.startsWith('Docs 2/6')`, 12000, 'auto-play moved to the second song');
    await waitFor(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return a.getAttribute('src') === '/api/stream?path=%2FDocs%2F02%20-%20Second.wav&t=uitest' && !a.paused && !a.ended && a.currentTime > 0.05; })()`, 6000, 'second song streaming and playing on its own');
    pb = (await js(`window.T2D.calls`)).filter((c) => c.fn === 'setPlayback').map((c) => c.p);
    assert(pb.some((p) => p.state === 'playing' && p.title === '02 - Second' && p.artist === 'Tele2Drive \u00b7 Docs 2/6' && p.hasPrev === true && p.hasNext === true), 'notification follows the auto-played song: ' + JSON.stringify(pb.map((p) => p.title + '|' + p.state)));
    // Next button -> "10 - Tenth.wav" (3 of 6 untagged) ...
    await js(`document.querySelector('.player-nav [data-skip="1"]').click()`);
    await waitFor(`document.querySelector('#playerName').textContent === '10 - Tenth.wav' && document.querySelector('#playerSub').textContent.startsWith('Docs 3/6') && document.querySelector('#playerOverlay audio.player-el').getAttribute('src').includes('10%20-%20Tenth.wav')`, 5000, 'next button moves to song 5');
    // ... previous button (less than 3 s in) -> back to "02 - Second.wav"
    await sleep(250);
    await js(`document.querySelector('.player-nav [data-skip="-1"]').click()`);
    await waitFor(`document.querySelector('#playerName').textContent === '02 - Second.wav' && document.querySelector('#playerSub').textContent.startsWith('Docs 2/6')`, 5000, 'previous button goes back to song 4');
    await waitFor(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return !a.paused && a.currentTime > 0.02 && a.currentTime < 2.5; })()`, 5000, 'song 2 restarted from the beginning');
    // Play / pause button
    await js(`document.querySelector('.player-nav [data-toggle]').click()`);
    await waitFor(`document.querySelector('#playerOverlay audio.player-el').paused && document.querySelector('.player-nav [data-toggle]').getAttribute('aria-label') === 'Play'`, 3000, 'toggle paused the song');
    pb = (await js(`window.T2D.calls`)).filter((c) => c.fn === 'setPlayback').map((c) => c.p);
    assert(pb[pb.length - 1].state === 'paused' && pb[pb.length - 1].title === '02 - Second', 'notification shows paused: ' + JSON.stringify(pb[pb.length - 1]));
    await js(`document.querySelector('.player-nav [data-toggle]').click()`);
    await waitFor(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return !a.paused && a.currentTime > 0.05; })()`, 4000, 'toggle resumed the song');
    // Media notification / lock-screen controls arrive as window.T2DPlayer(command)
    await js(`window.T2DPlayer('pause', 0)`);
    await waitFor(`document.querySelector('#playerOverlay audio.player-el').paused`, 3000, 'T2DPlayer pause');
    await js(`window.T2DPlayer('play', 0)`);
    await waitFor(`!document.querySelector('#playerOverlay audio.player-el').paused`, 3000, 'T2DPlayer play');
    await js(`window.T2DPlayer('next', 0)`);
    await waitFor(`document.querySelector('#playerName').textContent === '10 - Tenth.wav'`, 4000, 'T2DPlayer next');
    await js(`window.T2DPlayer('prev', 0)`);
    await waitFor(`document.querySelector('#playerName').textContent === '02 - Second.wav' && !document.querySelector('#playerOverlay audio.player-el').paused`, 4000, 'T2DPlayer prev restarts song 2');
    // Let the playlist run to the end: 02 - Second -> 10 - Tenth -> Zz Top - Aardvark -> Daft Punk ->
    // tone.wav, then it stops on the last song instead of starting over. The unnumbered song comes
    // where its title ("Aardvark") belongs, between "Tenth" and "Get Lucky".
    await waitFor(`document.querySelector('#playerName').textContent === 'Zz Top - Aardvark.wav' && document.querySelector('#playerSub').textContent.startsWith('Docs 4/6')`, 15000, 'auto-play reaches the unnumbered song (4 of 6)');
    await waitFor(`document.querySelector('#playerName').textContent === 'Daft Punk - Get Lucky.wav' && document.querySelector('#playerSub').textContent.startsWith('Docs 5/6')`, 15000, 'auto-play reaches song 5 of 6');
    await waitFor(`document.querySelector('#playerName').textContent === 'tone.wav' && document.querySelector('#playerSub').textContent.startsWith('Docs 6/6') && document.querySelector('.player-nav [data-skip="1"]').disabled`, 15000, 'auto-play reaches the last song (next disabled)');
    await waitFor(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); return a.ended === true; })()`, 9000, 'last song ends');
    await sleep(900);
    const end = await js(`(() => { const a = document.querySelector('#playerOverlay audio.player-el'); const calls = window.T2D.calls.filter((c) => c.fn === 'setPlayback').map((c) => c.p); return { title: document.querySelector('#playerName').textContent, ended: a.ended, paused: a.paused, last: calls[calls.length - 1], toggle: document.querySelector('.player-nav [data-toggle]').getAttribute('aria-label') }; })()`);
    assert(end.title === 'tone.wav' && end.ended === true && end.paused === true, 'playback stops on the last song (no wrap-around): ' + JSON.stringify(end));
    assert(end.last && end.last.state === 'paused' && end.last.title === 'tone' && end.last.hasNext === false, 'notification goes to paused at the end: ' + JSON.stringify(end.last));
    assert(end.toggle === 'Play', 'toggle offers Play when the last song ended: ' + end.toggle);
    await shot('08d2-playlist-ended');
    // Closing the player removes the notification (stopPlayback) and stops playback.
    await js(`window.T2D.calls = []`);
    await js(`document.querySelector('#playerClose').click()`);
    await waitFor(`document.querySelector('#playerOverlay').classList.contains('hidden') && !document.querySelector('#playerOverlay audio')`, 4000, 'player closed');
    await waitFor(`history.state && history.state.t2d !== 'player'`, 4000, 'player history entry removed');
    const closeCalls = await js(`window.T2D.calls`);
    assert(closeCalls.some((c) => c.fn === 'stopPlayback'), 'the notification is removed when the player closes: ' + JSON.stringify(closeCalls));
    assert(closeCalls.some((c) => c.fn === 'setKeepAwake' && c.on === false), 'keep-awake released on close');
    await waitFor(`document.querySelector('#fileList').innerText.includes('01 - First.wav')`, 5000, 'folder list restored after the playlist');
  });

  await step('photo viewer: images open from the folder, move with buttons/swipe/keys, zoom on double tap, and close with back or X', async () => {
    const doc = await send('DOM.getDocument', { depth: 1 });
    const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#fileInput' });
    await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path.join(tmpDir, '01-sunset.png'), path.join(tmpDir, '02-beach.png'), path.join(tmpDir, '03-broken.heic')] });
    await waitFor(`(() => { const t = document.querySelector('#fileList').innerText; return t.includes('01-sunset.png') && t.includes('02-beach.png') && t.includes('03-broken.heic'); })()`, 10000, 'pictures uploaded');
    await waitFor(`!document.querySelector('#uploadMini') || document.querySelector('#uploadMini').classList.contains('hidden')`, 10000, 'upload finished');
    await sleep(300);
    await js(`window.T2D.calls = []`);
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('01-sunset.png')).click()`);
    await waitFor(`!document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'item sheet for a photo');
    const st = await text('#sheet');
    assert(st.includes('View photo') && /streams from Telegram/i.test(st), 'photo sheet offers the viewer: ' + st);
    assert(!st.includes('Play video') && !st.includes('Play audio'), 'a picture is not offered to the media player: ' + st);
    await waitFor(`document.querySelector('#toast').classList.contains('hidden')`, 6000, 'toast gone before the sheet screenshot');
    await shot('08e-item-sheet-photo');
    assert((await clickText('#sheetItems button', 'View photo')) === 'ok', 'click View photo');
    await waitFor(`!document.querySelector('#photoOverlay').classList.contains('hidden') && document.querySelector('#photoImg').classList.contains('ready') && parseFloat(getComputedStyle(document.querySelector('#photoImg')).opacity) > 0.99`, 6000, 'photo viewer open with the picture decoded and faded in');
    const p1 = await js(`(() => { const i = document.querySelector('#photoImg'); const cs = getComputedStyle(i); return { src: i.getAttribute('src'), w: i.naturalWidth, h: i.naturalHeight, title: document.querySelector('#photoName').textContent, sub: document.querySelector('#photoSub').textContent, opacity: cs.opacity, prevHidden: document.querySelector('#photoPrev').classList.contains('hidden'), nextHidden: document.querySelector('#photoNext').classList.contains('hidden'), msg: document.querySelector('#photoMsg').classList.contains('hidden') }; })()`);
    assert(p1.src === '/api/stream?path=%2FDocs%2F01-sunset.png&t=uitest', 'photo stream url: ' + p1.src);
    assert(p1.w === 160 && p1.h === 120, 'first picture decoded at its real size: ' + JSON.stringify(p1));
    assert(p1.title === '01-sunset.png' && p1.sub.includes('1 of 3') && p1.sub.includes('160 × 120'), 'title and counter: ' + JSON.stringify(p1));
    assert(parseFloat(p1.opacity) > 0.99 && p1.msg && !p1.prevHidden && !p1.nextHidden, 'picture visible, no message, arrows shown for a gallery: ' + JSON.stringify(p1));
    let calls = await js(`window.T2D.calls`);
    assert(calls.some((c) => c.fn === 'setKeepAwake' && c.on === true), 'screen kept awake while viewing: ' + JSON.stringify(calls));
    assert(!(await js(`document.querySelector('#playerOverlay').classList.contains('hidden')`)) === false, 'media player is not open');
    await waitFor(`history.state && history.state.t2d === 'photo'`, 2000, 'photo entry in history');
    // Next button: second picture, counter moves
    await js(`document.querySelector('#photoNext').click()`);
    await waitFor(`document.querySelector('#photoImg').classList.contains('ready') && document.querySelector('#photoName').textContent === '02-beach.png'`, 6000, 'second photo loaded');
    const p2 = await js(`(() => { const i = document.querySelector('#photoImg'); return { src: i.getAttribute('src'), w: i.naturalWidth, h: i.naturalHeight, sub: document.querySelector('#photoSub').textContent }; })()`);
    assert(p2.src === '/api/stream?path=%2FDocs%2F02-beach.png&t=uitest' && p2.w === 120 && p2.h === 160, 'second picture: ' + JSON.stringify(p2));
    assert(p2.sub.includes('2 of 3') && p2.sub.includes('120 × 160'), 'second counter: ' + p2.sub);
    await sleep(250);
    await shot('08f-photo-viewer');
    // Keyboard: right arrow -> third file, which is not a decodable picture: friendly message, Download offered
    await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
    await waitFor(`document.querySelector('#photoName').textContent === '03-broken.heic' && !document.querySelector('#photoMsg').classList.contains('hidden') && /can't be shown here/.test(document.querySelector('#photoMsg').textContent)`, 6000, 'unsupported picture message');
    const pm = await text('#photoMsg');
    assert(/download/i.test(pm) && (await text('#photoSub')).includes('3 of 3'), 'message points at Download and the counter moved: ' + pm);
    assert(!(await js(`document.querySelector('#photoImg').classList.contains('ready')`)), 'undecodable picture is not shown as ready');
    await shot('08g-photo-unsupported');
    // Previous button goes back to beach.png
    await js(`document.querySelector('#photoPrev').click()`);
    await waitFor(`document.querySelector('#photoImg').classList.contains('ready') && document.querySelector('#photoName').textContent === '02-beach.png'`, 6000, 'back to beach.png with the Previous button');
    // Swipe left (touch pointer events dragged across the stage) -> next picture (03-broken.heic)...
    const swipeLeft = `(() => { const st = document.querySelector('#photoStage'); const ev = (type, x) => st.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: x, clientY: 400, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true }));
      ev('pointerdown', 320); ev('pointermove', 280); ev('pointermove', 200); ev('pointermove', 110); ev('pointerup', 110); return 1; })()`;
    await js(swipeLeft);
    await waitFor(`document.querySelector('#photoName').textContent === '03-broken.heic' && !document.querySelector('#photoMsg').classList.contains('hidden')`, 6000, 'swipe left moves to the next picture');
    // ... and swiping left again on the last picture wraps around to the first
    await js(swipeLeft);
    await waitFor(`document.querySelector('#photoImg').classList.contains('ready') && document.querySelector('#photoName').textContent === '01-sunset.png'`, 6000, 'swiping left on the last picture wraps around to the first');
    // A short drag does not change the picture (snaps back)
    await js(`(() => { const st = document.querySelector('#photoStage'); const ev = (type, x) => st.dispatchEvent(new PointerEvent(type, { pointerId: 8, clientX: x, clientY: 400, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true }));
      ev('pointerdown', 200); ev('pointermove', 185); ev('pointerup', 185); return 1; })()`);
    await sleep(350);
    assert((await js(`document.querySelector('#photoName').textContent`)) === '01-sunset.png', 'a short drag does not change the photo');
    // Double tap zooms in around the tapped spot; a second double tap zooms back out
    await js(`(() => { const st = document.querySelector('#photoStage'); const ev = (type, x, y) => st.dispatchEvent(new PointerEvent(type, { pointerId: 9, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true }));
      ev('pointerdown', 200, 420); ev('pointerup', 200, 420); ev('pointerdown', 200, 420); ev('pointerup', 200, 420); return 1; })()`);
    await sleep(250);
    const z1 = await js(`(() => { const i = document.querySelector('#photoImg'); const m = /scale\\(([0-9.]+)\\)/.exec(i.style.transform); return { scale: m ? parseFloat(m[1]) : 0, zoomed: document.querySelector('#photoStage').classList.contains('zoomed'), navHidden: getComputedStyle(document.querySelector('#photoNext')).opacity }; })()`);
    assert(z1.scale > 2 && z1.zoomed, 'double tap zooms in: ' + JSON.stringify(z1));
    assert(z1.navHidden === '0', 'arrows hide while zoomed: ' + JSON.stringify(z1));
    await js(`(() => { const st = document.querySelector('#photoStage'); const ev = (type, x, y) => st.dispatchEvent(new PointerEvent(type, { pointerId: 9, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true }));
      ev('pointerdown', 200, 420); ev('pointerup', 200, 420); ev('pointerdown', 200, 420); ev('pointerup', 200, 420); return 1; })()`);
    await sleep(250);
    const z2 = await js(`(() => { const i = document.querySelector('#photoImg'); const m = /scale\\(([0-9.]+)\\)/.exec(i.style.transform); return { scale: m ? parseFloat(m[1]) : 0, zoomed: document.querySelector('#photoStage').classList.contains('zoomed') }; })()`);
    assert(z2.scale === 1 && !z2.zoomed, 'second double tap zooms back out: ' + JSON.stringify(z2));
    // Download from inside the viewer goes through the Android bridge and keeps the viewer open
    await js(`window.T2D.calls = []`);
    await js(`document.querySelector('#photoDownload').click()`);
    await sleep(250);
    calls = await js(`window.T2D.calls`);
    assert(calls.length === 1 && calls[0].fn === 'startDownload' && calls[0].u.startsWith('/api/download?path=%2FDocs%2F01-sunset.png') && calls[0].u.includes('t=uitest') && calls[0].n === '01-sunset.png' && calls[0].k === 'image', 'download from the photo viewer: ' + JSON.stringify(calls));
    assert(!(await js(`document.querySelector('#photoOverlay').classList.contains('hidden')`)), 'viewer stays open after asking for a download');
    // Phone back button closes the viewer, releases the stream and the screen
    await js(`window.T2D.calls = []`);
    await js(`history.back()`);
    await waitFor(`document.querySelector('#photoOverlay').classList.contains('hidden') && !document.querySelector('#photoImg').getAttribute('src')`, 4000, 'photo viewer closed by back');
    calls = await js(`window.T2D.calls`);
    assert(calls.some((c) => c.fn === 'setKeepAwake' && c.on === false), 'keep-awake released when the viewer closes: ' + JSON.stringify(calls));
    await waitFor(`document.querySelector('#fileList').innerText.includes('01-sunset.png') && history.state && history.state.t2d !== 'photo'`, 5000, 'folder list restored after closing the viewer');
    // The X button closes the viewer too and leaves no viewer entry in history
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('01-sunset.png')).click()`);
    await waitFor(`!document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'item sheet again');
    await clickText('#sheetItems button', 'View photo');
    await waitFor(`!document.querySelector('#photoOverlay').classList.contains('hidden') && document.querySelector('#photoImg').classList.contains('ready')`, 6000, 'viewer reopened');
    await js(`document.querySelector('#photoClose').click()`);
    await waitFor(`document.querySelector('#photoOverlay').classList.contains('hidden') && !document.querySelector('#photoImg').getAttribute('src')`, 4000, 'photo viewer closed by its X button');
    await waitFor(`history.state && history.state.t2d !== 'photo'`, 4000, 'photo history entry removed');
    await waitFor(`document.querySelector('#fileList').innerText.includes('01-sunset.png')`, 5000, 'folder list restored after closing with X');
    await js(`window.T2D.calls = []`);
  });

  await step('rename through the sheet + modal updates the list', async () => {
    await js(`[...document.querySelectorAll('#fileList .file-card')].find((e) => e.innerText.includes('hello.txt')).click()`);
    await waitFor(`!document.querySelector('#sheetOverlay').classList.contains('hidden')`, 3000, 'item sheet');
    await clickText('#sheetItems button', 'Rename');
    await waitFor(`!document.querySelector('#modalOverlay').classList.contains('hidden')`, 3000, 'rename modal');
    // Typing in the rename dialog must survive the state poll as well.
    await waitFor(`document.activeElement === document.querySelector('#modalInput')`, 3000, 'rename input focused');
    await js(`document.querySelector('#modalInput').__mark = 1`);
    await send('Input.insertText', { text: 'renamed' });
    await sleep(3600);
    const ms = await js(`(() => { const el = document.querySelector('#modalInput'); return { same: el.__mark === 1, focused: document.activeElement === el, value: el.value }; })()`);
    // The field is pre-filled with the current name, so the typed text is appended to it.
    assert(ms.same && ms.focused && ms.value === 'hello.txtrenamed', 'rename dialog survives polling: ' + JSON.stringify(ms));
    await fill('#modalInput', 'renamed.txt');
    await js(`document.querySelector('#modalOk').click()`);
    await waitFor(`document.querySelector('#fileList').innerText.includes('renamed.txt') && !document.querySelector('#fileList').innerText.includes('hello.txt')`, 8000, 'renamed in list');
  });

  await step('search finds files across folders (and the search box keeps focus while typing)', async () => {
    await js(`(() => { const el = document.querySelector('#searchInput'); el.__mark = 1; el.focus(); return 1; })()`);
    await send('Input.insertText', { text: 'rena' });
    await sleep(3600);
    const ss = await js(`(() => { const el = document.querySelector('#searchInput'); return { same: el.__mark === 1, focused: document.activeElement === el, value: el.value }; })()`);
    assert(ss.same && ss.focused && ss.value === 'rena', 'search input survives polling: ' + JSON.stringify(ss));
    await fill('#searchInput', 'renamed');
    await waitFor(`document.querySelector('#fileList').innerText.includes('renamed.txt')`, 6000, 'search result');
    const info = await text('#searchInfo');
    assert(/1/.test(info), 'search info mentions one result: ' + info);
    await shot('09-search');
    await js(`document.querySelector('#searchClear').click()`);
    await waitFor(`document.querySelector('#searchInfo').classList.contains('hidden') && !document.querySelector('#searchInput').value && document.querySelector('#fileList').innerText.includes('renamed.txt') && document.querySelector('#crumbs').innerText.includes('Docs')`, 5000, 'search cleared (folder view restored)');
    await shot('09b-search-cleared');
  });

  await step('back to root via up button / crumb', async () => {
    await js(`document.querySelector('#upBtn').click()`);
    await waitFor(`document.querySelector('#fileList').innerText.includes('Docs')`, 5000, 'root list');
    await sleep(300);
    await shot('10-home-files');
    // 1 in the root + 13 in Docs: renamed.txt, tone.wav, clip.mp4, Daft Punk - Get Lucky.wav, 01 - First.wav,
    // 02 - Second.wav, 10 - Tenth.wav, Zz Top - Aardvark.wav, Aerodynamic.m4a, Too Long.m4a, sunset.png,
    // beach.png, broken.heic
    assert((await text('#heroFiles')) === '14', 'hero files 14 (got ' + (await text('#heroFiles')) + ')');
    assert((await text('#heroFolders')) === '1', 'hero folders 1');
    assert((await text('#heroBytes')).endsWith('KB'), 'hero bytes KB: ' + (await text('#heroBytes')));
    console.log('     hero:', (await text('#heroBytes')), 'files', await text('#heroFiles'), 'folders', await text('#heroFolders'));
  });

  await step('transfers view lists the uploads', async () => {
    await js(`document.querySelector('.nav-btn[data-view="transfers"]').click()`);
    await waitFor(`!document.querySelector('#viewTransfers').classList.contains('hidden')`, 3000, 'transfers view');
    await sleep(1800);
    const t = await text('#transfersContent');
    assert(t.includes('renamed.txt') || t.includes('vacation photo.jpg'), 'transfer cards: ' + t.slice(0, 200));
    await shot('11-transfers');
  });

  await step('settings view renders account, encryption, folder and connection sections', async () => {
    await js(`document.querySelector('.nav-btn[data-view="settings"]').click()`);
    await waitFor(`!document.querySelector('#viewSettings').classList.contains('hidden')`, 3000, 'settings view');
    await sleep(400);
    const t = (await text('#settingsContent')).toLowerCase();
    for (const s of ['account', 'test user', '@tester', '+15550000000', 'telegram api key', 'api_id 123456', 'encryption', 'not enabled for this drive', 'refresh from telegram', 'tele2drive for android', 'sign out']) assert(t.includes(s), 'settings missing ' + s + ' in: ' + t.slice(0, 400));
    await shot('12-settings');
    // scroll to bottom of settings for a second screenshot
    await js(`(() => { const s = document.querySelector('#mainScroll'); s.scrollTop = s.scrollHeight; return s.scrollTop; })()`);
    await sleep(250);
    await shot('13-settings-bottom');
    const keys = await js(`[...document.querySelectorAll('#settingsContent [data-set]')].map((e) => e.dataset.set)`);
    console.log('     settings actions:', JSON.stringify(keys));
  });

  await step('settings: logs toggle expands, refresh from Telegram shows a toast', async () => {
    await js(`(() => { const s = document.querySelector('#mainScroll'); s.scrollTop = 0; return 1; })()`);
    await js(`document.querySelector('#settingsContent [data-set="toggle-logs"]').click()`);
    await waitFor(`!!document.querySelector('#settingsContent .log-box')`, 3000, 'log box');
    const log = await text('#settingsContent .log-box');
    assert(log.length > 10, 'logs shown: ' + log.slice(0, 80));
    await js(`(() => { const s = document.querySelector('#mainScroll'); s.scrollTop = s.scrollHeight; return 1; })()`);
    await sleep(200);
    await shot('14-settings-logs');
    await js(`document.querySelector('#settingsContent [data-set="toggle-logs"]').click()`);
    await js(`document.querySelector('#settingsContent [data-set="refresh"]').click()`);
    await waitFor(`document.querySelector('#toast') && !document.querySelector('#toast').classList.contains('hidden') && /up to date|Refresh complete|Checking|Unlock/i.test(document.querySelector('#toast').innerText)`, 8000, 'refresh toast');
    const toast = await text('#toast');
    assert(/up to date|Refresh complete/i.test(toast), 'refresh toast: ' + toast);
    await waitFor(`document.querySelector('#busyOverlay').classList.contains('hidden')`, 8000, 'busy hidden');
  });

  await step('sign out asks for confirmation and returns to the login form, keeping the API key', async () => {
    await js(`(() => { const s = document.querySelector('#mainScroll'); s.scrollTop = s.scrollHeight; return 1; })()`);
    await js(`document.querySelector('#settingsContent [data-set="logout"]').click()`);
    await waitFor(`!document.querySelector('#modalOverlay').classList.contains('hidden') && document.querySelector('#modalTitle').innerText === 'Sign out?'`, 3000, 'logout dialog');
    await shot('15-signout-dialog');
    await js(`document.querySelector('#modalOk').click()`);
    await waitFor(`!document.querySelector('#authScreen').classList.contains('hidden') && !!document.querySelector('#phoneForm')`, 8000, 'login form after sign out');
    assert(!(await visible('#appScreen')), 'app screen hidden');
    const t = await text('#authCard');
    assert(t.includes('Sign in to Telegram') && !t.includes('api_id'), 'phone form without API key form');
    await shot('16-after-signout');
  });

  await step('stream requests reached the backend: partial content (206) for the player, whole images for the photo viewer', async () => {
    assert(streamResponses.length >= 1, 'no /api/stream responses were seen: ' + JSON.stringify(streamResponses));
    assert(streamResponses.every((s) => s === 206 || s === 200), 'unexpected /api/stream statuses: ' + JSON.stringify(streamResponses));
    assert(streamResponses.filter((s) => s === 206).length >= 1, 'the player never used a range request: ' + JSON.stringify(streamResponses));
    for (const name of ['01-sunset.png', '02-beach.png']) {
      assert(streamUrls.some((u) => u.includes('/api/stream?path=%2FDocs%2F' + name + '&t=uitest')), name + ' was not streamed from /api/stream: ' + JSON.stringify(streamUrls));
    }
    console.log('     /api/stream responses:', JSON.stringify(streamResponses));
    console.log('     /api/cover responses:', JSON.stringify(coverResponses.map((c) => c.status + ' ' + decodeURIComponent(c.url.replace(/^.*\/api\//, '')))));
  });

  // ---- report
  await sleep(300);
  // The invalid-API-key and wrong-code checks intentionally provoke one 400 each; everything else is unexpected.
  const unexpectedConsole = consoleErrors.filter((e) => !/status of 400 \(Bad Request\)/.test(e));
  const unexpectedRequests = failedRequests.filter((e) => !/^400 .*\/(api\/key|api\/login\/sign-in)$/.test(e));
  console.log('\nUnexpected console errors/warnings (' + unexpectedConsole.length + '):');
  for (const e of unexpectedConsole) console.log('   ', e.slice(0, 400));
  console.log('Unexpected failed/4xx requests (' + unexpectedRequests.length + '):');
  for (const e of unexpectedRequests) console.log('   ', e.slice(0, 300));
  if (unexpectedConsole.length || unexpectedRequests.length) results.push({ ok: false, name: 'no unexpected console errors or failed requests', err: unexpectedConsole.concat(unexpectedRequests).join(' | ').slice(0, 300) });
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} UI checks passed`);
  for (const f of failed) console.log('FAILED:', f.name, '::', f.err);

  try { ws.close(); } catch {}
  try { chrome.kill(); } catch {}
  await sleep(500);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  try { chrome.kill(); } catch {}
  process.exit(2);
});

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
