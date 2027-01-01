'use strict';
// Loaded with `node -r preload.js main.js` so that src/telegram.js resolves to the fake.
const path = require('path');
const PROJ = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'nodejs-project');
const tgPath = require.resolve(path.join(PROJ, 'src', 'telegram.js'));
const fake = require('./fake-telegram');
require.cache[tgPath] = { id: tgPath, filename: tgPath, loaded: true, exports: fake };
