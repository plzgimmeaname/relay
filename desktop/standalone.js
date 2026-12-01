// Entry point of the standalone executable: what happens when the app is double-clicked.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { launchDesktop } = require('./launcher');
const { loadConfig } = require('../lib/config');
const { searchDirs } = require('../lib/platform');
const store = require('../lib/store');
const log = require('../lib/log');

const IDLE_MS = 10_000; // quit this long after the last window closes; reloads reconnect in ~2s
const FIRST_WINDOW_MS = 90_000; // quit if no window ever arrives

// Apps opened from the desktop get a bare PATH, which would hide most coding CLIs, so
// ask the login shell for the real one.
function fullPath(env = process.env, platform = process.platform) {
  if (platform === 'win32') return null;
  const dirs = searchDirs(env, platform);
  const shell = env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
  const asked = spawnSync(shell, ['-ilc', 'printf "\\n__RELAY_PATH__%s\\n" "$PATH"'], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] });
  const found = /^__RELAY_PATH__(.*)$/m.exec(asked.stdout || '');
  const extra = [path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  return [...new Set([...(found ? found[1].split(':') : []), ...dirs, ...extra])].filter((d) => path.isAbsolute(d)).join(':');
}

// The folder of the most recent chat; otherwise a folder of relay's own, so a first
// run never writes AGENTS.md into the home directory.
function startFolder(home) {
  const recent = store.allSessions(home).find((s) => s.cwd && s.cwd !== path.parse(s.cwd).root && fs.existsSync(s.cwd));
  if (recent) return recent.cwd;
  const dir = path.join(os.homedir(), 'Relay');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// A double-clicked app has no terminal, so a failure to start needs a dialog.
function report(err) {
  log.error('desktop app failed to start', err);
  if (process.platform === 'darwin') {
    spawnSync('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'display alert "Relay could not start" message (item 1 of argv)', '-e', 'end run', '--', String(err.message)], { timeout: 60_000 });
  }
  console.error(`Relay could not start: ${err.message}`);
}

async function main() {
  const headless = process.argv.includes('--headless');
  const found = fullPath();
  if (found) process.env.PATH = found;

  let timer = null;
  let app = null;
  const quitAfter = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (app?.instance.busy) return quitAfter(IDLE_MS); // let a reply finish
      app?.close().finally(() => process.exit(0));
      setTimeout(() => process.exit(0), 2000).unref();
    }, ms);
  };

  app = await launchDesktop({
    cwd: startFolder(loadConfig().home),
    headless,
    onClients: (count) => (count ? clearTimeout(timer) : quitAfter(IDLE_MS)),
  });
  if (app.reused) return;
  if (!headless) quitAfter(FIRST_WINDOW_MS);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(0));
}

if (!process.env.RELAY_NO_AUTOSTART) {
  main().catch((err) => {
    report(err);
    process.exit(1);
  });
}

module.exports = { fullPath, startFolder };
