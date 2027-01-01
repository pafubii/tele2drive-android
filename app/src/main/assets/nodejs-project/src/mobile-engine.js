'use strict';
// Tele2Drive companion engine for Android.
// It reuses Tele2Drive's own Telegram/index/folder modules so the phone reads and writes the
// very same private channels and index snapshot as the Windows app. There is no disk mount on
// Android: the mobile app exposes the drive through a local HTTP API and a WebView UI instead.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { IndexStore, norm, parentOf, baseOf, keyOf, tagParte, ehLixo } = require('./index-store');
const { TelegramStorage, CHANNEL_MARK, ANON_MARK } = require('./telegram');
const { Pastas } = require('./pastas');
const { mesclarIndices, migrarCategorias, reconciliarMensagensPrincipal, nomeSeguro, PASTA_RAIZ } = require('./sync');
const cifra = require('./cifra');
const { parseID3, parseFLAC, parseMP4, parseMP4Tail, id3TotalSize, sniffImageMime, parseTrackName, lookupOnline } = require('./covers');

const PART_SIZE = 1900 * 1024 * 1024; // same 1900 MiB part limit as src/webdav.js
const VERSION = '1.2.5';
const COVER_MAX = 8 * 1024 * 1024; // largest cover image accepted (embedded or downloaded)
const COVER_MISS_TTL = 7 * 24 * 3600 * 1000; // "no cover found" is remembered for a week
const COVER_AUDIO_EXT = new Set(['mp3', 'm4a', 'm4b', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'wma', 'aif', 'aiff']); // only songs have covers
// Songs whose own tags are read for the album order: ID3 (mp3), Vorbis comments / FLAC pictures (flac),
// MP4 boxes (m4a / m4b / mp4). Read sizes: a small first look, then at most TAG_MAX bytes when the
// tag (usually an embedded cover picture) is larger and declares its size.
const TAG_AUDIO_EXT = new Set(['mp3', 'flac', 'm4a', 'm4b', 'mp4']);
const TAG_FIRST_READ = 24 * 1024;
const TAG_MAX_READ = 2 * 1024 * 1024;
const TAG_WORKERS = 4; // concurrent tag reads for one listing
const ENGINE_VERSION = '0.11.3';

const comTempo = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Telegram did not answer in time')), ms))]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Content types for the in-app viewer (/api/stream): audio/video for the player and images for the
// photo viewer. Anything not listed is served as application/octet-stream; the player then
// reports that the format is not supported.
const STREAM_MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', apng: 'image/apng', gif: 'image/gif',
  webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon', avif: 'image/avif',
  heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime',
  '3gp': 'video/3gpp', '3g2': 'video/3gpp2', ts: 'video/mp2t', m2ts: 'video/mp2t', mts: 'video/mp2t', ogv: 'video/ogg',
  avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', flv: 'video/x-flv', mpg: 'video/mpeg', mpeg: 'video/mpeg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac',
  ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wma: 'audio/x-ms-wma', aif: 'audio/aiff', aiff: 'audio/aiff',
  mid: 'audio/midi', midi: 'audio/midi',
};

/** Media type for a file name, by extension (for the inline player stream). */
function streamMime(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return (m && STREAM_MIME[m[1].toLowerCase()]) || 'application/octet-stream';
}

// Natural, locale-independent name order. The phone's V8 has no ICU data, so localeCompare's
// numeric / case-insensitive options do nothing there; this plain-JS comparator gives the same
// order everywhere: digit runs compare as numbers ("2 - Song" before "10 - Song"), text compares
// case-insensitively with accents folded, and the raw name breaks ties ("01" before "1").
function foldName(s) {
  let t = String(s == null ? '' : s);
  try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {} // normalize() unavailable: accents are not folded
  return t.toLowerCase();
}
function naturalCompare(a, b) {
  const ra = String(a == null ? '' : a), rb = String(b == null ? '' : b);
  const xa = foldName(ra).match(/\d+|\D+/g) || [];
  const xb = foldName(rb).match(/\d+|\D+/g) || [];
  const n = Math.min(xa.length, xb.length);
  for (let i = 0; i < n; i++) {
    const ca = xa[i], cb = xb[i];
    const da = ca.charCodeAt(0) >= 48 && ca.charCodeAt(0) <= 57;
    const db = cb.charCodeAt(0) >= 48 && cb.charCodeAt(0) <= 57;
    let d = 0;
    if (da && db) {
      const ta = ca.replace(/^0+/, ''), tb = cb.replace(/^0+/, '');
      d = ta.length !== tb.length ? ta.length - tb.length : (ta < tb ? -1 : ta > tb ? 1 : 0);
    } else if (da !== db) {
      d = da ? -1 : 1; // numbers before letters, like "01 - Intro" before "Apple"
    } else {
      d = ca < cb ? -1 : ca > cb ? 1 : 0;
    }
    if (d) return d;
  }
  if (xa.length !== xb.length) return xa.length - xb.length;
  return ra < rb ? -1 : ra > rb ? 1 : 0;
}
// Album order for songs. The phone's V8 has no ICU data, so localeCompare's options do nothing
// there; this plain-JS ordering gives the same result everywhere:
//  0. The folders above a song are read as the artist and the album (folderParts): "Music" and
//     similar library folders are skipped, "Music/<Artist>/<Album>/<song>" gives both names,
//     "Music/<Artist>/<song>" gives the artist only, and a folder directly inside a library folder
//     is an album folder only when the album tag names it. Tags fill in what the folders do not name.
//  1. Songs with an album (album folder or ID3 TALB, FLAC/Vorbis ALBUM, MP4 calb) are grouped by
//     album (album artist first, so "Various Artists" compilations stay apart from the same title by
//     one artist) and play in the album's own order: disc number, then track number (TRCK / TRACKNUMBER
//     / trkn), then title.
//  2. Songs without an album follow, kept together by their artist folder (or album artist) and
//     ordered by track number (tag or name), then title - the order they have in that folder.
//  3. Songs with no folders and no tags are ordered by name: a leading track number in the name
//     ("01 - Intro", "1. Intro", "CD1-03 Intro") counts as the track number; otherwise by song title
//     with an "Artist - " prefix dropped ("Daft Punk - Get Lucky.mp3" is under "Get Lucky").
// Within every group the raw file name breaks ties, so the order is always stable.
const SONG_EXT = /^(mp3|m4a|m4b|aac|wav|flac|ogg|oga|opus|wma|aif|aiff|mid|midi)$/i;
function isSongName(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return !!(m && SONG_EXT.test(m[1]));
}
/**
 * Folders above a song, from the deepest to the root: the album folder (parent), its parent (the
 * artist folder), and the one above that. The drive root and "Music" / "Songs" style folders are
 * not names of an artist or an album (the playlist is inside "Music/<Artist>/<Album>" most of the
 * time), so they are skipped.
 */
