#!/usr/bin/env node
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { createServerInstance, DEFAULT_PORT } = require('../lib/server');
const { findOnPath } = require('../lib/platform');
const { writePrivate } = require('../lib/security');
const { loadConfig } = require('../lib/config');
const { c } = require('../lib/ui');

// where a running server leaves its port and token, inside relay's private folder
const instanceFile = (home) => path.join(home, 'desktop.json');

const linkFor = (port, ticket) => `http://127.0.0.1:${port}/?ticket=${ticket}`;

// A relay server that is already running, proven by it accepting the saved token.
// Whatever else may be listening on the port is never opened.
async function findRunning(home) {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(instanceFile(home), 'utf8'));
  } catch {
    return null;
  }
  if (!Number.isInteger(saved.port) || typeof saved.token !== 'string') return null;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 1500);
  try {
    const res = await fetch(`http://127.0.0.1:${saved.port}/api/ticket`, { method: 'POST', headers: { Authorization: `Bearer ${saved.token}` }, signal: abort.signal });
    const data = await res.json();
    if (!res.ok || !/^[0-9a-f]{64}$/.test(data.ticket || '')) return null;
    return { port: saved.port, ticket: data.ticket };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// browsers that can show a page as its own window
function appBrowsers(platform = process.platform, env = process.env) {
  if (platform === 'darwin') {
    return ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`);
  }
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    return ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe'].flatMap((rel) => roots.map((r) => path.join(r, rel)));
  }
  return ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'].map((n) => findOnPath(n)).filter(Boolean);
}

function openWindow(url, onFail = () => {}) {
  const start = (command, args, failed) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.on('error', failed);
    child.unref();
  };
  const fallback = () => {
    // rundll32 rather than `start`, which is part of cmd.exe and would parse the address
    if (process.platform === 'win32') start('rundll32', ['url.dll,FileProtocolHandler', url], onFail);
    else start(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], onFail);
  };
  const browser = appBrowsers().find((file) => fs.existsSync(file));
  if (browser) start(browser, [`--app=${url}`, '--window-size=1200,820', '--window-position=100,80'], fallback);
  else fallback();
}

async function launchDesktop({ port = DEFAULT_PORT, cwd = process.cwd(), headless = false, onClients = null, quiet = false } = {}) {
  const say = quiet ? () => {} : (s) => console.log(s);
  const home = loadConfig().home;
  const manual = (url) => say(c.gray('  open this one-time link in a browser: ') + url);

  const running = await findRunning(home);
  if (running) {
    const url = linkFor(running.port, running.ticket);
    say(c.bold(c.cyan('◆ Relay Desktop')) + c.gray(` is already running on port ${running.port}`));
    if (headless) manual(url);
    else openWindow(url, () => manual(url));
    return { port: running.port, url, reused: true, close: async () => {} };
  }

  const instance = createServerInstance({ cwd, onClients });
  let info;
  try {
    info = await instance.listen(port);
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    say(c.yellow(`  port ${port} is taken by another program; using a free one`));
    info = await instance.listen(0);
  }

  const record = instanceFile(home);
  try {
    writePrivate(record, JSON.stringify({ port: info.port, token: instance.token, pid: process.pid }) + '\n');
  } catch {
    /* a second launch will start its own server */
  }
  const forget = () => {
    try {
      if (JSON.parse(fs.readFileSync(record, 'utf8')).pid === process.pid) fs.rmSync(record, { force: true });
    } catch {
      /* already gone */
    }
  };
  process.once('exit', forget);

  say(c.bold(c.cyan('◆ Relay Desktop')) + ' running at ' + c.underline(info.url) + c.gray('  (Ctrl+C to stop)'));
  const url = linkFor(info.port, instance.issueTicket());
  if (headless) manual(url);
  else openWindow(url, () => manual(url));

  return {
    ...info,
    url,
    instance,
    close: () => {
      forget();
      return instance.close();
    },
  };
}

if (require.main === module) {
  launchDesktop().catch((err) => {
    console.error('Failed to launch Relay Desktop:', err);
    process.exit(1);
  });
}

module.exports = { launchDesktop, findRunning, openWindow, appBrowsers, instanceFile };
