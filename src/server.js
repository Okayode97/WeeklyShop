import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { InputError, openStore } from './db.js';
import { importFromText, importFromUrl } from './importer.js';

const PUBLIC = new URL('../public/', import.meta.url);
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
};
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: http: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function readJson(req) {
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Expected JSON.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new HttpError(413, 'That is too much text.');
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Invalid JSON.');
  return body;
}

// There is no login, so other websites open in the same browser must not be able to use the API.
function checkCaller(req) {
  const host = req.headers.host ?? '';
  const name = host.replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (name !== 'localhost' && !net.isIP(name)) throw new HttpError(403, 'Unexpected host name.');
  if (req.headers.origin && req.headers.origin !== `http://${host}`) throw new HttpError(403, 'Unexpected origin.');
}

export function createApp(store, { importUrl = importFromUrl } = {}) {
  const found = (value) => { if (!value) throw new HttpError(404, 'Not found.'); return value; };

  async function api(req, path) {
    const { method } = req;
    const route = `${method} ${path.replace(/\/\d+(?=\/|$)/g, '/:id')}`;
    const id = Number(/\/(\d+)(?:\/|$)/.exec(path)?.[1]);
    switch (route) {
      case 'GET /api/recipes': return store.list();
      case 'POST /api/recipes': return store.create(await readJson(req));
      case 'GET /api/recipes/:id': return found(store.get(id));
      case 'PATCH /api/recipes/:id': return found(store.update(id, await readJson(req)));
      case 'DELETE /api/recipes/:id': found(store.remove(id)); return { ok: true };
      case 'POST /api/recipes/:id/cooks': return found(store.addCook(id, await readJson(req)));
      case 'DELETE /api/cooks/:id': found(store.removeCook(id)); return { ok: true };
      case 'POST /api/import': {
        const { url, text } = await readJson(req);
        const result = url ? await importUrl(url) : importFromText(text);
        return { ...result, existingId: store.findBySource(result.recipe.sourceUrl) };
      }
      default: throw new HttpError(404, 'Not found.');
    }
  }

  return http.createServer(async (req, res) => {
    const send = (status, type, body) => {
      res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-cache' });
      res.end(body);
    };
    const json = (status, value) => send(status, 'application/json; charset=utf-8', JSON.stringify(value));
    try {
      checkCaller(req);
      const path = req.url.split('?')[0];
      if (path.startsWith('/api/')) return json(200, await api(req, path));
      const file = Object.hasOwn(FILES, path) && req.method === 'GET' ? FILES[path] : null;
      if (!file) throw new HttpError(404, 'Not found.');
      return send(200, file[1], await readFile(new URL(file[0], PUBLIC)));
    } catch (error) {
      const status = error instanceof InputError ? 400 : error.status ?? 500;
      if (status === 500) console.error(error);
      return json(status, { error: status === 500 ? 'Something went wrong in the app.' : error.message });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4321;
  const phone = process.argv.includes('--phone');
  const url = `http://localhost:${port}`;
  const open = () => {
    if (process.argv.includes('--open') && process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    }
  };
  const store = openStore(process.env.WEEKLYSHOP_DB || fileURLToPath(new URL('../data/weeklyshop.db', import.meta.url)));
  const server = createApp(store);
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.log(`Port ${port} is already in use. WeeklyShop may already be running: ${url}`);
      open();
    } else console.error(error);
    process.exitCode = 1;
  });
  server.listen(port, phone ? '0.0.0.0' : '127.0.0.1', () => {
    console.log(`WeeklyShop is running at ${url}\nKeep this window open while you use it.`);
    if (phone) {
      console.log('\nOn your phone (same Wi-Fi), open one of these. There is no password, so use only on Wi-Fi you trust:');
      for (const list of Object.values(os.networkInterfaces())) {
        for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`  http://${a.address}:${port}`);
      }
    }
    open();
  });
}
