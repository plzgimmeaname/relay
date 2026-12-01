// Small, shared safety helpers: private storage, secret redaction and path checks.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// relay's folder holds transcripts, attachments, logs and config (which may carry API
// tokens). Closing the folder to other users covers everything inside it. Windows
// ignores these modes; its user profile folders are already private.
function privateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    /* not ours to change, or an unsupported filesystem */
  }
  return dir;
}

function writePrivate(file, text) {
  fs.writeFileSync(file, text, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600); // the mode above only applies to new files
  } catch {
    /* see privateDir */
  }
}

// Well-known credential shapes. This is a safety net for text that leaves relay's
// private folder, not a guarantee that every secret is recognised.
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-[A-Za-z0-9_-]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}/g,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
];
const BEARER = /\b(Bearer\s+)(?=[A-Za-z._~+/-]*\d)[A-Za-z0-9._~+/-]{16,}=*/g;
// name=value pairs; the value needs a digit, so prose like "token: authentication" survives
const ASSIGNED = /((?:api[_-]?key|secret|token|passwd|password)["']?\s*[:=]\s*["']?)(?=[^\s"',;\\]*\d)[^\s"',;\\]{8,}/gi;

function redact(text) {
  let out = String(text ?? '');
  for (const pattern of SECRETS) out = out.replace(pattern, '[redacted]');
  return out.replace(BEARER, '$1[redacted]').replace(ASSIGNED, '$1[redacted]');
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

// A cloned repository can ship AGENTS.md as a link to any file on the machine, which
// relay would then send to a model or overwrite. Links are followed only within the
// project folder.
function escapesFolder(file, folder) {
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch {
    return false; // nothing there yet
  }
  if (!stat.isSymbolicLink()) return false;
  try {
    return !isInside(fs.realpathSync(folder), fs.realpathSync(file));
  } catch {
    return true; // dangling: writing through it would create the target
  }
}

// agent names become file names
const AGENT_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;
const isSafeName = (name) => AGENT_NAME.test(String(name ?? ''));

const newSecret = () => crypto.randomBytes(32).toString('hex');

function sameSecret(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

module.exports = { privateDir, writePrivate, redact, isInside, escapesFolder, isSafeName, newSecret, sameSecret };
