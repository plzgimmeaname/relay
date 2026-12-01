// The desktop app's own files: read from disk, or from inside the standalone binary.
const fs = require('fs');
const path = require('path');

const FILES = {
  'index.html': 'text/html; charset=utf-8',
  'style.css': 'text/css; charset=utf-8',
  'app.js': 'application/javascript; charset=utf-8',
  'markdown.js': 'application/javascript; charset=utf-8',
};

function embedded() {
  try {
    const sea = require('node:sea');
    return sea.isSea() ? sea : null;
  } catch {
    return null; // Node 18 has no node:sea
  }
}

function read(name) {
  if (!Object.hasOwn(FILES, name)) return null;
  const sea = embedded();
  const body = sea ? Buffer.from(sea.getAsset(name)) : fs.readFileSync(path.join(__dirname, '..', 'desktop', 'public', name));
  return { type: FILES[name], body };
}

module.exports = { read, FILES };
