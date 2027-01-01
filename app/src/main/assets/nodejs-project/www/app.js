'use strict';
/* Tele2Drive Android companion — UI controller. Talks only to the local Node backend. */

// ───────────────────────── Icons ─────────────────────────
const ICONS = {
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h4.2l2 2.2h6.8A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L5 20"/>',
  video: '<rect x="3" y="5" width="13" height="14" rx="3"/><path d="m16 10 5-3v10l-5-3z"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  archive: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M10 5v3m4-3v3m-4 3h4m-4 3h4m-4 3h4"/>',
  apk: '<path d="M7 8h10v6a5 5 0 0 1-10 0z"/><path d="m7.5 5 1.3 2.2M16.5 5l-1.3 2.2M9.5 11.5h.01M14.5 11.5h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  download: '<path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5M4 20h16"/>',
  play: '<path d="M7 4.8v14.4a.8.8 0 0 0 1.2.7l12-7.2a.8.8 0 0 0 0-1.4l-12-7.2a.8.8 0 0 0-1.2.7z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  skipBack: '<path d="M19 5.6v12.8L9.5 12z" fill="currentColor" stroke="none"/><path d="M5.5 5v14"/>',
  skipForward: '<path d="M5 5.6v12.8L14.5 12z" fill="currentColor" stroke="none"/><path d="M18.5 5v14"/>',
  upload: '<path d="M12 21V9m0 0 4.5 4.5M12 9l-4.5 4.5M4 4h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  chevronLeft: '<path d="m15 5-7 7 7 7"/>',
  chevronRight: '<path d="m9 5 7 7-7 7"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
  folderPlus: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h4.2l2 2.2h6.8A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><path d="M12 11v5m-2.5-2.5h5"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.4L4 8m0-5v5h5M4 13a8 8 0 0 0 14.6 4.4L20 16m0 5v-5h-5"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7m-8 0 1 13h8l1-13M10 11v5.5m4-5.5v5.5"/>',
  edit: '<path d="m4 20 4.2-1L19 8.2a2.2 2.2 0 0 0-3.2-3.2L5 15.8z"/><path d="m14.5 6.5 3 3"/>',
  logout: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4m4-4H9"/>',
  shield: '<path d="M12 3 5 6v5c0 4.4 2.8 8.2 7 10 4.2-1.8 7-5.6 7-10V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  restore: '<path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5M4 4v4.5h4.5"/><path d="M12 8v4.5l3 1.8"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-3 3 2.5 2.5M14 6l2 2"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20.5 14v.01M20.5 20.5v.01M14 20.5h3M20.5 17.5h-3"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="m3 3 18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-2.8 3.6M6.5 7.7A16 16 0 0 0 2.5 12S6 18 12 18c1.4 0 2.7-.3 3.9-.8M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  wifiOff: '<path d="m3 3 18 18M8.5 13.5a5 5 0 0 1 7 0M5 10a10 10 0 0 1 3.2-2.2M12 5c2.8 0 5.3 1.1 7 2.9M10.2 17.3a2.6 2.6 0 0 1 3.6 0M12 20.5h.01"/>',
  transfer: '<path d="M7 4v14m0 0-3.5-3.5M7 18l3.5-3.5M17 20V6m0 0-3.5 3.5M17 6l3.5 3.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 3.5 2.8 19.5h18.4z"/><path d="M12 9.5v4.5m0 3h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.5l3.5 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.7-8.9A6 6 0 0 1 18 10a4.2 4.2 0 0 1-.5 8.5z"/>',
  arrowUp: '<path d="M12 19V5m0 0-6 6m6-6 6 6"/>',
};
function ic(name, size = 22, stroke = 1.8) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.file}</svg>`;
}

// ───────────────────────── State / helpers ─────────────────────────
const $ = (id) => document.getElementById(id);
const S = {
  token: '', state: null, path: '/', listing: null, view: 'files',
  search: '', searchResults: null, listSeq: 0, loadingList: false,
  authTab: 'phone', authErr: '', authKey: '', phoneForm: false, forceKeyForm: false,
  lastStatus: '', prevLocked: null, transferTick: 0,
  uploadQueue: [], uploadRunning: false, uploadJobSeq: 0,
  dialog: null, sheetOpen: false, modalOpen: false, player: null, photo: null,
  settingsSig: '', toastTimer: null, pollFails: 0, connectedAt: 0,
};
const enc = encodeURIComponent;
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function normPath(p) {
  const out = [];
  for (const s of String(p || '/').replace(/\\/g, '/').split('/')) {
    if (!s || s === '.') continue;
    if (s === '..') out.pop(); else out.push(s);
  }
  return '/' + out.join('/');
}
function parentOf(p) { const n = normPath(p); const i = n.lastIndexOf('/'); return i <= 0 ? '/' : n.slice(0, i); }
function baseOf(p) { const n = normPath(p); return n.slice(n.lastIndexOf('/') + 1); }
function formatBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  const digits = n >= 100 ? 0 : n >= 10 ? 1 : 2;
  return `${n.toFixed(digits).replace(/\.0+$/, '')} ${u[i]}`;
}
function formatDate(ms) {
  if (!ms) return '';
  try { return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return ''; }
}
function kindOf(name) {
  const ext = (String(name).split('.').pop() || '').toLowerCase();
  if (/^(jpe?g|png|gif|webp|bmp|heic|heif|tiff?|svg|ico|raw|psd)$/.test(ext)) return 'image';
  if (/^(mp4|mkv|avi|mov|wmv|flv|webm|m4v|3gp|ts|mts|m2ts|mpg|mpeg)$/.test(ext)) return 'video';
  if (/^(mp3|wav|flac|aac|ogg|oga|opus|m4a|wma|aiff?|mid|midi)$/.test(ext)) return 'audio';
  if (/^(pdf|docx?|xlsx?|pptx?|txt|rtf|odt|ods|odp|csv|epub|md|json|xml|html?|srt|ass)$/.test(ext)) return 'doc';
  if (/^(zip|rar|7z|tar|gz|tgz|bz2|xz|zst|iso|img|cab)$/.test(ext)) return 'archive';
  if (/^(apk|apks|xapk|apkm|aab)$/.test(ext)) return 'apk';
  return 'other';
}
const KIND_ICON = { folder: 'folder', image: 'image', video: 'video', audio: 'music', doc: 'doc', archive: 'archive', apk: 'apk', other: 'file' };
function kindClass(kind) { return kind === 'audio' ? 'ic-audio' : kind === 'doc' ? 'ic-doc' : kind === 'other' ? 'ic-other' : `ic-${kind}`; }
function kindIcon(kind) { return KIND_ICON[kind] || 'file'; }

function toast(msg, isErr) {
  const el = $('toast');
  clearTimeout(S.toastTimer);
  el.textContent = String(msg || '');
  el.className = 'toast' + (isErr ? ' err' : '');
  clearTimeout(S.toastTimer);
  S.toastTimer = setTimeout(() => el.classList.add('hidden'), isErr ? 4200 : 2600);
}
function busy(on, text) {
  const el = $('busyOverlay');
  if (on) { $('busyText').textContent = text || 'Working…'; el.classList.remove('hidden'); }
  else el.classList.add('hidden');
}

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: { 'x-t2d-token': S.token }, cache: 'no-store' };
  if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  let res;
  try { res = await fetch('/api' + path, init); }
  catch (e) { throw new Error('The local Tele2Drive service is not responding.'); }
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status === 401) throw new Error('Session token expired. Reopen the app.');
  if (!res.ok) { const err = new Error(data.error || `Request failed (${res.status})`); err.status = res.status; throw err; }
  return data;
}
function applyReturnedState(out) {
  if (out && out.state) S.state = out.state;
}

// ───────────────────────── Static icons ─────────────────────────
function initIcons() {
  $('searchIcon').innerHTML = ic('search', 20);
  $('searchClear').innerHTML = ic('x', 19);
  $('upBtn').innerHTML = ic('chevronLeft', 20);
  $('fabIcon').innerHTML = ic('plus', 28, 2.2);
  $('emptyUploadIcon').innerHTML = ic('upload', 19);
  $('emptyFolderIcon').innerHTML = ic('folderPlus', 19);
  $('emptyArt').innerHTML = ic('folder', 50, 1.5);
  $('lockBadge').innerHTML = ic('lock', 34, 1.7);
  $('transfersRefresh').innerHTML = ic('refresh', 20);
  $('modalIcon').innerHTML = ic('info', 28);
  $('playerClose').innerHTML = ic('x', 22);
  $('playerDownload').innerHTML = ic('download', 21);
  $('photoClose').innerHTML = ic('x', 22);
  $('photoDownload').innerHTML = ic('download', 21);
  $('photoPrev').innerHTML = ic('chevronLeft', 24);
  $('photoNext').innerHTML = ic('chevronRight', 24);
  document.querySelectorAll('.nav-ic').forEach((el) => { el.innerHTML = ic(el.dataset.ic, 23); });
  document.querySelectorAll('.eye[data-eye]').forEach((b) => { b.innerHTML = ic('eye', 20); });
}
function setEyeIcons() {
  $('#inlineVaultPassword')?.closest('.field')?.querySelector('.eye')?.insertAdjacentHTML('afterbegin', '');
  const inlineEye = document.querySelector('.eye[data-eye="inlineVaultPassword"]');
  if (inlineEye) inlineEye.innerHTML = ic('eye', 20);
  $('modalEye').innerHTML = ic('eye', 20);
}

// ───────────────────────── Auth screen ─────────────────────────
function setAuthError(msg) {
  S.authErr = msg || '';
  const el = document.querySelector('#authCard .form-error');
  if (el) { el.textContent = S.authErr; el.classList.toggle('hidden', !S.authErr); }
}
function authTemplate() {
  const st = S.state;
  if (!st) return { key: 'null', html: '<div class="center-box"><div class="big-spinner"></div><h3>Starting…</h3></div>' };
  const status = st.status;
  const err = `<div class="form-error ${S.authErr ? '' : 'hidden'}">${esc(S.authErr)}</div>`;
  const steps = (n) => `<div class="auth-steps"><i class="${n >= 1 ? 'on' : ''}"></i><i class="${n >= 2 ? 'on' : ''}"></i><i class="${n >= 3 ? 'on' : ''}"></i></div>`;

  if (status === 'connecting') {
    const h = `<div class="center-box">${st.offline ? `<div class="lock-badge" style="background:rgba(255,180,84,.12);color:#ffc16d;border-color:rgba(255,180,84,.2)">${ic('wifiOff', 32)}</div><h3>Can't reach Telegram</h3><p>Check your connection. Tele2Drive keeps retrying automatically and will open your drive as soon as Telegram answers.</p>` : `<div class="big-spinner"></div><h3>Signing in…</h3><p>Restoring your saved Telegram session and opening your private drive.</p>`}<button class="btn ghost block" data-auth="logout">${st.offline ? 'Sign out' : 'Use another account'}</button></div>`;
    return { key: `connecting|${st.offline}`, html: h };
  }

  if (status === 'awaiting_code') {
    const h = `${steps(2)}<h2 class="auth-title">Enter your code</h2><p class="auth-sub">We sent a login code to <b>${esc(st.phone || 'your Telegram app')}</b>. Enter the 5-digit code from Telegram (or the SMS).</p>
      <form id="codeForm" autocomplete="off"><div class="form-row"><input class="field-input" id="codeInput" inputmode="numeric" pattern="[0-9]*" maxlength="8" placeholder="12345" autocomplete="one-time-code" style="width:100%;height:56px;text-align:center;letter-spacing:8px;font-size:24px;font-weight:700;border-radius:14px;background:rgba(5,14,25,.62);border:1px solid var(--line-strong);outline:none"></div>
      ${err}<div class="auth-actions"><button class="btn primary block" type="submit">Verify code</button><button class="btn ghost block" type="button" data-auth="change-number">Change number</button></div></form>`;
    return { key: `code|${st.phone}|${S.authErr}`, html: h };
  }

  if (status === 'awaiting_password') {
    const h = `${steps(3)}<h2 class="auth-title">Two-step verification</h2><p class="auth-sub">Your Telegram account is protected by a password. Enter it to finish signing in.</p>
      <form id="passwordForm" autocomplete="off"><div class="form-row"><div class="field"><input id="authPassword" type="password" placeholder="Telegram password" autocomplete="off" required><button type="button" class="eye" data-eye="authPassword" aria-label="Show password">${ic('eye', 20)}</button></div></div>
      ${err}<div class="auth-actions"><button class="btn primary block" type="submit">Unlock account</button><button class="btn ghost block" type="button" data-auth="logout">Start over</button></div></form>`;
    return { key: `pw|${S.authErr}`, html: h };
  }

  if (status === 'awaiting_qr') {
    const qr = st.qr;
    const h = `<h2 class="auth-title">Scan with Telegram</h2><p class="auth-sub">Open Telegram on another device, go to <b>Settings › Devices › Scan QR</b>, and point it at this code.</p>
      ${authTabHtml()}
      <div class="qr-box"><div class="qr-frame">${qr && qr.dataUrl ? `<img src="${qr.dataUrl}" alt="Telegram login QR code">` : `<div class="qr-wait">Generating a secure login code…</div>`}</div>
      <h3>${qr ? 'Waiting for you to scan…' : 'Connecting to Telegram…'}</h3><p>Your login stays on this phone. Nothing is sent anywhere else.</p><div class="qr-exp" id="qrExp"></div>
      ${err}<button class="btn ghost small" type="button" data-auth="cancel-qr">Cancel</button></div>`;
    return { key: `qr|${qr ? qr.expires + '|' + qr.dataUrl.slice(-28) : ''}|${S.authErr}`, html: h };
  }

  if (!st.hasApi || S.forceKeyForm) {
    const h = `${steps(1)}<h2 class="auth-title">Connect your Telegram app</h2><p class="auth-sub">Tele2Drive talks to Telegram directly. Create a free API application at <b>my.telegram.org</b> and paste its two values here. They stay on this phone.</p>
      <div class="auth-callout"><span class="ci">${ic('info', 18)}</span><span>On my.telegram.org open <b>API development tools</b>, create an app (any name), then copy <b>api_id</b> and <b>api_hash</b>.</span></div>
      <form id="keyForm" autocomplete="off"><div class="form-row"><label class="label" for="apiIdInput">api_id</label><input id="apiIdInput" class="plain-input" inputmode="numeric" placeholder="1234567" value="${esc(st.apiId || '')}" autocomplete="off"></div>
      <div class="form-row"><label class="label" for="apiHashInput">api_hash</label><input id="apiHashInput" class="plain-input" placeholder="32 letters and numbers" autocapitalize="off" spellcheck="false" autocomplete="off" style="letter-spacing:.3px"></div>
      ${err}<button class="btn primary block" type="submit">Continue</button><p class="hint" style="text-align:center"><a href="https://my.telegram.org/apps" data-auth="open-mytelegram">Open my.telegram.org</a></p></form>`;
    return { key: `key|${st.apiId}|${S.authErr}`, html: h };
  }

  if (S.authTab === 'qr') {
    const h = `${steps(1)}<h2 class="auth-title">Sign in to Telegram</h2><p class="auth-sub">Use your Telegram account. Only the login code or two-step password is asked for — never your account password.</p>${authTabHtml()}
      <div class="qr-box"><div class="qr-frame"><div class="qr-wait" style="display:flex;flex-direction:column;align-items:center;gap:8px">${ic('qr', 58, 1.5)}<span>Sign in from another device</span></div></div><h3>Log in with a QR code</h3><p>Generate a code, then scan it with Telegram on another phone or computer.</p>${err}<button class="btn primary block" type="button" data-auth="start-qr" style="margin-top:8px">Show QR code</button></div>`;
    return { key: `login-qr|${S.authErr}`, html: h };
  }

  const h = `${steps(1)}<h2 class="auth-title">Sign in to Telegram</h2><p class="auth-sub">Enter the phone number linked to your Telegram account, including the country code.</p>${authTabHtml()}
    <form id="phoneForm" autocomplete="off"><div class="form-row"><label class="label" for="phoneInput">Phone number</label><input id="phoneInput" class="plain-input" type="tel" inputmode="tel" placeholder="+1 555 000 0000" autocomplete="tel"></div>
    ${err}<button class="btn primary block" type="submit">Send login code</button></form>
    <p class="hint" style="text-align:center;margin-top:14px"><button class="link" data-auth="edit-key" type="button" style="background:none;border:0;padding:0;cursor:pointer">Change Telegram API key</button></p>`;
  return { key: `login-phone|${S.authErr}`, html: h };
}
function authTabHtml() {
  return `<div class="tabs"><button type="button" class="tab ${S.authTab === 'phone' ? 'active' : ''}" data-auth="tab-phone">${ic('phone', 17)} Phone</button><button type="button" class="tab ${S.authTab === 'qr' ? 'active' : ''}" data-auth="tab-qr">${ic('qr', 17)} QR code</button></div>`;
}
const AUTH_FIELDS = ['apiIdInput', 'apiHashInput', 'phoneInput', 'codeInput', 'authPassword'];
function renderAuth(force) {
  if (!S.state) return;
  const page = authTemplate();
  if (!force && page.key === S.authKey) { updateQrExpiry(); return; }
  // Rebuilding the card replaces its <input> elements. On Android that closes the soft keyboard,
  // so remember what was typed and which field had focus and put both back after the rebuild.
  const active = document.activeElement;
  const keep = {};
  for (const id of AUTH_FIELDS) {
    const el = $(id);
    if (!el) continue;
    let start = null, end = null;
    try { start = el.selectionStart; end = el.selectionEnd; } catch (e) { /* type=tel in old WebViews */ }
    keep[id] = { value: el.value, focused: active === el, start, end };
  }
  S.authKey = page.key;
  $('authCard').innerHTML = page.html;
  let restored = false;
  for (const id of AUTH_FIELDS) {
    const k = keep[id], el = $(id);
    if (!k || !el) continue;
    if (k.value !== el.value) el.value = k.value;
    if (k.focused && !restored) {
      restored = true;
      try {
        el.focus();
        if (k.start !== null && k.end !== null && typeof k.start === 'number') el.setSelectionRange(k.start, k.end);
      } catch (e) { /* ignore */ }
    }
  }
  const inp = $('codeInput') || $('phoneInput');
  if (!restored && S.state.status === 'awaiting_code' && inp) setTimeout(() => { if (document.activeElement !== inp) inp.focus(); }, 80);
  updateQrExpiry();
}
function updateQrExpiry() {
  const el = $('qrExp');
  if (!el) return;
  const qr = S.state && S.state.qr;
  if (!qr || !qr.expires) { el.textContent = ''; return; }
  const left = Math.round((qr.expires - Date.now()) / 1000);
  el.textContent = left > 0 ? `Code refreshes in ${left}s` : 'Refreshing code…';
}
function showAuthScreen() {
  const wasHidden = $('authScreen').classList.contains('hidden');
  $('authScreen').classList.remove('hidden');
  $('appScreen').classList.add('hidden');
  closeSheet(); closeDialog();
  S.lastStatus = S.state ? S.state.status : '';
  // handleState() runs on every 1.5 s state poll. Only rebuild the card when the screen was not
  // already showing; otherwise renderAuth() compares the template key, so a poll that returns the
  // same step never touches the form the user is typing into.
  renderAuth(wasHidden);
}

// ───────────────────────── Main screen chrome ─────────────────────────
function showAppScreen() {
  $('authScreen').classList.add('hidden');
  $('appScreen').classList.remove('hidden');
  const st = S.state;
  $('statusText').textContent = st.offline ? 'Reconnecting' : 'Connected';
  $('statusChip').classList.toggle('offline', !!st.offline);
  const label = (st.user && (st.user.name || st.user.username || st.user.phone)) || 'Telegram user';
  $('profileBtn').textContent = label.trim().charAt(0).toUpperCase() || 'T';
  $('heroFiles').textContent = st.stats.files;
  $('heroFolders').textContent = st.stats.dirs;
  $('heroBytes').textContent = formatBytes(st.stats.bytes);
  $('heroChannel').textContent = (st.channel && st.channel.title) || 'Tele2Drive';
}
function handleState(st) {
  const prev = S.state;
  S.state = st;
  if (st.status === 'connected') {
    if ($('appScreen').classList.contains('hidden')) {
      showAppScreen();
      S.path = '/';
      S.view = 'files';
      history.replaceState({ t2d: 'folder', path: '/' }, '', location.href);
      applyView();
      S.prevLocked = null;
      loadList('/');
    } else {
      showAppScreen();
    }
    if (st.locked) {
      if (S.prevLocked !== true) { S.prevLocked = true; renderLock(); }
    } else {
      if (S.prevLocked === true) { S.prevLocked = false; renderLock(); loadList(S.path); }
      else if (S.prevLocked !== false) { S.prevLocked = false; renderLock(); }
    }
    renderSettings(false);
    renderTransfers();
    updateUploadMini();
  } else {
    closePlayer(true);
    closePhoto(true);
    showAuthScreen();
  }
}
function renderLock() {
  const locked = !!(S.state && (S.state.locked || (S.state.vault && S.state.vault.exists && !S.state.vault.unlocked)));
  $('lockGate').classList.toggle('hidden', !locked);
  $('filesArea').classList.toggle('hidden', locked);
  $('fab').classList.toggle('hidden', locked || S.view !== 'files');
  if (locked) { $('lockGate').classList.remove('hidden'); closeSheet(); closePlayer(true); closePhoto(true); }
}

// ───────────────────────── File browser ─────────────────────────
function renderCrumbs() {
  const crumbs = (S.listing && S.listing.breadcrumbs) || [{ name: 'Tele2Drive', path: '/' }];
  $('crumbs').innerHTML = crumbs.map((c, i) => `${i ? `<span class="crumb-sep">${ic('chevronRight', 13)}</span>` : ''}<button class="crumb" data-crumb="${esc(c.path)}">${esc(c.name)}</button>`).join('');
  $('upBtn').classList.toggle('hidden', S.path === '/');
  const n = S.listing ? S.listing.items.length : 0;
  $('itemCount').textContent = S.loadingList && !S.listing ? '' : `${n} item${n === 1 ? '' : 's'}`;
}
function rowHtml(item) {
  const kind = item.type === 'dir' ? 'folder' : kindOf(item.name);
  const meta = [];
  if (item.type === 'dir') meta.push(`${item.children || 0} item${item.children === 1 ? '' : 's'}`);
  else {
    meta.push(formatBytes(item.size));
    if (item.encrypted) meta.push(`<span class="enc">${ic('lock', 11, 2)} Encrypted</span>`);
    if (item.parts > 1) meta.push(`${item.parts} parts`);
    meta.push(formatDate(item.mtime));
  }
  return `<div class="file-card" role="button" tabindex="0" data-act="open" data-path="${esc(item.path)}">
    <div class="file-ic ${kindClass(kind)}">${ic(kindIcon(kind), 24)}</div>
    <div class="file-main"><div class="file-name">${esc(item.name)}</div><div class="file-meta">${meta.map((m) => `<span>${m}</span>`).join('<span class="dot">•</span>')}</div></div>
    <button class="file-more" data-act="more" data-path="${esc(item.path)}" aria-label="Actions for ${esc(item.name)}">${ic('more', 22)}</button>
  </div>`;
}
function renderList() {
  if (S.state && S.state.locked) return;
  const listEl = $('fileList'), emptyEl = $('emptyState');
  if (S.loadingList && (!S.listing || S.listing.path !== S.path) && S.search.length < 2) {
    listEl.innerHTML = '<div class="loading-list">' + '<div class="skel"></div>'.repeat(7) + '</div>';
    emptyEl.classList.add('hidden');
    return;
  }
  let items, searching = S.search.length >= 2 && S.searchResults !== null;
  if (searching) {
    items = S.searchResults;
    if (!items.length) {
      listEl.innerHTML = `<div class="empty"><div class="empty-art">${ic('search', 46, 1.5)}</div><h3>No matches</h3><p>Nothing in your drive matches “${esc(S.search)}”.</p></div>`;
      emptyEl.classList.add('hidden');
      return;
    }
    listEl.innerHTML = items.map(rowHtml).join('');
    emptyEl.classList.add('hidden');
    return;
  }
  items = (S.listing && S.listing.items) || [];
  if (!items.length) {
    listEl.innerHTML = '';
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');
  listEl.innerHTML = items.map(rowHtml).join('');
}
async function loadList(path) {
  if (!S.state || S.state.locked) return;
  const seq = ++S.listSeq;
  S.loadingList = true;
  if (!S.listing || S.listing.path !== path) {
    S.path = normPath(path);
    renderCrumbs(); renderList();
  }
  try {
    const data = await api('/list?path=' + enc(path));
    if (seq !== S.listSeq) return;
    S.loadingList = false;
    S.listing = data;
    S.path = data.path;
    renderCrumbs(); renderList();
  } catch (e) {
    if (seq !== S.listSeq) return;
    S.loadingList = false;
    if (e.status === 404 && normPath(path) !== '/') { toast('That folder no longer exists.', true); navigate('/', false); return; }
    $('fileList').innerHTML = `<div class="empty"><div class="empty-art">${ic('alert', 46, 1.5)}</div><h3>Couldn't load this folder</h3><p>${esc(e.message)}</p><button class="btn ghost small" data-retry-list>Try again</button></div>`;
    emptyElHide();
    toast(e.message, true);
  }
}
function emptyElHide() { $('emptyState').classList.add('hidden'); }
function clearSearch(render = true) {
  S.search = ''; S.searchResults = null;
  $('searchInput').value = '';
  $('searchClear').classList.add('hidden');
  $('searchInfo').classList.add('hidden');
  if (render && !S.state?.locked) renderList();
  renderCrumbs();
}
function navigate(path, push = true) {
  path = normPath(path);
  closeSheet();
  if (push) history.pushState({ t2d: 'folder', path }, '', location.href);
  S.view = 'files';
  S.path = path;
  S.search = ''; S.searchResults = null; $('searchInput').value = '';
  $('searchClear').classList.add('hidden'); $('searchInfo').classList.add('hidden');
  applyView();
  loadList(path);
  $('mainScroll').scrollTo({ top: 0, behavior: 'instant' });
}
function switchView(view, push = true) {
  if (S.view === view) return;
  closeSheet();
  if (push) history.pushState({ t2d: 'view', view, path: S.path }, '', location.href);
  S.view = view;
  applyView();
  $('mainScroll').scrollTo({ top: 0, behavior: 'instant' });
}
function applyView() {
  for (const v of ['files', 'transfers', 'settings']) $('view' + v.charAt(0).toUpperCase() + v.slice(1)).classList.toggle('hidden', S.view !== v);
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === S.view));
  const locked = !!(S.state && S.state.locked);
  $('fab').classList.toggle('hidden', S.view !== 'files' || locked);
  if (S.view === 'transfers') renderTransfers();
  if (S.view === 'settings') renderSettings(true);
  updateUploadMini();
}
function openItemSheet(item) {
  const kind = item.type === 'dir' ? 'folder' : kindOf(item.name);
  const isDir = item.type === 'dir';
  const sub = isDir
    ? `Folder${item.children !== undefined ? ` · ${item.children} item${item.children === 1 ? '' : 's'}` : ''}`
    : `${formatBytes(item.size)}${item.encrypted ? ' · Encrypted' : ''}${item.mtime ? ' · ' + formatDate(item.mtime) : ''}`;
  const items = [];
  if (isDir) items.push({ icon: 'folder', label: 'Open folder', sub: item.path, onClick: () => navigate(item.path) });
  else {
    if (playerSupported(item)) items.push({ icon: 'play', label: kind === 'video' ? 'Play video' : 'Play audio', sub: 'Streams from Telegram — no full download first', onClick: () => openPlayer(item) });
    if (photoSupported(item)) items.push({ icon: 'image', label: 'View photo', sub: 'Opens in the viewer — streams from Telegram, nothing saved first', onClick: () => openPhoto(item) });
    items.push({ icon: 'download', label: 'Download', sub: item.empty ? 'Empty file' : 'Save to your Downloads folder and open it', onClick: () => downloadItem(item) });
  }
  items.push({ icon: 'edit', label: 'Rename', sub: 'Only the index changes — nothing is re-uploaded', onClick: () => promptRename(item) });
  items.push({ icon: 'trash', label: 'Delete', sub: isDir ? 'Removes it from the drive' : 'Removes it from the drive and Telegram', danger: true, onClick: () => confirmDelete(item) });
  openSheet(item.name, sub, items);
}
function downloadItem(item) {
  if (!S.state || S.state.locked) { toast('Unlock encryption first.', true); return; }
  const url = `/api/download?path=${enc(item.path)}&t=${enc(S.token)}`;
  if (window.T2D && typeof window.T2D.startDownload === 'function') {
    try { window.T2D.startDownload(url, item.name, item.type === 'dir' ? '' : kindOf(item.name)); toast('Download started — check your notifications.'); return; }
    catch (e) { /* fall through to WebView download */ }
  }
  const a = document.createElement('a');
  a.href = url; a.download = item.name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  toast('Download started.');
}

