#!/usr/bin/env node
// Builds the desktop app as one executable that doesn't need Node installed, using
// Node's own single-executable support (no dependencies). Output goes to dist/.
// The executable matches the system it is built on.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { FILES } = require('../lib/assets');
const { version } = require('../package.json');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const ENTRY = 'desktop/standalone.js';

function run(command, args) {
  const res = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit' });
  if (res.error || res.status !== 0) throw new Error(`${command} ${args[0]} failed${res.error ? `: ${res.error.message}` : ''}`);
}

// Windows checkouts end lines with \r\n, and `.` stops before \r.
const stripShebang = (source) => source.replace(/^#!.*(\r?\n|$)/, '');

// An embedded script can only require Node's own modules, so relay's modules are
// joined into one file with a small loader.
function bundle() {
  const files = ['package.json', ...['lib', 'desktop'].flatMap((dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.js')).map((f) => `${dir}/${f}`))];
  const modules = files.map((file) => {
    const source = stripShebang(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const body = file.endsWith('.json') ? `module.exports = ${source};` : source;
    return `${JSON.stringify(file)}: function (module, exports, require, __dirname, __filename) {\n${body}\n}`;
  });
  return `'use strict';
const builtin = require;
const path = builtin('path');
const MODULES = Object.assign(Object.create(null), {
${modules.join(',\n')}
});
const cache = Object.create(null);
function load(id) {
  if (cache[id]) return cache[id].exports;
  const module = (cache[id] = { exports: {} });
  const from = path.posix.dirname(id);
  const local = (request) => {
    if (!request.startsWith('.')) return builtin(request);
    const base = path.posix.join(from, request);
    const hit = [base, base + '.js', base + '.json'].find((c) => MODULES[c]);
    if (!hit) throw new Error('not bundled: ' + request + ' (from ' + id + ')');
    return load(hit);
  };
  local.main = null;
  MODULES[id].call(module.exports, module, module.exports, local, path.join(path.dirname(process.execPath), from), path.join(path.dirname(process.execPath), id));
  return module.exports;
}
load(${JSON.stringify(ENTRY)});
`;
}

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Relay</string>
  <key>CFBundleDisplayName</key><string>Relay</string>
  <key>CFBundleIdentifier</key><string>io.github.plzgimmeaname.relay</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>Relay</string>
  <key>CFBundleIconFile</key><string>Relay</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
</dict></plist>
`;

// The window belongs to the browser, so the app only starts the server and steps
// aside. That way every double-click runs it again, which opens a new window.
const STARTER = `#!/bin/sh
nohup "$(dirname "$0")/relay-desktop" "$@" >/dev/null 2>&1 &
`;

function makeIcon(target, work) {
  const png = path.join(work, 'icon.png');
  const set = path.join(work, 'Relay.iconset');
  fs.mkdirSync(set);
  const quiet = (command, args) => spawnSync(command, args, { stdio: 'ignore' }).status === 0;
  if (!quiet('sips', ['-s', 'format', 'png', '-z', '1024', '1024', path.join(ROOT, 'site', 'favicon.svg'), '--out', png])) return false;
  for (const size of [16, 32, 128, 256, 512]) {
    quiet('sips', ['-z', String(size), String(size), png, '--out', path.join(set, `icon_${size}x${size}.png`)]);
    quiet('sips', ['-z', String(size * 2), String(size * 2), png, '--out', path.join(set, `icon_${size}x${size}@2x.png`)]);
  }
  return quiet('iconutil', ['-c', 'icns', set, '-o', target]);
}

function build() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 25 || (major === 25 && minor < 5)) throw new Error(`building needs Node 25.5 or newer (this is ${process.versions.node}); the app itself needs no Node`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-build-'));
  try {
    fs.rmSync(DIST, { recursive: true, force: true });
    fs.mkdirSync(DIST, { recursive: true });
    const main = path.join(work, 'bundle.js');
    fs.writeFileSync(main, bundle());

    const binary = path.join(DIST, process.platform === 'win32' ? 'relay-desktop.exe' : 'relay-desktop');
    const config = path.join(work, 'sea.json');
    const assets = Object.fromEntries(Object.keys(FILES).map((name) => [name, path.join(ROOT, 'desktop', 'public', name)]));
    fs.writeFileSync(config, JSON.stringify({ main, output: binary, assets, disableExperimentalSEAWarning: true }));
    run(process.execPath, [`--build-sea=${config}`]);
    fs.chmodSync(binary, 0o755);

    if (process.platform !== 'darwin') return binary;

    run('codesign', ['--sign', '-', '--force', binary]);
    const app = path.join(DIST, 'Relay.app', 'Contents');
    fs.mkdirSync(path.join(app, 'MacOS'), { recursive: true });
    fs.mkdirSync(path.join(app, 'Resources'));
    fs.renameSync(binary, path.join(app, 'MacOS', 'relay-desktop'));
    fs.writeFileSync(path.join(app, 'MacOS', 'Relay'), STARTER, { mode: 0o755 });
    fs.writeFileSync(path.join(app, 'Info.plist'), PLIST);
    if (!makeIcon(path.join(app, 'Resources', 'Relay.icns'), work)) console.warn('  (no icon: this macOS could not convert favicon.svg)');
    run('codesign', ['--sign', '-', '--force', path.join(DIST, 'Relay.app')]);
    return path.join(DIST, 'Relay.app');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try {
    console.log(`\nbuilt ${build()}`);
  } catch (err) {
    console.error(`build failed: ${err.message}`);
    process.exit(1);
  }
}

module.exports = { build, bundle, stripShebang };
