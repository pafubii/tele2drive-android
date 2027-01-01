'use strict';
// Album art for the in-app player.
//
//  1. Pictures embedded in the audio file itself: ID3v2 APIC frames in MP3 files and the
//     PICTURE metadata block in FLAC files (parseID3 / parseFLAC) — no network involved.
//  2. When the file carries no picture: an online catalogue lookup by artist and title using the
//     public iTunes Search API first and Deezer second (lookupOnline). Both are free, need no key
//     and return a cover URL. The engine caches whatever is found on disk (see mobile-engine.js).
//
// Artist and title come from the file's tags when present, otherwise they are guessed from the
// file name (parseTrackName).

const https = require('https');

const MAX_ART_BYTES = 8 * 1024 * 1024; // cover images above this size are ignored
const MAX_JSON_BYTES = 512 * 1024;

/** Image type from the first bytes of a picture (never trust a tag or server MIME blindly). */
function sniffImageMime(buf) {
  if (!buf || buf.length < 4) return '';
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf[0] === 0x42 && buf[1] === 0x4D) return 'image/bmp';
  return '';
}

function cleanText(s) {
  return String(s || '').replace(/\u0000/g, ' ').replace(/\s+/g, ' ').trim();
}

// ───────────────────────── Track names ─────────────────────────

/**
 * Guesses artist / title from a file name:
 *   "01 - Artist - Title.mp3", "Artist - Title (Official Video).mp3", "Artist_-_Title.mp3",
 *   "01. Title.flac", "Title.mp3".
 */
function parseTrackName(fileName) {
  let s = String(fileName || '').replace(/\.[a-z0-9]{1,5}$/i, '');
  s = s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  // "Artist - Title" / "Artist - Album - 01 - Title" / "01 - Artist - Title" (spaced hyphen/dash)
  let parts = s.split(/\s+[-\u2013\u2014]\s+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 3 && /^(?:\d{1,3}|cd\s*\d+|\d{1,2}[-.]\d{1,3})$/i.test(parts[0])) parts.shift();
  let artist = '', title = '', album = '';
  if (parts.length >= 2) {
    artist = parts[0];
    title = parts[parts.length - 1];
    if (parts.length >= 3) {
      // middle fields are album / disc / track number ("Artist - Album - 03 - Title"); bare numbers are dropped
      album = parts.slice(1, -1).filter((x) => !/^(?:\d{1,3}|cd\s*\d+|\d{1,2}[-.]\d{1,3})$/i.test(x)).join(' - ');
    }
    if (/^\d{1,3}$/.test(artist)) artist = ''; // "01 - Title"
    else if (artist && title && title === artist) title = '';
  } else {
    title = s.replace(/^\d{1,3}\s*[.)\-]?\s+/, ''); // "01. Title" / "01 Title"
  }
  const stripNoise = (t) => String(t || '')
    .replace(/\s*[([{]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric[s]?)|lyrics?|audio|visuali[sz]er|hd|hq|4k|mv|m\/v|remaster(?:ed)?(?:\s*\d{4})?|radio edit|explicit|clean|full album)\s*[)\]}]/gi, '')
    .replace(/\s+/g, ' ').trim();
  return { artist: stripNoise(artist), title: stripNoise(title), album: stripNoise(album) };
}

// ───────────────────────── Embedded pictures / tags ─────────────────────────

function syncsafe(buf, off) {
  return ((buf[off] & 0x7f) << 21) | ((buf[off + 1] & 0x7f) << 14) | ((buf[off + 2] & 0x7f) << 7) | (buf[off + 3] & 0x7f);
}

function utf16be(buf) {
  const b = Buffer.from(buf.subarray(0, buf.length & ~1));
  for (let i = 0; i + 1 < b.length; i += 2) { const t = b[i]; b[i] = b[i + 1]; b[i + 1] = t; }
  return b.toString('utf16le');
}

