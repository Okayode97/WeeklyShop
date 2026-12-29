import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/db.js';
import { createApp } from '../src/server.js';
import { summariseVariety } from '../src/variety.js';

async function start(t, host = '127.0.0.1') {
  const store = openStore(':memory:');
  const server = createApp(store);
  await new Promise((done) => { server.listen(0, host, done); });
  t.after(() => { server.close(); server.closeAllConnections(); store.close(); });
  const { port } = server.address();
  return {
    port,
    store,
    call: async (method, path, body, address = '127.0.0.1') => {
      const res = await fetch(`http://${address}:${port}/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
      return [res.status, await res.json()];
    },
  };
}

test('sides go with a main without counting as meals', async (t) => {
  const { store, call } = await start(t);
  const main = store.create({ title: 'Potato gratin', servings: 8, ingredients: ['800g potatoes'] });
  const slaw = store.create({ title: 'Slaw', servings: 2, ingredients: ['1 carrot', '20g peanuts'] });
  const [, plan] = await call('POST', '/plans', { startOn: '2026-12-28', weeks: 1, people: 2, mealsPerWeek: 2, dishes: 1, fancy: 'gratin' });
  assert.deepEqual(plan.items[0].sides, []);
  const patch = (sides) => call('PATCH', `/plans/${plan.id}`, { items: [{ recipeId: main.id, meals: 2, sides }] });

  await call('PUT', '/diet', { allergens: ['peanuts'], avoid: ['olives'] });
  const [, edited] = await patch([{ recipeId: slaw.id }, { name: ' 100g olives ' }, { name: '100G Olives' }]);
  assert.equal(edited.items.length, 1);
  assert.deepEqual(edited.items[0].sides.map((s) => [s.title, s.avoid]), [['Slaw', ['Peanuts']], ['100g olives', ['olives']]]);
  const bought = Object.fromEntries(edited.shopping.flatMap((g) => g.items).map((i) => [i.key, i.amount]));
  assert.deepEqual([bought.potato, bought.carrot, bought.olive], ['400g', '2', '100g']);

  assert.equal((await patch([{ recipeId: main.id }]))[0], 400);
  assert.equal((await patch([{ recipeId: 99 }]))[0], 400);
  assert.equal((await patch([{ name: ' ' }]))[0], 400);
  store.remove(slaw.id);
  assert.deepEqual((await call('GET', `/plans/${plan.id}`))[1].items[0].sides.map((s) => s.title), ['100g olives']);
});

test('plans saved before sides existed still open', async (t) => {
  const { store, call } = await start(t);
  const { id } = store.create({ title: 'Dal' });
  const plan = store.createPlan({ startOn: '2026-12-28', weeks: 1, people: 2, mealsPerWeek: 5, dishes: 1 }, [{ recipeId: id, meals: 5 }]);
  assert.deepEqual((await call('GET', `/plans/${plan.id}`))[1].items[0].sides, []);
});

test('sums up variety from the cooking log', () => {
  const recipe = (id, title, ingredients = [], extra = {}) => ({ id, title, ingredients, suggest: true, avoid: [], ...extra });
  const recipes = [
    recipe(1, 'Beef stew', ['2 carrots', '1 onion', '2 garlic cloves']), recipe(2, 'Beef pie', ['1 carrot']), recipe(3, 'Roast chicken'),
    recipe(4, 'Potato gratin', ['1kg potatoes']), recipe(5, 'Teriyaki prawns'), recipe(6, 'Fish cakes', [], { suggest: false }),
  ];
  const cooks = [1, 1, 2, 3].map((recipeId) => ({ recipeId, side: 0 })).concat({ recipeId: 4, side: 1 });
  const none = { allergens: [], avoid: [] };
  const v = summariseVariety(cooks, recipes, none);
  assert.equal(v.meals, 4);
  assert.deepEqual(v.foods.map((f) => [f.label, f.count]), [['Beef', 3], ['Chicken', 1]]);
  assert.deepEqual(v.foods[0].recipes[0], { id: 1, title: 'Beef stew', count: 2 });
  assert.deepEqual(v.plants, ['carrot', 'onion', 'potato']);
  assert.deepEqual(v.missing.map((m) => [m.label, m.recipes.map((r) => r.id)]), [['Fish and seafood', [5]], ['Beans and lentils', []], ['Vegetarian', [4]]]);
  assert.ok(!summariseVariety(cooks, recipes, { allergens: ['fish'], avoid: [] }).missing.some((m) => /Fish/.test(m.label)));
});

test('the variety period covers the right days', async (t) => {
  const { store, call } = await start(t);
  const { id } = store.create({ title: 'Dal' });
  const day = (back) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  for (const back of [0, 27, 28, -1]) store.addCook(id, { cookedOn: day(back) });
  assert.equal((await call('GET', '/variety?days=28'))[1].meals, 2);
  assert.equal((await call('GET', '/variety?days=91'))[1].meals, 3);
  assert.equal((await call('GET', '/variety?days=5'))[0], 400);
});

test('backs up to a chosen folder, set only from this computer', async (t) => {
  const { store, call } = await start(t, '0.0.0.0');
  const dir = mkdtempSync(join(tmpdir(), 'recipes-'));
  t.after(() => rmSync(dir, { recursive: true }));
  store.create({ title: 'Dal', notes: 'More cumin' });
  assert.equal((await call('POST', '/backup', {}))[0], 400);
  assert.equal((await call('PUT', '/backup', { folder: 'relative' }))[0], 400);
  assert.equal((await call('PUT', '/backup', { folder: join(dir, 'nope') }))[0], 400);
  assert.equal((await call('PUT', '/backup', { folder: dir }))[1].ready, true);
  const [status, done] = await call('POST', '/backup', {});
  assert.deepEqual([status, done.recipes], [200, 1]);
  const [file] = readdirSync(join(dir, 'WeeklyShop backups'));
  const copy = openStore(join(dir, 'WeeklyShop backups', file));
  assert.equal(copy.list()[0].notes, 'More cumin');
  copy.close();

  const wifi = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))?.address;
  if (!wifi) return t.diagnostic('No network, so access from another address was not checked');
  assert.equal((await call('PUT', '/backup', { folder: dir }, wifi))[0], 403);
  const [, seen] = await call('GET', '/backup', undefined, wifi);
  assert.deepEqual([seen.here, seen.ready, seen.folder, seen.suggested], [false, true, '', '']);
});