const NOT_MUSIC_FOLDER = /^(music|musica|m\u00fasica|songs|song|audio|tracks|albums|artists|mp3|mp3s|media|my music|downloads|telegram|tele2drive)$/i;
const DISC_FOLDER = /^(?:cd|disc|disk)[\s._-]*(\d{1,2})$/i; // "CD1", "Disc 2", "disk_1" inside an album folder
function musicFolders(p) {
  const parts = String(p == null ? '' : p).split('/').filter(Boolean).slice(0, -1); // without the file name
  const out = [];
  for (let i = parts.length - 1; i >= 0; i--) {
    const name = parts[i];
    if (DISC_FOLDER.test(name.trim())) continue; // a disc subfolder is not the album or the artist
    if (!NOT_MUSIC_FOLDER.test(foldName(name).replace(/\s+/g, ' ').trim())) out.push(name);
  }
  return out; // [album folder, artist folder, ...] (fewest entries: only the artist folder)
}
/** The disc number from a "CD1" / "Disc 2" folder directly above the song, or 0. */
function folderDisc(p) {
  const parts = String(p == null ? '' : p).split('/').filter(Boolean).slice(0, -1);
  const m = parts.length >= 2 && DISC_FOLDER.exec(parts[parts.length - 1].trim());
  return m ? Number(m[1]) : 0;
}
/** "Discovery (Deluxe Edition)" -> "discovery deluxe edition", for comparing a tag with a folder name. */
function foldFolder(s) {
  let t = String(s == null ? '' : s);
  try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
  return t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
/** True when a tag names a folder: the same words, or the shorter name as whole words of the longer one. */
function folderMatch(tag, folder) {
  const a = foldFolder(tag), b = foldFolder(folder);
  if (!a || !b) return false;
  if (a === b) return true;
  const s = a.length <= b.length ? a : b, l = a.length <= b.length ? b : a;
  return s.length >= 3 && (' ' + l + ' ').includes(' ' + s + ' ');
}
/**
 * Where a song sits, from the folders above it (library folders like "Music" are skipped):
 *   .../<Artist>/<Album>/<song>  ->  album = <Album>, artist = <Artist> (the folder names win)
 *   .../<Artist>/<song>          ->  artist = <Artist>; the album comes from the tags, if any
 *   .../<Album>/<song> (no artist folder) -> album = <Album> when the album tag names it
 */
function folderParts(p, tags) {
  const f = musicFolders(p);
  const tagAlbum = String(tags && tags.album || '').trim();
  const tagArtist = String(tags && (tags.albumArtist || tags.artist) || '').trim();
  const disc = folderDisc(p);
  if (f.length >= 2) return { album: f[0], artist: f[1], disc };
  if (f.length === 1) {
    if (!tagAlbum) return { album: '', artist: f[0], disc }; // artist folder with loose songs
    if (folderMatch(tagAlbum, f[0])) return { album: f[0], artist: tagArtist, disc }; // album folder, artist from the tags
    return { album: tagAlbum, artist: f[0], disc }; // artist folder, album from the tags
  }
  return { album: tagAlbum, artist: tagArtist, disc };
}
/** { no, artist, title } for a song name: the track number when there is one, and the title. */
function songKey(name) {
  const base = String(name == null ? '' : name).replace(/\.[a-z0-9]{1,5}$/i, '');
  let rest = base, no = null;
  const m = /^(?:cd\s*\d{1,2}\s*[-_.]\s*)?(\d{1,3})\s*[-_.):]?\s+(.+)$/i.exec(base);
  if (m) { no = Number(m[1]); rest = m[2]; }
  // "Artist - Title" / "Artist - Album - Title": the last part is the title, a leading part the artist.
  const parts = rest.split(/\s+[-\u2013\u2014]\s+/).map((t) => t.trim()).filter(Boolean);
  const artist = parts.length >= 2 ? parts[0] : '';
  const title = parts.length >= 2 ? parts[parts.length - 1] : rest;
  return { no, artist, title };
}
function posInt(v) {
  const n = Number(v);
  return n > 0 && n < 100000 && Math.floor(n) === n ? n : 0;
}
/** A number as "1", "1.5", "2" (for display in the playlist subtitle), or '' when there is none. */
function fmtNo(n) {
  return n ? String(Math.round(n * 10) / 10) : '';
}
/** Short label of where a song sits in the album order: its album, or the folder for untagged songs. */
function albumLabel(a) {
  const x = songParts(a);
  if (x.album) return x.album;
  const p = String(a && a.path || '');
  return baseOf(p.replace(/\/[^/]*$/, '')) || 'Tele2Drive'; // parent folder's name ('' at the root)
}
/**
 * Everything the song order needs about one item: tags (album, albumArtist, artist, title, track,
 * disc - attached by the engine from the file's own tags), the folders above the song
 * (Music/<Artist>/<Album>), and the file name as the last fallback.
 */
function songParts(a) {
  const it = a && typeof a === 'object' ? a : {};
  const k = songKey(it.name);
  const f = folderParts(it.path, it);
  const tagAA = String(it.albumArtist || '').trim();
  const tagArtist = String(it.artist || '').trim();
  return {
    album: f.album || String(it.album || '').trim(),
    albumArtist: tagAA || f.artist || tagArtist || k.artist,
    artist: f.artist || tagArtist || k.artist,
    looseArtist: f.artist || tagAA || tagArtist || '',
    title: String(it.title || '').trim() || k.title,
    track: posInt(it.track) || k.no || 0,
    disc: posInt(it.disc) || f.disc || 0,
  };
}
/**
 * Order of two songs (see the note above). Album tracks are grouped by album, then by disc and track
 * number; songs without an album are grouped by the artist folder they sit in, and keep the order
 * they have in that folder (disc, track number, title - the listing they come from is already sorted).
 */
function songCompare(a, b) {
  const x = songParts(a), y = songParts(b);
  const xa = !!x.album, ya = !!y.album;
  if (xa !== ya) return xa ? -1 : 1; // album tracks first
  const ar = naturalCompare(xa ? x.albumArtist : x.looseArtist, ya ? y.albumArtist : y.looseArtist);
  if (ar) return ar; // one artist's songs stay together (folders of loose songs, compilations)
  if (xa) {
    const d = naturalCompare(x.album, y.album);
    if (d) return d;
  }
  const xd = x.disc || 1, yd = y.disc || 1;
  if (xd !== yd) return xd - yd; // multi-disc albums: disc 1 before disc 2
  if (x.track !== y.track) {
    if (x.track && y.track) return x.track - y.track;
    return x.track ? -1 : 1; // numbered songs before unnumbered ones
  }
  return naturalCompare(x.title, y.title) || naturalCompare(x.artist, y.artist) || naturalCompare(a.name, b.name) || 0;
}
/** Folder listing / search order: folders first, songs in album order, other files by name. */
function listingOrder(a, b) {
  if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
  if (isSongName(a.name) && isSongName(b.name)) return songCompare(a, b);
  return naturalCompare(a.name, b.name);
}

/**
 * Parses a single-range "Range: bytes=..." header against a file of 'total' bytes.
 * Returns null when there is no usable range (serve the whole file), { unsatisfiable: true } for a
 * 416, or { start, end } (inclusive, clamped to the file).
 */
function parseRange(header, total) {
  if (!header) return null;
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(String(header));
  if (!m) return null; // other units or several ranges at once: ignore the header
  const a = m[1], b = m[2];
  if (a === '' && b === '') return null;
  if (!(total > 0)) return { unsatisfiable: true };
  if (a === '') {
    // "bytes=-N": the last N bytes.
    const n = Number(b);
    if (!Number.isFinite(n) || n <= 0) return { unsatisfiable: true };
    return { start: Math.max(0, total - n), end: total - 1 };
  }
  const start = Number(a);
  if (!Number.isSafeInteger(start) || start >= total) return { unsatisfiable: true };
  const end = b === '' ? total - 1 : Math.min(Number(b), total - 1);
  if (!Number.isSafeInteger(end) || end < start) return { unsatisfiable: true };
  return { start, end };
}

/** Writes a chunk to the response, waiting when the socket buffer is full. Resolves false once the response is gone. */
function writeTo(res, buf) {
  if (res.destroyed || res.writableEnded) return Promise.resolve(false);
  if (res.write(buf)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (ok) => { res.removeListener('drain', onDrain); res.removeListener('close', onClose); resolve(ok); };
    const onDrain = () => done(true);
    const onClose = () => done(false);
    res.once('drain', onDrain);
    res.once('close', onClose);
  });
}

function normalizaTelefone(p) {
  let s = String(p || '').trim();
  let d = s.replace(/[^0-9]/g, '');
  if (s.startsWith('00')) d = d.slice(2);
  if (d.length < 8) throw new Error('Incomplete number. Include the country code, e.g. +1 555 000 0000');
  return '+' + d;
}

class MobileEngine {
  constructor({ dataDir, log }) {
    this.dataDir = dataDir;
    fs.mkdirSync(dataDir, { recursive: true });
    this.configFile = path.join(dataDir, 'config.json');
    this.logLines = [];
    this.lastError = '';
    this.user = null;
    this.tg = null;
    this.status = 'disconnected';
    this.qr = null;
    this.locked = false;
    this.offline = false;
    this.phone = '';
    this.transfers = [];
    this._transferSeq = 0;
    this._stopping = false;
    this._backupTimer = null;
    this._backingUp = false;
    this._fila = Promise.resolve();
    this._resumeTimer = null;
    this._qrCancel = null;
    this._emitBound = null;
    this._coverLookup = lookupOnline; // online album-art lookup (replaced in tests, never called with the network there)
    this._coverInflight = new Map();
    this._tagsInflight = new Map(); // path -> Promise<tags|null> (one tag read per file at a time)

    this.config = this._readConfig();
    this.index = new IndexStore(path.join(dataDir, 'indice.json'));
    this.pastas = new Pastas(this);
    this.index.onChange = () => { this._scheduleBackup(); };

    this._externalLog = typeof log === 'function' ? log : null;
    if (this.config.session && this._api()) this.status = 'connecting';
  }