/** Decodes an ID3 text payload (encoding byte + text) to a clean string. */
function decodeId3Text(data) {
  if (!data || !data.length) return '';
  const enc = data[0], body = data.subarray(1);
  let text = '';
  if (enc === 0) text = body.toString('latin1');
  else if (enc === 1) {
    if (body.length >= 2 && body[0] === 0xFE && body[1] === 0xFF) text = utf16be(body.subarray(2));
    else if (body.length >= 2 && body[0] === 0xFF && body[1] === 0xFE) text = body.subarray(2).toString('utf16le');
    else text = body.toString('utf16le');
  } else if (enc === 2) text = utf16be(body);
  else text = body.toString('utf8');
  return cleanText(text);
}

/** Skips a NUL-terminated string in the given ID3 encoding; returns the offset after the terminator. */
function skipTerminated(buf, start, enc) {
  if (enc === 1 || enc === 2) {
    for (let i = start; i + 1 < buf.length; i += 2) if (buf[i] === 0 && buf[i + 1] === 0) return i + 2;
    return buf.length;
  }
  const z = buf.indexOf(0, start);
  return z < 0 ? buf.length : z + 1;
}

/** Total size (header included) of an ID3v2 tag at the start of buf, or 0 when there is none. */
function id3TotalSize(buf) {
  if (!buf || buf.length < 10 || buf.subarray(0, 3).toString('latin1') !== 'ID3') return 0;
  const major = buf[3];
  if (major < 2 || major > 4) return 0;
  let size = 10 + syncsafe(buf, 6);
  if (buf[5] & 0x10) size += 10; // footer present
  return size;
}

function sameId(id, names) { return names.indexOf(id) >= 0; }

/** "3" / "03" / "3/12" -> 3 (0 when the text is not a track number). */
function parseTrackNo(text) {
  const m = /^\s*(\d{1,4})/.exec(String(text == null ? '' : text));
  return m ? Number(m[1]) || 0 : 0;
}

/**
 * Parses an ID3v2.2 / v2.3 / v2.4 tag: title, artist, album, track/disc numbers and the first
 * attached picture. `complete` is false when the buffer ended in the middle of a frame (more bytes
 * are needed to see the whole tag). Returns null when buf is not a tag.
 */
function parseID3(buf) {
  if (!buf || buf.length < 10 || buf.subarray(0, 3).toString('latin1') !== 'ID3') return null;
  const major = buf[3];
  if (major < 2 || major > 4) return null;
  const flags = buf[5];
  const total = id3TotalSize(buf);
  const end = Math.min(buf.length, total);
  let pos = 10;
  if ((flags & 0x40) && major >= 3) { // extended header
    if (major === 3) pos += 4 + buf.readUInt32BE(pos);
    else pos += syncsafe(buf, pos); // v2.4: the size includes itself
  }
  const out = { title: '', artist: '', album: '', albumArtist: '', track: 0, disc: 0, picture: null, complete: true };
  while (pos + 6 <= end) {
    if (buf[pos] === 0) break; // padding
    let id, fsize, hdr;
    if (major === 2) { // v2.2 frame header: id(3) + size(3)
      id = buf.subarray(pos, pos + 3).toString('latin1');
      fsize = (buf[pos + 3] << 16) | (buf[pos + 4] << 8) | buf[pos + 5];
      hdr = 6;
    } else {
      id = buf.subarray(pos, pos + 4).toString('latin1');
      fsize = major === 4 ? syncsafe(buf, pos + 4) : buf.readUInt32BE(pos + 4);
      hdr = 10;
    }
    if (!/^[A-Z0-9]{3,4}$/.test(id) || fsize <= 0) break;
    if (pos + hdr + fsize > end) break; // frame cut short by our read
    const body = buf.subarray(pos + hdr, pos + hdr + fsize);
    pos += hdr + fsize;
    if (sameId(id, ['TIT2', 'TT2'])) out.title = decodeId3Text(body);
    else if (sameId(id, ['TPE1', 'TP1'])) out.artist = decodeId3Text(body);
    else if (sameId(id, ['TPE2', 'TP2'])) out.albumArtist = decodeId3Text(body);
    else if (sameId(id, ['TALB', 'TAL'])) out.album = decodeId3Text(body);
    else if (sameId(id, ['TRCK', 'TRK'])) { if (!out.track) out.track = parseTrackNo(decodeId3Text(body)); }
    else if (sameId(id, ['TPOS', 'TPA'])) { if (!out.disc) out.disc = parseTrackNo(decodeId3Text(body)); }
    else if (!out.picture && sameId(id, ['APIC', 'PIC']) && body.length > 4) {
      const enc = body[0];
      let p = 1, mime = '';
      if (id === 'PIC') { // v2.2: 3-character image format (JPG/PNG/…)
        const fmt = body.subarray(1, 4).toString('latin1').toUpperCase();
        mime = fmt === 'JPG' ? 'image/jpeg' : fmt === 'PNG' ? 'image/png' : 'image/' + fmt.toLowerCase();
        p = 4;
      } else {
        const z = body.indexOf(0, p);
        if (z < 0) continue;
        mime = body.subarray(p, z).toString('latin1').trim().toLowerCase();
        p = z + 1;
      }
      p += 1; // picture type
      p = skipTerminated(body, p, enc); // description
      if (p < body.length) {
        const data = body.subarray(p);
        if (data.length > 0 && data.length <= MAX_ART_BYTES) out.picture = { mime: sniffImageMime(data) || mime, data };
      }
    }
  }
  out.complete = buf.length >= total; // false: our read stopped inside the tag
  return out;
}

