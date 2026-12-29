import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { InputError, openStore } from './db.js';
import { checkFolder, makeBackup, suggestedFolder } from './backup.js';
import { ALLERGEN_OPTIONS, conflicts } from './diet.js';
import { discover } from './discover.js';
import { importFromText, importFromUrl } from './importer.js';
import { buildShoppingList } from './ingredients.js';
import { pantryKey, whatCanIMake } from './pantry.js';
import { choosePlan, readAnswers, varietyTip } from './planner.js';
import { summariseVariety } from './variety.js';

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

const isThisComputer = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const localDate = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

export function createApp(store, { importUrl = importFromUrl, discoverOptions = {} } = {}) {
  // Repeating a search within the hour reuses the answer instead of reading the sites again.
  let lastSearch = { key: '', at: 0, answer: null };

  const found = (value) => { if (!value) throw new HttpError(404, 'Not found.'); return value; };

  const withAvoid = (recipe, diet = store.diet()) => ({ ...recipe, avoid: conflicts(recipe, diet) });
  const allRecipes = () => { const diet = store.diet(); return store.list().map((r) => withAvoid(r, diet)); };

  /** A saved plan plus everything worked out from the recipes as they are now. */
  function fullPlan(plan) {
    const recipes = new Map(allRecipes().map((r) => [r.id, r]));
    const items = plan.items.filter((i) => recipes.has(i.recipeId)).map(({ recipeId, meals, sides = [] }) => {
      const recipe = recipes.get(recipeId);
      const portions = meals * plan.answers.people;
      const scaleFor = (r) => (r.servings ? portions / r.servings : 1);
      return {
        recipeId, meals, portions, scale: scaleFor(recipe), recipe,
        // A side is either a saved recipe or just a few words, such as "green salad".
        sides: sides.filter((s) => s.name || recipes.has(s.recipeId)).map((s) => {
          if (s.name) return { name: s.name, title: s.name, avoid: conflicts({ title: s.name, ingredients: [] }, store.diet()), scale: 1, ingredients: [s.name] };
          const r = recipes.get(s.recipeId);
          return { recipeId: r.id, title: r.title, avoid: r.avoid, lastCooked: r.lastCooked, scale: scaleFor(r), ingredients: r.ingredients };
        }),
      };
    });
    return {
      ...plan,
      items: items.map(({ recipe, ...item }) => ({
        ...item, title: recipe.title, servings: recipe.servings, totalMinutes: recipe.totalMinutes, lastCooked: recipe.lastCooked, avoid: recipe.avoid,
        sides: item.sides.map(({ ingredients, ...side }) => side),
      })),
      tip: varietyTip(items.map((i) => i.recipe)),
      shopping: buildShoppingList(items.flatMap(({ recipe, scale, sides }) => [
        { title: recipe.title, ingredients: recipe.ingredients, scale },
        ...sides.map((s) => ({ title: s.name ? `With ${recipe.title}` : s.title, ingredients: s.ingredients, scale: s.scale })),
      ])),
    };
  }

  function cleanSide(side, mainId) {
    if (side?.recipeId) {
      const recipeId = Number(side.recipeId);
      if (recipeId === mainId) throw new InputError('That is already the main dish.');
      if (!Number.isInteger(recipeId) || !store.get(recipeId)) throw new InputError('That recipe no longer exists.');
      return { recipeId };
    }
    const name = String(side?.name ?? '').trim().slice(0, 100);
    if (!name) throw new InputError('Type a side to add.');
    return { name };
  }

  function backupInfo(req) {
    const { folder = '', lastAt = null } = store.setting('backup', {});
    // Folder addresses often contain a person's name, so other devices are only told whether one is set.
    const here = isThisComputer(req);
    return { here, ready: Boolean(folder), lastAt, folder: here ? folder : '', suggested: here ? suggestedFolder() : '' };
  }

  function changePlan(plan, input) {
    const changes = {};
    if ('items' in input) {
      if (!Array.isArray(input.items) || input.items.length > 28) throw new InputError('That plan is not valid.');
      changes.items = input.items.map((i) => {
        const item = { recipeId: Number(i?.recipeId), meals: Number(i?.meals), sides: [] };
        if (!Number.isInteger(item.meals) || item.meals < 1 || item.meals > 28) throw new InputError('Meals must be between 1 and 28.');
        if (!Number.isInteger(item.recipeId) || !store.get(item.recipeId)) throw new InputError('That recipe no longer exists.');
        const sides = Array.isArray(i.sides) ? i.sides.slice(0, 8).map((s) => cleanSide(s, item.recipeId)) : [];
        const same = (a, b) => (a.name ?? a.recipeId).toString().toLowerCase() === (b.name ?? b.recipeId).toString().toLowerCase();
        item.sides = sides.filter((s, n) => sides.findIndex((other) => same(s, other)) === n);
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
      case 'GET /api/variety': {
        const days = Number(new URL(req.url, 'http://localhost').searchParams.get('days'));
        if (![28, 91, 365].includes(days)) throw new InputError('Unknown period.');
        const now = new Date();
        const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
        return summariseVariety(store.cooksBetween(localDate(from), localDate(now)), allRecipes(), store.diet());
      }
      case 'GET /api/pantry': return whatCanIMake(allRecipes(), store.setting('pantry', []));
      case 'PATCH /api/pantry': {
        const { add, remove, clear } = await readJson(req);
        let items = clear ? [] : store.setting('pantry', []);
        if (remove) items = items.filter((i) => i !== remove);
        for (const text of Array.isArray(add) ? add : []) {
          const name = String(text).trim().slice(0, 60);
          if (name && !items.some((i) => pantryKey(i) === pantryKey(name))) items = [...items, name];
        }
        if (items.length > 200) throw new InputError('That is too many items.');
        return whatCanIMake(allRecipes(), store.saveSetting('pantry', items));
      }
      case 'POST /api/discover': {
        await readJson(req);
        const items = store.setting('pantry', []);
        const diet = store.diet();
        const key = JSON.stringify([items, diet, store.list().map((r) => r.sourceUrl)]);
        if (key !== lastSearch.key || Date.now() - lastSearch.at > 3600e3) {
          const answer = discover(items, { addAvoid: (r) => withAvoid(r, diet), isSaved: (link) => Boolean(store.findBySource(link)), ...discoverOptions });
          lastSearch = { key, at: Date.now(), answer };
          answer.catch(() => { lastSearch = { key: '', at: 0, answer: null }; });
        }
        return lastSearch.answer;
      }
      case 'GET /api/backup': return backupInfo(req);
      case 'PUT /api/backup': {
        const { folder } = await readJson(req);
        // Only from this computer, so a phone on the Wi-Fi can't make the app write files elsewhere.
        if (!isThisComputer(req)) throw new HttpError(403, 'Choose the backup folder on the computer that runs WeeklyShop.');
        store.saveSetting('backup', { ...store.setting('backup', {}), folder: checkFolder(folder) });
        return backupInfo(req);
      }
      case 'POST /api/backup': {
        await readJson(req);
        const settings = store.setting('backup', {});
        if (!settings.folder) throw new InputError('Choose a backup folder first.');
        const { file, recipes, at } = makeBackup(store, settings.folder);
        store.saveSetting('backup', { ...settings, lastAt: at });
        return { ...backupInfo(req), recipes, file: isThisComputer(req) ? file : '' };
      }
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
