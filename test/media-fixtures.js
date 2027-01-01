'use strict';
/* Tiny, real media fixtures built in memory for the offline tests (no binary files in the repo):
   PNG images, MP3 files with an ID3v2.2/v2.3/v2.4 tag (text frames + APIC cover) and FLAC files
   with VORBIS_COMMENT + PICTURE metadata blocks. Audio "frames" after the tags are filler bytes:
   the tests only exercise tag/cover parsing and HTTP delivery, not audio decoding. */
const zlib = require('zlib');

// ───────── PNG ─────────
let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = [];
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** A valid 8-bit RGB PNG of the given size and colour (decodable by any browser/image library). */
function png(w, h, rgb = [42, 171, 238]) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td), 0);
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; // bit depth 8, colour type 2 (RGB)
  const stride = 1 + w * 3;
  const raw = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * stride + 1 + x * 3;
      raw[o] = (rgb[0] + x * 3 + y) & 255; raw[o + 1] = (rgb[1] + y * 2) & 255; raw[o + 2] = (rgb[2] + x) & 255;
    }
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ───────── ID3v2 ─────────
function syncsafe(n) { return [(n >>> 21) & 0x7F, (n >>> 14) & 0x7F, (n >>> 7) & 0x7F, n & 0x7F]; }
function encText(text, enc) {
  if (enc === 0) return Buffer.from(String(text), 'latin1');
  if (enc === 1) { const b = Buffer.from('\uFEFF' + text, 'utf16le'); return b; } // little-endian with BOM
  if (enc === 2) { const le = Buffer.from(String(text), 'utf16le'); for (let i = 0; i + 1 < le.length; i += 2) { const t = le[i]; le[i] = le[i + 1]; le[i + 1] = t; } return le; }
  return Buffer.from(String(text), 'utf8');
}
function textFrame(id, text, major, enc) { return { id, body: Buffer.concat([Buffer.from([enc]), encText(text, enc)]) }; }
function apicFrame(picture, mime, major, enc) {
  if (major === 2) return { id: 'PIC', body: Buffer.concat([Buffer.from([0]), Buffer.from(mime === 'image/png' ? 'PNG' : 'JPG', 'latin1'), Buffer.from([3, 0]), picture]) };
  return { id: 'APIC', body: Buffer.concat([Buffer.from([0]), Buffer.from(mime + '\0', 'latin1'), Buffer.from([3, 0]), picture]) }; // enc latin1, mime, type 3 (front cover), empty description
}
function buildTag(major, frames) {
  const parts = [];
  for (const f of frames) {
    if (major === 2) { const h = Buffer.alloc(6); h.write(f.id, 0, 'latin1'); h[3] = (f.body.length >>> 16) & 255; h[4] = (f.body.length >>> 8) & 255; h[5] = f.body.length & 255; parts.push(h, f.body); }
    else if (major === 3) { const h = Buffer.alloc(10); h.write(f.id, 0, 'latin1'); h.writeUInt32BE(f.body.length, 4); parts.push(h, f.body); }
    else { const h = Buffer.alloc(10); h.write(f.id, 0, 'latin1'); Buffer.from(syncsafe(f.body.length)).copy(h, 4); parts.push(h, f.body); }
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(10); head.write('ID3', 0, 'latin1'); head[3] = major; head[4] = 0; head[5] = 0; Buffer.from(syncsafe(body.length)).copy(head, 6);
  return Buffer.concat([head, body]);
}

/**
 * Builds an ID3v2 tag. opts: { major = 3, enc = 0, title, artist, album, albumArtist, track, disc,
 * picture, picMime = 'image/png' } — track / disc are written as "n" or "n/total" strings ("3/12").
 */
function id3Tag(opts = {}) {
  const major = opts.major || 3, enc = opts.enc === undefined ? 0 : opts.enc;
  const frames = [];
  if (opts.title) frames.push(textFrame(major === 2 ? 'TT2' : 'TIT2', opts.title, major, enc));
  if (opts.artist) frames.push(textFrame(major === 2 ? 'TP1' : 'TPE1', opts.artist, major, enc));
  if (opts.album) frames.push(textFrame(major === 2 ? 'TAL' : 'TALB', opts.album, major, enc));
  if (opts.albumArtist) frames.push(textFrame(major === 2 ? 'TP2' : 'TPE2', opts.albumArtist, major, enc));
  if (opts.track) frames.push(textFrame(major === 2 ? 'TRK' : 'TRCK', String(opts.track), major, enc));
  if (opts.disc) frames.push(textFrame(major === 2 ? 'TPA' : 'TPOS', String(opts.disc), major, enc));
  if (opts.picture) frames.push(apicFrame(opts.picture, opts.picMime || 'image/png', major, enc));
  return buildTag(major, frames);
}

function filler(n, seed = 1) {
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i++) b[i] = (i * 37 + (i >> 8) * 11 + seed * 101 + 7) & 255;
  return b;
}

/** An "MP3" = optional ID3v2 tag + filler bytes. */
function mp3({ tag, bytes = 20000, seed = 1 } = {}) {
  return tag ? Buffer.concat([tag, filler(bytes, seed)]) : filler(bytes, seed);
}