/**
 * Parses the metadata blocks at the start of a FLAC file: VORBIS_COMMENT tags (title, artist,
 * album, track and disc numbers) and the PICTURE block. `complete` is false when the buffer ended
 * before the last metadata block or inside one. Returns null when buf is not FLAC.
 */
function parseFLAC(buf) {
  if (!buf || buf.length < 8 || buf.subarray(0, 4).toString('latin1') !== 'fLaC') return null;
  let pos = 4;
  const out = { title: '', artist: '', album: '', albumArtist: '', track: 0, disc: 0, picture: null, complete: false };
  while (pos + 4 <= buf.length) {
    const type = buf[pos] & 0x7f, last = (buf[pos] & 0x80) !== 0;
    const len = (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3];
    pos += 4;
    if (pos + len > buf.length) break; // block not fully in the buffer we read
    const b = buf.subarray(pos, pos + len);
    pos += len;
    if (last) out.complete = true;
    if (type === 4 && b.length >= 8) { // VORBIS_COMMENT: "KEY=value" entries, little-endian lengths
      let p = 0;
      const vlen = b.readUInt32LE(p); p += 4 + vlen;
      if (p + 4 <= b.length) {
        const n = b.readUInt32LE(p); p += 4;
        for (let i = 0; i < n && p + 4 <= b.length; i++) {
          const l = b.readUInt32LE(p); p += 4;
          if (p + l > b.length) break;
          const s = b.subarray(p, p + l).toString('utf8'); p += l;
          const eq = s.indexOf('=');
          if (eq < 0) continue;
          const k = s.slice(0, eq).trim().toUpperCase(), raw = s.slice(eq + 1), v = cleanText(raw);
          if (k === 'TITLE' && !out.title) out.title = v;
          else if (k === 'ARTIST' && !out.artist) out.artist = v;
          else if (k === 'ALBUMARTIST' && !out.albumArtist) out.albumArtist = v;
          else if (k === 'ALBUM' && !out.album) out.album = v;
          else if (k === 'TRACKNUMBER' && !out.track) { if (parseTrackNo(raw)) out.track = parseTrackNo(raw); }
          else if (k === 'DISCNUMBER' && !out.disc) { if (parseTrackNo(raw)) out.disc = parseTrackNo(raw); }
        }
      }
    } else if (type === 6 && !out.picture && b.length >= 32) { // PICTURE
      let p = 4; // picture type
      const ml = b.readUInt32BE(p); p += 4;
      if (p + ml + 4 > b.length) { if (last) break; continue; }
      const mime = b.subarray(p, p + ml).toString('latin1').trim().toLowerCase(); p += ml;
      const dl = b.readUInt32BE(p); p += 4 + dl; // description
      p += 16; // width, height, colour depth, palette colours
      if (p + 4 <= b.length) {
        const pl = b.readUInt32BE(p); p += 4;
        if (pl > 0 && pl <= MAX_ART_BYTES && p + pl <= b.length) {
          const data = b.subarray(p, p + pl);
          out.picture = { mime: sniffImageMime(data) || mime, data };
        }
      }
    }
    if (last) break;
  }
  return out;
}

