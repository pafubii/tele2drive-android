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
const covers = require(path.join(PROJ, 'src', 'covers.js'));
const fx = require('./media-fixtures');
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

  await step('listing and search: folders first, songs in playlist order ("2" before "10", case and accents ignored)', async () => {
    // Plain-JS comparator, so the phone's V8 (no ICU data, localeCompare options do nothing there) gives the same order.
    const { naturalCompare, songCompare, songKey } = require(path.join(PROJ, 'src', 'mobile-engine.js'));
    assert.ok(naturalCompare('2 - Two.mp3', '10 - Ten.mp3') < 0, '"2" sorts before "10"');
    assert.ok(naturalCompare('track 10.mp3', 'Track 02.mp3') > 0, 'numbers compare as numbers inside names');
    assert.ok(naturalCompare('apple.mp3', 'Banana.mp3') < 0, 'case is ignored');
    assert.ok(naturalCompare('cafe.mp3', 'caf\u00e9.mp3') < 0 && naturalCompare('caf\u00e9.mp3', 'cote.mp3') < 0 && naturalCompare('cote.mp3', 'co\u0302te.mp3') < 0 && naturalCompare('co\u0302te.mp3', 'cotf.mp3') < 0, 'accents are folded before comparing (raw name breaks ties)');
    assert.strictEqual(naturalCompare('song.mp3', 'song.mp3'), 0);
    // Song order does not need track numbers in the names: an "Artist - Title" name is ordered by
    // its title, numbered names keep their track order and come first.
    const bySong = (a, b) => songCompare({ name: a }, { name: b });
    assert.deepStrictEqual(songKey('Zz Top - Aardvark.mp3'), { no: null, artist: 'Zz Top', title: 'Aardvark' });
    assert.deepStrictEqual(songKey('Song Title.mp3'), { no: null, artist: '', title: 'Song Title' });
    assert.deepStrictEqual(songKey('01 - Intro.mp3'), { no: 1, artist: '', title: 'Intro' });
    assert.deepStrictEqual(songKey('1. Intro.mp3'), { no: 1, artist: '', title: 'Intro' });
    assert.deepStrictEqual(songKey('07 - Daft Punk - Get Lucky.mp3'), { no: 7, artist: 'Daft Punk', title: 'Get Lucky' });
    assert.deepStrictEqual(songKey('CD1-03 Song.mp3'), { no: 3, artist: '', title: 'Song' });
    assert.deepStrictEqual(songKey('2024 summer.mp3'), { no: null, artist: '', title: '2024 summer' }, 'a year is not a track number');
    assert.ok(bySong('Zz Top - Aardvark.mp3', 'Adele - Hello.mp3') < 0, 'unnumbered songs order by title, not by artist');
    assert.ok(bySong('Zz Top - Aardvark.mp3', 'Daft Punk - Get Lucky.mp3') < 0 && bySong('Daft Punk - Get Lucky.mp3', 'tone.wav') < 0, 'plain names and "Artist - Title" names sort together by title');
    assert.ok(bySong('05 - Five.mp3', '01 - One.mp3') > 0, 'numbered songs keep their track order');
    assert.ok(bySong('09 - Bonus.mp3', 'Zebra.mp3') < 0, 'numbered songs come before unnumbered ones');
    assert.strictEqual((await post('/api/folder', { parent: '/', name: 'Music' })).status, 200);
    assert.strictEqual((await post('/api/folder', { parent: '/Music', name: 'Extras' })).status, 200);
    // uploaded out of order on purpose
    for (const name of ['10 - Ten.mp3', 'track 10.mp3', 'banana.mp3', '2 - Two.mp3', 'Track 02.mp3', '\u00c9clair.mp3', '1 - One.mp3', 'Apple.mp3']) {
      assert.strictEqual((await upload('/Music', name, 'x')).status, 200, 'upload ' + name);
    }
    const l = await get('/api/list?path=/Music');
    assert.strictEqual(l.status, 200);
    assert.deepStrictEqual(l.data.items.map((x) => x.name), ['Extras', '1 - One.mp3', '2 - Two.mp3', '10 - Ten.mp3', 'Apple.mp3', 'banana.mp3', '\u00c9clair.mp3', 'Track 02.mp3', 'track 10.mp3']);
    assert.strictEqual(l.data.items[0].type, 'dir', 'folders stay first');
    const s = await get('/api/search?q=track');
    assert.deepStrictEqual(s.data.items.filter((x) => x.path.startsWith('/Music/')).map((x) => x.name), ['Track 02.mp3', 'track 10.mp3'], 'search results use the same natural order');
  });

  await step('album order: songs play in the order of the tags inside the files (album, disc, track), whatever their names are', async () => {
    const { songCompare, songParts } = require(path.join(PROJ, 'src', 'mobile-engine.js'));
    // ── unit: the order of two songs from tags ──
    const byTag = (a, b) => songCompare(a, b);
    assert.ok(byTag({ name: 'zzz.mp3', album: 'Discovery', artist: 'Daft Punk', track: 10 }, { name: 'aaa.mp3', album: 'Discovery', artist: 'Daft Punk', track: 1 }) > 0, 'track 1 before track 10 inside an album');
    assert.ok(byTag({ name: 'x.mp3', album: 'Discovery', artist: 'Daft Punk', disc: 2, track: 1 }, { name: 'y.mp3', album: 'Discovery', artist: 'Daft Punk', disc: 1, track: 9 }) > 0, 'disc 1 before disc 2');
    assert.ok(byTag({ name: 'a.mp3', album: 'Discovery', albumArtist: 'Daft Punk', track: 5 }, { name: 'b.mp3', album: 'Homework', albumArtist: 'Daft Punk', track: 1 }) < 0, 'albums are grouped and ordered by name');
    assert.ok(byTag({ name: 'a.mp3', album: 'Greatest Hits', albumArtist: 'Adele', track: 1 }, { name: 'b.mp3', album: 'Greatest Hits', albumArtist: 'Queen', track: 2 }) < 0, 'the same album title by two artists stays apart');
    assert.ok(byTag({ name: 'a.mp3', album: 'Discovery', track: 5 }, { name: 'b.mp3', track: 1 }) < 0, 'album tracks come before loose songs');
    assert.ok(byTag({ name: '01 - First.mp3' }, { name: 'no-tag.mp3' }) < 0, 'songs without tags fall back to the name rule');
    assert.deepStrictEqual(songParts({ name: 'whatever.mp3', album: 'Discovery', track: 7, title: 'Aerodynamic', artist: 'Daft Punk' }), { album: 'Discovery', albumArtist: 'Daft Punk', artist: 'Daft Punk', looseArtist: 'Daft Punk', title: 'Aerodynamic', track: 7, disc: 0 });
    assert.deepStrictEqual(songParts({ name: '03 - Daft Punk - Aerodynamic.mp3' }), { album: '', albumArtist: 'Daft Punk', artist: 'Daft Punk', looseArtist: '', title: 'Aerodynamic', track: 3, disc: 0 });

    // ── parsers: ID3 TRCK/TPOS, FLAC TRACKNUMBER/DISCNUMBER, MP4 trkn/disk ──
    const covers = require(path.join(PROJ, 'src', 'covers.js'));
    const id3 = covers.parseID3(fx.id3Tag({ major: 3, title: 'Aerodynamic', artist: 'Daft Punk', album: 'Discovery', albumArtist: 'Daft Punk', track: '07/14', disc: '2/2' }));
    assert.deepStrictEqual([id3.track, id3.disc, id3.albumArtist, id3.complete], [7, 2, 'Daft Punk', true]);
    const id3v22 = covers.parseID3(fx.id3Tag({ major: 2, title: 'Old', track: '3', disc: '1' }));
    assert.deepStrictEqual([id3v22.track, id3v22.disc], [3, 1]);
    const fl = covers.parseFLAC(fx.flac({ title: 'Teardrop', artist: 'Massive Attack', album: 'Mezzanine', albumArtist: 'Massive Attack', track: '12/12', disc: '1/2' }));
    assert.deepStrictEqual([fl.track, fl.disc, fl.albumArtist, fl.complete], [12, 1, 'Massive Attack', true]);
    assert.strictEqual(covers.parseMP4(Buffer.from('not mp4 at all, just text')), null);
    assert.strictEqual(covers.parseMP4Tail(Buffer.from('nothing here')), null);
    const mp = covers.parseMP4(fx.m4a({ title: 'Aerodynamic', artist: 'Daft Punk', album: 'Discovery', albumArtist: 'Daft Punk', track: 3, total: 14, disc: 1 }));
    assert.deepStrictEqual({ title: mp.title, artist: mp.artist, album: mp.album, albumArtist: mp.albumArtist, track: mp.track, disc: mp.disc, pic: mp.picture }, { title: 'Aerodynamic', artist: 'Daft Punk', album: 'Discovery', albumArtist: 'Daft Punk', track: 3, disc: 1, pic: null });
    const endTag = fx.m4a({ title: 'Last', track: 9, bytes: 200000, moovAtEnd: true });
    assert.strictEqual(covers.parseMP4(endTag.subarray(0, 1000)), null, 'moov at the end is not in the first bytes');
    const fromTail = covers.parseMP4Tail(endTag.subarray(199000));
    assert.ok(fromTail && fromTail.title === 'Last' && fromTail.track === 9, 'moov found in the last bytes: ' + JSON.stringify(fromTail && { t: fromTail.title, n: fromTail.track }));
    const coverMp = covers.parseMP4(fx.m4a({ title: 'Art', picture: fx.png(4, 4) }));
    assert.ok(coverMp && coverMp.picture && coverMp.picture.mime === 'image/png' && coverMp.picture.data.length > 0, 'cover in MP4 covr');

    // ── end to end: a folder of files with odd names, ordered by their tags ──
    assert.strictEqual((await post('/api/folder', { parent: '/', name: 'Albums' })).status, 200);
    const files = {
      // Discovery (Daft Punk) — disc 1: tracks 1, 3, 5, 10; disc 2: track 1
      'zzz last.mp3': fx.mp3({ tag: fx.id3Tag({ major: 3, title: 'Too Long', artist: 'Daft Punk', album: 'Discovery', track: 10 }), seed: 11 }),
      'aaa first.mp3': fx.mp3({ tag: fx.id3Tag({ major: 4, enc: 3, title: 'One More Time', artist: 'Daft Punk', album: 'Discovery', track: '1/14' }), seed: 12 }),
      'digital love.flac': fx.flac({ title: 'Digital Love', artist: 'Daft Punk', album: 'Discovery', track: '5/14', seed: 13 }),
      'Aerodynamic.m4a': fx.m4a({ title: 'Aerodynamic', artist: 'Daft Punk', album: 'Discovery', albumArtist: 'Daft Punk', track: 3, total: 14, seed: 14 }),
      'bonus disc.mp3': fx.mp3({ tag: fx.id3Tag({ major: 3, title: 'Bonus', artist: 'Daft Punk', album: 'Discovery', track: 1, disc: '2/2' }), seed: 15 }),
      // Homework (Daft Punk) — its moov (tags) sits at the END of the file
      'end tags.m4a': fx.m4a({ title: 'Around the World', artist: 'Daft Punk', album: 'Homework', track: 2, bytes: 120000, moovAtEnd: true, seed: 16 }),
      // no album tag: a loose song with a track number
      'loose.mp3': fx.mp3({ tag: fx.id3Tag({ major: 3, title: 'Loose', artist: 'Nobody', track: 2 }), seed: 17 }),
      // no tags at all: name rule
      '07 - Numbered.mp3': fx.mp3({ bytes: 3000, seed: 18 }),
      'Untagged.mp3': fx.mp3({ bytes: 3000, seed: 19 }),
    };
    for (const name of Object.keys(files)) assert.strictEqual((await upload('/Albums', name, files[name])).status, 200, 'upload ' + name);
    const l = await get('/api/list?path=/Albums');
    assert.strictEqual(l.status, 200);
    const expected = ['aaa first.mp3', 'Aerodynamic.m4a', 'digital love.flac', 'zzz last.mp3', 'bonus disc.mp3', 'end tags.m4a', '07 - Numbered.mp3', 'Untagged.mp3', 'loose.mp3'];
    assert.deepStrictEqual(l.data.items.map((x) => x.name), expected, 'album order from the tags');
    const aer = l.data.items.find((x) => x.name === 'Aerodynamic.m4a');
    assert.deepStrictEqual([aer.album, aer.artist, aer.title, aer.track, aer.albumArtist], ['Discovery', 'Daft Punk', 'Aerodynamic', 3, 'Daft Punk'], 'tags ride along on the listing item');
    assert.strictEqual(l.data.items.find((x) => x.name === '07 - Numbered.mp3').track, undefined, 'a song without tags carries no tag fields');
    // place: where the song sits in the album order (album + track, disc-track for later discs; folder n/N for loose songs)
    const placeOf = (n) => l.data.items.find((x) => x.name === n).place;
    assert.strictEqual(placeOf('Aerodynamic.m4a'), 'Discovery 3', 'album track place');
    assert.strictEqual(placeOf('bonus disc.mp3'), 'Discovery 2-1', 'multi-disc place');
    assert.strictEqual(placeOf('end tags.m4a'), 'Homework 2', 'album place (tags read from the end of the file)');
    assert.strictEqual(placeOf('07 - Numbered.mp3'), 'Albums 1/3', 'loose songs are numbered within the folder');
    assert.strictEqual(placeOf('Untagged.mp3'), 'Albums 2/3');
    // tag cache on disk: one JSON per song, second listing is served from it (same order)
    const tagDir = path.join(dataDir, 'tags');
    const cached = fs.existsSync(tagDir) ? fs.readdirSync(tagDir) : [];
    assert.ok(cached.length >= 7, 'tags cached in <data>/tags: ' + cached.length);
    const again = await get('/api/list?path=/Albums');
    assert.deepStrictEqual(again.data.items.map((x) => x.name), expected, 'order stays the same from the cache');
    // search results are in album order and carry the tags too (so a playlist built from search matches)
    // "mix ten" is the Discovery track 10 file; "mix three" is the loose file (track 2, no album tag)
    for (const n of ['mix ten.mp3', 'mix three.mp3']) { const r = await upload('/Music', n, files[n === 'mix ten.mp3' ? 'zzz last.mp3' : 'loose.mp3']); assert.strictEqual(r.status, 200, n + ': ' + JSON.stringify(r.data)); }
    const s = await get('/api/search?q=mix');
    const inMusic = s.data.items.filter((x) => x.path.startsWith('/Music/'));
    assert.deepStrictEqual(inMusic.map((x) => x.name), ['mix ten.mp3', 'mix three.mp3'], 'search uses the album order: album-tagged song first, then loose by track number (not by file name)');
    assert.strictEqual(inMusic[0].album, 'Discovery');
    assert.strictEqual(inMusic[0].track, 10);
    assert.strictEqual(inMusic[1].album, undefined);
    assert.strictEqual(inMusic[1].track, 2);
  });

  await step('artist and album folders: songs are grouped and ordered by the folder names (artist / album / song), tags filling the gaps', async () => {
    const { songCompare, songParts, folderParts, folderMatch, musicFolders } = require(path.join(PROJ, 'src', 'mobile-engine.js'));
    // ── unit: folders above the song ──
    assert.deepStrictEqual(musicFolders('/Music/Radiohead/OK Computer/Paranoid Android.mp3'), ['OK Computer', 'Radiohead'], 'the library folder "Music" is skipped');
    assert.deepStrictEqual(folderParts('/Music/Radiohead/OK Computer/Paranoid Android.mp3', {}), { album: 'OK Computer', artist: 'Radiohead', disc: 0 }, 'artist / album folders, no tags needed');
    assert.deepStrictEqual(folderParts('/Radiohead/OK Computer/01.mp3', {}), { album: 'OK Computer', artist: 'Radiohead', disc: 0 }, 'the same without a "Music" folder');
    assert.deepStrictEqual(folderParts('/Music/Queen/The Wall/CD2/01 - In the Flesh.mp3', {}), { album: 'The Wall', artist: 'Queen', disc: 2 }, 'a disc subfolder inside the album folder is the disc number, not the album');
    assert.deepStrictEqual(folderParts('/Music/Radiohead/Loose Song.mp3', {}), { album: '', artist: 'Radiohead', disc: 0 }, 'songs directly in the artist folder have no album');
    assert.deepStrictEqual(folderParts('/Music/Radiohead/Loose Song.mp3', { album: 'Pablo Honey', artist: 'Radiohead' }), { album: 'Pablo Honey', artist: 'Radiohead', disc: 0 }, 'an album tag in the artist folder still names the album');
    assert.deepStrictEqual(folderParts('/Music/Albums/OK Computer/01.mp3', { album: 'OK Computer (Remastered)', artist: 'Radiohead' }), { album: 'OK Computer', artist: 'Radiohead', disc: 0 }, 'an album folder directly under a library folder is recognised by its tag');
    assert.deepStrictEqual(folderParts('/Music/Albums/Pablo Honey/01.mp3', {}), { album: '', artist: 'Pablo Honey', disc: 0 }, 'without tags a lone folder is taken as the artist folder');
    assert.deepStrictEqual(folderParts('/Music/New Folder/01.mp3', {}), { album: '', artist: 'New Folder', disc: 0 }, 'even an oddly named one');
    assert.deepStrictEqual(folderParts('/Downloads/song.mp3', { artist: 'Adele' }), { album: '', artist: 'Adele', disc: 0 }, '"Downloads" is not an artist');
    assert.deepStrictEqual(songParts({ name: '01 - In the Flesh.mp3', path: '/Music/Queen/The Wall/CD2/01 - In the Flesh.mp3', title: 'In the Flesh' }).disc, 2, 'disc folder gives the disc number in the song');
    assert.ok(folderMatch('OK Computer (Remastered)', 'OK Computer') && folderMatch('ok computer', 'OK Computer (1997)') && !folderMatch('Pablo Honey', 'OK Computer'), 'folder names match tags by whole words');
    // ── unit: order from the paths ──
    const sc = (a, b) => { const w = (o) => Object.assign({ name: String(o.path || 'x.mp3').split('/').pop() }, o); return songCompare(w(a), w(b)); };
    assert.ok(sc({ path: '/Music/Queen/A Night at the Opera/10 - Bohemian Rhapsody.mp3' }, { path: '/Music/Queen/A Night at the Opera/2 - Love of My Life.mp3' }) > 0, 'track numbers in the names order the album');
    assert.ok(sc({ path: '/Music/Queen/Loose.mp3', name: 'Loose.mp3' }, { path: '/Music/Abba/Loose.mp3', name: 'Loose.mp3' }) > 0, 'loose songs of different artists stay with their artist (Abba before Queen)');
    assert.ok(sc({ name: 'A.mp3', path: '/Music/Queen/OK/3 - A.mp3', album: 'Never mind' }, { name: 'B.mp3', path: '/Music/Abba/Arrival/9 - B.mp3', album: 'Arrival' }) > 0, 'albums of different artists follow the artist folder too');
    assert.ok(sc({ name: 'B.mp3', path: '/Music/Queen/An album/02 - B.mp3' }, { name: 'A.mp3', path: '/Music/Queen/Other album/01 - A.mp3' }) < 0, 'album folders of one artist are separate albums, in name order');

    // ── end to end: a Music library with artist folders, some with album subfolders, no tags at all ──
    for (const [parent, name] of [['/Music', 'Radiohead'], ['/Music/Radiohead', 'OK Computer'], ['/Music', 'Daft Punk'], ['/Music/Daft Punk', 'Discovery']]) {
      assert.strictEqual((await post('/api/folder', { parent, name })).status, 200, 'mkdir ' + parent + '/' + name);
    }
    const put = async (dir, name, buf) => assert.strictEqual((await upload(dir, name, buf)).status, 200, 'upload ' + dir + '/' + name);
    // an album folder: MP3 files without any tag, only the names carry the track number ("01" before "10"), plus an unnumbered bonus
    await put('/Music/Daft Punk/Discovery', '10 - Too Long.mp3', fx.mp3({ bytes: 2000, seed: 21 }));
    await put('/Music/Daft Punk/Discovery', '01 - One More Time.mp3', fx.mp3({ bytes: 2000, seed: 22 }));
    await put('/Music/Daft Punk/Discovery', 'bonus.mp3', fx.mp3({ tag: fx.id3Tag({ major: 3, title: 'Bonus' }), bytes: 2000, seed: 23 }));
    await put('/Music/Daft Punk/Discovery', '05 - Digital Love.mp3', fx.mp3({ bytes: 2000, seed: 24 }));
    // the artist folder itself: loose songs with no album, and one tagged with an album from that artist
    await put('/Music/Daft Punk', 'Voyager.mp3', fx.mp3({ tag: fx.id3Tag({ major: 3, title: 'Voyager', album: 'Discovery', track: 8 }), bytes: 2000, seed: 25 }));
    await put('/Music/Daft Punk', 'Da Funk.mp3', fx.mp3({ bytes: 2000, seed: 26 }));
    await put('/Music/Daft Punk', 'Around the World.mp3', fx.mp3({ bytes: 2000, seed: 27 }));
    // another artist's album folder, FLAC, tags with track numbers but no album / artist
    await put('/Music/Radiohead/OK Computer', 'Paranoid Android.flac', fx.flac({ title: 'Paranoid Android', track: '2', bytes: 2000, seed: 28 }));
    await put('/Music/Radiohead/OK Computer', 'Airbag.flac', fx.flac({ title: 'Airbag', track: '1', bytes: 2000, seed: 29 }));
    await put('/Music/Radiohead/OK Computer', 'Exit Music.flac', fx.flac({ title: 'Exit Music', bytes: 2000, seed: 30 }));
    // loose songs for the search across artist folders
    await put('/Music/Daft Punk', 'zzz Xylophone.mp3', fx.mp3({ bytes: 2000, seed: 31 }));
    await put('/Music/Radiohead', 'zzz Xylophone.mp3', fx.mp3({ bytes: 2000, seed: 32 }));

    const alb = await get('/api/list?path=' + encodeURIComponent('/Music/Daft Punk/Discovery'));
    assert.deepStrictEqual(alb.data.items.map((x) => x.name), ['01 - One More Time.mp3', '05 - Digital Love.mp3', '10 - Too Long.mp3', 'bonus.mp3'], 'album folder: track order from the names, the unnumbered song last');
    assert.deepStrictEqual(alb.data.items.map((x) => x.place), ['Discovery 1', 'Discovery 5', 'Discovery 10', 'Discovery 4/4'], 'place shows the album folder name, the last song by its position');
    const art = await get('/api/list?path=' + encodeURIComponent('/Music/Daft Punk'));
    assert.deepStrictEqual(art.data.items.map((x) => x.name), ['Discovery', 'Voyager.mp3', 'Around the World.mp3', 'Da Funk.mp3', 'zzz Xylophone.mp3'], 'artist folder: the album folder first, then the tagged album track, then the loose songs by title');
    assert.deepStrictEqual(art.data.items.filter((x) => x.type === 'file').map((x) => x.place), ['Discovery 8', 'Daft Punk 1/3', 'Daft Punk 2/3', 'Daft Punk 3/3'], 'loose songs are placed among the other loose songs of the artist folder');
    const okc = await get('/api/list?path=' + encodeURIComponent('/Music/Radiohead/OK Computer'));
    assert.deepStrictEqual(okc.data.items.map((x) => x.name), ['Airbag.flac', 'Paranoid Android.flac', 'Exit Music.flac'], 'FLAC tags without album: the folder gives the album, the tag the track number');
    assert.deepStrictEqual(okc.data.items.map((x) => x.place), ['OK Computer 1', 'OK Computer 2', 'OK Computer 3/3']);
    // search across folders: loose songs stand in album order grouped by their artist folder
    const sx = await get('/api/search?q=Xylophone');
    const got = sx.data.items.filter((x) => x.name === 'zzz Xylophone.mp3');
    assert.deepStrictEqual(got.map((x) => x.path), ['/Music/Daft Punk/zzz Xylophone.mp3', '/Music/Radiohead/zzz Xylophone.mp3'], 'search: the artist folder keeps its song, Daft Punk before Radiohead');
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
    // hello.txt, sub/note.txt, olá mundo.bin, the 8 + 2 files of /Music (listing-order and tag tests),
    // the 9 files of /Albums (album-order test) and the 12 files of the artist/album folders
    assert.strictEqual(beforeLogoutFiles, 34);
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

  await step('photos: images stream inline with their own type and byte ranges (encrypted drive)', async () => {
    const pic = fx.png(40, 30, [250, 120, 40]);
    assert.strictEqual((await upload('/Documents', 'sunset.png', pic)).status, 200);
    assert.strictEqual((await upload('/Documents', 'scan.jpg', Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(5000, 7)]))).status, 200);
    assert.strictEqual((await upload('/Documents', 'anim.gif', Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(900, 1)]))).status, 200);
    assert.strictEqual((await upload('/Documents', 'modern.webp', Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.alloc(4), Buffer.from('WEBP', 'latin1'), Buffer.alloc(300, 2)]))).status, 200);
    const S = '/api/stream?path=' + encodeURIComponent('/Documents/sunset.png');
    const full = await get(S);
    assert.strictEqual(full.status, 200);
    assert.strictEqual(full.headers.get('content-type'), 'image/png');
    assert.strictEqual(full.headers.get('accept-ranges'), 'bytes');
    assert.ok(String(full.headers.get('content-disposition')).startsWith('inline;'));
    assert.ok(/default-src 'none'/.test(full.headers.get('content-security-policy') || ''), 'inline stream carries a restrictive CSP: ' + full.headers.get('content-security-policy'));
    assert.ok(full.data.equals(pic), 'PNG arrives byte-exact through decryption');
    const r = await get(S, { headers: { Range: 'bytes=0-7' } });
    assert.strictEqual(r.status, 206);
    assert.ok(r.data.equals(pic.subarray(0, 8)) && r.data.subarray(1, 4).toString('latin1') === 'PNG', 'range of a PNG');
    const head = await fetch(BASE + S, { method: 'HEAD', headers: { 'x-t2d-token': TOKEN } });
    assert.strictEqual(head.status, 200);
    assert.strictEqual(head.headers.get('content-type'), 'image/png');
    assert.strictEqual(head.headers.get('content-length'), String(pic.length));
    assert.strictEqual((await get('/api/stream?path=' + encodeURIComponent('/Documents/scan.jpg'))).headers.get('content-type'), 'image/jpeg');
    assert.strictEqual((await get('/api/stream?path=' + encodeURIComponent('/Documents/anim.gif'))).headers.get('content-type'), 'image/gif');
    assert.strictEqual((await get('/api/stream?path=' + encodeURIComponent('/Documents/modern.webp'))).headers.get('content-type'), 'image/webp');
    // a plain download is still an attachment without a media type
    const dl = await get('/api/download?path=' + encodeURIComponent('/Documents/sunset.png'));
    assert.strictEqual(dl.headers.get('content-type'), 'application/octet-stream');
    assert.ok(String(dl.headers.get('content-disposition')).startsWith('attachment;'));
    // images have no album cover
    assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents/sunset.png'))).status, 204);
  });

  await step('covers: embedded art in MP3 (ID3v2.2/v2.3/v2.4) and FLAC files, read through the vault', async () => {
    const cover = fx.png(64, 64, [200, 30, 90]);
    const prevLookup = engine._coverLookup;
    let lookups = 0;
    engine._coverLookup = async () => { lookups++; return null; };
    try {
      const files = {
        'track01.mp3': fx.mp3({ tag: fx.id3Tag({ major: 3, enc: 0, title: 'Blue Monday', artist: 'New Order', album: 'Power, Corruption & Lies', picture: cover }), seed: 1 }),
        'track02.mp3': fx.mp3({ tag: fx.id3Tag({ major: 4, enc: 1, title: 'Café del Mar', artist: 'Energy 52', album: 'Classics', picture: cover }), seed: 2 }),
        'track03.mp3': fx.mp3({ tag: fx.id3Tag({ major: 2, enc: 0, title: 'Windowlicker', artist: 'Aphex Twin', picture: cover }), seed: 3 }),
        'song.flac': fx.flac({ title: 'Teardrop', artist: 'Massive Attack', album: 'Mezzanine', picture: cover }),
      };
      for (const [name, buf] of Object.entries(files)) {
        const up = await upload('/Documents', name, buf);
        assert.strictEqual(up.status, 200, name + ': ' + JSON.stringify(up.data));
        assert.ok(engine.index.get('/Documents/' + name).parts[0].cx, name + ' is stored encrypted');
        const S = '/api/cover?path=' + encodeURIComponent('/Documents/' + name);
        const r = await get(S);
        assert.strictEqual(r.status, 200, name + ' cover status: ' + JSON.stringify(r.data));
        assert.strictEqual(r.headers.get('content-type'), 'image/png', name + ' cover type');
        assert.ok(Buffer.isBuffer(r.data) && r.data.equals(cover), name + ' embedded cover bytes');
        assert.ok(String(r.headers.get('x-cover')).startsWith('embedded;'), name + ' source: ' + r.headers.get('x-cover'));
        const again = await fetch(BASE + S, { method: 'HEAD', headers: { 'x-t2d-token': TOKEN } });
        assert.strictEqual(again.status, 200);
        assert.strictEqual(again.headers.get('content-length'), String(cover.length));
        assert.strictEqual((await again.arrayBuffer()).byteLength, 0, 'HEAD has no body');
      }
      assert.strictEqual(lookups, 0, 'embedded art must not trigger an online lookup');
      const meta = await engine.coverFor('/Documents/track02.mp3');
      assert.strictEqual(meta.artist, 'Energy 52'); assert.strictEqual(meta.title, 'Café del Mar'); // ID3v2.4, UTF-16 with BOM
      const fl = await engine.coverFor('/Documents/song.flac');
      assert.deepStrictEqual([fl.artist, fl.title, fl.album], ['Massive Attack', 'Teardrop', 'Mezzanine']);
      const v2 = await engine.coverFor('/Documents/track01.mp3');
      assert.deepStrictEqual([v2.artist, v2.title, v2.album], ['New Order', 'Blue Monday', 'Power, Corruption & Lies']);
      // the cover is cached on disk: it is still served if Telegram becomes unavailable
      const cached = fs.readdirSync(path.join(dataDir, 'covers'));
      assert.ok(cached.filter((f) => f.endsWith('.img')).length >= 4, 'cover cache files: ' + cached.join(', '));
      // locking the vault closes the cover endpoint like the stream
      assert.strictEqual((await post('/api/vault/lock')).data.state.locked, true);
      assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents/track01.mp3'))).status, 403);
      assert.strictEqual((await post('/api/vault/unlock', { password: 'vault-pass-1' })).status, 200);
      assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents/track01.mp3'))).status, 200);
      // token and error rules
      assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents/track01.mp3'), { token: '' })).status, 401);
      assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents/nope.mp3'))).status, 404);
      assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents'))).status, 400);
    } finally { engine._coverLookup = prevLookup; }
  });

  await step('covers: online lookup (tags or file name), disk cache, misses, errors and non-audio files', async () => {
    const art = fx.png(48, 48, [10, 200, 120]);
    const calls = [];
    let behaviour = 'hit';
    engine._coverLookup = async (want) => {
      calls.push(want);
      if (behaviour === 'throw') throw new Error('offline');
      if (behaviour === 'miss') return null;
      return { data: art, mime: 'image/png', source: 'itunes', artist: 'Daft Punk', title: 'Get Lucky', album: 'Random Access Memories' };
    };
    try {
      const up1 = await upload('/Documents', 'Daft Punk - Get Lucky (Official Video).mp3', fx.mp3({ bytes: 30000, seed: 5 }));
      assert.strictEqual(up1.status, 200);
      const S1 = '/api/cover?path=' + encodeURIComponent('/Documents/Daft Punk - Get Lucky (Official Video).mp3');
      const r1 = await get(S1);
      assert.strictEqual(r1.status, 200, JSON.stringify(r1.data));
      assert.strictEqual(r1.headers.get('content-type'), 'image/png');
      assert.ok(r1.data.equals(art), 'online cover bytes');
      assert.ok(String(r1.headers.get('x-cover')).startsWith('itunes;'), 'source header: ' + r1.headers.get('x-cover'));
      assert.deepStrictEqual(calls[0], { artist: 'Daft Punk', title: 'Get Lucky', album: '' }, 'artist/title guessed from the file name: ' + JSON.stringify(calls[0]));
      // second request comes from the cache
      assert.ok((await get(S1)).data.equals(art));
      assert.strictEqual(calls.length, 1, 'cached cover must not be looked up again');
      assert.strictEqual((await get(S1 + '&refresh=1')).status, 200);
      assert.strictEqual(calls.length, 2, 'refresh=1 bypasses the cache');

      // tags win over the file name, and no picture in the tag means online lookup with the tag text
      const tagged = fx.mp3({ tag: fx.id3Tag({ major: 3, enc: 3, title: 'Veridis Quo', artist: 'Daft Punk', album: 'Discovery' }), bytes: 25000, seed: 6 });
      assert.strictEqual((await upload('/Documents', '01 - Whatever.mp3', tagged)).status, 200);
      const r2 = await get('/api/cover?path=' + encodeURIComponent('/Documents/01 - Whatever.mp3'));
      assert.strictEqual(r2.status, 200);
      assert.deepStrictEqual(calls[calls.length - 1], { artist: 'Daft Punk', title: 'Veridis Quo', album: 'Discovery' }, 'query built from ID3 text frames: ' + JSON.stringify(calls[calls.length - 1]));

      // containers whose tags are not read (m4a) fall back to the file name
      assert.strictEqual((await upload('/Documents', 'Massive Attack - Teardrop.m4a', fx.filler(25000, 7))).status, 200);
      assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents/Massive Attack - Teardrop.m4a'))).status, 200);
      assert.deepStrictEqual(calls[calls.length - 1], { artist: 'Massive Attack', title: 'Teardrop', album: '' });

      // nothing found -> 204 and the miss is remembered
      behaviour = 'miss';
      assert.strictEqual((await upload('/Documents', 'Nobody - Nothing Here.mp3', fx.filler(20000, 8))).status, 200);
      const S3 = '/api/cover?path=' + encodeURIComponent('/Documents/Nobody - Nothing Here.mp3');
      const before = calls.length;
      const r3 = await get(S3);
      assert.strictEqual(r3.status, 204);
      assert.strictEqual(r3.headers.get('x-cover'), 'none');
      assert.strictEqual(calls.length, before + 1);
      assert.strictEqual((await get(S3)).status, 204);
      assert.strictEqual(calls.length, before + 1, 'a remembered miss is not looked up again');
      // ... but a forced refresh tries again
      behaviour = 'hit';
      const r3b = await get(S3 + '&refresh=1');
      assert.strictEqual(r3b.status, 200);
      assert.ok(r3b.data.equals(art));

      // a failing lookup is not an error for the caller
      behaviour = 'throw';
      assert.strictEqual((await upload('/Documents', 'Broken - Lookup.mp3', fx.filler(20000, 9))).status, 200);
      assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents/Broken - Lookup.mp3'))).status, 204);

      // non-audio files never trigger a lookup
      const beforeNA = calls.length;
      assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents/secret.mp4'))).status, 204);
      assert.strictEqual((await get('/api/cover?path=' + encodeURIComponent('/Documents/sunset.png'))).status, 204);
      assert.strictEqual(calls.length, beforeNA, 'videos and images have no album cover lookup');
    } finally { engine._coverLookup = covers.lookupOnline; }
  });

  await step('covers: music helpers (track names, ID3/FLAC parsing) and online catalogue matching', async () => {
    const eq = (a, b, msg) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, msg);
    // ── names ──
    eq(covers.parseTrackName('01 - Daft Punk - Get Lucky (Official Video).mp3'), { artist: 'Daft Punk', title: 'Get Lucky', album: '' });
    eq(covers.parseTrackName('Daft_Punk_-_One_More_Time.mp3'), { artist: 'Daft Punk', title: 'One More Time', album: '' });
    eq(covers.parseTrackName('New Order - Power, Corruption & Lies - 03 - Blue Monday.flac'), { artist: 'New Order', title: 'Blue Monday', album: 'Power, Corruption & Lies' });
    eq(covers.parseTrackName('07. Teardrop.mp3'), { artist: '', title: 'Teardrop', album: '' });
    eq(covers.parseTrackName('Song [HD] (Lyrics).mp3'), { artist: '', title: 'Song', album: '' });
    eq(covers.parseTrackName('AC_DC_-_Back_In_Black.m4a'), { artist: 'AC DC', title: 'Back In Black', album: '' });
    eq(covers.parseTrackName('plain-title.mp3'), { artist: '', title: 'plain-title', album: '' });
    // ── parsers on bad input ──
    assert.strictEqual(covers.parseID3(Buffer.from('not a tag at all')), null);
    assert.strictEqual(covers.parseFLAC(Buffer.from('not flac')), null);
    assert.strictEqual(covers.id3TotalSize(fx.id3Tag({ major: 3, title: 'x', picture: fx.png(2, 2) })), fx.id3Tag({ major: 3, title: 'x', picture: fx.png(2, 2) }).length);
    // ── ID3v2.3 with UTF-16 text; ID3v2.4 big-endian UTF-16 ──
    const p = fx.png(8, 8, [1, 2, 3]);
    const t3 = covers.parseID3(fx.id3Tag({ major: 3, enc: 1, title: 'Über Ärtist', artist: 'Björk', album: 'Homogenic', picture: p }));
    eq({ title: t3.title, artist: t3.artist, album: t3.album }, { title: 'Über Ärtist', artist: 'Björk', album: 'Homogenic' });
    assert.ok(t3.picture && t3.picture.data.equals(p) && t3.picture.mime === 'image/png');
    const t4 = covers.parseID3(fx.id3Tag({ major: 4, enc: 2, title: '日本語のタイトル', artist: 'Ария', picture: p }));
    eq({ title: t4.title, artist: t4.artist }, { title: '日本語のタイトル', artist: 'Ария' });
    const t2 = covers.parseID3(fx.id3Tag({ major: 2, enc: 0, title: 'Old Tag', artist: 'V2.2', picture: p }));
    eq({ title: t2.title, artist: t2.artist }, { title: 'Old Tag', artist: 'V2.2' });
    assert.ok(t2.picture && t2.picture.data.equals(p));
    // a tag cut short in the middle of the picture gives back what is complete, without throwing
    const whole = fx.id3Tag({ major: 3, title: 'Cut', artist: 'Short', picture: fx.png(16, 16) });
    const cut = covers.parseID3(whole.subarray(0, 60));
    assert.ok(cut === null || !cut.picture, 'a truncated APIC frame is ignored');
    // ── FLAC without picture: tags only ──
    const fl = covers.parseFLAC(fx.flac({ title: 'Angel', artist: 'Massive Attack', album: 'Mezzanine' }));
    eq({ title: fl.title, artist: fl.artist, album: fl.album, pic: fl.picture }, { title: 'Angel', artist: 'Massive Attack', album: 'Mezzanine', pic: null });

    // ── online lookup with a fake transport (no network in tests) ──
    const jpeg = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200, 9)]);
    const seen = [];
    const fakeGet = async (url) => {
      seen.push(url);
      if (url.startsWith('https://itunes.apple.com/search')) return Buffer.from(JSON.stringify({ results: [
        { artistName: 'Karaoke Hits', trackName: 'Blue Monday (Karaoke Version)', collectionName: 'Karaoke', artworkUrl100: 'https://cdn.example/100x100bb.jpg' },
        { artistName: 'New Order', trackName: 'Blue Monday', collectionName: 'Substance', artworkUrl100: 'https://is1.example/image/thumb/abc/100x100bb.jpg' },
      ] }));
      if (url === 'https://is1.example/image/thumb/abc/600x600bb.jpg') return jpeg;
      if (url.startsWith('https://api.deezer.com/search')) return Buffer.from(JSON.stringify({ data: [
        { artist: { name: 'New Order' }, title: 'Blue Monday', album: { title: 'Singles', cover_xl: 'https://dz.example/cover/1000x1000.jpg' } },
      ] }));
      if (url === 'https://dz.example/cover/1000x1000.jpg') return p;
      throw new Error('unexpected URL ' + url);
    };
    const hit = await covers.lookupOnline({ artist: 'New Order', title: 'Blue Monday' }, { httpGet: fakeGet });
    assert.ok(hit, 'iTunes hit');
    assert.strictEqual(hit.source, 'itunes'); assert.strictEqual(hit.album, 'Substance'); assert.strictEqual(hit.mime, 'image/jpeg');
    assert.ok(hit.data.equals(jpeg), 'cover bytes came from the 600x600 artwork URL');
    assert.ok(seen.includes('https://is1.example/image/thumb/abc/600x600bb.jpg'), 'artworkUrl100 upgraded to 600x600bb: ' + JSON.stringify(seen));
    assert.ok(!seen.some((u) => u.includes('deezer')), 'Deezer not asked when iTunes had the song');

    // iTunes has nothing that matches -> Deezer
    seen.length = 0;
    const deezerOnly = async (url) => {
      seen.push(url);
      if (url.startsWith('https://itunes.apple.com/search')) return Buffer.from(JSON.stringify({ results: [{ artistName: 'Somebody Else', trackName: 'Different Song', artworkUrl100: 'https://cdn.example/100x100bb.jpg' }] }));
      return fakeGet(url);
    };
    const hit2 = await covers.lookupOnline({ artist: 'New Order', title: 'Blue Monday' }, { httpGet: deezerOnly });
    assert.ok(hit2 && hit2.source === 'deezer' && hit2.mime === 'image/png' && hit2.data.equals(p), 'Deezer fallback: ' + JSON.stringify(hit2 && { s: hit2.source, m: hit2.mime }));
    assert.ok(seen.some((u) => u.startsWith('https://api.deezer.com/search')), 'Deezer was asked');

    // iTunes unreachable, cover URL returns HTML, nothing matches -> null
    const htmlOnly = async (url) => {
      seen.push(url);
      if (url.startsWith('https://itunes.apple.com/search')) return Buffer.from(JSON.stringify({ results: [{ artistName: 'New Order', trackName: 'Blue Monday', artworkUrl100: 'https://cdn.example/100x100bb.jpg' }] }));
      if (url.startsWith('https://cdn.example/')) return Buffer.from('<html>not an image</html>');
      if (url.startsWith('https://api.deezer.com/search')) return Buffer.from(JSON.stringify({ data: [] }));
      throw new Error('unexpected URL ' + url);
    };
    assert.strictEqual(await covers.lookupOnline({ artist: 'New Order', title: 'Blue Monday' }, { httpGet: htmlOnly }), null, 'non-image responses are rejected');
    const offline = async () => { throw new Error('network down'); };
    assert.strictEqual(await covers.lookupOnline({ artist: 'New Order', title: 'Blue Monday' }, { httpGet: offline }), null, 'network errors give null, not a throw');
    assert.strictEqual(await covers.lookupOnline({ artist: '', title: '' }, { httpGet: offline }), null, 'nothing to search for');
    // a bare title (no artist in file name) needs a real title match
    assert.ok((await covers.lookupOnline({ title: 'Blue Monday' }, { httpGet: fakeGet })).title === 'Blue Monday');
    // weak matches are refused (different title and artist)
    const weak = async (url) => {
      if (url.startsWith('https://itunes.apple.com/search')) return Buffer.from(JSON.stringify({ results: [{ artistName: 'Nobody', trackName: 'Unrelated', artworkUrl100: 'https://cdn.example/100x100bb.jpg' }] }));
      return Buffer.from(JSON.stringify({ data: [] }));
    };
    assert.strictEqual(await covers.lookupOnline({ artist: 'New Order', title: 'Blue Monday' }, { httpGet: weak }), null, 'unrelated songs are not used as covers');
  });

  // The phone runs the engine on nodejs-mobile's Node 18 build, whose V8 has no ICU data. Some
  // regex literals that work in desktop Node then fail to COMPILE there (a SyntaxError for the whole
  // file, before any try/catch can help): 1.2.0 shipped /[^\p{L}\p{N}]+/gu in covers.js and the app
  // closed right after "Starting Tele2Drive". Keep such constructs out of the phone-side sources.
  await step('phone runtime: node-side sources avoid Unicode property escapes the nodejs-mobile V8 rejects', async () => {
    const files = [path.join(PROJ, 'main.js')];
    for (const f of fs.readdirSync(path.join(PROJ, 'src'))) if (f.endsWith('.js')) files.push(path.join(PROJ, 'src', f));
    assert.ok(files.length >= 6, 'found the node-side sources: ' + files.length);
    // Blank out comments (respecting string literals) so a comment explaining the rule does not trip it.
    const stripComments = (src) => {
      let out = '', i = 0, q = null;
      while (i < src.length) {
        const c = src[i], n = src[i + 1];
        if (q) {
          out += c;
          if (c === '\\') { out += n || ''; i += 2; continue; }
          if (c === q) q = null;
          i++; continue;
        }
        if (c === '\'' || c === '"' || c === '`') { q = c; out += c; i++; continue; }
        if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
        if (c === '/' && n === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') out += '\n'; i++; } i += 2; continue; }
        out += c; i++;
      }
      return out;
    };
    const bad = [];
    for (const file of files) {
      const rel = path.relative(PROJ, file).replace(/\\/g, '/');
      const code = stripComments(fs.readFileSync(file, 'utf8'));
      const re = /(^|[^\\])\\[pP]\{/g;
      let m;
      while ((m = re.exec(code))) bad.push(`${rel}:${code.slice(0, m.index + m[1].length).split('\n').length} has a \\p{…} property escape`);
    }
    assert.deepStrictEqual(bad, [], 'would stop the engine on the phone: ' + bad.join('; '));
    // The guard itself must catch the construct that broke 1.2.0.
    assert.ok(/(^|[^\\])\\[pP]\{/.test(String.raw`/[^\p{L}\p{N}]+/gu`), 'the guard recognises the \\p{L} form');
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
