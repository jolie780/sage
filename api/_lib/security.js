import crypto from 'node:crypto';

export const CSP_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com"
].join('; ');

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-DNS-Prefetch-Control': 'off',
  'X-Permitted-Cross-Domain-Policies': 'none'
};

const RATE_STORE = new Map();
const MAX_RATE_KEYS = 5000;
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export function applySecurityHeaders(res, includeCsp = false) {
  if (!res || typeof res.setHeader !== 'function') return;
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(name, value);
  }
  if (includeCsp) {
    res.setHeader('Content-Security-Policy', CSP_POLICY);
  }
}

function sendSecurityJson(res, status, payload) {
  applySecurityHeaders(res, false);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function sanitizeError(err, fallback = 'Request could not be completed') {
  const raw = typeof err === 'string'
    ? err
    : (err && typeof err.message === 'string' ? err.message : '');
  if (!raw) return fallback;

  const hasSecretOrUrl = /AIza[0-9A-Za-z_-]{8,}|https?:\/\/|process\.env|GEMINI_API_KEY|SAGE_ACCESS_CODE|authorization|bearer\s+[A-Za-z0-9._-]+/i.test(raw);
  if (hasSecretOrUrl) {
    return fallback;
  }

  if (/request body too large|payload too large/i.test(raw)) {
    return 'Request payload is too large.';
  }
  if (/invalid json/i.test(raw)) {
    return 'Invalid JSON payload.';
  }
  if (/quota|429|resource_exhausted|too many requests|rate limit/i.test(raw)) {
    return 'AI service is busy right now. Please try again in a moment.';
  }
  if (/timeout|timed out|aborted/i.test(raw)) {
    return 'Request timed out. Please try again.';
  }

  return fallback;
}

function extractHostname(value) {
  const raw = String(value || '').split(',')[0].trim();
  if (!raw || raw === 'null') return '';
  if (/^https?:\/\//i.test(raw)) {
    try {
      return new URL(raw).hostname.toLowerCase();
    } catch {
      return '';
    }
  }
  const bracketed = raw.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketed) return bracketed[1].toLowerCase();
  return raw.replace(/:\d+$/, '').toLowerCase();
}

function getAllowedHosts(req) {
  const hosts = new Set();
  const candidates = [
    req?.headers?.['x-forwarded-host'],
    req?.headers?.host,
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
  ];

  for (const item of candidates) {
    const h = extractHostname(item);
    if (h) hosts.add(h);
  }

  const extra = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const entry of extra) {
    const h = extractHostname(entry);
    if (h) hosts.add(h);
  }

  return hosts;
}

export function assertSameOrigin(req, res) {
  const allowedHosts = getAllowedHosts(req);
  const originHeader = Array.isArray(req?.headers?.origin)
    ? req.headers.origin[0]
    : req?.headers?.origin;
  const refererHeader = Array.isArray(req?.headers?.referer)
    ? req.headers.referer[0]
    : req?.headers?.referer;
  const secFetchSite = String(req?.headers?.['sec-fetch-site'] || '').toLowerCase();

  if (originHeader !== undefined) {
    const originHost = extractHostname(originHeader);
    if (!originHost || !allowedHosts.has(originHost)) {
      sendSecurityJson(res, 403, { error: 'Cross-origin request blocked.' });
      return false;
    }
    return true;
  }

  if (refererHeader !== undefined) {
    const refHost = extractHostname(refererHeader);
    if (!refHost || !allowedHosts.has(refHost)) {
      sendSecurityJson(res, 403, { error: 'Cross-origin request blocked.' });
      return false;
    }
    return true;
  }

  if (secFetchSite === 'cross-site') {
    sendSecurityJson(res, 403, { error: 'Cross-site request blocked.' });
    return false;
  }

  return true;
}

export function assertAccessPasscode(req, res) {
  const expected = typeof process.env.SAGE_ACCESS_CODE === 'string'
    ? process.env.SAGE_ACCESS_CODE.trim()
    : '';
  if (!expected) return true;

  const rawHeader = req?.headers?.['x-sage-passcode'];
  const provided = typeof (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) === 'string'
    ? String(Array.isArray(rawHeader) ? rawHeader[0] : rawHeader).trim()
    : '';

  if (!provided) {
    sendSecurityJson(res, 401, {
      error: 'Access passcode required.',
      passcodeRequired: true
    });
    return false;
  }

  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  const providedDigest = crypto.createHash('sha256').update(provided).digest();
  if (!crypto.timingSafeEqual(expectedDigest, providedDigest)) {
    sendSecurityJson(res, 401, {
      error: 'Invalid access passcode.',
      passcodeRequired: true
    });
    return false;
  }

  return true;
}

function getClientIp(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  const realIp = req?.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 64);
  }
  const sockIp = req?.socket?.remoteAddress;
  return typeof sockIp === 'string' && sockIp ? sockIp.slice(0, 64) : 'unknown';
}

export function enforceRateLimit(req, res, bucket = 'api', maxPerMin = 30, maxPerHour = 180) {
  const now = Date.now();
  const key = `${bucket}:${getClientIp(req)}`;

  if (!RATE_STORE.has(key) && RATE_STORE.size >= MAX_RATE_KEYS) {
    const oldestKey = RATE_STORE.keys().next().value;
    if (oldestKey !== undefined) RATE_STORE.delete(oldestKey);
  }

  const existing = RATE_STORE.get(key) || [];
  const recentHour = existing.filter((ts) => now - ts < HOUR_MS);
  const recentMin = recentHour.filter((ts) => now - ts < MINUTE_MS);

  if (maxPerMin > 0 && recentMin.length >= maxPerMin) {
    RATE_STORE.set(key, recentHour);
    res.setHeader('Retry-After', '60');
    sendSecurityJson(res, 429, {
      error: 'Rate limit exceeded. Please wait a minute and try again.',
      rateLimited: true
    });
    return false;
  }

  if (maxPerHour > 0 && recentHour.length >= maxPerHour) {
    RATE_STORE.set(key, recentHour);
    res.setHeader('Retry-After', '300');
    sendSecurityJson(res, 429, {
      error: 'Hourly limit reached. Please try again later.',
      rateLimited: true
    });
    return false;
  }

  recentHour.push(now);
  RATE_STORE.set(key, recentHour);
  return true;
}

export function guardApiRequest(req, res, options = {}) {
  const {
    methods = ['POST'],
    bucket = 'api',
    maxPerMin = 30,
    maxPerHour = 180,
    requirePasscode = false
  } = options;

  applySecurityHeaders(res, false);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  if (!assertSameOrigin(req, res)) {
    return false;
  }

  if (!methods.includes(req.method)) {
    sendSecurityJson(res, 405, { error: 'Method not allowed' });
    return false;
  }

  if (requirePasscode && !assertAccessPasscode(req, res)) {
    return false;
  }

  if (!enforceRateLimit(req, res, bucket, maxPerMin, maxPerHour)) {
    return false;
  }

  return true;
}