// ───────────────────────── MP4 / M4A tags ─────────────────────────
// MP4 audio (.m4a/.m4b/.mp4) keeps its metadata in a tree of "atoms": moov > udta > meta > ilst,
// where each entry is a ©nam (title), ©ART (artist), aART (album artist), ©alb (album), trkn
// (track number) or disk (disc number) box holding a "data" box, and covr holds the cover picture.

/** The atoms between start and end (size + 4-character type; size 1 = 64-bit size, 0 = to the end). */
function mp4Atoms(buf, start, end) {
  const out = [];
  let p = start;
  while (p + 8 <= end) {
    let size = buf.readUInt32BE(p);
    const type = buf.subarray(p + 4, p + 8).toString('latin1');
    let hdr = 8;
    if (size === 1) {
      if (p + 16 > end) break;
      size = buf.readUInt32BE(p + 8) * 4294967296 + buf.readUInt32BE(p + 12);
      hdr = 16;
    } else if (size === 0) size = end - p;
    if (size < hdr) break; // corrupt size: stop rather than loop forever
    if (p + size > end) { out.push({ type, body: p + hdr, end, partial: true }); break; }
    out.push({ type, body: p + hdr, end: p + size, partial: false });
    p += size;
  }
  return out;
}

/** Reads the ilst metadata inside moov (body/end cover the moov payload). */
function mp4MoovTags(buf, body, end) {
  const out = { title: '', artist: '', album: '', albumArtist: '', track: 0, disc: 0, picture: null, complete: true };
  const inside = mp4Atoms(buf, body, end);
  const udta = inside.find((a) => a.type === 'udta');
  if (!udta) return out;
  const meta = mp4Atoms(buf, udta.body, udta.end).find((a) => a.type === 'meta');
  if (!meta) return out;
  // "meta" is a full box: 4 bytes of version/flags before its children (some writers omit them).
  let kids = mp4Atoms(buf, meta.body + 4, meta.end);
  if (!kids.some((a) => a.type === 'ilst')) kids = mp4Atoms(buf, meta.body, meta.end);
  const ilst = kids.find((a) => a.type === 'ilst');
  if (!ilst) return out;
  for (const item of mp4Atoms(buf, ilst.body, ilst.end)) {
    const data = mp4Atoms(buf, item.body, item.end).find((a) => a.type === 'data');
    if (!data || data.end - data.body < 8) continue;
    const kind = buf.readUInt32BE(data.body) & 0xffffff; // 1 = UTF-8 text, 13 = JPEG, 14 = PNG, 0 = binary
    const payload = buf.subarray(data.body + 8, data.end);
    if (item.type === '\u00a9nam') out.title = cleanText(payload.toString('utf8'));
    else if (item.type === '\u00a9ART') out.artist = cleanText(payload.toString('utf8'));
    else if (item.type === 'aART') out.albumArtist = cleanText(payload.toString('utf8'));
    else if (item.type === '\u00a9alb') out.album = cleanText(payload.toString('utf8'));
    else if (item.type === 'trkn' && payload.length >= 4) out.track = payload.readUInt16BE(2) || out.track;
    else if (item.type === 'disk' && payload.length >= 4) out.disc = payload.readUInt16BE(2) || out.disc;
    else if (!out.picture && item.type === 'covr' && payload.length > 0 && payload.length <= MAX_ART_BYTES) {
      const mime = sniffImageMime(payload) || (kind === 14 ? 'image/png' : kind === 13 ? 'image/jpeg' : '');
      if (mime) out.picture = { mime, data: payload };
    }
  }
  return out;
}

/**
 * Parses MP4 audio tags from the start of a file (moov before mdat). Returns null when the buffer
 * does not begin with an MP4 atom or holds no complete moov atom.
 */