// ───────────────────────── Media player (streaming from Telegram) ─────────────────────────
// Video and audio play straight from the drive: the <video>/<audio> element reads /api/stream,
// which sends only the requested byte range from Telegram (decrypting on the fly if needed), so
// nothing has to be downloaded to the phone first and seeking works like on the desktop.
// Songs play as a playlist: the audio files of the open folder (or of the search results) in
// natural track order, "02 - Song" before "10 - Song". When a song finishes the next one starts by
// itself; the previous / next buttons skip through the list. On Android the page tells the native
// shell what is playing (T2D.setPlayback), so playback keeps going when the app is in the
// background or the screen is off, and the media notification's controls come back through
// window.T2DPlayer(command).
const PLAYABLE = new Set(['video', 'audio']);
function playerSupported(item) { return !!(item && item.type === 'file' && !item.empty && PLAYABLE.has(kindOf(item.name))); }
function songSupported(item) { return !!(item && item.type === 'file' && !item.empty && kindOf(item.name) === 'audio'); }
function playerMsg(text, isInfo) {
  const el = $('playerMsg');
  el.textContent = text || '';
  el.className = 'player-msg' + (isInfo ? ' info' : '') + (text ? '' : ' hidden');
}
function setKeepAwake(on) {
  try { if (window.T2D && typeof window.T2D.setKeepAwake === 'function') window.T2D.setKeepAwake(!!on); } catch {}
}
function mediaErrorText(code, kind) {
  if (code === 3 || code === 4) return `This ${kind} format can't be played here — the phone's built-in player has no decoder for it. Use the download button above to save the file and open it in another app.`;
  if (code === 2) return 'The stream from Telegram was interrupted. Check your connection and try again.';
  return 'Playback failed. Check your connection and try again.';
}
// Same natural order as the engine's listing (plain JS, so it behaves the same on the phone's
// WebView and in the tests): digit runs compare as numbers, text ignores case and accents, the raw
// name breaks ties.
function foldName(s) {
  let t = String(s == null ? '' : s);
  try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch {}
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
      d = da ? -1 : 1;
    } else {
      d = ca < cb ? -1 : ca > cb ? 1 : 0;
    }
    if (d) return d;
  }
  if (xa.length !== xb.length) return xa.length - xb.length;
  return ra < rb ? -1 : ra > rb ? 1 : 0;
}
// Playlist order, the same rule as the engine's (src/mobile-engine.js): album order. Song tags read
// by the engine ride along on the listing items (album, albumArtist, artist, title, track, disc).
//  1. Songs with an album tag: grouped by album artist + album, in disc / track order.
//  2. Songs with a track number only: after the albums, by track number.
//  3. Songs without tags: track number in the name if there is one, else by song title
//     ("Artist - Title" counted as the title).
function posInt(v) {
  const n = Number(v);
  return n > 0 && n < 100000 && Math.floor(n) === n ? n : 0;
}
function songKey(name) {
  const base = String(name == null ? '' : name).replace(/\.[a-z0-9]{1,5}$/i, '');
  let rest = base, no = null;
  const m = /^(?:cd\s*\d{1,2}\s*[-_.]\s*)?(\d{1,3})\s*[-_.):]?\s+(.+)$/i.exec(base);
  if (m) { no = Number(m[1]); rest = m[2]; }
  const parts = rest.split(/\s+[-\u2013\u2014]\s+/).map((t) => t.trim()).filter(Boolean);
  const artist = parts.length >= 2 ? parts[0] : '';
  const title = parts.length >= 2 ? parts[parts.length - 1] : rest;
  return { no, artist, title };
}
// Folders above a song are read as artist / album too (same rule as the engine): library folders
// like "Music" or "Songs" are skipped, .../<Artist>/<Album>/<song> gives both, .../<Artist>/<song>
// gives the artist and the tags give the album when there is one.
const NOT_MUSIC_FOLDER = /^(music|musica|m\u00fasica|songs|song|audio|tracks|albums|artists|mp3|mp3s|media|my music|downloads|telegram|tele2drive)$/i;
const DISC_FOLDER = /^(?:cd|disc|disk)[\s._-]*(\d{1,2})$/i;
function musicFolders(p) {
  const parts = String(p == null ? '' : p).split('/').filter(Boolean).slice(0, -1);
  const out = [];
  for (let i = parts.length - 1; i >= 0; i--) {
    const name = parts[i];
    if (DISC_FOLDER.test(name.trim())) continue;
    if (!NOT_MUSIC_FOLDER.test(foldName(name).replace(/\s+/g, ' ').trim())) out.push(name);
  }
  return out;
}
function folderDisc(p) {
  const parts = String(p == null ? '' : p).split('/').filter(Boolean).slice(0, -1);
  const m = parts.length >= 2 && DISC_FOLDER.exec(parts[parts.length - 1].trim());
  return m ? Number(m[1]) : 0;
}
function foldFolder(s) {
  let t = String(s == null ? '' : s);
  try { t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch {}
  return t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function folderMatch(tag, folder) {
  const a = foldFolder(tag), b = foldFolder(folder);
  if (!a || !b) return false;
  if (a === b) return true;
  const s = a.length <= b.length ? a : b, l = a.length <= b.length ? b : a;
  return s.length >= 3 && (' ' + l + ' ').includes(' ' + s + ' ');
}
function folderParts(p, tags) {
  const f = musicFolders(p);
  const tagAlbum = String(tags && tags.album || '').trim();
  const tagArtist = String(tags && (tags.albumArtist || tags.artist) || '').trim();
  const disc = folderDisc(p);
  if (f.length >= 2) return { album: f[0], artist: f[1], disc };
  if (f.length === 1) {
    if (!tagAlbum) return { album: '', artist: f[0], disc };
    if (folderMatch(tagAlbum, f[0])) return { album: f[0], artist: tagArtist, disc };
    return { album: tagAlbum, artist: f[0], disc };
  }
  return { album: tagAlbum, artist: tagArtist, disc };
}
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
function songCompare(a, b) {
  const x = songParts(a), y = songParts(b);
  const xa = !!x.album, ya = !!y.album;
  if (xa !== ya) return xa ? -1 : 1;
  const ar = naturalCompare(xa ? x.albumArtist : x.looseArtist, ya ? y.albumArtist : y.looseArtist);
  if (ar) return ar;
  if (xa) {
    const d = naturalCompare(x.album, y.album);
    if (d) return d;
  }
  const xd = x.disc || 1, yd = y.disc || 1;
  if (xd !== yd) return xd - yd;
  if (x.track !== y.track) {
    if (x.track && y.track) return x.track - y.track;
    return x.track ? -1 : 1;
  }
  return naturalCompare(x.title, y.title) || naturalCompare(x.artist, y.artist) || naturalCompare(a.name, b.name) || 0;
}
/** The playlist for a song: every playable song of the open folder (or search results), in order. */
function playerPlaylist(item) {
  if (!songSupported(item)) return [item];
  const src = (S.search.length >= 2 && S.searchResults) ? S.searchResults : ((S.listing && S.listing.items) || []);
  const songs = src.filter(songSupported);
  if (!songs.some((x) => x.path === item.path)) songs.push(item);
  return songs.slice().sort(songCompare);
}
function trackTitle(item) { return String(item && item.name || '').replace(/\.[a-z0-9]{1,5}$/i, '') || 'Tele2Drive'; }
/**
 * Tells the Android shell what the audio player is doing (foreground service notification, media
 * session). A no-op in a plain browser. `state` is playing / paused / stopped.
 */
function playbackBridge(state, extra) {
  const pl = S.player;
  if (!pl || pl.kind !== 'audio') return;
  const el = pl.el;
  const total = pl.playlist.length;
  // Second line of the notification: the song's artist and its place in the album / folder
  // ("Daft Punk · Discovery 3", "Tele2Drive · Docs 2/5"); the engine computed item.place in album order.
  const place = pl.item.place || (total > 1 ? `${pl.index + 1} of ${total}` : '');
  const who = String(pl.item.artist || 'Tele2Drive').trim() || 'Tele2Drive'; // the file's own artist tag ("Docs 1/6" already names the folder)
  const msg = {
    active: state !== 'stopped',
    state,
    title: trackTitle(pl.item),
    artist: place ? `${who} · ${place}` : who,
    positionMs: Math.max(0, Math.round((el.currentTime || 0) * 1000)),
    durationMs: isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 1000) : 0,
    hasNext: pl.index < total - 1,
    hasPrev: pl.index > 0,
    cover: pl.hasCover ? `/api/cover?path=${enc(pl.item.path)}&t=${enc(S.token)}` : '',
  };
  if (extra) Object.assign(msg, extra);
  try { if (window.T2D && typeof window.T2D.setPlayback === 'function') window.T2D.setPlayback(JSON.stringify(msg)); } catch {}
}
function stopPlaybackBridge() {
  try {
    if (window.T2D && typeof window.T2D.stopPlayback === 'function') window.T2D.stopPlayback();
    else if (window.T2D && typeof window.T2D.setPlayback === 'function') window.T2D.setPlayback(JSON.stringify({ active: false, state: 'stopped' }));
  } catch {}
}
function playerSub(pl) {
  const it = pl.item;
  const n = pl.playlist.length;
  // Albums tracks show their place as "Discovery 3" (disc-track for multi-disc albums); songs
  // without tags show "Folder 2/5"; a lone song has no position.
  let pos = '';
  if (pl.kind === 'audio' && (it.place || n > 1)) pos = (it.place || `${pl.index + 1} of ${n}`) + ' · ';
  $('playerSub').textContent = `${pos}${formatBytes(it.size)} · streaming from Telegram${it.encrypted ? ' · decrypted on the fly' : ''}`;
}
function playerDownload() {
  if (S.player) downloadItem(S.player.item);
}
// Buttons under the audio controls: previous / play-pause / next.
function syncPlayerButtons(pl) {
  if (!pl || !pl.bar) return;
  const last = pl.playlist.length - 1;
  const prev = pl.bar.querySelector('[data-skip="-1"]');
  const next = pl.bar.querySelector('[data-skip="1"]');
  const toggle = pl.bar.querySelector('[data-toggle]');
  prev.disabled = pl.index <= 0;
  next.disabled = pl.index >= last;
  const paused = pl.el.paused || pl.el.ended;
  toggle.innerHTML = ic(paused ? 'play' : 'pause', 28);
  toggle.setAttribute('aria-label', paused ? 'Play' : 'Pause');
}
/** Loads playlist[index] into the player's audio element and starts it. */
function playerLoad(index) {
  const pl = S.player;
  if (!pl || pl.kind !== 'audio') return;
  if (index < 0 || index >= pl.playlist.length) return;
  const item = pl.playlist[index];
  pl.index = index;
  pl.item = item;
  $('playerName').textContent = item.name;
  playerSub(pl);
  pl.el.setAttribute('aria-label', item.name);
  playerMsg('Opening from Telegram…', true);
  // New song, new cover: back to the music note until this song's art is found.
  cancelCoverLookup(pl);
  pl.hasCover = false;
  if (pl.cover) { pl.cover.innerHTML = ic('music', 64, 1.6); pl.cover.classList.remove('has-cover'); }
  syncPlayerButtons(pl);
  pl.el.src = `/api/stream?path=${enc(item.path)}&t=${enc(S.token)}`;
  try {
    const p = pl.el.play();
    if (p && p.catch) p.catch(() => {
      if (S.player !== pl) return;
      syncPlayerButtons(pl);
      playbackBridge('paused');
      playerMsg('Tap the play button below to start this song.', true);
    });
  } catch {}
  if (pl.cover) startCoverLookup(item, pl.cover);
  playbackBridge('playing');
}
function playerStep(delta) {
  const pl = S.player;
  if (!pl || pl.kind !== 'audio' || !pl.playlist.length) return;
  if (delta < 0 && pl.el.currentTime > 3) { try { pl.el.currentTime = 0; } catch {} return; } // restart the song first
  const i = pl.index + delta;
  if (i >= 0 && i < pl.playlist.length) playerLoad(i);
}
function playerToggle() {
  const pl = S.player;
  if (!pl) return;
  if (pl.kind === 'audio' && pl.el.ended) { playerLoad(pl.index); return; }
  if (pl.el.paused) { try { const p = pl.el.play(); if (p && p.catch) p.catch(() => {}); } catch {} }
  else pl.el.pause();
}
/** Called by the Android shell for the media notification / lock-screen controls. */
window.T2DPlayer = function (cmd, value) {
  const pl = S.player;
  if (!pl) return;
  if (cmd === 'play') { if (pl.el.paused) playerToggle(); }
  else if (cmd === 'pause') { if (!pl.el.paused) pl.el.pause(); }
  else if (cmd === 'toggle') playerToggle();
  else if (cmd === 'next') { if (pl.kind === 'audio') playerStep(1); }
  else if (cmd === 'prev') { if (pl.kind === 'audio') playerStep(-1); }
  else if (cmd === 'stop') closePlayer();
  else if (cmd === 'seek' && isFinite(value) && value >= 0) {
    const ms = Math.min(Number(value), isFinite(pl.el.duration) ? pl.el.duration * 1000 : Number(value));
    try { pl.el.currentTime = ms / 1000; } catch {}
  }
  playbackBridge(pl.el.paused ? 'paused' : 'playing');
};
function openPlayer(item) {
  closeSheet();
  if (!playerSupported(item)) return;
  if (!S.state || S.state.locked) { toast('Unlock encryption first.', true); return; }
  closePhoto(true);
  closePlayer(true);
  const kind = kindOf(item.name);
  const stage = $('playerStage');
  stage.innerHTML = '';
  stage.className = 'player-stage' + (kind === 'audio' ? ' audio' : '');
  const playlist = playerPlaylist(item);
  const index = Math.max(0, playlist.findIndex((x) => x.path === item.path));
  let el;
  let cover = null;
  let bar = null;
  if (kind === 'audio') {
    cover = document.createElement('div');
    cover.className = 'player-art'; cover.innerHTML = ic('music', 64, 1.6);
    stage.appendChild(cover);
    el = document.createElement('audio');
    el.controls = true; el.preload = 'metadata';
    bar = document.createElement('div');
    bar.className = 'player-nav';
    bar.innerHTML = '<button type="button" class="player-skip" data-skip="-1" aria-label="Previous song"></button><button type="button" class="player-toggle" data-toggle="1" aria-label="Pause"></button><button type="button" class="player-skip" data-skip="1" aria-label="Next song"></button>';
    bar.querySelector('[data-skip="-1"]').innerHTML = ic('skipBack', 26);
    bar.querySelector('[data-skip="1"]').innerHTML = ic('skipForward', 26);
    bar.querySelector('[data-toggle]').innerHTML = ic('pause', 28);
  } else {
    el = document.createElement('video');
    el.controls = true; el.preload = 'metadata';
    el.setAttribute('playsinline', ''); el.setAttribute('webkit-playsinline', '');
    el.setAttribute('controlslist', 'nodownload');
  }
  el.className = 'player-el';
  el.setAttribute('aria-label', item.name);
  const mine = () => S.player && S.player.el === el;
  el.addEventListener('loadedmetadata', () => { if (mine()) playerMsg(''); });
  el.addEventListener('canplay', () => { if (mine()) playerMsg(''); });
  el.addEventListener('playing', () => { if (!mine()) return; playerMsg(''); syncPlayerButtons(S.player); playbackBridge('playing'); });
  el.addEventListener('play', () => { if (!mine()) return; syncPlayerButtons(S.player); });
  // (a 'pause' from swapping in the next song's source is ignored: the element is already playing again)
  el.addEventListener('pause', () => { if (!mine() || !el.paused || el.ended) return; syncPlayerButtons(S.player); playbackBridge('paused'); });
  el.addEventListener('seeked', () => { if (mine() && S.player.kind === 'audio' && !el.paused) playbackBridge('playing'); });
  el.addEventListener('ended', () => {
    if (!mine()) return;
    const pl = S.player;
    // The song finished: start the next one of the playlist; the last song just stops.
    if (pl.kind === 'audio' && pl.index < pl.playlist.length - 1) playerLoad(pl.index + 1);
    else { syncPlayerButtons(pl); playbackBridge('paused'); }
  });
  el.addEventListener('waiting', () => { if (mine() && !el.error) playerMsg('Buffering from Telegram…', true); });
  el.addEventListener('error', () => { if (mine()) { playerMsg(mediaErrorText(el.error ? el.error.code : 0, kind)); syncPlayerButtons(S.player); } });
  S.player = { item, el, kind, pushed: false, coverDone: true, coverUrl: '', hasCover: false, cover, bar, playlist, index };
  stage.appendChild(el);
  if (bar) stage.appendChild(bar);
  $('playerOverlay').classList.remove('hidden');
  playerMsg('Opening from Telegram…', true);
  // Remember the player in history so the phone's back button closes it instead of leaving the folder.
  history.pushState({ t2d: 'player' }, '', location.href);
  S.player.pushed = true;
  setKeepAwake(true);
  if (kind === 'audio') playerLoad(index);
  else {
    $('playerName').textContent = item.name;
    el.src = `/api/stream?path=${enc(item.path)}&t=${enc(S.token)}`;
    // Start right away; the audio/video controls work even if the browser wants a second tap.
    try { const p = el.play(); if (p && p.catch) p.catch(() => {}); } catch {}
  }
}
function closePlayer(fromHistory) {
  const pl = S.player;
  if (!pl) return;
  S.player = null;
  if (pl.kind === 'audio') stopPlaybackBridge();
  cancelCoverLookup(pl);
  try { pl.el.pause(); pl.el.removeAttribute('src'); pl.el.load(); } catch {}
  $('playerStage').innerHTML = '';
  $('playerOverlay').classList.add('hidden');
  playerMsg('');
  setKeepAwake(false);
  if (!fromHistory && pl.pushed && history.state && history.state.t2d === 'player') {
    try { history.back(); } catch {}
  }
}
// Album art: /api/cover returns a picture embedded in the song or one found by looking the song up
// online (the engine caches it on the phone). The music-note icon stays until a cover arrives, and
// remains when there is none.
function cancelCoverLookup(pl) {
  if (!pl) return;
  pl.coverDone = true;
  if (pl.coverUrl) { try { URL.revokeObjectURL(pl.coverUrl); } catch {} pl.coverUrl = ''; }
}
function startCoverLookup(item, art) {
  const pl = S.player;
  if (!pl || !art) return;
  pl.coverDone = false;
  fetch(`/api/cover?path=${enc(item.path)}&t=${enc(S.token)}`, { cache: 'no-store' })
    .then((res) => (res.ok && res.status !== 204 ? res.blob() : null))
    .then((blob) => {
      if (!blob || !blob.size || !/^image\//.test(blob.type) || pl.coverDone || S.player !== pl) return;
      const url = URL.createObjectURL(blob);
      pl.coverUrl = url;
      const img = document.createElement('img');
      img.className = 'player-cover'; img.alt = ''; img.decoding = 'async';
      img.addEventListener('load', () => {
        if (pl.coverDone || S.player !== pl) { try { URL.revokeObjectURL(url); } catch {} return; }
        art.classList.add('has-cover');
        pl.hasCover = true;
        if (pl.kind === 'audio') playbackBridge(pl.el.paused ? 'paused' : 'playing'); // album art for the notification
      });
      img.src = url;
      art.appendChild(img);
    })
    .catch(() => {});
}

// ───────────────────────── Photo viewer (images streamed from Telegram) ─────────────────────────
// Pictures open full-screen from their /api/stream URL (the same Range-capable endpoint as the
// player, with an image Content-Type), so the photo is on screen as soon as its first bytes
// arrive instead of being downloaded to the phone first. Swipe, the arrow buttons or the keyboard
// move through the images of the current folder; pinch or double-tap zooms, drag pans when zoomed;
// the back button closes the viewer.
const PH_MAX_SCALE = 6;
const G = { pointers: new Map(), s: 1, x: 0, y: 0, start: null, pinch: null, lastTap: 0 };

function photoSupported(item) { return !!(item && item.type === 'file' && !item.empty && kindOf(item.name) === 'image'); }
function photoMsg(text, isInfo) {
  const el = $('photoMsg');
  el.textContent = text || '';
  el.className = 'player-msg' + (isInfo ? ' info' : '') + (text ? '' : ' hidden');
}
function photoSrc(item) { return `/api/stream?path=${enc(item.path)}&t=${enc(S.token)}`; }
function photoList(item) {
  // the images of what is on screen right now: the open folder, or the search results
  const src = (S.search.length >= 2 && S.searchResults) ? S.searchResults : ((S.listing && S.listing.items) || []);
  const imgs = src.filter((x) => photoSupported(x));
  if (!imgs.some((x) => x.path === item.path)) imgs.unshift(item);
  return imgs;
}
function applyPhotoTransform(animate) {
  const img = $('photoImg');
  img.style.transition = animate === false ? 'none' : '';
  img.style.transform = `translate3d(${G.x}px, ${G.y}px, 0) scale(${G.s})`;
  $('photoStage').classList.toggle('zoomed', G.s > 1.01);
}
function clampPan() {
  // keep the zoomed picture covering the viewer: no empty gaps at the edges
  const img = $('photoImg'), stage = $('photoStage');
  const maxX = Math.max(0, (img.clientWidth * G.s - stage.clientWidth) / 2);
  const maxY = Math.max(0, (img.clientHeight * G.s - stage.clientHeight) / 2);
  G.x = Math.max(-maxX, Math.min(maxX, G.x));
  G.y = Math.max(-maxY, Math.min(maxY, G.y));
}
function photoZoomReset(animate) { G.s = 1; G.x = 0; G.y = 0; applyPhotoTransform(animate); }
function photoZoomTo(s, px, py) {
  // zoom around a point given relative to the centre of the stage, so the spot under the fingers stays put
  const k = s / G.s;
  G.x = px - (px - G.x) * k;
  G.y = py - (py - G.y) * k;
  G.s = s;
  clampPan();
  applyPhotoTransform(true);
}
function stagePoint(clientX, clientY) {
  const r = $('photoStage').getBoundingClientRect();
  return { x: clientX - (r.left + r.width / 2), y: clientY - (r.top + r.height / 2) };
}
function updatePhotoSub() {
  const ph = S.photo; if (!ph) return;
  const item = ph.list[ph.index];
  const bits = [];
  if (ph.list.length > 1) bits.push(`${ph.index + 1} of ${ph.list.length}`);
  bits.push(formatBytes(item.size));
  if (ph.dims && ph.dims.index === ph.index) bits.push(`${ph.dims.w} × ${ph.dims.h}`);
  if (item.encrypted) bits.push('decrypted on the fly');
  $('photoSub').textContent = bits.join(' · ');
}
function showPhoto(index, opening) {
  const ph = S.photo; if (!ph || !ph.list.length) return;
  const n = ph.list.length;
  const idx = ((index % n) + n) % n;
  const item = ph.list[idx];
  ph.index = idx;
  G.pointers.clear(); G.start = null; G.pinch = null; G.lastTap = 0;
  G.s = 1; G.x = 0; G.y = 0;
  $('photoStage').classList.remove('dragging', 'zoomed');
  const img = $('photoImg');
  img.classList.remove('ready');
  img.style.transform = '';
  img.alt = item.name;
  $('photoName').textContent = item.name;
  updatePhotoSub();
  const many = n > 1;
  $('photoPrev').classList.toggle('hidden', !many);
  $('photoNext').classList.toggle('hidden', !many);
  photoMsg(opening ? 'Opening from Telegram…' : '', true);
  img.src = photoSrc(item);
}
function stepPhoto(delta) {
  const ph = S.photo; if (!ph || ph.list.length < 2) return;
  showPhoto(ph.index + delta);
}
function photoLoaded() {
  const ph = S.photo; if (!ph) return;
  const img = $('photoImg');
  img.classList.add('ready');
  photoMsg('');
  if (img.naturalWidth && img.naturalHeight) ph.dims = { index: ph.index, w: img.naturalWidth, h: img.naturalHeight };
  updatePhotoSub();
}
function photoFailed() {
  const ph = S.photo; if (!ph) return;
  const item = ph.list[ph.index];
  $('photoImg').classList.remove('ready');
  const ext = (String(item.name).split('.').pop() || '').toUpperCase();
  photoMsg(`This ${ext || 'image'} file can't be shown here — the phone's built-in viewer has no decoder for it. Use the download button above to save it and open it in another app.`);
}
function openPhoto(item) {
  closeSheet();
  if (!photoSupported(item)) return;
  if (!S.state || S.state.locked) { toast('Unlock encryption first.', true); return; }
  closePlayer(true);
  if (S.photo) {
    // already open (e.g. the previous/next buttons raced with a tap): just move to the photo
    let i = S.photo.list.findIndex((x) => x.path === item.path);
    if (i < 0) { S.photo.list = photoList(item); i = S.photo.list.findIndex((x) => x.path === item.path); }
    showPhoto(i);
    return;
  }
  const list = photoList(item);
  S.photo = { list, index: Math.max(0, list.findIndex((x) => x.path === item.path)), pushed: false, dims: null };
  $('photoOverlay').classList.remove('hidden');
  // remembered in history so the phone's back button closes the viewer instead of leaving the folder
  history.pushState({ t2d: 'photo' }, '', location.href);
  S.photo.pushed = true;
  setKeepAwake(true);
  showPhoto(S.photo.index, true);
}
function closePhoto(fromHistory) {
  const ph = S.photo;
  if (!ph) return;
  S.photo = null;
  G.pointers.clear(); G.start = null; G.pinch = null;
  const img = $('photoImg');
  try { img.classList.remove('ready'); img.removeAttribute('src'); img.style.transform = ''; img.alt = ''; } catch {}
  $('photoStage').classList.remove('dragging', 'zoomed');
  $('photoOverlay').classList.add('hidden');
  photoMsg('');
  if (!S.player) setKeepAwake(false);
  if (!fromHistory && ph.pushed && history.state && history.state.t2d === 'photo') { try { history.back(); } catch {} }
}
function photoDownload() {
  if (S.photo) downloadItem(S.photo.list[S.photo.index]);
}

// Gestures: one finger drags (pans a zoomed picture, or pulls the picture aside to swipe to the
// next/previous one), two fingers pinch-zoom and pan together, a double tap zooms in/out.
function photoPinchState() {
  const pts = Array.from(G.pointers.values());
  const a = pts[0], b = pts[1];
  return { d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
}
function photoPointerDown(ev) {
  if (!S.photo || ev.target.closest('.photo-nav')) return;
  if (ev.pointerType === 'mouse' && ev.button !== 0) return;
  try { $('photoStage').setPointerCapture(ev.pointerId); } catch {}
  G.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (G.pointers.size === 1) {
    G.start = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, px: G.x, py: G.y, t: Date.now(), moved: false };
    G.pinch = null;
  } else if (G.pointers.size === 2) {
    const p = photoPinchState();
    G.pinch = { d: p.d, s: G.s, x: G.x, y: G.y, m: stagePoint(p.mx, p.my) };
    G.start = null;
  }
}
function photoPointerMove(ev) {
  if (!S.photo || !G.pointers.has(ev.pointerId)) return;
  G.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  const img = $('photoImg'), ready = img.classList.contains('ready');
  const stage = $('photoStage');
  if (G.pointers.size >= 2 && G.pinch) {
    const p = photoPinchState();
    if (!ready) return; // nothing on screen to zoom yet
    const s = Math.max(1, Math.min(PH_MAX_SCALE, G.pinch.s * (p.d / G.pinch.d)));
    const mid0 = G.pinch.m, mid = stagePoint(p.mx, p.my);
    // zoom around the fingers and follow the midpoint, so both the picture and the spot under the fingers track them
    const k = s / G.pinch.s;
    G.s = s;
    G.x = mid.x - (mid0.x - G.pinch.x) * k;
    G.y = mid.y - (mid0.y - G.pinch.y) * k;
    clampPan();
    applyPhotoTransform(false);
    stage.classList.add('dragging');
    return;
  }
  const st = G.start;
  if (!st || st.id !== ev.pointerId) return;
  const dx = ev.clientX - st.x, dy = ev.clientY - st.y;
  if (!st.moved && Math.hypot(dx, dy) > 6) st.moved = true;
  if (!st.moved || !ready) return; // a drag still counts as a swipe even when the picture failed to load
  if (G.s > 1.01) {
    G.x = st.px + dx; G.y = st.py + dy;
    clampPan();
    applyPhotoTransform(false);
    stage.classList.add('dragging');
  } else if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 4) {
    // pull the picture sideways (a little resistance) — let go past the threshold to change photo
    G.x = dx * 0.85;
    img.style.transition = 'none';
    img.style.transform = `translate3d(${G.x}px, 0, 0) scale(1)`;
    stage.classList.toggle('swiping', true);
  }
}
function photoPointerUp(ev) {
  if (!S.photo) return;
  const had = G.pointers.has(ev.pointerId);
  G.pointers.delete(ev.pointerId);
  const stage = $('photoStage');
  if (G.pointers.size >= 1) {
    // pinch over (one finger lifted): keep panning from where that finger is now, without a jump
    const rest = Array.from(G.pointers.entries())[0];
    G.pinch = null;
    G.start = { id: rest[0], x: rest[1].x, y: rest[1].y, px: G.x, py: G.y, t: Date.now(), moved: true };
    if (G.s <= 1.01) { G.s = 1; G.x = 0; G.y = 0; applyPhotoTransform(true); }
    return;
  }
  const st = G.start;
  G.start = null; G.pinch = null;
  stage.classList.remove('dragging');
  if (!had || !st) return;
  if (st.moved) {
    if (G.s <= 1.01) {
      const dx = ev.clientX - st.x;
      stage.classList.remove('swiping');
      if (Math.abs(dx) >= Math.min(70, stage.clientWidth * 0.18)) { G.x = 0; stepPhoto(dx < 0 ? 1 : -1); return; }
      photoZoomReset(true);
    }
    return;
  }
  if (ev.type === 'pointercancel' || G.pointers.size) return;
  if (!$('photoImg').classList.contains('ready')) return; // nothing on screen to zoom
  // a tap: two taps close together toggle zoom around the tapped spot
  const now = Date.now();
  if (now - G.lastTap < 320) {
    G.lastTap = 0;
    if (G.s > 1.01) photoZoomReset(true);
    else { const p = stagePoint(ev.clientX, ev.clientY); photoZoomTo(Math.max(2, Math.min(2.6, PH_MAX_SCALE)), p.x, p.y); }
  } else G.lastTap = now;
}

// ───────────────────────── Sheets & dialogs ─────────────────────────
function openSheet(title, sub, items) {
  $('sheetTitle').textContent = title;
  $('sheetSub').textContent = sub || '';
  $('sheetSub').classList.toggle('hidden', !sub);
  $('sheetItems').innerHTML = items.map((it, i) => `<button class="sheet-item ${it.danger ? 'danger' : ''}" data-si="${i}"><span class="si">${ic(it.icon || 'file', 21)}</span><span class="sm"><strong>${esc(it.label)}</strong>${it.sub ? `<span>${esc(it.sub)}</span>` : ''}</span></button>`).join('');
  $('sheetItems').querySelectorAll('[data-si]').forEach((b) => { b.addEventListener('click', () => { const it = items[Number(b.dataset.si)]; closeSheet(); setTimeout(() => it.onClick && it.onClick(), 30); }); });
  $('sheetOverlay').classList.remove('hidden');
  S.sheetOpen = true;
}
function closeSheet() { $('sheetOverlay').classList.add('hidden'); S.sheetOpen = false; }
function openDialog(opts) {
  return new Promise((resolve) => {
    S.dialog = { opts, resolve, busy: false };
    const icon = $('modalIcon');
    icon.className = 'modal-icon' + (opts.tone ? ' ' + opts.tone : '');
    icon.innerHTML = ic(opts.icon || 'info', 28);
    $('modalTitle').textContent = opts.title || '';
    $('modalText').textContent = opts.text || '';
    $('modalText').classList.toggle('hidden', !opts.text);
    $('modalField').classList.toggle('hidden', !opts.input);
    $('modalError').classList.add('hidden');
    const inp = $('modalInput');
    inp.value = opts.value || '';
    inp.type = opts.password ? 'password' : 'text';
    inp.placeholder = opts.placeholder || '';
    inp.inputMode = opts.inputMode || 'text';
    inp.autocomplete = 'off'; inp.autocapitalize = 'off'; inp.spellcheck = false;
    $('modalEye').classList.toggle('hidden', !opts.password);
    $('modalEye').innerHTML = ic('eye', 20);
    $('modalCancel').textContent = opts.cancelText || 'Cancel';
    $('modalOk').textContent = opts.confirmText || 'OK';
    $('modalOk').className = 'btn ' + (opts.danger ? 'danger' : 'primary');
    $('modalOk').disabled = false; $('modalCancel').disabled = false;
    $('modalOverlay').classList.remove('hidden');
    S.modalOpen = true;
    if (opts.input) setTimeout(() => { try { inp.focus(); } catch {} }, 90);
  });
}
function dialogError(msg) {
  const el = $('modalError'); el.textContent = msg || ''; el.classList.toggle('hidden', !msg);
}
async function dialogConfirm() {
  const d = S.dialog;
  if (!d || d.busy) return;
  let value = true;
  if (d.opts.input) {
    value = $('modalInput').value;
    if (!d.opts.password) value = value.trim();
    if (d.opts.required !== false && !value) { dialogError(d.opts.emptyError || 'Please enter a value.'); return; }
    if (d.opts.validate) { const msg = d.opts.validate(value); if (msg) { dialogError(msg); return; } }
  }
  if (d.opts.onSubmit) {
    d.busy = true; dialogError('');
    const ok = $('modalOk'); const old = ok.textContent; ok.disabled = true; ok.textContent = 'Working…';
    try {
      await d.opts.onSubmit(value);
      d.busy = false;
      closeDialog(value);
    } catch (e) {
      d.busy = false; ok.disabled = false; ok.textContent = old;
      dialogError(e.message || 'Something went wrong.');
    }
  } else closeDialog(value);
}
function closeDialog(value) {
  $('modalOverlay').classList.add('hidden');
  S.modalOpen = false;
  const d = S.dialog; S.dialog = null;
  if (d) d.resolve(value === undefined ? null : value);
}

async function promptRename(item) {
  const v = await openDialog({
    title: 'Rename', text: `New name for “${item.name}”. The file stays in Telegram; only the drive entry changes.`, input: true, value: item.name,
    confirmText: 'Rename', icon: 'edit',
    validate: (val) => (/[\\/]/.test(val) ? "Names can't contain / or \\." : ''),
    onSubmit: async (val) => { await api('/rename', { method: 'POST', body: { path: item.path, newName: val } }); },
  });
  if (v !== null) { toast('Renamed.'); await refreshAfterChange(item.type === 'dir' ? item.path : parentOf(item.path)); }
}
async function confirmDelete(item) {
  const isDir = item.type === 'dir';
  const text = isDir
    ? `Remove “${item.name}” from your drive? If it is a top-level folder, its private channel and files stay in Telegram and can be restored from Settings.`
    : `Delete “${item.name}” from your drive and from Telegram? This cannot be undone.`;
  const ok = await openDialog({
    title: isDir ? 'Remove folder?' : 'Delete file?', text, confirmText: isDir ? 'Remove' : 'Delete', danger: true, tone: 'danger', icon: 'trash',
    onSubmit: async () => { await api('/delete', { method: 'POST', body: { path: item.path } }); },
  });
  if (ok) {
    toast(isDir ? 'Folder removed from the drive.' : 'File deleted.');
    const parent = parentOf(item.path);
    if (S.path === item.path || S.path.startsWith(item.path + '/')) await refreshAfterChange(parent);
    else await refreshAfterChange(S.path);
  }
}
async function promptNewFolder() {
  const v = await openDialog({
    title: 'New folder', text: `Create a folder in ${S.path === '/' ? 'your drive' : S.path}. Top-level folders get their own private Telegram channel.`, input: true, placeholder: 'Folder name', confirmText: 'Create', icon: 'folderPlus',
    validate: (val) => (/[\\/]/.test(val) ? "Names can't contain / or \\." : ''),
    onSubmit: async (val) => { await api('/folder', { method: 'POST', body: { parent: S.path, name: val } }); },
  });
  if (v !== null) { toast('Folder created.'); await refreshAfterChange(S.path); }
}
async function refreshAfterChange(path) {
  try { S.state = await api('/state'); } catch {}
  if (S.state && S.state.locked) { renderLock(); return; }
  await loadList(path);
  if (S.view === 'settings') renderSettings(true);
  else if (S.view === 'transfers') renderTransfers();
  updateUploadMini();
}

// ───────────────────────── Uploads ─────────────────────────
function queueFiles(files, folder) {
  if (!files || !files.length) return;
  if (!S.state || S.state.locked) { toast('Unlock encryption before uploading.', true); return; }
  for (const file of files) {
    S.uploadQueue.push({ id: 'u' + (++S.uploadJobSeq), file, name: file.name, size: file.size, folder, status: 'queued', xhr: null, error: '', pct: 0 });
  }
  toast(`${files.length} file${files.length === 1 ? '' : 's'} queued for upload.`);
  if (!S.uploadRunning) runUploadQueue();
  updateUploadMini();
}
function uploadOne(job) {
  return new Promise((resolve, reject) => {
    const url = `/api/upload?path=${enc(job.folder)}&name=${enc(job.name)}&size=${enc(job.size)}&t=${enc(S.token)}`;
    const xhr = new XMLHttpRequest();
    job.xhr = xhr;
    xhr.open('PUT', url, true);
    xhr.setRequestHeader('x-t2d-token', S.token);
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) job.pct = Math.round(ev.loaded / ev.total * 100); updateUploadMini(); };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && data.ok) resolve(data);
      else reject(new Error(data.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Upload failed: the local service or network connection dropped.'));
    xhr.onabort = () => { const e = new Error('Upload cancelled'); e.cancelled = true; reject(e); };
    xhr.send(job.file);
  });
}
async function runUploadQueue() {
  S.uploadRunning = true;
  while (true) {
    const job = S.uploadQueue.find((j) => j.status === 'queued');
    if (!job) break;
    job.status = 'uploading';
    updateUploadMini();
    try {
      await uploadOne(job);
      job.status = 'done';
      job.done = true;
    } catch (e) {
      job.status = e.cancelled ? 'cancelled' : 'error';
      job.error = e.message;
      toast(`${job.name}: ${e.message}`, true);
    }
    S.uploadQueue = S.uploadQueue.filter((j) => j !== job || j.status === 'error');
    // If the user is still in the destination folder, refresh it to show the new file.
    if (job.status === 'done' && !S.state?.locked && S.view === 'files' && S.path === job.folder) await loadList(S.path);
    try { S.state = await api('/state'); } catch {}
    if (S.state && S.state.locked) { S.uploadQueue = []; break; }
    updateUploadMini();
  }
  S.uploadRunning = false;
  updateUploadMini();
}
function activeUploads() {
  const fromEngine = (S.state && S.state.transfers ? S.state.transfers : []).filter((t) => t.type === 'upload' && t.status === 'active');
  const local = S.uploadQueue.filter((j) => j.status === 'uploading' && !j.xhr?.__engineSeen);
  return { fromEngine, local };
}
function updateUploadMini() {
  const el = $('uploadMini');
  if (!S.state || S.state.status !== 'connected') { el.classList.add('hidden'); return; }
  const localActive = S.uploadQueue.filter((j) => j.status === 'uploading');
  const queued = S.uploadQueue.filter((j) => j.status === 'queued');
  const engActive = (S.state.transfers || []).filter((t) => t.type === 'upload' && t.status === 'active');
  if (!localActive.length && !queued.length && !engActive.length) { el.classList.add('hidden'); return; }
  if (S.view === 'transfers') { el.classList.add('hidden'); return; }
  const job = localActive[0] || queued[0];
  let text;
  if (job) {
    const totalN = localActive.length + queued.length;
    const p = job.status === 'queued' ? 'Waiting to upload' : `Uploading ${job.pct || 0}%`;
    text = `${p} · ${job.name}${totalN > 1 ? ` (+${totalN - 1} more)` : ''}`;
  } else {
    const t = engActive[0];
    const pct = t.total ? Math.min(100, Math.round(t.done / t.total * 100)) : 0;
    text = `Saving to Telegram ${pct}% · ${t.name}${engActive.length > 1 ? ` (+${engActive.length - 1} more)` : ''}`;
  }
  $('uploadMiniText').textContent = text;
  el.classList.remove('hidden');
  $('transferDot').classList.toggle('hidden', !(localActive.length || queued.length || engActive.length || hasActiveTransfers()));
}
function hasActiveTransfers() {
  return !!(S.state && (S.state.transfers || []).some((t) => t.status === 'active'));
}