  // ---------- small helpers ----------
  _logLocal(...a) {
    const line = `[${new Date().toLocaleTimeString('en-US')}] ` + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
    this.logLines.push(line);
    if (this.logLines.length > 250) this.logLines.shift();
  }
  log(...a) {
    this._logLocal(...a);
    if (this._externalLog) { try { this._externalLog(...a); } catch {} }
  }

  _readConfig() {
    try { return JSON.parse(fs.readFileSync(this.configFile, 'utf8')) || {}; } catch { return {}; }
  }
  saveConfig() {
    try {
      const tmp = this.configFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.config, null, 2));
      fs.renameSync(tmp, this.configFile);
    } catch (e) { this._logLocal('Could not save config:', e.message); }
  }
  _api() {
    if (this.config.apiId && this.config.apiHash) return { apiId: Number(this.config.apiId), apiHash: String(this.config.apiHash) };
    return null;
  }
  _setError(e) {
    this.lastError = (e && (e.errorMessage || e.message)) || String(e || 'Unknown error');
    if (this.lastError) this.log('Error:', this.lastError);
    return this.lastError;
  }
  _arqBase() { return path.join(this.dataDir, 'indice-base.json'); }
  _lerBase() { try { return JSON.parse(fs.readFileSync(this._arqBase(), 'utf8')); } catch { return null; } }
  _gravarBase(json) { try { fs.writeFileSync(this._arqBase(), JSON.stringify(json)); } catch {} }
  _serial(fn) {
    const r = this._fila.then(fn, fn);
    this._fila = r.catch(() => {});
    return r;
  }
  _ensureConnected() {
    if (this.status !== 'connected' || !this.tg || !this.tg.peer) throw Object.assign(new Error('Connect to Telegram first.'), { status: 409 });
  }
  _vaultLocked() {
    return !!(this.index.meta && this.index.meta.cifra && !(this.tg && this.tg.chave));
  }

  // ---------- config / app key ----------
  async setApiKey(apiId, apiHash) {
    const id = String(apiId || '').trim();
    const hash = String(apiHash || '').trim().toLowerCase();
    if (!/^\d{5,12}$/.test(id)) throw new Error('api_id must be 5 to 12 digits.');
    if (!/^[0-9a-f]{32}$/.test(hash)) throw new Error('api_hash must be 32 hexadecimal characters (0-9, a-f).');
    const changed = String(this.config.apiId || '') !== id || String(this.config.apiHash || '') !== hash;
    if (changed && this.config.session) await this.logout();
    this.config.apiId = id;
    this.config.apiHash = hash;
    this.saveConfig();
    this.lastError = '';
    return { apiId: id };
  }

  // ---------- login ----------
  _newClient(session) {
    if (this.tg) { this.tg.disconnect().catch(() => {}); }
    const k = this._api();
    if (!k) throw new Error('Telegram app key not configured.');
    this.tg = new TelegramStorage({
      apiId: k.apiId, apiHash: k.apiHash,
      session: session === undefined ? this.config.session : session,
      log: (line) => this._logLocal(line),
      cacheDir: path.join(this.dataDir, 'previas'),
    });
    this.tg.index = this.index; // lets TelegramStorage refresh stale channel hashes in the index
    this._carregarChave();
  }
  _carregarChave() {
    if (!this.tg) return;
    this.tg.chave = null;
    if (!this.config.chaveCifra) return;
    try {
      const k = Buffer.from(this.config.chaveCifra, 'base64');
      const cofre = this.index.meta && this.index.meta.cifra;
      if (k.length === 32 && (!cofre || !cofre.id || cofre.id === cifra.idChave(k))) this.tg.chave = k;
    } catch {}
  }

  async sendCode(phone) {
    if (!this._api()) throw new Error('Enter your Telegram api_id and api_hash first.');
    const tel = normalizaTelefone(phone);
    this.cancelQr();
    this.lastError = '';
    this._newClient('');
    this.status = 'connecting';
    try {
      await this.tg.connect();
      const r = await this.tg.sendCode(tel);
      this.phone = tel;
      this.status = 'awaiting_code';
      this.log('Login code sent to', tel, r.viaApp ? '(in the Telegram app)' : '(by SMS)');
      return r;
    } catch (e) {
      this.status = 'disconnected';
      throw e;
    }
  }

  async signIn(code) {
    if (!this.tg) throw new Error('Request a login code first.');
    try {
      const r = await this.tg.signIn(String(code || '').trim());
      if (r.needPassword) { this.status = 'awaiting_password'; return r; }
      await this._afterLogin();
      return r;
    } catch (e) {
      if (this.status === 'awaiting_code') this.status = 'awaiting_code';
      throw e;
    }
  }

  async checkPassword(pw) {
    if (!this.tg) throw new Error('Start the login again.');
    await this.tg.checkPassword(String(pw || ''));
    await this._afterLogin();
    return { ok: true };
  }

  startQr() {
    if (this._qrCancel) return;
    if (!this._api()) throw new Error('Enter your Telegram api_id and api_hash first.');
    const cancel = { cancelled: false };
    this._qrCancel = cancel;
    this.lastError = '';
    this.status = 'awaiting_qr';
    (async () => {
      try {
        this._newClient('');
        await this.tg.connect();
        const r = await this.tg.qrLogin(async (url, expires) => {
          if (cancel.cancelled) return;
          this.qr = { dataUrl: await QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#0b1b2b', light: '#ffffff' } }), expires };
        }, cancel);
        this.qr = null;
        if (cancel.cancelled) return;
        if (r.needPassword) { this.status = 'awaiting_password'; return; }
        await this._afterLogin();
      } catch (e) {
        this.qr = null;
        if (!cancel.cancelled) {
          this._setError(e);
          if (this.status === 'awaiting_qr') this.status = 'disconnected';
        }
      } finally {
        if (this._qrCancel === cancel) this._qrCancel = null;
      }
    })();
  }

  cancelQr() {
    const c = this._qrCancel;
    if (!c) return;
    c.cancelled = true;
    if (c.wake) c.wake();
    this._qrCancel = null;
    this.qr = null;
    if (this.status === 'awaiting_qr') this.status = 'disconnected';
  }

  /** Called at app start: reconnect silently with the saved session, retrying while offline. */
  resume() {
    if (!this._api() || !this.config.session) { this.status = 'disconnected'; return; }
    this._stopping = false;
    this.status = 'connecting';
    this.offline = false;
    clearTimeout(this._resumeTimer);
    this._resumeLoop();
  }

  async _resumeLoop() {
    let attempt = 0;
    while (!this._stopping && this.status === 'connecting') {
      try {
        this._newClient();
        await comTempo(this.tg.connect(), 25000);
        const ok = await comTempo(this.tg.sessaoValida(), 25000);
        if (this.status !== 'connecting') return;
        if (ok === false) {
          this.log('Telegram ended this session. Sign in again.');
          this.config.session = '';
          this.saveConfig();
          this.status = 'disconnected';
          this.offline = false;
          return;
        }
        this.offline = false;
        await this._afterLogin();
        return;
      } catch (e) {
        if (this.status !== 'connecting' || this._stopping) return;
        attempt++;
        this.offline = true;
        this._logLocal(`No connection to Telegram (${e.errorMessage || e.message}). Retrying...`);
        await sleep(Math.min(5 * attempt, 30) * 1000);
      }
    }
  }

  stopResume() {
    this._stopping = true;
    clearTimeout(this._resumeTimer);
    if (this.status === 'connecting') this.status = 'disconnected';
    if (this.tg) this.tg.disconnect().catch(() => {});
  }

  async _afterLogin() {
    this.qr = null;
    this.phone = '';
    this.offline = false;
    this.lastError = '';
    this.config.session = this.tg.sessionString();
    this.user = await comTempo(this.tg.me(), 30000);
    this.log('Signed in as', this.user.name || this.user.phone);
    const ch = await comTempo(this.tg.ensureChannel(this.config.channel), 60000);
    this.log(ch.created ? `Private channel created: ${ch.title}` : `Using channel: ${ch.title || (this.config.channel && this.config.channel.title)}`);
    this.config.channel = { id: ch.id, hash: ch.hash, title: ch.title || (this.config.channel && this.config.channel.title) || 'Tele2Drive' };
    this.saveConfig();
    await this._loadIndex(!!ch.created);
    this._carregarChave();
    if (this.index.meta.cifra && this.tg.chave) this.locked = false;
    else if (this.index.meta.cifra && !this.tg.chave) this.locked = true;
    else this.locked = false;
    this.status = 'connected';
    this._startTimers();
  }

  // ---------- index restore / sync ----------
  async _loadIndex(fresh) {
    let hasLocal = this.index.load();
    if (hasLocal && this.index.stats().files === 0 && this.index.stats().dirs === 0) {
      const base = this._lerBase();
      if (base && ((base.nodes || []).length > 1)) {
        this.index.fromJSON(base);
        this.log('Index was empty: restored from the local backup.');
      } else hasLocal = false;
    }
    if (fresh) { if (!hasLocal) { this.index.saveNow(); this._gravarBase(this.index.toJSON()); } return; }
    try {
      const remoto = await comTempo(this.tg.findLatestIndex(hasLocal ? this.config.lastBackupMsgId : null), 90000);
      if (remoto && !remoto.igual) {
        if (!hasLocal && remoto.cifrado) {
          this.locked = true;
          if (remoto.vault && JSON.stringify(this.index.meta.cifra) !== JSON.stringify(remoto.vault)) {
            this.index.meta.cifra = remoto.vault;
            this.index.saveNow();
          }
          this.log('Index snapshot in the channel is encrypted. Enter the encryption password to open it.');
        } else if (!hasLocal && remoto.data) {
          this.index.fromJSON(remoto.data);
          this.index.saveNow();
          this._gravarBase(remoto.data);
          this.config.lastBackupMsgId = remoto.msgId;
          this.saveConfig();
          this.log(`Index restored from Telegram (${this.index.stats().files} files).`);
        } else if (hasLocal) {
          await this._aplicarRemoto(remoto);
        }
      } else if (!hasLocal) {
        // No snapshot yet: keep whatever the base/local has (fresh drive).
        this.index.saveNow();
      }
    } catch (e) { this.log('Could not read the index from the channel:', e.message); }
    migrarCategorias(this.index, this.log);
    this.log(`Index: ${this.index.stats().files} files, ${this.index.stats().dirs} folders.`);
  }

  /** Merge the channel snapshot with this phone's index (same three-way merge as the desktop app). */
  async _aplicarRemoto(remoto) {
    if (remoto.cifrado || !remoto.data) {
      this.locked = true;
      if (remoto.vault && JSON.stringify(this.index.meta.cifra) !== JSON.stringify(remoto.vault)) {
        this.index.meta.cifra = remoto.vault;
        this.index.saveNow();
      }
      this.log('Index snapshot in the channel is encrypted: unlock the vault to merge it.');
      return;
    }
    if (this.config.lastBackupMsgId && remoto.msgId <= this.config.lastBackupMsgId) return;
    this.locked = false;
    const { json, igualAoRemoto } = mesclarIndices(this._lerBase(), this.index.toJSON(), remoto.data);
    this.index.fromJSON(json);
    this.index.saveNow();
    this._gravarBase(remoto.data);
    this.config.lastBackupMsgId = remoto.msgId;
    this.saveConfig();
    this._carregarChave();
    if (!igualAoRemoto) this.index.changed(); // send the merged version back to Telegram
    this.log('Changes from Telegram applied.');
  }

  buscarMudancas() {
    return this._serial(async () => {
      this._ensureConnected();
      const remoto = await this.tg.findLatestIndex(this.config.lastBackupMsgId);
      if (!remoto || remoto.igual) return false;
      await this._aplicarRemoto(remoto);
      return true;
    });
  }

  /** Manual refresh: pull index changes, then import files/folders from the folder channels. */
  async refreshAll() {
    return this._serial(async () => {
      this._ensureConnected();
      const remoto = await this.tg.findLatestIndex(this.config.lastBackupMsgId);
      if (remoto && !remoto.igual) await this._aplicarRemoto(remoto);
      if (this.locked) return { locked: true };
      let imported = 0;
      try {
        await this.pastas.detectar();
        imported = await this.pastas.importar();
        await this.pastas.processarPendentes();
      } catch (e) {
        this.log('Folder refresh finished with an error:', e.errorMessage || e.message);
      }
      this.index.saveNow();
      this.log(`Refresh finished (${imported} new file(s) imported from folder channels).`);
      return { imported };
    });
  }

  // ---------- background sync (like the desktop app's automatic cycles) ----------
  _startTimers() {
    if (this._syncTimer) return;
    this._syncTimer = setInterval(() => { this._autoSync().catch(() => {}); }, 45000);
    this._foldersTimer = setInterval(() => { this._autoFolders().catch(() => {}); }, 150000);
    if (this._syncTimer.unref) this._syncTimer.unref();
    if (this._foldersTimer.unref) this._foldersTimer.unref();
  }
  _stopTimers() {
    clearInterval(this._syncTimer); this._syncTimer = null;
    clearInterval(this._foldersTimer); this._foldersTimer = null;
  }
  _busyTransfer() {
    return this.transfers.some((t) => t.status === 'active');
  }
  async _autoSync() {
    if (this.status !== 'connected' || this.locked || this._backingUp || !this.tg || !this.tg.peer) return;
    if (this._busyTransfer()) return;
    try { await this.buscarMudancas(); }
    catch (e) { this._logLocal('Auto-sync check failed:', e.errorMessage || e.message); }
  }
  async _autoFolders() {
    if (this.status !== 'connected' || this.locked || this._backingUp || !this.tg || !this.tg.peer) return;
    if (this._busyTransfer()) return;
    try {
      await this._serial(async () => {
        if (this.status !== 'connected' || this.locked || this._busyTransfer()) return;
        await this.pastas.processarPendentes();
        await this.pastas.detectar();
        await this.pastas.importar();
        this.index.saveNow();
      });
    } catch (e) { this._logLocal('Folder auto-sync failed:', e.errorMessage || e.message); }
  }

  // ---------- index backup ----------
  _scheduleBackup(ms) {
    if (this._backupTimer) return;
    this._backupTimer = setTimeout(() => {
      this._backupTimer = null;
      this.backupNow().catch((e) => this.log('Index backup failed:', e.errorMessage || e.message));
    }, ms === undefined ? 6000 : ms);
    if (this._backupTimer.unref) this._backupTimer.unref();
  }

  backupNow() {
    if (this._backingUp || this.status !== 'connected' || !this.tg || !this.tg.peer || this.locked) return Promise.resolve();
    this._backingUp = true;
    return this._serial(async () => {
      if (this.status !== 'connected' || !this.tg || !this.tg.peer || this.locked) return;
      try {
        const remoto = await this.tg.findLatestIndex(this.config.lastBackupMsgId);
        if (remoto && !remoto.igual) await this._aplicarRemoto(remoto);
      } catch (e) { this.log('Could not check the channel index:', e.message); }
      if (this.locked || !this.tg.chave && this.index.meta && this.index.meta.cifra) return;
      const old = this.config.lastBackupMsgId;
      const json = this.index.toJSON();
      const id = await this.tg.backupIndex(json);
      if (!id) return;
      if (this._backupTimer) { clearTimeout(this._backupTimer); this._backupTimer = null; }
      this.config.lastBackupMsgId = id;
      this.saveConfig();
      this._gravarBase(json);
      if (old && old !== id) await this.tg.deleteMessages([old]).catch(() => {});
      this.log('Index saved to Telegram (rev', this.index.rev + ').');
    }).finally(() => { this._backingUp = false; });
  }

  async flushBackups() {
    try { this.index.saveNow(); } catch {}
    if (this._backupTimer) { clearTimeout(this._backupTimer); this._backupTimer = null; }
    await this.backupNow().catch(() => {});
  }

  // ---------- vault (Tele2Drive encryption) ----------
  unlockVault(password) {
    return this._serial(async () => {
      const cofre = (this.index.meta && this.index.meta.cifra) || null;
      if (!cofre) throw new Error('This drive does not use encryption.');
      let k;
      try { k = cifra.abrirCofre(cofre, String(password || '')); }
      catch (e) { throw new Error('Wrong encryption password.'); }
      this.config.chaveCifra = k.toString('base64');
      this.saveConfig();
      if (this.tg) this.tg.chave = k;
      this.locked = false;
      if (this.status === 'connected' && this.tg) {
        await this._loadIndex(false);
        if (this.index.meta.cifra && !this.tg.chave) this.tg.chave = k;
      }
      this.log('Encryption unlocked.');
      return { ok: true };
    });
  }

  lockVault() {
    this.config.chaveCifra = '';
    this.saveConfig();
    if (this.tg) this.tg.chave = null;
    this.locked = !!this.index.meta.cifra;
    this.log('Encryption locked.');
  }

  // ---------- listing / browsing ----------
  breadcrumbs(p) {
    const n = norm(p);
    const segs = n.split('/').filter(Boolean);
    const out = [{ name: 'Tele2Drive', path: '/' }];
    let cur = '';
    for (const s of segs) { cur += '/' + s; out.push({ name: s, path: cur }); }
    return out;
  }

  async list(p) {
    const n = norm(p || '/');
    const node = this.index.get(n);
    if (!node) throw Object.assign(new Error('Folder not found.'), { status: 404 });
    if (node.type !== 'dir') throw Object.assign(new Error('Not a folder.'), { status: 400 });
    const items = this.index.list(n).map((c) => {
      const nome = baseOf(c.path);
      const item = { name: nome, path: c.path, type: c.type, size: c.size || 0, mtime: c.mtime || 0, ctime: c.ctime || 0 };
      if (c.type === 'file') {
        item.parts = (c.parts || []).length;
        item.encrypted = !!(c.parts || []).some((pt) => pt && pt.cx);
        item.empty = (c.parts || []).length === 0;
      } else {
        item.children = this.index.list(c.path).length;
      }
      return item;
    }).filter((c) => c.name && !ehLixo(c.path));
    await this._tagItems(items); // songs carry their tags (album, track, disc, title, artist) -> album order
    items.sort(listingOrder);
    this._placeItems(items);
    return { path: node.path === '/' ? '/' : node.path, breadcrumbs: this.breadcrumbs(n), items, stats: this.index.stats() };
  }

  async search(q) {
    const needle = String(q || '').trim().toLowerCase();
    if (needle.length < 2) return { items: [] };
    const out = [];
    const stats = this.index.stats();
    for (const n of this.index.nodes.values()) {
      if (n.path === '/' || !baseOf(n.path).toLowerCase().includes(needle)) continue;
      out.push({ name: baseOf(n.path), path: n.path, type: n.type, size: n.size || 0, mtime: n.mtime || 0 });
      if (out.length >= 150) break;
    }
    await this._tagItems(out);
    out.sort(listingOrder);
    this._placeItems(out);
    return { items: out, stats };
  }

  // ---------- song tags (for the album order) ----------
  _tagPaths(p) {
    const key = crypto.createHash('sha1').update(String(p)).digest('hex').slice(0, 24);
    const dir = path.join(this.dataDir, 'tags');
    return { dir, meta: path.join(dir, key + '.json') };
  }

  /** Reads up to n bytes from the end of a Telegram part (used for MP4 tags stored after the audio). */
  async _readTail(part, n) {
    const size = Math.max(0, Number(part && part.size) || 0);
    if (!size) return Buffer.alloc(0);
    const start = Math.max(0, size - n);
    const chunks = [];
    for await (const buf of this.tg.readRange(part, start, size - 1)) chunks.push(buf);
    return Buffer.concat(chunks);
  }

  /**
   * Tags of a song file: { title, artist, album, albumArtist, track, disc } from the file itself, or
   * null when it has none / is not a tagged song format / is encrypted while the vault is locked.
   * Cached in <dataDir>/tags per file version (size + mtime), so a folder is only read once.
   */
  async _tagsFor(p, node) {
    const name = baseOf(node.path);
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!TAG_AUDIO_EXT.has(ext)) return null;
    const parts = node.parts || [];
    const first = parts.find((pt) => pt && pt.size > 0);
    if (!first) return null;
    const stamp = `${node.size || 0}:${node.mtime || 0}`;
    const paths = this._tagPaths(node.path);
    let meta = null;
    try { meta = JSON.parse(fs.readFileSync(paths.meta, 'utf8')); } catch {}
    if (meta && meta.stamp === stamp) return meta.tags || null;
    const encrypted = parts.some((pt) => pt && pt.cx);
    if (encrypted && !(this.tg && this.tg.chave)) return null; // no key: the bytes are ciphertext
    const key = node.path;
    if (this._tagsInflight.has(key)) return this._tagsInflight.get(key);
    const job = this._readTags(node, ext, first, parts, stamp, paths).finally(() => { if (this._tagsInflight.get(key) === job) this._tagsInflight.delete(key); });
    this._tagsInflight.set(key, job);
    return job;
  }

  async _readTags(node, ext, first, parts, stamp, paths) {
    let tags = null;
    try {
      const read = (n) => this._readHead([first], Math.min(first.size, n));
      let head = await read(TAG_FIRST_READ);
      if (ext === 'mp3') {
        tags = parseID3(head);
        // The ID3 tag declares its total size; a cover picture inside can make it much larger than
        // the first read. Read again for the declared size, up to the cap.
        if (tags && !tags.complete) {
          const need = id3TotalSize(head);
          if (need > head.length && need <= TAG_MAX_READ) tags = parseID3(await read(need));
        }
      } else if (ext === 'flac') {
        tags = parseFLAC(head);
        if (tags && !tags.complete && first.size > head.length) tags = parseFLAC(await read(TAG_MAX_READ));
      } else { // m4a / m4b / mp4
        tags = parseMP4(head);
        if (!tags && first.size > head.length) {
          // moov after mdat (moov at the end of the file): look in the last bytes of the last part.
          const last = parts.filter((pt) => pt && pt.size > 0).pop();
          const tail = await this._readTail(last, Math.min(last.size, TAG_MAX_READ));
          tags = parseMP4Tail(tail);
        }
      }
    } catch (e) {
      this._logLocal('Tags: could not read', baseOf(node.path), '-', (e && (e.errorMessage || e.message)) || e);
      tags = null;
    }
    const t = tags ? {
    title: String(tags.title || '').trim(),
    artist: String(tags.artist || '').trim(),
    album: String(tags.album || '').trim(),
    albumArtist: String(tags.albumArtist || '').trim(),
    track: posInt(tags.track) || 0,
    disc: posInt(tags.disc) || 0,
  } : null;
    const saved = t && (t.title || t.artist || t.album || t.track || t.disc) ? t : null;
    try {
      fs.mkdirSync(paths.dir, { recursive: true });
      const tmp = paths.meta + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ stamp, tags: saved }));
      fs.renameSync(tmp, paths.meta);
    } catch {}
    return saved;
  }

  /** Attaches the tags of each audio file item (album, albumArtist, artist, title, track, disc). */
  async _tagItems(items) {
    const queue = items.filter((it) => it && it.type === 'file' && TAG_AUDIO_EXT.has((String(it.name).split('.').pop() || '').toLowerCase()));
    if (!queue.length) return items;
    let next = 0;
    const worker = async () => {
      while (next < queue.length) {
        const it = queue[next++];
        const node = this.index.get(it.path);
        if (!node) continue;
        let t = null;
        try { t = await this._tagsFor(it.path, node); } catch { t = null; }
        if (!t) continue;
        if (t.title) it.title = t.title;
        if (t.artist) it.artist = t.artist;
        if (t.album) it.album = t.album;
        if (t.albumArtist) it.albumArtist = t.albumArtist;
        if (t.track) it.track = t.track;
        if (t.disc) it.disc = t.disc;
      }
    };
    const n = Math.min(TAG_WORKERS, queue.length);
    await Promise.all(Array.from({ length: n }, () => worker()));
    return items;
  }

  /**
   * Where each song sits in the album order, for the player's subtitle and the notification:
   * "Discovery 3" / "The Wall 2-1" for an album track (disc-track when there are several discs),
   * "Docs 2/5" for a song without an album tag, counted among the other songs of its folder.
   * Call after the items have been sorted.
   */
  _placeItems(items) {
    const songs = items.filter((it) => it && it.type === 'file' && isSongName(it.name));
    const total = new Map();
    for (const it of songs) {
      const k = albumLabel(it);
      total.set(k, (total.get(k) || 0) + 1);
    }
    const seen = new Map();
    for (const it of songs) {
      const p = songParts(it);
      const k = albumLabel(it);
      const n = (seen.get(k) || 0) + 1;
      seen.set(k, n);
      if (p.album && p.track) it.place = `${p.album} ${p.disc > 1 ? p.disc + '-' : ''}${fmtNo(p.track)}`;
      else if (p.album) it.place = `${p.album} ${n}/${total.get(k)}`; // album folder without track numbers: the order is the place
      else if ((total.get(k) || 0) > 1) it.place = `${k} ${n}/${total.get(k)}`;
    }
    return items;
  }

  // ---------- mutations ----------
  _cleanName(name) {
    const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
    const raw = String(name == null ? '' : name).trim();
    if (!raw) throw bad('Invalid name.');
    if (/[\\/:*?"<>|\x00-\x1f]/.test(raw)) throw bad('Names cannot contain \\ / : * ? " < > | or control characters.');
    if (/^\.+$/.test(raw)) throw bad('Invalid name.');
    const n = nomeSeguro(raw, '');
    if (!n || n === '.' || n === '..') throw bad('Invalid name.');
    return n;
  }

  async createFolder(parent, name) {
    this._ensureConnected();
    const par = norm(parent || '/');
    if (!this.index.get(par) || this.index.get(par).type !== 'dir') throw new Error('Parent folder not found.');
    const clean = this._cleanName(name);
    const p = norm(par + '/' + clean);
    if (this.index.get(p)) throw new Error('An item with that name already exists.');
    this.index.mkdir(p);
    this.index.saveNow();
    this.pastas.aoCriarPasta(p);
    this.log('Folder created:', p);
    return { path: p };
  }

  async rename(p, newName) {
    this._ensureConnected();
    const src = norm(p);
    const node = this.index.get(src);
    if (!node) throw new Error('Item not found.');
    if (src === '/') throw new Error('Cannot rename the drive root.');
    const clean = this._cleanName(newName);
    const dest = norm(parentOf(src) + '/' + clean);
    if (keyOf(dest) === keyOf(src)) return { path: node.path };
    const other = this.index.get(dest);
    if (other) throw new Error('An item with that name already exists.');
    this.index.move(src, dest, false);
    this.pastas.aoMover(src, dest, false);
    this.index.saveNow();
    this.log('Renamed:', src, '→', dest);
    this._scheduleBackup(3000);
    return { path: dest };
  }

  async _deleteOrphans(parts) {
    if (!parts || !parts.length || !this.tg) return;
    const used = this.index.usedTags();
    const groups = new Map();
    for (const x of parts) {
      if (x.chat && !x.dono) continue; // never delete messages from imported conversations
      if (used.has(tagParte(x))) continue;
      const k = x.chat ? JSON.stringify(x.chat) : '';
      if (!groups.has(k)) groups.set(k, new Set());
      groups.get(k).add(x.msgId);
    }
    for (const [k, ids] of groups) {
      try { await this.tg.deleteMessages([...ids], k ? JSON.parse(k) : null); }
      catch (e) { this.log('Could not delete old Telegram messages:', e.errorMessage || e.message); }
    }
  }
  async apagarOrfas(partes) { return this._deleteOrphans(partes); }

  async remove(p) {
    this._ensureConnected();
    const src = norm(p);
    if (src === '/') throw new Error('Cannot delete the drive root.');
    if (!this.index.get(src)) throw new Error('Item not found.');
    const keep = this.pastas.antesDeApagar(src); // whole folder channel: take it off the drive, keep files on Telegram
    const removed = this.index.remove(src);
    this.index.saveNow();
    if (!keep) await this._deleteOrphans(removed);
    this.log('Removed:', src);
    this._scheduleBackup(3000);
    return { ok: true, keptOnTelegram: !!keep };
  }

  listRemovedFolders() {
    return this.pastas.lista().filter((e) => e.off);
  }
  restoreFolder(chave) {
    this._ensureConnected();
    const e = this.pastas.reativar(chave);
    this.index.saveNow();
    this._scheduleBackup(3000);
    this.log(`Folder ${e.path} restored to the drive.`);
    // Like the desktop app, rescan the folder channels in the background so the files stored in
    // the restored channel come back into the index.
    this.refreshAll().catch((x) => this.log('Folder rescan failed:', x.errorMessage || x.message));
    return { ok: true, path: e.path };
  }

  // ---------- transfers ----------
  _newTransfer(type, name, p, total) {
    const t = { id: String(++this._transferSeq), type, name, path: p, done: 0, total: total || 0, status: 'active', error: '', startedAt: Date.now(), finishedAt: 0 };
    this.transfers.unshift(t);
    if (this.transfers.length > 40) this.transfers.length = 40;
    return t;
  }
  dismissTransfer(id) {
    const i = this.transfers.findIndex((t) => t.id === String(id));
    if (i >= 0 && this.transfers[i].status !== 'active') { this.transfers.splice(i, 1); return true; }
    return false;
  }

  /**
   * Upload a stream (the HTTP request body) to the right channel and add it to the index.
   * Streams directly to Telegram in 512 KB pieces through TelegramStorage.novoEnvio, splitting
   * files above 1900 MiB into parts exactly like the desktop WebDAV layer does.
   */
  async uploadStream(req, folder, rawName, sizeHint) {
    this._ensureConnected();
    if (this._vaultLocked()) throw Object.assign(new Error('Encryption is locked. Unlock it in Settings before uploading.'), { status: 403 });
    const dir = norm(folder || '/');
    const parent = this.index.get(dir);
    if (!parent || parent.type !== 'dir') throw Object.assign(new Error('Upload folder not found.'), { status: 409 });
    const name = this._cleanName(rawName);
    let p = norm(dir + '/' + name);
    let existing = this.index.get(p);
    if (existing && existing.type === 'dir') throw Object.assign(new Error('A folder with that name already exists.'), { status: 409 });
    if (existing && existing.type === 'file') {
      // Replace, like copying over a file on the desktop drive. Keep the original casing.
      p = existing.path;
    }
    const total = Number.isFinite(Number(sizeHint)) && Number(sizeHint) >= 0 ? Number(sizeHint) : null;
    const nPartes = total !== null ? Math.max(1, Math.ceil(total / PART_SIZE)) : null;
    const chave = this.tg.chave || null;
    const t = this._newTransfer('upload', baseOf(p), p, total || 0);
    const parts = [];
    let envio = null;
    let noEnvio = 0;
    let sentBefore = 0;
    let partStart = 0;
    let ref = null;
    let finished = false;
    let clientGone = false;
    // 'close' also fires after a fully received request; req.complete tells a real disconnect apart.
    const onClose = () => { if (!finished && !req.complete) { clientGone = true; if (envio) envio.cancelar(); } };
    req.on('aborted', onClose);
    req.on('close', onClose);

    const EXT = ['jpg', 'png', 'webp', 'mp4', 'webm', 'm4a', 'pdf', 'zip', 'dat', 'bin'];
    const openPart = () => {
      const i = parts.length;
      const tam = total !== null ? Math.min(PART_SIZE, total - i * PART_SIZE) : null;
      const multi = nPartes === null ? null : nPartes > 1;
      const tgName = chave
        ? `${crypto.randomBytes(8).toString('hex')}.${EXT[crypto.randomBytes(1)[0] % EXT.length]}`
        : (multi || (multi === null && i > 0) ? `${baseOf(p)}.parte${String(i + 1).padStart(3, '0')}` : baseOf(p));
      envio = this.tg.novoEnvio({
        nome: tgName, tamanho: tam, ref, cifrar: chave,
        onProgress: (n) => {
          t.done = sentBefore + n;
          if (!t.total && envio && envio.recebido) t.total = 0;
        },
      });
      noEnvio = 0;
      partStart = Date.now();
    };
    const closePart = async () => {
      const i = parts.length;
      const caption = chave ? '🔒' : `📁 ${p}${nPartes > 1 || (nPartes === null && i > 0) ? ` (part ${i + 1}${nPartes ? '/' + nPartes : ''})` : ''}`;
      const r = await envio.concluir(caption);
      sentBefore += r.size;
      const x = ref ? { msgId: r.msgId, size: r.size, chat: ref, dono: true } : { msgId: r.msgId, size: r.size };
      if (r.cx) x.cx = r.cx;
      parts.push(x);
      envio = null;
    };

    try {
      ref = await this.pastas.canalPara(p);
      for await (let chunk of req) {
        if (clientGone) break;
        while (chunk.length) {
          if (!envio) openPart();
          const take = Math.min(chunk.length, PART_SIZE - noEnvio);
          await envio.escrever(chunk.subarray(0, take));
          noEnvio += take;
          chunk = chunk.subarray(take);
          if (noEnvio >= PART_SIZE) await closePart();
        }
      }
      if (clientGone || req.aborted) { const e = new Error('Upload cancelled'); e.cancelled = true; throw e; }
      if (envio && noEnvio > 0) await closePart();
      finished = true;
      const recebido = parts.reduce((a, x) => a + x.size, 0);
      if (total !== null && recebido !== total) throw new Error(`Incomplete upload (${recebido} of ${total} bytes)`);
      if (!recebido) {
        // Empty files are represented in the index without a Telegram message (same as the desktop drive).
        const oldEmpty = this.index.putFile(p, { size: 0, parts: [], mtime: Date.now() });
        await this._deleteOrphans(oldEmpty);
      } else {
        const old = this.index.putFile(p, { size: recebido, parts, mtime: Date.now() });
        await this._deleteOrphans(old);
      }
      this.index.saveNow();
      t.done = recebido; t.total = recebido; t.status = 'done'; t.finishedAt = Date.now();
      this.log(`Uploaded to Telegram: ${p} (${(recebido / 1048576).toFixed(1)} MB).`);
      this._scheduleBackup(3000);
      return { ok: true, path: p, size: recebido, replaced: !!(existing && existing.type === 'file') };
    } catch (e) {
      finished = true;
      if (envio) envio.cancelar();
      if (parts.length) this.tg.deleteMessages(parts.map((x) => x.msgId), ref).catch(() => {});
      t.status = e.cancelled ? 'cancelled' : 'error';
      t.error = e.errorMessage || e.message;
      t.finishedAt = Date.now();
      if (!e.cancelled) this.log('Upload failed:', baseOf(p), '-', t.error);
      throw e;
    } finally {
      req.removeListener('close', onClose);
      req.removeListener('aborted', onClose);
    }
  }

  /** Maps a byte range of the whole logical file onto (part, start, end) pieces of the Telegram parts. */
  _sliceParts(parts, start, end) {
    const out = [];
    let base = 0;
    for (const part of parts) {
      const size = Math.max(0, Number(part && part.size) || 0);
      const pStart = base, pEnd = base + size - 1;
      base += size;
      if (size <= 0 || pEnd < start) continue;
      if (pStart > end) break;
      out.push({ part, from: Math.max(start, pStart) - pStart, to: Math.min(end, pEnd) - pStart });
    }
    return out;
  }

  /**
   * Send a file over HTTP, joining parts and decrypting on the fly (seekable: every part is read
   * through TelegramStorage.readRange, which decrypts from the exact byte offset).
   *   - default: plain download for the DownloadManager (attachment, application/octet-stream)
   *   - { inline: true }: media stream for the in-app player — Content-Type from the extension,
   *     Content-Disposition inline.
   * Both honour a single "Range: bytes=..." header (206 / 416 / HEAD), which is what lets the
   * player start before the file has arrived and jump around while watching or listening.
   */
  async streamFile(p, req, res, opts = {}) {
    this._ensureConnected();
    const src = norm(p);
    const node = this.index.get(src);
    if (!node) throw Object.assign(new Error('File not found.'), { status: 404 });
    if (node.type !== 'file') throw Object.assign(new Error('Not a file.'), { status: 400 });
    const needKey = (node.parts || []).some((pt) => pt && pt.cx);
    if (needKey && !(this.tg && this.tg.chave)) throw Object.assign(new Error('This file is encrypted. Unlock encryption in Settings first.'), { status: 403 });
    if (this._vaultLocked() && !needKey) throw Object.assign(new Error('Encryption is locked. Unlock it in Settings first.'), { status: 403 });
    const inline = !!opts.inline;
    const name = baseOf(node.path);
    const total = Math.max(0, Math.floor(Number(node.size) || 0));
    const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\\r\n]/g, '_');
    const headers = {
      'Content-Type': inline ? streamMime(name) : 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    // Inline media/images are subresources; if a URL is ever opened as a page (e.g. an SVG), it
    // must not be able to run script on this origin.
    if (inline) headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    const range = parseRange(req.headers.range, total);
    if (range && range.unsatisfiable) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${total}`, 'Content-Length': '0' });
      res.end();
      return;
    }
    const start = range ? range.start : 0;
    const end = range ? range.end : total - 1;
    const length = total > 0 ? end - start + 1 : 0;
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
    headers['Content-Length'] = String(length);
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD' || !length) { res.end(); return; }

    // Downloads show up in the Transfers view; player streams (and their seeks) do not.
    const t = inline ? null : this._newTransfer('download', name, node.path, total);
    let aborted = false;
    const onClose = () => { if (!res.writableEnded) aborted = true; };
    res.on('close', onClose);
    try {
      for (const { part, from, to } of this._sliceParts(node.parts || [], start, end)) {
        if (aborted) break;
        for await (const buf of this.tg.readRange(part, from, to)) {
          if (aborted) break;
          if (t) t.done += buf.length;
          if (!(await writeTo(res, buf))) { aborted = true; break; }
        }
      }
      if (!aborted && !res.writableEnded) {
        res.end();
        if (t) { t.status = 'done'; t.finishedAt = Date.now(); }
      } else if (t) { t.status = 'cancelled'; t.finishedAt = Date.now(); }
    } catch (e) {
      if (aborted) { if (t) { t.status = 'cancelled'; t.finishedAt = Date.now(); } return; } // player seeked or closed: not an error
      if (t) { t.status = 'error'; t.error = e.errorMessage || e.message; t.finishedAt = Date.now(); }
      this.log(inline ? 'Stream failed:' : 'Download failed:', name, '-', (e && (e.errorMessage || e.message)) || e);
      try { res.destroy(e); } catch {}
      throw e;
    } finally {
      res.removeListener('close', onClose);
    }
  }

  // ---------- album covers ----------
  _coverPaths(p) {
    const key = crypto.createHash('sha1').update(String(p)).digest('hex').slice(0, 24);
    const dir = path.join(this.dataDir, 'covers');
    return { dir, meta: path.join(dir, key + '.json'), img: path.join(dir, key + '.img') };
  }

  /** Reads up to n bytes from the start of a file (first non-empty Telegram part). */
  async _readHead(parts, n) {
    const out = []; let got = 0;
    for (const part of parts || []) {
      const size = Math.max(0, Number(part && part.size) || 0);
      if (!size) continue;
      const end = Math.min(n - got, size) - 1;
      if (end < 0) break;
      for await (const buf of this.tg.readRange(part, 0, end)) {
        out.push(buf); got += buf.length;
        if (got >= n) break;
      }
      if (got >= n) break;
    }
    return Buffer.concat(out).subarray(0, n);
  }

  _saveCover(paths, meta, data) {
    try {
      fs.mkdirSync(paths.dir, { recursive: true });
      if (data) {
        const tmp = paths.img + '.tmp';
        fs.writeFileSync(tmp, data);
        fs.renameSync(tmp, paths.img);
      } else { try { fs.rmSync(paths.img, { force: true }); } catch {} }
      const tmp = paths.meta + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(meta));
      fs.renameSync(tmp, paths.meta);
    } catch (e) { this._logLocal('Could not cache cover:', e.message); }
  }

  /**
   * Finds cover art for an audio file:
   *   1. the picture embedded in the file (ID3v2 APIC in MP3, PICTURE block in FLAC) — read straight
   *      from the drive, so it works offline and with the encryption vault;
   *   2. otherwise an online catalogue lookup by artist/title (iTunes Search, then Deezer) through
   *      this._coverLookup.
   * The outcome is cached in <dataDir>/covers and re-used until the file changes. Concurrent calls
   * for the same path share one lookup. Returns { status: 'found', data, mime, source, ... } or
   * { status: 'none' } for any file type (images and videos just have no cover).
   */
  async coverFor(p, opts = {}) {
    const src = norm(p);
    const node = this.index.get(src);
    if (!node) throw Object.assign(new Error('File not found.'), { status: 404 });
    if (node.type !== 'file') throw Object.assign(new Error('Not a file.'), { status: 400 });
    if (!opts.refresh && this._coverInflight.has(src)) return this._coverInflight.get(src);
    const job = this._coverForNode(src, node, opts).finally(() => { if (this._coverInflight.get(src) === job) this._coverInflight.delete(src); });
    this._coverInflight.set(src, job);
    return job;
  }

  async _coverForNode(src, node, opts) {
    const name = baseOf(node.path);
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!COVER_AUDIO_EXT.has(ext)) return { status: 'none' }; // pictures, videos, documents: nothing to look up
    const paths = this._coverPaths(src);
    const stamp = `${node.size || 0}:${node.mtime || 0}`;
    let meta = null;
    try { meta = JSON.parse(fs.readFileSync(paths.meta, 'utf8')); } catch {}
    if (!opts.refresh && meta && meta.stamp === stamp) {
      if (meta.status === 'found') {
        try { return { status: 'found', data: fs.readFileSync(paths.img), mime: meta.mime, source: meta.source, artist: meta.artist || '', title: meta.title || '', album: meta.album || '' }; } catch {}
      } else if (meta.status === 'none' && Date.now() - (meta.at || 0) < COVER_MISS_TTL) {
        return { status: 'none' };
      }
    }

    let tags = null;
    if (ext === 'mp3' || ext === 'flac' || ext === 'm4a' || ext === 'm4b' || ext === 'mp4') {
      try {
        const first = (node.parts || []).find((pt) => pt && pt.size > 0);
        if (first) {
          // Telegram chunks are 1 MiB; an ID3 tag with a big picture can be larger, so read again
          // for the size the tag header declares.
          let head = await this._readHead([first], Math.min(first.size, 1024 * 1024));
          if (ext === 'mp3') {
            const need = id3TotalSize(head);
            if (need > head.length && need <= 16 * 1024 * 1024) head = await this._readHead([first], Math.min(first.size, need));
            tags = parseID3(head);
          } else if (ext === 'flac') tags = parseFLAC(head);
          else {
            tags = parseMP4(head);
            if (!tags && first.size > head.length) {
              // .m4a files often keep moov (with the cover and tags) after the audio: look at the end.
              const last = (node.parts || []).filter((pt) => pt && pt.size > 0).pop();
              let tail = await this._readTail(last, Math.min(last.size, 4 * 1024 * 1024));
              tags = parseMP4Tail(tail);
              // covr pictures are not size-capped by the parser's caller here: enforce COVER_MAX
              if (tags && tags.picture && tags.picture.data && tags.picture.data.length > COVER_MAX) tags.picture = null;
            }
          }
        }
      } catch (e) { this._logLocal('Cover: could not read tags of', name, '-', (e && (e.errorMessage || e.message)) || e); }
    }
    if (tags && tags.picture && tags.picture.data && tags.picture.data.length) {
      const mime = sniffImageMime(tags.picture.data);
      if (mime && tags.picture.data.length <= COVER_MAX) {
        const out = { stamp, status: 'found', mime, source: 'embedded', artist: tags.artist || '', title: tags.title || '', album: tags.album || '', at: Date.now() };
        this._saveCover(paths, out, tags.picture.data);
        return { status: 'found', data: tags.picture.data, mime, source: 'embedded', artist: out.artist, title: out.title, album: out.album };
      }
    }

    // No embedded picture: look the song up online. Tags give the best query; the file name is
    // the fallback ("01 - Artist - Title.mp3").
    const guess = parseTrackName(name);
    const want = {
      artist: (tags && tags.artist) || guess.artist,
      title: (tags && tags.title) || guess.title,
      album: (tags && tags.album) || guess.album,
    };
    let found = null;
    if (typeof this._coverLookup === 'function' && (want.artist || want.title)) {
      try { found = await this._coverLookup(want); } catch (e) { this._logLocal('Cover lookup failed for', name, '-', (e && e.message) || e); }
    }
    const data = found && found.data;
    const mime = data && data.length && data.length <= COVER_MAX ? sniffImageMime(data) : '';
    if (mime) {
      const out = { stamp, status: 'found', mime, source: found.source || 'online', artist: found.artist || want.artist, title: found.title || want.title, album: found.album || want.album, at: Date.now() };
      this._saveCover(paths, out, data);
      this._logLocal(`Cover found for ${name} (${out.source}).`);
      return { status: 'found', data, mime, source: out.source, artist: out.artist, title: out.title, album: out.album };
    }
    this._saveCover(paths, { stamp, status: 'none', at: Date.now() }, null);
    return { status: 'none' };
  }

  /**
   * HTTP handler for GET/HEAD /api/cover?path=…: 200 with the cover image, 204 when the song has no
   * cover (or the file is not audio), plus the same 401/403/404 rules as the file stream.
   */
  async coverFile(p, req, res, opts = {}) {
    this._ensureConnected();
    const src = norm(p);
    const node = this.index.get(src);
    if (!node) throw Object.assign(new Error('File not found.'), { status: 404 });
    if (node.type !== 'file') throw Object.assign(new Error('Not a file.'), { status: 400 });
    const needKey = (node.parts || []).some((pt) => pt && pt.cx);
    if (needKey && !(this.tg && this.tg.chave)) throw Object.assign(new Error('This file is encrypted. Unlock encryption in Settings first.'), { status: 403 });
    if (this._vaultLocked() && !needKey) throw Object.assign(new Error('Encryption is locked. Unlock it in Settings first.'), { status: 403 });
    const cover = await this.coverFor(src, opts);
    const base = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (cover.status !== 'found') {
      res.writeHead(204, { ...base, 'X-Cover': 'none' });
      res.end();
      return;
    }
    res.writeHead(200, {
      ...base,
      'Content-Type': cover.mime,
      'Content-Length': String(cover.data.length),
      'Content-Disposition': 'inline',
      'X-Cover': `${String(cover.source || 'online').replace(/[^a-z0-9-]/gi, '')}; artist="${encodeURIComponent(cover.artist || '')}"; title="${encodeURIComponent(cover.title || '')}"; album="${encodeURIComponent(cover.album || '')}"`,
    });
    if (req.method === 'HEAD') res.end(); else res.end(cover.data);
  }

  // ---------- logout / shutdown ----------
  async logout() {
    this.cancelQr();
    this._stopTimers();
    if (this.status === 'connected') await this.flushBackups().catch(() => {});
    this.stopResume();
    try { if (this.tg) { await this.tg.connect().catch(() => {}); await this.tg.logout(); await this.tg.disconnect(); } } catch {}
    this.config.session = '';
    this.config.channel = null;
    this.config.lastBackupMsgId = null;
    this.config.chaveCifra = '';
    this.saveConfig();
    if (this.tg) this.tg.chave = null;
    try { fs.rmSync(path.join(this.dataDir, 'indice.json'), { force: true }); } catch {}
    try { fs.rmSync(this._arqBase(), { force: true }); } catch {}
    try { fs.rmSync(path.join(this.dataDir, 'covers'), { recursive: true, force: true }); } catch {} // album art belongs to this account's library
    try { fs.rmSync(path.join(this.dataDir, 'tags'), { recursive: true, force: true }); } catch {} // so do the cached song tags
    this.index._reset();
    this.user = null; this.locked = false; this.qr = null; this.status = 'disconnected'; this.offline = false;
    this.lastError = '';
    this.log('Signed out.');
  }

  async shutdown() {
    this._stopping = true;
    this._stopTimers();
    clearTimeout(this._resumeTimer);
    await this.flushBackups().catch(() => {});
    try { this.index.saveNow(); } catch {}
    if (this.tg) await this.tg.disconnect().catch(() => {});
  }

  // ---------- UI state ----------
  state() {
    const s = this.index.stats();
    const cofre = this.index.meta && this.index.meta.cifra;
    return {
      version: VERSION,
      engineVersion: ENGINE_VERSION,
      status: this.status,
      offline: this.offline,
      user: this.user,
      hasApi: !!this._api(),
      apiId: this.config.apiId ? String(this.config.apiId) : '',
      phone: this.phone,
      channel: this.config.channel ? { title: this.config.channel.title || 'Tele2Drive' } : null,
      qr: this.qr,
      locked: !!this.locked || this._vaultLocked(),
      vault: { exists: !!cofre, unlocked: !!(this.tg && this.tg.chave), enabled: !!(this.tg && this.tg.chave) && !!(cofre) },
      stats: s,
      transfers: this.transfers.slice(0, 20),
      logs: this.logLines.slice(-60),
      lastError: this.lastError,
      remotos: this.listRemovedFolders(),
    };
  }
}

module.exports = { MobileEngine, normalizaTelefone, PART_SIZE, streamMime, parseRange, naturalCompare, songCompare, songKey, songParts, folderParts, musicFolders, folderMatch, folderDisc };