function parseMP4(buf) {
  if (!buf || buf.length < 16) return null;
  const top = mp4Atoms(buf, 0, buf.length);
  const first = top[0];
  if (!first || ['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip', 'styp'].indexOf(first.type) < 0) return null;
  const moov = top.find((a) => a.type === 'moov' && !a.partial);
  if (!moov) return null;
  return mp4MoovTags(buf, moov.body, moov.end);
}

/**
 * Parses MP4 audio tags from a buffer cut from the END of a file (many .m4a files keep moov after
 * the audio data): looks for a "moov" atom anywhere in buf and reads what is inside it.
 */
function parseMP4Tail(buf) {
  if (!buf || buf.length < 16) return null;
  for (let i = 4; i + 8 <= buf.length; i++) {
    if (buf[i] !== 0x6d || buf[i + 1] !== 0x6f || buf[i + 2] !== 0x6f || buf[i + 3] !== 0x76) continue; // "moov"
    const size = buf.readUInt32BE(i - 4);
    if (size < 8) continue;
    const body = i + 4; // "moov" is 8 bytes of header, so the body starts at i + 4
    const end = Math.min(buf.length, i - 4 + size);
    if (body >= end) continue;
    return mp4MoovTags(buf, body, end);
  }
  return null;
}

// ───────────────────────── Online lookup ─────────────────────────

function httpGet(url, opts = {}) {
  const timeout = opts.timeout || 8000, maxBytes = opts.maxBytes || MAX_JSON_BYTES, redirects = opts.redirects === undefined ? 3 : opts.redirects;
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (err, val) => { if (done) return; done = true; if (err) reject(err); else resolve(val); };
    let req;
    try {
      req = https.get(url, { headers: { 'User-Agent': 'Tele2Drive-Android', Accept: '*/*' } }, (res) => {
        const code = res.statusCode || 0;
        if (code >= 300 && code < 400 && res.headers.location && redirects > 0) {
          res.resume();
          let next;
          try { next = new URL(res.headers.location, url).toString(); } catch { finish(new Error('Bad redirect')); return; }
          httpGet(next, { ...opts, redirects: redirects - 1 }).then((v) => finish(null, v), (e) => finish(e));
          return;
        }
        if (code !== 200) { res.resume(); finish(new Error('HTTP ' + code)); return; }
        const chunks = []; let len = 0;
        res.on('data', (c) => {
          len += c.length;
          if (len > maxBytes) { res.destroy(); finish(new Error('Response too large')); return; }
          chunks.push(c);
        });
        res.on('end', () => finish(null, Buffer.concat(chunks)));
        res.on('error', (e) => finish(e));
      });
    } catch (e) { finish(e); return; }
    req.setTimeout(timeout, () => req.destroy(new Error('Request timed out')));
    req.on('error', (e) => finish(e));
  });
}

// Characters that never belong to a word: control characters/whitespace, ASCII punctuation and
// symbols, Latin-1 punctuation and symbols (× ÷), general punctuation (dashes, quotes, …),
// arrows/math/symbols, CJK radicals and punctuation, variation selectors, full-width punctuation
// and surrogates (emoji and other astral characters). Everything else — the letters and digits of
// any script — is kept as part of a word.
//
// Why not the shorter /[^\p{L}\p{N}]+/gu? Unicode property escapes need ICU data, which the V8
// build inside nodejs-mobile does not have: the literal then fails to COMPILE ("Invalid property
// name in character class"), which is a SyntaxError for the whole file and stops the engine from
// loading at all. Keep this file free of \p{…} / \P{…} (test-all.js checks for it).
const WORD_SEP = /[\u0000-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u00bf\u00d7\u00f7\u2000-\u206f\u2190-\u303f\ud800-\udfff\ufe00-\ufe6f\ufeff\uff00-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]+/g;

/** Lower-case words only, for loose comparisons ("Don't Stop" == "dont stop"). */
function wordsOf(s) {
  let t;
  try { t = String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, ''); }
  catch { t = String(s || '').toLowerCase(); } // normalize() unavailable: accents are not stripped
  return t.replace(WORD_SEP, ' ').trim().split(' ').filter(Boolean);
}

