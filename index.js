// Root launcher for hosting platforms. Supports project files at repository root
// (src/index.js) or nested one level under release/ (release/src/index.js).
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const candidates = [
  path.join(__dirname, 'src', 'index.js'),
  path.join(__dirname, 'release', 'src', 'index.js'),
];

const entry = candidates.find((candidate) => fs.existsSync(candidate));

if (!entry) {
  console.error('DarkBot startup failed: src/index.js was not found.');
  console.error('Expected either ./src/index.js or ./release/src/index.js relative to:', __dirname);
  console.error('Ensure the bot source folder (src/) is committed to the GitHub repository.');
  process.exit(1);
}

console.log(`Starting DarkBot from ${path.relative(__dirname, entry)}`);
require(entry);