// ───────────────────────── Transfers view ─────────────────────────
function transferCard(t) {
  const active = t.status === 'active';
  const pct = t.total ? Math.min(100, Math.round(t.done / t.total * 100)) : 0;
  let statusHtml;
  if (t.status === 'done') statusHtml = `<span class="ok">${t.type === 'download' ? 'Downloaded' : 'Saved to Telegram'}</span>`;
  else if (t.status === 'error') statusHtml = `<span class="err">${esc(t.error || 'Failed')}</span>`;
  else if (t.status === 'cancelled') statusHtml = `<span>Cancelled</span>`;
  else statusHtml = `<span>${t.total ? `${formatBytes(t.done)} of ${formatBytes(t.total)}` : 'Preparing…'}</span>`;
  return `<div class="transfer-card">
    <div class="transfer-ic ${t.type === 'upload' ? 'ic-folder' : 'ic-doc'}">${ic(t.type === 'upload' ? 'upload' : 'download', 21)}</div>
    <div class="transfer-main"><div class="transfer-top"><span class="transfer-name">${esc(t.name)}</span><span class="transfer-pct">${active ? (t.total ? pct + '%' : '…') : ''}</span></div>
      <div class="progress ${active && !t.total ? 'indeterminate' : ''}"><i style="width:${active ? (t.total ? pct : 35) : 100}%"></i></div>
      <div class="transfer-sub">${statusHtml}<span>${t.type === 'upload' ? 'Upload' : 'Download'}</span></div></div>
    ${active ? '' : `<button class="transfer-dismiss" data-dismiss-transfer="${esc(t.id)}" aria-label="Dismiss">${ic('x', 17)}</button>`}
  </div>`;
}
function renderTransfers() {
  if (!S.state) return;
  const wrap = $('transfersContent');
  const engine = S.state.transfers || [];
  const localActive = S.uploadQueue.filter((j) => j.status === 'uploading');
  const localQueued = S.uploadQueue.filter((j) => j.status === 'queued');
  const cards = [];
  // Local entries: active XHRs that the engine has not reported yet, plus waiting jobs and upload errors.
  const engineActiveNames = new Set(engine.filter((t) => t.status === 'active').map((t) => t.type + '|' + t.name));
  for (const j of [...localActive, ...localQueued]) {
    if (j.status === 'uploading' && engineActiveNames.has('upload|' + j.name)) continue;
    cards.push(transferCard({ id: j.id, type: 'upload', name: j.name, done: j.size * (j.pct || 0) / 100, total: j.size, status: j.status === 'queued' ? 'active' : 'active', error: '' }));
  }
  for (const j of S.uploadQueue.filter((x) => x.status === 'error')) cards.push(transferCard({ id: j.id, type: 'upload', name: j.name, done: 0, total: j.size, status: 'error', error: j.error }));
  for (const t of engine) cards.push(transferCard(t));
  const note = `<div class="note-card"><span class="ci">${ic('info', 18)}</span><span>Uploads are sent straight to your private Telegram channel. Downloads are saved by Android to your <b>Downloads</b> folder — open them from the notification or the Files app.</span></div>`;
  wrap.innerHTML = note + (cards.length ? cards.join('') : `<div class="empty"><div class="empty-art">${ic('transfer', 46, 1.5)}</div><h3>No transfers yet</h3><p>Files you upload or download in this session appear here with live progress.</p></div>`);
  $('transferDot').classList.toggle('hidden', !(cards.length && (localActive.length || localQueued.length || hasActiveTransfers())));
  wrap.querySelectorAll('[data-dismiss-transfer]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.dismissTransfer;
    if (id.startsWith('u')) { S.uploadQueue = S.uploadQueue.filter((j) => j.id !== id); renderTransfers(); return; }
    try { await api('/transfers/dismiss', { method: 'POST', body: { id } }); S.state = await api('/state'); renderTransfers(); } catch (e) { toast(e.message, true); }
  }));
}