/** How well a catalogue result matches what was asked for. 0 means "not this song". */
function matchScore(cand, want) {
  const wt = wordsOf(want.title), wa = wordsOf(want.artist);
  const ct = wordsOf(cand.title), ca = wordsOf(cand.artist);
  const wts = wt.join(' '), cts = ct.join(' '), was = wa.join(' '), cas = ca.join(' ');
  let score = 0;
  if (wts && cts) {
    if (cts === wts) score += 4;
    else if (cts.includes(wts) || wts.includes(cts)) score += 2.5;
    else {
      const set = new Set(wt);
      const hit = ct.filter((w) => set.has(w)).length;
      score += Math.min(hit, 4) * 0.25;
    }
  }
  if (was && cas) {
    if (cas === was || cas.startsWith(was) || cas.includes(was)) score += 3;
    else {
      const set = new Set(wa);
      const hit = ca.filter((w) => set.has(w)).length;
      score += Math.min(hit, 3) * 0.5;
    }
  }
  return score;
}

function pickBest(cands, want) {
  let best = null, bestScore = 0;
  for (const c of cands) {
    if (!c || !c.art) continue;
    const s = matchScore(c, want);
    if (s > bestScore) { best = c; bestScore = s; }
  }
  // With an artist, some artist or title overlap is enough; a bare title needs a real title match.
  const min = want.artist ? 1 : 2;
  return best && bestScore >= min ? best : null;
}

function upgradeItunesArt(url) {
  // artworkUrl100 is a 100 px thumbnail on the same CDN; 600x600bb is the usual larger version.
  return String(url || '').replace(/\/\d+x\d+(?:bb)?(-\d+)?\.(jpe?g|png|webp)/i, '/600x600bb$1.$2');
}

/**
 * Looks a song up in public catalogues: iTunes Search API first, Deezer second.
 * Returns { data, mime, source, artist, title, album } with the cover image bytes, or null.
 * `deps.httpGet(url, { maxBytes, timeout }) -> Promise<Buffer>` can be replaced in tests.
 */
async function lookupOnline(track, deps = {}) {
  const get = deps.httpGet || httpGet;
  const artist = cleanText(track && track.artist), title = cleanText(track && track.title);
  if (!title && !artist) return null;
  const want = { artist, title };
  const term = [artist, title].filter(Boolean).join(' ');

  const fromItunes = async () => {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=10`;
    const json = JSON.parse((await get(url, { maxBytes: MAX_JSON_BYTES })).toString('utf8'));
    const cands = (json && Array.isArray(json.results) ? json.results : [])
      .filter((r) => r && (r.artworkUrl100 || r.artworkUrl60))
      .map((r) => ({ artist: r.artistName || '', title: r.trackName || '', album: r.collectionName || '', art: upgradeItunesArt(r.artworkUrl100 || r.artworkUrl60), source: 'itunes' }));
    return pickBest(cands, want);
  };
  const fromDeezer = async () => {
    const q = [artist ? `artist:"${artist}"` : '', title ? `track:"${title}"` : ''].filter(Boolean).join(' ') || term;
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=10`;
    const json = JSON.parse((await get(url, { maxBytes: MAX_JSON_BYTES })).toString('utf8'));
    const cands = (json && Array.isArray(json.data) ? json.data : [])
      .map((r) => ({ artist: (r.artist && r.artist.name) || '', title: r.title || '', album: (r.album && r.album.title) || '', art: (r.album && (r.album.cover_xl || r.album.cover_big || r.album.cover_medium)) || '', source: 'deezer' }));
    return pickBest(cands, want);
  };

  for (const find of [fromItunes, fromDeezer]) {
    let hit = null;
    try { hit = await find(); } catch { hit = null; }
    if (!hit) continue;
    try {
      const data = await get(hit.art, { maxBytes: MAX_ART_BYTES, timeout: 10000 });
      const mime = sniffImageMime(data);
      if (mime && data.length > 0) return { data, mime, source: hit.source, artist: hit.artist, title: hit.title, album: hit.album };
    } catch { /* try the next catalogue */ }
  }
  return null;
}

module.exports = { parseTrackName, parseID3, parseFLAC, parseMP4, parseMP4Tail, id3TotalSize, sniffImageMime, lookupOnline, matchScore, httpGet, MAX_ART_BYTES };
