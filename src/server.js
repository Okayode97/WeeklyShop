import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { InputError, openStore } from './db.js';
import { ALLERGEN_OPTIONS, conflicts } from './diet.js';
import { importFromText, importFromUrl } from './importer.js';
import { buildShoppingList } from './ingredients.js';
import { choosePlan, readAnswers, varietyTip } from './planner.js';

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

  const withAvoid = (recipe, diet = store.diet()) => ({ ...recipe, avoid: conflicts(recipe, diet) });
  const allRecipes = () => { const diet = store.diet(); return store.list().map((r) => withAvoid(r, diet)); };

  /** A saved plan plus everything worked out from the recipes as they are now. */
  function fullPlan(plan) {
    const recipes = new Map(allRecipes().map((r) => [r.id, r]));
    const items = plan.items.filter((i) => recipes.has(i.recipeId)).map(({ recipeId, meals }) => {
      const recipe = recipes.get(recipeId);
      const portions = meals * plan.answers.people;
      return { recipeId, meals, portions, scale: recipe.servings ? portions / recipe.servings : 1, recipe };
    });
    return {
      ...plan,
      items: items.map(({ recipe, ...item }) => ({
        ...item, title: recipe.title, servings: recipe.servings, totalMinutes: recipe.totalMinutes, lastCooked: recipe.lastCooked, avoid: recipe.avoid,
      })),
      tip: varietyTip(items.map((i) => i.recipe)),
      shopping: buildShoppingList(items.map(({ recipe, scale }) => ({ title: recipe.title, ingredients: recipe.ingredients, scale }))),
    };
  }

  function changePlan(plan, input) {
    const changes = {};
    if ('items' in input) {
      if (!Array.isArray(input.items) || input.items.length > 28) throw new InputError('That plan is not valid.');
      changes.items = input.items.map((i) => {
        const item = { recipeId: Number(i?.recipeId), meals: Number(i?.meals) };
        if (!Number.isInteger(item.meals) || item.meals < 1 || item.meals > 28) throw new InputError('Meals must be between 1 and 28.');
        if (!Number.isInteger(item.recipeId) || !store.get(item.recipeId)) throw new InputError('That recipe no longer exists.');
        return item;
      });
    }
    if ('addExtra' in input) {
      const extra = String(input.addExtra).trim().slice(0, 100);
      if (!extra) throw new InputError('Type something to add.');
      changes.extras = [...new Set([...plan.extras, extra])];
    }
    if ('removeExtra' in input) changes.extras = plan.extras.filter((e) => e !== input.removeExtra);
    // One tick at a time, so two people shopping from two phones don't undo each other.
    if (input.tick) {
      const key = String(input.tick.key).slice(0, 300);
      changes.ticked = plan.ticked.filter((k) => k !== key).concat(input.tick.on ? [key] : []);
    }
    return store.updatePlan(plan.id, changes);
  }

  async function api(req, path) {
    const { method } = req;
    const route = `${method} ${path.replace(/\/\d+(?=\/|$)/g, '/:id')}`;
    const id = Number(/\/(\d+)(?:\/|$)/.exec(path)?.[1]);
    switch (route) {
      case 'GET /api/recipes': return allRecipes();
      case 'POST /api/recipes': return store.create(await readJson(req));
      case 'GET /api/recipes/:id': return withAvoid(found(store.get(id)));
      case 'PATCH /api/recipes/:id': return withAvoid(found(store.update(id, await readJson(req))));
      case 'DELETE /api/recipes/:id': found(store.remove(id)); return { ok: true };
      case 'POST /api/recipes/:id/cooks': return withAvoid(found(store.addCook(id, await readJson(req))));
      case 'DELETE /api/cooks/:id': found(store.removeCook(id)); return { ok: true };
      case 'GET /api/diet': return { ...store.diet(), options: ALLERGEN_OPTIONS };
      case 'PUT /api/diet': {
        const diet = await readJson(req);
        if (!Array.isArray(diet.allergens) || !diet.allergens.every((a) => ALLERGEN_OPTIONS.some((o) => o.id === a))) throw new InputError('Unknown allergen.');
        return { ...store.saveDiet(diet), options: ALLERGEN_OPTIONS };
      }
      case 'GET /api/plans': return store.plans().map((p) => ({ id: p.id, answers: p.answers }));
      case 'POST /api/plans': {
        const answers = readAnswers(await readJson(req));
        const recentIds = store.plans()[0]?.items.map((i) => i.recipeId);
        const { items, message } = choosePlan(allRecipes(), answers, { recentIds });
        return { ...fullPlan(store.createPlan(answers, items)), message };
      }
      case 'GET /api/plans/:id': return fullPlan(found(store.getPlan(id)));
      case 'PATCH /api/plans/:id': {
        const changes = await readJson(req);
        return fullPlan(changePlan(found(store.getPlan(id)), changes));
      }
      case 'DELETE /api/plans/:id': found(store.removePlan(id)); return { ok: true };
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
  // Windows lets a phone-access copy start alongside a normal one, which is confusing, so check first.
  const alreadyRunning = await new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.setTimeout(1000, () => { socket.destroy(); resolve(false); });
    socket.on('connect', () => { socket.destroy(); resolve(true); });
    socket.on('error', () => resolve(false));
  });
  if (phone && alreadyRunning) {
    console.log('WeeklyShop is already running in another window.\nTo turn on phone access, close that window and then start this one again.');
    process.exit(1);
  }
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