// ───────────────────────── Settings view ─────────────────────────
function settingsSignature() {
  const st = S.state;
  return [st.status, st.locked, st.vault.exists, st.vault.unlocked, st.user && st.user.id, st.apiId, st.channel && st.channel.title, st.stats.files, st.stats.bytes, (st.remotos || []).length, S.settingsLogsOpen ? 1 : 0].join('|');
}
function renderSettings(force) {
  if (!S.state) return;
  const st = S.state;
  const sig = settingsSignature();
  if (!force && sig === S.settingsSig) return;
  S.settingsSig = sig;
  const user = st.user || {};
  const vault = st.vault || {};
  const vaultBadge = !vault.exists ? '<span class="badge muted">Off</span>' : st.locked ? '<span class="badge warn">Locked</span>' : '<span class="badge ok">Unlocked</span>';
  const removed = st.remotos || [];
  let html = '';
  html += `<div class="settings-group"><h4 class="settings-title">Account</h4><div class="settings-card">
    <div class="set-row"><div class="set-ic">${ic('user', 20)}</div><div class="set-main"><strong>${esc(user.name || 'Telegram account')}</strong><span>${esc([user.username ? '@' + user.username : '', user.phone || ''].filter(Boolean).join(' · ') || 'Signed in')}</span></div></div>
    <div class="set-row"><div class="set-ic">${ic('cloud', 20)}</div><div class="set-main"><strong>${esc((st.channel && st.channel.title) || 'Tele2Drive')}</strong><span>Private Telegram storage channel · ${st.stats.files} files · ${formatBytes(st.stats.bytes)}</span></div></div>
    <div class="set-row"><div class="set-ic">${ic('key', 20)}</div><div class="set-main"><strong>Telegram API key</strong><span>api_id ${esc(st.apiId || 'not set')} · stored only on this phone</span></div></div>
  </div></div>`;

  html += `<div class="settings-group"><h4 class="settings-title">Drive &amp; encryption</h4><div class="settings-card">
    <button class="set-row" data-set="refresh"><div class="set-ic">${ic('refresh', 20)}</div><div class="set-main"><strong>Refresh from Telegram</strong><span>Merge index changes and import files sent to your folder channels from other devices</span></div><span class="set-side">${ic('chevronRight', 18)}</span></button>
    <div class="set-row"><div class="set-ic">${ic('shield', 20)}</div><div class="set-main"><strong>Encryption</strong><span>${!vault.exists ? 'Not enabled for this drive. Files are stored as-is in your private channel.' : st.locked ? 'Encrypted drive. Unlock with your Tele2Drive encryption password.' : 'Unlocked for this session. New uploads are encrypted.'}</span></div><span class="set-side">${vaultBadge}</span></div>
    ${vault.exists ? (st.locked
      ? `<button class="set-row" data-set="unlock"><div class="set-ic">${ic('unlock', 20)}</div><div class="set-main"><strong>Unlock encryption</strong><span>Enter the encryption password set in Tele2Drive</span></div><span class="set-side">${ic('chevronRight', 18)}</span></button>`
      : `<button class="set-row" data-set="lock"><div class="set-ic">${ic('lock', 20)}</div><div class="set-main"><strong>Lock encryption</strong><span>Hide encrypted files until the password is entered again</span></div><span class="set-side">${ic('chevronRight', 18)}</span></button>`) : ''}
  </div></div>`;

  if (removed.length || (st.vault && st.vault.exists && !st.vault.unlocked && !st.locked)) {
    html += `<div class="settings-group"><h4 class="settings-title">Folders removed from the drive</h4><div class="settings-card">`;
    if (!removed.length) html += `<div class="set-row"><div class="set-main"><span>No removed folders. Folders you remove from the drive stay in Telegram and can be restored here.</span></div></div>`;
    for (const f of removed) html += `<div class="removed-item"><div><strong>${esc(f.path)}</strong><span>Channel: ${esc(f.title || 'Private channel')} · ${f.arquivos || 0} file${f.arquivos === 1 ? '' : 's'}</span></div><button class="btn ghost small" data-restore="${esc(f.chave)}">${ic('restore', 17)} Restore</button></div>`;
    html += `</div></div>`;
  }

  html += `<div class="settings-group"><h4 class="settings-title">About</h4><div class="settings-card">
    <button class="set-row" data-set="toggle-logs"><div class="set-ic">${ic('info', 20)}</div><div class="set-main"><strong>Tele2Drive for Android</strong><span>App ${esc(st.version)} · compatible with Tele2Drive ${esc(st.engineVersion)} storage format</span></div><span class="set-side">${ic(S.settingsLogsOpen ? 'chevronLeft' : 'chevronRight', 18)}</span></button>
    ${S.settingsLogsOpen ? `<div style="padding:12px"><div class="log-box">${esc((st.logs || []).join('\n') || 'No log entries yet.')}</div></div>` : ''}
  </div></div>`;

  html += `<div class="settings-group"><div class="settings-card"><button class="set-row set-danger" data-set="logout"><div class="set-ic">${ic('logout', 20)}</div><div class="set-main"><strong>Sign out</strong><span>Ends this session on the phone. Files stay in Telegram.</span></div><span class="set-side">${ic('chevronRight', 18)}</span></button></div></div>`;
  html += `<p class="about-credit">Android companion built around the open-source <b>Tele2Drive</b> engine by dimzfrantic, based on Xerife TeleDisco by Xerife Tech.<br>Unofficial · not affiliated with Telegram. Beta software — keep backups of anything irreplaceable.</p>`;
  $('settingsContent').innerHTML = html;
}
async function handleSettingClick(el) {
  const act = el.dataset.set;
  if (act === 'refresh') {
    busy(true, 'Checking Telegram for changes…');
    try {
      const out = await api('/refresh', { method: 'POST', body: {} });
      applyReturnedState(out);
      if (out.locked) toast('Unlock encryption to merge changes.', true);
      else toast(out.imported ? `Refresh complete — ${out.imported} new file(s) imported.` : 'Your drive is up to date.');
      await refreshAfterChange(S.path);
    } catch (e) { toast(e.message, true); }
    finally { busy(false); }
  } else if (act === 'unlock') {
    await promptUnlockVault();
  } else if (act === 'lock') {
    busy(true, 'Locking encryption…');
    try { const out = await api('/vault/lock', { method: 'POST', body: {} }); applyReturnedState(out); S.prevLocked = true; handleState(S.state); toast('Encryption locked.'); }
    catch (e) { toast(e.message, true); } finally { busy(false); }
  } else if (act === 'toggle-logs') {
    S.settingsLogsOpen = !S.settingsLogsOpen;
    renderSettings(true);
  } else if (act === 'logout') {
    await confirmLogout();
  }
}
async function promptUnlockVault() {
  const v = await openDialog({
    title: 'Unlock encryption', text: 'Enter the Tele2Drive encryption password for this drive. It unlocks the index and encrypted files for this session only.', input: true, password: true, placeholder: 'Encryption password', confirmText: 'Unlock', icon: 'unlock',
    onSubmit: async (val) => {
      const out = await api('/vault/unlock', { method: 'POST', body: { password: val } });
      applyReturnedState(out);
    },
  });
  if (v !== null) {
    toast('Encryption unlocked.');
    S.prevLocked = false;
    handleState(S.state);
    await loadList(S.path);
  }
}
async function confirmLogout() {
  const ok = await openDialog({
    title: 'Sign out?', text: 'Tele2Drive will forget this phone’s session. Your files and channels stay in Telegram. Make sure any uploads have finished first.', confirmText: 'Sign out', danger: true, tone: 'danger', icon: 'logout',
    onSubmit: async () => { const out = await api('/logout', { method: 'POST', body: {} }); applyReturnedState(out); },
  });
  if (ok) {
    S.listing = null; S.path = '/'; S.view = 'files'; S.authTab = 'phone'; S.authErr = ''; S.authKey = ''; S.settingsSig = '';
    S.uploadQueue = []; S.search = ''; history.replaceState({ t2d: 'folder', path: '/' }, '', location.href);
    toast('Signed out.');
    handleState(S.state);
  }
}