// ───────── FLAC ─────────
function flacBlock(type, data, last) {
  const h = Buffer.alloc(4); h[0] = (last ? 0x80 : 0) | (type & 0x7F); h[1] = (data.length >>> 16) & 255; h[2] = (data.length >>> 8) & 255; h[3] = data.length & 255;
  return Buffer.concat([h, data]);
}
/**
 * Builds a FLAC stream: STREAMINFO (zeroed), optional VORBIS_COMMENT with TITLE/ARTIST/ALBUM/
 * ALBUMARTIST/TRACKNUMBER/DISCNUMBER and an optional PICTURE block, followed by filler bytes.
 */
function flac({ title, artist, album, albumArtist, track, disc, picture, picMime = 'image/png', bytes = 20000, seed = 2 } = {}) {
  const blocks = [];
  blocks.push(flacBlock(0, Buffer.alloc(34), false));
  const comments = [];
  if (title) comments.push('TITLE=' + title);
  if (artist) comments.push('ARTIST=' + artist);
  if (album) comments.push('ALBUM=' + album);
  if (albumArtist) comments.push('ALBUMARTIST=' + albumArtist);
  if (track) comments.push('TRACKNUMBER=' + track);
  if (disc) comments.push('DISCNUMBER=' + disc);
  if (comments.length) {
    const vendor = Buffer.from('test', 'utf8');
    const parts = [Buffer.alloc(4), vendor, Buffer.alloc(4)];
    parts[0].writeUInt32LE(vendor.length, 0); parts[2].writeUInt32LE(comments.length, 0);
    for (const c of comments) { const b = Buffer.from(c, 'utf8'); const l = Buffer.alloc(4); l.writeUInt32LE(b.length, 0); parts.push(l, b); }
    blocks.push(flacBlock(4, Buffer.concat(parts), false));
  }
  if (picture) {
    const mime = Buffer.from(picMime, 'latin1');
    const head = Buffer.alloc(4 + 4 + mime.length + 4 + 16 + 4);
    let p = 0; head.writeUInt32BE(3, p); p += 4; // picture type: front cover
    head.writeUInt32BE(mime.length, p); p += 4; mime.copy(head, p); p += mime.length;
    head.writeUInt32BE(0, p); p += 4; // description length 0
    p += 16; // width, height, depth, colours (unknown/0)
    head.writeUInt32BE(picture.length, p);
    blocks.push(flacBlock(6, Buffer.concat([head, picture]), false));
  }
  // mark the last metadata block (the "last" flag is the high bit of its header)
  blocks[blocks.length - 1] = Buffer.from(blocks[blocks.length - 1]);
  blocks[blocks.length - 1][0] |= 0x80;
  return Buffer.concat([Buffer.from('fLaC', 'latin1'), ...blocks, filler(bytes, seed)]);
}

// ───────── MP4 / M4A ─────────
/** One MP4 box: 4-byte big-endian size + 4-character type + payload(s). */
function box(type, ...payloads) {
  const body = Buffer.concat(payloads.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
  const h = Buffer.alloc(8);
  h.writeUInt32BE(body.length + 8, 0);
  h.write(type, 4, 'latin1');
  return Buffer.concat([h, body]);
}
/** The "data" box inside an ilst entry: version/flags (kind: 1 text, 13 jpeg, 14 png, 0 binary), locale, payload. */
function dataBox(payload, kind = 1) {
  const h = Buffer.alloc(8);
  h.writeUInt32BE(kind, 0);
  return box('data', h, payload);
}

/**
 * Builds an M4A file: ftyp + moov (udta > meta > ilst with title/artist/album/album artist/track
 * number/disc number/cover) + mdat filler. opts: { title, artist, album, albumArtist, track, disc,
 * total, picture, picMime = 'image/png', moovAtEnd = false, bytes = 20000, seed = 3 }.
 */
function m4a(opts = {}) {
  const ilst = [];
  if (opts.title) ilst.push(box('\u00a9nam', dataBox(Buffer.from(opts.title, 'utf8'))));
  if (opts.artist) ilst.push(box('\u00a9ART', dataBox(Buffer.from(opts.artist, 'utf8'))));
  if (opts.albumArtist) ilst.push(box('aART', dataBox(Buffer.from(opts.albumArtist, 'utf8'))));
  if (opts.album) ilst.push(box('\u00a9alb', dataBox(Buffer.from(opts.album, 'utf8'))));
  if (opts.track) {
    const p = Buffer.alloc(8); p.writeUInt16BE(opts.track, 2); if (opts.total) p.writeUInt16BE(opts.total, 4);
    ilst.push(box('trkn', dataBox(p, 0)));
  }
  if (opts.disc) {
    const p = Buffer.alloc(6); p.writeUInt16BE(opts.disc, 2);
    ilst.push(box('disk', dataBox(p, 0)));
  }
  if (opts.picture) ilst.push(box('covr', dataBox(opts.picture, opts.picMime === 'image/jpeg' ? 13 : 14)));
  const hdlr = box('hdlr', Buffer.alloc(8), Buffer.from('mdirappl', 'latin1'), Buffer.alloc(12));
  const meta = box('meta', Buffer.alloc(4), hdlr, box('ilst', ...ilst));
  const moov = box('moov', box('mvhd', Buffer.alloc(100)), box('udta', meta));
  const ftyp = box('ftyp', Buffer.from('M4A \0\0\0\0M4A mp42isom', 'latin1'));
  const mdat = box('mdat', filler(opts.bytes === undefined ? 20000 : opts.bytes, opts.seed || 3));
  return opts.moovAtEnd ? Buffer.concat([ftyp, mdat, moov]) : Buffer.concat([ftyp, moov, mdat]);
}

module.exports = { png, id3Tag, mp3, flac, m4a, filler };
