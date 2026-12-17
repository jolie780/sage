import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import agentHandler from './api/agent.js';
import visionHandler from './api/vision.js';
import barcodeHandler from './api/barcode.js';
import recipesHandler from './api/recipes.js';
import nutritionHandler from './api/nutrition.js';
import healthHandler from './api/health.js';
import { applySecurityHeaders, sanitizeError } from './api/_lib/security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadDotEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg'
};

const API_ROUTES = {
  '/api/agent': agentHandler,
  '/api/vision': visionHandler,
  '/api/barcode': barcodeHandler,
  '/api/recipes': recipesHandler,
  '/api/nutrition': nutritionHandler,
  '/api/health': healthHandler
};

const ALLOWED_ROOT_FILES = new Set(['index.html', 'manifest.webmanifest', 'sw.js']);
const ALLOWED_PREFIXES = ['data/', 'icons/', 'images/', 'vendor/'];

function isAllowedStaticPath(relPath) {
  if (!relPath || relPath.includes('\0')) return false;
  const parts = relPath.split('/');
  if (parts.some((seg) => !seg || seg === '.' || seg === '..' || seg.startsWith('.'))) {
    return false;
  }
  if (ALLOWED_ROOT_FILES.has(relPath)) return true;
  return ALLOWED_PREFIXES.some((prefix) => relPath.startsWith(prefix));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    applySecurityHeaders(res, false);
    res.statusCode = 400;
    res.end('Bad request');
    return;
  }

  if (API_ROUTES[pathname]) {
    try {
      await API_ROUTES[pathname](req, res);
    } catch (err) {
      applySecurityHeaders(res, false);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ error: sanitizeError(err, 'Internal server error') }));
    }
    return;
  }

  const targetRel = (pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')).replace(/\\/g, '/');
  if (!isAllowedStaticPath(targetRel)) {
    applySecurityHeaders(res, false);
    res.statusCode = 404;
    res.end('Not found');
    return;
  }

  const filePath = path.resolve(__dirname, targetRel);
  if (!filePath.startsWith(__dirname + path.sep)) {
    applySecurityHeaders(res, false);
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    applySecurityHeaders(res, false);
    res.statusCode = 404;
    res.end('Not found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  applySecurityHeaders(res, ext === '.html');
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  if (pathname === '/sw.js') {
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Service-Worker-Allowed', '/');
  } else if (pathname.startsWith('/data/') || pathname === '/manifest.webmanifest') {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  } else if (pathname.startsWith('/vendor/') || pathname.startsWith('/icons/') || pathname.startsWith('/images/')) {
    res.setHeader('Cache-Control', 'public, max-age=86400');
  }
  fs.createReadStream(filePath).pipe(res);
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, '0.0.0.0', () => {
  console.log(`Sage 2.0 local: http://127.0.0.1:${port}`);
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of (list || [])) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`Sage 2.0 phone LAN: http://${net.address}:${port}`);
      }
    }
  }
});
