'use strict';
/* Runs the real backend + Web UI against the in-memory fake of src/telegram.js for browser testing. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const PROJ = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'nodejs-project');
const fake = require('./fake-telegram');
const tgPath = require.resolve(path.join(PROJ, 'src', 'telegram.js'));
require.cache[tgPath] = { id: tgPath, filename: tgPath, loaded: true, exports: fake };

// Temp data dir (override with T2D_UI_DATA); wiped on every run.
const dataDir = process.env.T2D_UI_DATA || path.join(os.tmpdir(), 'tele2drive-test-ui-data');
fs.rmSync(dataDir, { recursive: true, force: true });
const PORT = 47995;
const TOKEN = 'uitest';
process.argv = ['node', 'main.js', '--data', dataDir, '--port', String(PORT), '--token', TOKEN];
const { engine } = require(path.join(PROJ, 'main.js'));
// Album-art lookups never touch the network in tests: the "online catalogue" is a tiny in-memory PNG.
const fx = require('./media-fixtures');
engine._coverLookup = async (want) => {
  // One known song in the "catalogue"; anything else (e.g. tone.wav) has no cover.
  if (/daft punk/i.test(want.artist || '') && /get lucky/i.test(want.title || '')) {
    return { data: fx.png(96, 96, [244, 114, 182]), mime: 'image/png', source: 'itunes', artist: 'Daft Punk', title: 'Get Lucky', album: 'Random Access Memories' };
  }
  return null;
};
console.log('UI test server: http://127.0.0.1:' + PORT + '/?t=' + TOKEN);
