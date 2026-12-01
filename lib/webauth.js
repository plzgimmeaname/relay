// Who may talk to the desktop server. Loopback is not enough on its own: every local
// program and every other user of the computer can reach 127.0.0.1.
const { newSecret, sameSecret } = require('./security');

const LOOPBACK = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
const MAX_TICKETS = 20;

// The preview frame inherits this policy, hence the data: images and fonts.
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function isLocalRequest(req) {
  const host = req.headers.host || '';
  if (!LOOPBACK.test(host)) return false;
  const origin = req.headers.origin;
  return !origin || origin === `http://${host}`;
}

// cookies ignore ports, so each server uses its own name
const cookieName = (req) => `relay_${(req.headers.host || '').split(':').pop().replace(/\D/g, '') || 'local'}`;

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return null;
}

// token: for programs that can read relay's private folder. Tickets: single-use, for
// the address a window is opened with (which other users can see in the process list).
function createAuth() {
  const token = newSecret();
  const session = newSecret();
  const tickets = new Set();

  const isOwner = (req) => sameSecret(String(req.headers.authorization || '').replace(/^Bearer /, ''), token);

  return {
    token,
    isOwner,
    allows: (req) => isOwner(req) || sameSecret(readCookie(req, cookieName(req)), session),
    issueTicket() {
      const ticket = newSecret();
      tickets.add(ticket);
      if (tickets.size > MAX_TICKETS) tickets.delete(tickets.values().next().value);
      return ticket;
    },
    redeem(ticket, req) {
      if (!tickets.delete(String(ticket))) return null;
      return `${cookieName(req)}=${session}; Path=/; HttpOnly; SameSite=Strict`;
    },
  };
}

module.exports = { createAuth, isLocalRequest, SECURITY_HEADERS };
