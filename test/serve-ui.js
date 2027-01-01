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
require(path.join(PROJ, 'main.js'));
console.log('UI test server: http://127.0.0.1:' + PORT + '/?t=' + TOKEN);
