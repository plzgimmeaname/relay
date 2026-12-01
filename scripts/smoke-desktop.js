#!/usr/bin/env node
// Starts the built executable and checks that it serves the app, and only to its owner.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const DIST = path.join(__dirname, '..', 'dist');
const binary =
  process.platform === 'darwin'
    ? path.join(DIST, 'Relay.app', 'Contents', 'MacOS', 'relay-desktop')
    : path.join(DIST, process.platform === 'win32' ? 'relay-desktop.exe' : 'relay-desktop');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-smoke-'));
// a throwaway home, so the check never reads or writes real relay data
const env = { ...process.env, RELAY_HOME: path.join(root, 'relay'), HOME: root, USERPROFILE: root };
const child = spawn(binary, ['--headless'], { cwd: root, env, stdio: 'inherit' });

async function main() {
  const record = path.join(env.RELAY_HOME, 'desktop.json');
  for (let i = 0; i < 150 && !fs.existsSync(record); i += 1) await new Promise((r) => setTimeout(r, 200));
  const { port, token } = JSON.parse(fs.readFileSync(record, 'utf8'));
  const base = `http://127.0.0.1:${port}`;
  for (const file of ['/', '/app.js', '/markdown.js', '/style.css']) assert.equal((await fetch(base + file)).status, 200, file);
  assert.equal((await fetch(`${base}/api/status`)).status, 401);
  const status = await fetch(`${base}/api/status`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal((await status.json()).ok, true);
  console.log('desktop executable works');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    child.once('exit', () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
    child.kill();
  });