// ───────────────────────── Polling ─────────────────────────
async function pollState() {
  try {
    const st = await api('/state');
    S.pollFails = 0;
    handleState(st);
  } catch (e) {
    S.pollFails++;
    if (S.pollFails === 4) toast('Lost connection to the local Tele2Drive service.', true);
  }
}
let searchTimer = null;
function onSearchInput() {
  const q = $('searchInput').value.trim();
  $('searchClear').classList.toggle('hidden', !q);
  clearTimeout(searchTimer);
  if (!q) { S.search = ''; S.searchResults = null; $('searchInfo').classList.add('hidden'); renderList(); return; }
  if (q.length < 2) { $('searchInfo').classList.remove('hidden'); $('searchInfo').textContent = 'Type at least 2 characters to search.'; return; }
  S.search = q; S.searchResults = null;
  $('searchInfo').classList.remove('hidden'); $('searchInfo').textContent = `Searching for “${q}”…`;
  $('fileList').innerHTML = '<div class="loading-list">' + '<div class="skel"></div>'.repeat(4) + '</div>';
  searchTimer = setTimeout(async () => {
    const want = q;
    try {
      const data = await api('/search?q=' + enc(want));
      if (S.search !== want) return;
      S.searchResults = data.items;
      $('searchInfo').textContent = `${data.items.length} result${data.items.length === 1 ? '' : 's'} for “${want}”`;
      renderList();
    } catch (e) { if (S.search === want) { $('searchInfo').textContent = e.message; } }
  }, 260);
}

