'use strict';
// In-memory stand-in for src/telegram.js used only by the offline API test.
const path = require('path');
const crypto = require('crypto');
const PROJ = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'nodejs-project');
const { aplicarCTR } = require(path.join(PROJ, 'src', 'cifra.js'));

const state = {
  msgs: new Map(),       // "tdc:123" or "c2000:123" -> { data, caption, name, ref }
  deleted: [],
  nextMsgId: 5000,
  index: null,           // { id, json }
  nextIndexId: 100,
};

class FakeError extends Error {
  constructor(msg) { super(msg); this.errorMessage = msg; }
}

class TelegramStorage {
  constructor(opts = {}) {
    this.apiId = opts.apiId;
    this.apiHash = opts.apiHash;
    this.log = opts.log || (() => {});
    this.chave = null;
    this.index = null;
    this.peer = { type: 'channel', id: '1001', hash: '777' };
    this.connected = false;
    this._session = opts.session === undefined ? 'FAKE-SESSION' : opts.session;
    this.channels = new Map();
    this._password = 'two-step-pw';
  }
  sessionString() { return this._session; }
  async connect() { this.connected = true; }
  async disconnect() { this.connected = false; }
  async sessaoValida() { return true; }
  async me() { return { id: 42, name: 'Test User', username: 'tester', phone: '+15550000000' }; }
  async sendCode(phone) { this._phone = phone; return { viaApp: true }; }
  async signIn(code) {
    if (String(code) !== '12345') throw new FakeError('PHONE_CODE_INVALID');
    this._session = 'FAKE-SESSION';
    return { ok: true };
  }
  async checkPassword(pw) {
    if (String(pw) !== this._password) throw new FakeError('PASSWORD_HASH_INVALID');
    return true;
  }
  async logout() { this._session = ''; }
  async ensureChannel(saved) {
    // Like the real implementation: use the saved reference, otherwise look the channel up by its
    // mark in the dialogs and only create one when none exists.
    if (saved && saved.id) return { id: saved.id, hash: saved.hash, title: saved.title, created: false };
    if (state.mainChannel) return { ...state.mainChannel, created: false };
    state.mainChannel = { id: '1001', hash: '777', title: 'Tele2Drive' };
    return { ...state.mainChannel, created: true };
  }
  async backupIndex(json) {
    if (!this.chave && json.meta && json.meta.cifra) throw new FakeError('refusing plaintext index');
    const id = ++state.nextIndexId;
    state.index = { id, json: JSON.parse(JSON.stringify(json)) };
    return id;
  }
  async findLatestIndex(known) {
    const cur = state.index;
    if (!cur) return null;
    if (known && Number(known) === cur.id) return { igual: true, msgId: cur.id };
    const j = cur.json;
    if (!this.chave && j.meta && j.meta.cifra) return { msgId: cur.id, cifrado: true, vault: j.meta.cifra };
    return { msgId: cur.id, data: JSON.parse(JSON.stringify(j)) };
  }
  async deleteMessages(ids, ref) {
    for (const id of ids) {
      const key = (ref ? 'c' + ref.id : 'tdc') + ':' + id;
      state.deleted.push(key);
      state.msgs.delete(key);
    }
  }
  novoEnvio({ nome, tamanho, ref, cifrar, onProgress }) {
    const chunks = [];
    let recebido = 0;
    let cancelado = false;
    const iv = cifrar ? crypto.randomBytes(16) : null;
    const cipher = cifrar ? crypto.createCipheriv('aes-256-ctr', cifrar, iv) : null;
    return {
      async escrever(buf) {
        if (cancelado) throw new Error('Upload cancelled');
        recebido += buf.length;
        chunks.push(Buffer.from(cifrar ? cipher.update(buf) : buf));
        if (onProgress) onProgress(recebido);
      },
      async concluir(caption) {
        if (cancelado) throw new Error('Upload cancelled');
        if (recebido === 0) throw new Error('Empty files are not sent to Telegram');
        let body = Buffer.concat(chunks);
        if (cipher) body = Buffer.concat([body, cipher.final()]);
        const msgId = ++state.nextMsgId;
        state.msgs.set((ref ? 'c' + ref.id : 'tdc') + ':' + msgId, { data: body, caption, name: nome, ref: ref || null, plainSize: recebido, at: Date.now() });
        return cifrar ? { msgId, size: recebido, cx: iv.toString('base64') } : { msgId, size: recebido };
      },
      cancelar() { cancelado = true; },
      get recebido() { return recebido; },
    };
  }
  async *readRange(part, start, end) {
    const ref = part.chat || null;
    const key = (ref ? 'c' + ref.id : 'tdc') + ':' + part.msgId;
    const m = state.msgs.get(key);
    if (!m) throw new FakeError('Message not found: ' + key);
    let data = m.data;
    if (part.cx) {
      if (!this.chave) throw new FakeError('This file is encrypted.');
      data = aplicarCTR(this.chave, part.cx, 0, data);
    }
    const total = Math.min(part.size, data.length);
    const s = Math.max(0, start || 0);
    const e = end === undefined ? total - 1 : Math.min(end, total - 1);
    for (let o = s; o <= e; o += 262144) yield data.subarray(o, Math.min(e + 1, o + 262144));
  }
  async criarCanal(titulo) {
    const id = String(2000 + this.channels.size);
    this.channels.set(id, { id, title: titulo });
    return { type: 'channel', id, hash: '888' };
  }
  async renomearCanal(ref, titulo) {
    const c = this.channels.get(String(ref.id));
    if (c) c.title = titulo;
    return titulo;
  }
  async meusCanais() { return [...this.channels.values()]; }
  async *varrerCanal(ref, minId) {
    if (!ref) return;
    const prefix = 'c' + ref.id + ':';
    const entries = [...state.msgs.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .map(([k, m]) => ({ id: Number(k.slice(prefix.length)), m }))
      .filter((x) => x.id > (minId || 0))
      .sort((a, b) => a.id - b.id);
    for (const { id, m } of entries) {
      // Date the messages 11 minutes in the past: files uploaded by a drive are only imported into
      // folder channels once they are older than the 10-minute "wait for the index" window.
      yield { msg: { id, message: m.caption || '', date: Math.floor((m.at - 11 * 60 * 1000) / 1000), media: { document: {} } }, info: { name: m.name, size: m.plainSize } };
    }
  }
  async mensagensExistem(ref, ids) { return ids.map(() => true); }
}

module.exports = {
  TelegramStorage,
  CHANNEL_TITLE: 'Tele2Drive',
  CHANNEL_MARK: '#teledisco-v1',
  ANON_MARK: '#t2d-v2',
  INDEX_FILE_NAME: 'teledisco-indice.json',
  INDEX_FILE_CIFRADO: 'c4a1f8be93d07e12.dat',
  validarChave: () => true,
  __state: state,
};
