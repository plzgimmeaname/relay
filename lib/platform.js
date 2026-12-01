// The parts that differ between macOS, Linux and Windows.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const isWindows = process.platform === 'win32';

// Windows treats environment names as case-insensitive and usually spells it "Path".
const pathKey = (env, platform) => (platform === 'win32' ? Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'Path' : 'PATH');

const delimiterFor = (platform) => (platform === 'win32' ? ';' : ':');

// Relative PATH entries (".", "bin") would let the project folder supply the program.
function searchDirs(env = process.env, platform = process.platform) {
  return String(env[pathKey(env, platform)] || '')
    .split(delimiterFor(platform))
    .filter((dir) => dir && path.isAbsolute(dir));
}

function isRunnable(file, platform = process.platform) {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (platform !== 'win32') fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// Where a command lives, without asking a shell.
function findOnPath(command, { env = process.env, cwd = process.cwd(), platform = process.platform } = {}) {
  if (!command) return null;
  const exts = platform === 'win32' ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase()) : [''];
  // on Windows a bare name only runs with an extension (npm also drops a shell script beside its .cmd)
  const names = (base) => (platform === 'win32' && !exts.includes(path.extname(base).toLowerCase()) ? exts.map((e) => base + e) : [base]);
  const direct = command.includes('/') || (platform === 'win32' && command.includes('\\'));
  const bases = direct ? [path.resolve(cwd, command)] : searchDirs(env, platform).map((dir) => path.join(dir, command));
  for (const base of bases) {
    const hit = names(base).find((file) => isRunnable(file, platform));
    if (hit) return hit;
  }
  return null;
}

// npm installs CLIs on Windows as .cmd wrappers, which Node can't start without cmd.exe.
// cmd.exe would reinterpret quotes and & in a prompt, so relay reads the wrapper and
// starts the program behind it directly instead.
function readNpmShim(file) {
  const text = fs.readFileSync(file, 'utf8');
  const targets = [...text.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:js|cjs|mjs|exe))"/gi)]
    .map((m) => m[1])
    .filter((t) => !/^node\.exe$/i.test(t));
  if (!targets.length) return null;
  return path.join(path.dirname(file), ...targets[targets.length - 1].split('\\'));
}

// What to actually pass to spawn() for a configured command.
function resolveSpawn(command, args = [], { env = process.env, cwd = process.cwd(), platform = process.platform } = {}) {
  const key = pathKey(env, platform);
  const cleanEnv = { ...env, [key]: searchDirs(env, platform).join(delimiterFor(platform)) };
  const found = findOnPath(command, { env, cwd, platform });
  if (!found) return { command, args, env: cleanEnv }; // spawn reports it as missing
  if (platform !== 'win32' || !/\.(?:cmd|bat)$/i.test(found)) return { command: found, args, env: cleanEnv };

  const target = readNpmShim(found);
  if (!target) throw new Error(`relay can't start ${found} safely on Windows — set "command" to the program it launches`);
  if (/\.exe$/i.test(target)) return { command: target, args, env: cleanEnv };
  const local = path.join(path.dirname(found), 'node.exe');
  const node = fs.existsSync(local) ? local : findOnPath('node', { env, cwd, platform });
  if (!node) throw new Error(`${found} needs Node.js, which isn't on your PATH`);
  return { command: node, args: [target, ...args], env: cleanEnv };
}

// Stop a CLI and everything it started.
function killTree(child, signal = 'SIGTERM') {
  if (!child || !child.pid) return;
  try {
    if (isWindows) {
      if (child.exitCode === null && child.signalCode === null) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
    } else process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      /* already gone */
    }
  }
}

module.exports = { isWindows, searchDirs, findOnPath, readNpmShim, resolveSpawn, killTree };