// ───────────────────────── Event wiring ─────────────────────────
function bindEvents() {
  // Auth card (delegated)
  $('authCard').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-auth]');
    if (!btn) return;
    const act = btn.dataset.auth;
    S.authErr = '';
    if (act === 'open-mytelegram') { ev.preventDefault(); if (window.T2D) window.T2D.openExternal('https://my.telegram.org/apps'); else window.open('https://my.telegram.org/apps', '_blank'); return; }
    if (act === 'tab-phone') { S.authTab = 'phone'; renderAuth(true); return; }
    if (act === 'tab-qr') { S.authTab = 'qr'; renderAuth(true); return; }
    if (act === 'edit-key') { S.forceKeyForm = true; renderAuth(true); return; }
    if (act === 'change-number') { S.phoneForm = true; try { const out = await api('/logout', { method: 'POST', body: {} }); applyReturnedState(out); S.forceKeyForm = false; } catch {} handleState(S.state); return; }
    if (act === 'cancel-qr') { try { const out = await api('/login/qr/cancel', { method: 'POST', body: {} }); applyReturnedState(out); } catch {} renderAuth(true); return; }
    if (act === 'start-qr') {
      btn.disabled = true;
      try { const out = await api('/login/qr/start', { method: 'POST', body: {} }); applyReturnedState(out); renderAuth(true); }
      catch (e) { S.authErr = e.message; renderAuth(true); }
      return;
    }
    if (act === 'logout') {
      busy(true, 'Signing out…');
      try { const out = await api('/logout', { method: 'POST', body: {} }); applyReturnedState(out); } catch (e) { S.authErr = e.message; }
      busy(false); S.forceKeyForm = false; S.phoneForm = false; renderAuth(true);
    }
  });
  // Auth card forms (delegated submit/click)
  $('authCard').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.target;
    S.authErr = '';
    const submit = form.querySelector('button[type=submit]');
    const old = submit ? submit.textContent : '';
    if (submit) { submit.disabled = true; submit.textContent = 'Please wait…'; }
    // Rebuild right away so the form shows the error at once; renderAuth() keeps what was typed
    // and puts focus back in the same field.
    const showErr = (msg) => { S.authErr = msg; S.authKey = ''; renderAuth(false); };
    try {
      if (form.id === 'keyForm') {
        const out = await api('/key', { method: 'POST', body: { apiId: $('apiIdInput').value.trim(), apiHash: $('apiHashInput').value.trim() } });
        applyReturnedState(out); S.forceKeyForm = false; S.authTab = 'phone'; S.authKey = ''; renderAuth(true); return;
      }
      if (form.id === 'phoneForm') {
        const phone = $('phoneInput').value.trim();
        if (!phone) throw new Error('Enter your phone number with the country code.');
        const out = await api('/login/send-code', { method: 'POST', body: { phone } });
        applyReturnedState(out); S.authKey = ''; renderAuth(true); return;
      }
      if (form.id === 'codeForm') {
        const code = $('codeInput').value.trim();
        if (!code) throw new Error('Enter the code Telegram sent you.');
        const out = await api('/login/sign-in', { method: 'POST', body: { code } });
        applyReturnedState(out); S.authKey = ''; handleState(S.state); return;
      }
      if (form.id === 'passwordForm') {
        const pw = $('authPassword').value;
        if (!pw) throw new Error('Enter your Telegram two-step password.');
        const out = await api('/login/password', { method: 'POST', body: { password: pw } });
        applyReturnedState(out); S.authKey = ''; handleState(S.state); return;
      }
    } catch (e) {
      showErr(e.message || 'Request failed.');
    } finally {
      if (submit && document.body.contains(submit)) { submit.disabled = false; submit.textContent = old; }
    }
  });
  // auth forms don't bubble submit in some WebViews when innerHTML replaced? They do bubble.
  $('authCard').addEventListener('input', (ev) => {
    if (ev.target && ev.target.id === 'codeInput') ev.target.value = ev.target.value.replace(/[^0-9]/g, '').slice(0, 8);
  });
  // Password eyes (delegated globally)
  document.addEventListener('click', (ev) => {
    const eye = ev.target.closest('.eye[data-eye], #modalEye');
    if (!eye) return;
    let input;
    if (eye.id === 'modalEye') input = $('modalInput');
    else input = $(eye.dataset.eye);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    eye.innerHTML = ic(show ? 'eyeOff' : 'eye', 20);
  });

  // App bar / nav / FAB
  $('profileBtn').addEventListener('click', () => switchView('settings'));
  document.querySelectorAll('.nav-btn').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
  $('fab').addEventListener('click', () => {
    if (S.state && S.state.locked) { toast('Unlock encryption first.', true); return; }
    openSheet('Add to ' + (S.path === '/' ? 'Tele2Drive' : baseOf(S.path)), 'Uploads go straight to your private Telegram channel.', [
      { icon: 'upload', label: 'Upload files', sub: 'Pick one or more files from this phone', onClick: () => $('fileInput').click() },
      { icon: 'folderPlus', label: 'New folder', sub: 'Top-level folders get their own private channel', onClick: () => promptNewFolder() },
    ]);
  });
  $('fileInput').addEventListener('change', () => {
    const files = Array.from($('fileInput').files || []);
    $('fileInput').value = '';
    if (files.length) queueFiles(files, S.path);
  });
  $('emptyUploadBtn').addEventListener('click', () => $('fileInput').click());
  $('emptyFolderBtn').addEventListener('click', () => promptNewFolder());
  $('upBtn').addEventListener('click', () => { if (S.path !== '/') navigate(parentOf(S.path)); });

  // File list (delegated)
  $('crumbs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-crumb]'); if (b) navigate(b.dataset.crumb); });
  $('fileList').addEventListener('click', (ev) => {
    if (ev.target.closest('[data-retry-list]')) { loadList(S.path); return; }
    const more = ev.target.closest('[data-act="more"]');
    const row = ev.target.closest('[data-act="open"]');
    if (!row) return;
    let item;
    const path = row.dataset.path;
    if (S.search.length >= 2 && S.searchResults) item = S.searchResults.find((x) => x.path === path);
    else item = ((S.listing && S.listing.items) || []).find((x) => x.path === path);
    if (!item) return;
    if (more) { ev.stopPropagation(); openItemSheet(item); return; }
    if (S.search.length >= 2) { if (item.type === 'dir') { clearSearch(false); navigate(item.path); } else openItemSheet(item); return; }
    if (item.type === 'dir') navigate(item.path); else openItemSheet(item);
  });
  $('fileList').addEventListener('keydown', (ev) => {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('.file-card')) { ev.preventDefault(); ev.target.click(); }
  });

  // Search
  $('searchInput').addEventListener('input', onSearchInput);
  $('searchInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ev.target.blur(); });
  $('searchClear').addEventListener('click', () => { clearSearch(); $('searchInput').focus(); });

  // Sheets / modal / busy
  $('sheetCancel').addEventListener('click', closeSheet);
  $('sheetOverlay').addEventListener('click', (ev) => { if (ev.target === $('sheetOverlay')) closeSheet(); });

  // Media player
  $('playerClose').addEventListener('click', () => closePlayer());
  $('playerDownload').addEventListener('click', playerDownload);
  // Song buttons: previous / play-pause / next
  $('playerStage').addEventListener('click', (ev) => {
    const pl = S.player;
    if (!pl || pl.kind !== 'audio' || !pl.bar) return;
    const b = ev.target.closest('button');
    if (!b || !pl.bar.contains(b) || b.disabled) return;
    if (b.hasAttribute('data-toggle')) playerToggle();
    else if (b.hasAttribute('data-skip')) playerStep(Number(b.dataset.skip));
  });

  // Photo viewer
  $('photoClose').addEventListener('click', () => closePhoto());
  $('photoDownload').addEventListener('click', photoDownload);
  $('photoPrev').addEventListener('click', () => stepPhoto(-1));
  $('photoNext').addEventListener('click', () => stepPhoto(1));
  $('photoImg').addEventListener('load', photoLoaded);
  $('photoImg').addEventListener('error', () => { if (S.photo) photoFailed(); });
  const stage = $('photoStage');
  stage.addEventListener('pointerdown', photoPointerDown);
  stage.addEventListener('pointermove', photoPointerMove);
  stage.addEventListener('pointerup', photoPointerUp);
  stage.addEventListener('pointercancel', photoPointerUp);
  window.addEventListener('keydown', (ev) => {
    if (!S.photo) return;
    if (ev.key === 'Escape') closePhoto();
    else if (ev.key === 'ArrowLeft') stepPhoto(-1);
    else if (ev.key === 'ArrowRight') stepPhoto(1);
  });
  $('modalCancel').addEventListener('click', () => { if (S.dialog && !S.dialog.busy) closeDialog(null); });
  $('modalOk').addEventListener('click', dialogConfirm);
  $('modalOverlay').addEventListener('click', (ev) => { if (ev.target === $('modalOverlay') && S.dialog && !S.dialog.busy) closeDialog(null); });
  $('modalInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); dialogConfirm(); } });
  $('modalInput').addEventListener('input', () => dialogError(''));
  $('modalInput').addEventListener('focus', () => { if (S.dialog && S.dialog.opts.input) setTimeout(() => $('modalInput').select(), 20); }, { once: true });

  // Transfers / settings containers
  $('transfersRefresh').addEventListener('click', async () => { try { await api('/state').then(handleState); applyView(); } catch {} });
  $('settingsContent').addEventListener('click', async (ev) => {
    const setB = ev.target.closest('[data-set]');
    if (setB) { await handleSettingClick(setB); return; }
    const rest = ev.target.closest('[data-restore]');
    if (rest) {
      busy(true, 'Restoring folder…');
      try { await api('/restore', { method: 'POST', body: { key: rest.dataset.restore } }); toast('Folder restored to the drive.'); S.state = await api('/state'); renderSettings(true); }
      catch (e) { toast(e.message, true); } finally { busy(false); }
    }
  });

  // Vault inline form
  $('inlineUnlockForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pw = $('inlineVaultPassword').value;
    if (!pw) return;
    const btn = ev.target.querySelector('button[type=submit]'); const old = btn.textContent; btn.disabled = true; btn.textContent = 'Unlocking…';
    try {
      const out = await api('/vault/unlock', { method: 'POST', body: { password: pw } });
      applyReturnedState(out); $('inlineVaultPassword').value = ''; toast('Encryption unlocked.');
      S.prevLocked = false; handleState(S.state); await loadList(S.path);
    } catch (e) { toast(e.message || 'Wrong encryption password.', true); }
    finally { btn.disabled = false; btn.textContent = old; }
  });

  // Back navigation / history
  window.addEventListener('popstate', (ev) => {
    closeSheet();
    if (S.player) closePlayer(true); // back button pressed while the player was open
    if (S.photo) closePhoto(true); // ... or while a photo was open
    const st = ev.state;
    if (st && st.t2d === 'folder') {
      S.view = 'files'; S.search = ''; S.searchResults = null; $('searchInput').value = ''; $('searchClear').classList.add('hidden'); $('searchInfo').classList.add('hidden');
      applyView(); loadList(st.path);
    } else if (st && st.t2d === 'view') {
      S.view = st.view; applyView();
    } else if (S.state && S.state.status === 'connected') {
      S.view = 'files'; applyView(); loadList('/');
    }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { pollState(); if (S.state && S.state.status === 'connected' && S.view === 'files' && !S.state.locked) loadList(S.path); } });
}

// ───────────────────────── Boot ─────────────────────────
async function boot() {
  const params = new URLSearchParams(location.search);
  S.token = params.get('t') || sessionStorage.getItem('t2d_token') || '';
  if (S.token) sessionStorage.setItem('t2d_token', S.token);
  initIcons();
  bindEvents();
  history.replaceState({ t2d: 'folder', path: '/' }, '', location.pathname + '?t=' + enc(S.token));
  if (!S.token) { $('authScreen').classList.remove('hidden'); $('authCard').innerHTML = '<h2 class="auth-title">Open from the app</h2><p class="auth-sub">This page is served by the Tele2Drive Android app. Please launch the app again.</p>'; return; }
  pollState();
  setInterval(pollState, 1500);
  setInterval(updateQrExpiry, 500);
  // While transfers are active, refresh the transfers view and mini bar more often.
  setInterval(() => {
    if (!S.state || S.state.status !== 'connected') return;
    updateUploadMini();
    if (S.view === 'transfers') {
      // state poll every 1.5s is enough for Telegram progress; local progress is updated by XHR events.
      renderTransfers();
    }
  }, 1000);
}
boot();
