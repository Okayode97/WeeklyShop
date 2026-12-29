import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../src/db.js';
import { discover, searchTerms } from '../src/discover.js';
import { createApp } from '../src/server.js';

test('searches for the most meal-defining things', () => {
  assert.deepEqual(searchTerms(['garlic', 'carrots', 'prawns', 'noodles']), ['prawn noodle', 'prawn']);
  assert.deepEqual(searchTerms(['lentils']), ['lentil']);
  assert.deepEqual(searchTerms(['onions']), ['onion']);
});

const recipePage = (name, ingredients) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name, recipeIngredient: ingredients, recipeInstructions: 'Cook it.' })}</script>`;

function fakeWeb(seen) {
  const pages = { best: ['Prawn noodles', ['200g prawns', '100g egg noodles']], more: ['Prawn pie', ['200g prawns', '1 leek', '300g potatoes']], nuts: ['Prawn satay', ['200g prawns', '50g peanuts']] };
  return async (url) => {
    seen.push(url);
    const { hostname, pathname } = new URL(url);
    if (hostname === 'www.tamingtwins.com') throw new Error('offline');
    if (pathname.startsWith('/wp-json')) {
      const links = hostname === 'www.recipetineats.com' ? ['best', 'more', 'nuts', 'saved', 'roundup'].map((p) => `https://${hostname}/${p}/`).concat('https://elsewhere.example/x/') : [];
      return { status: 200, text: JSON.stringify(links.map((link) => ({ link }))) };
    }
    const page = pages[pathname.replaceAll('/', '')];
    return { status: 200, text: page ? recipePage(...page) : '<html></html>' };
  };
}

test('looks online through the API, ranks the results and stays polite', async (t) => {
  const store = openStore(':memory:');
  const seen = [];
  const server = createApp(store, { discoverOptions: { fetchPage: fakeWeb(seen), wait: 0 } });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => { server.close(); server.closeAllConnections(); store.close(); });
  const call = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return [res.status, await res.json()];
  };
  assert.equal((await call('POST', '/discover', {}))[0], 400);
  store.create({ title: 'Mine', sourceUrl: 'https://www.recipetineats.com/saved/' });
  await call('PUT', '/diet', { allergens: ['peanuts'], avoid: [] });
  await call('PATCH', '/pantry', { add: ['prawns', 'noodles'] });

  const [status, found] = await call('POST', '/discover', {});
  assert.equal(status, 200);
  assert.deepEqual(found.results.map((r) => [r.title, r.site, r.missing.length]), [['Prawn noodles', 'RecipeTin Eats', 0], ['Prawn pie', 'RecipeTin Eats', 2]]);
  assert.deepEqual([found.leftOut, found.failed], [1, ['Taming Twins']]);
  assert.ok(!seen.some((u) => /saved|elsewhere/.test(u)));

  const before = seen.length;
  await call('POST', '/discover', {});
  assert.equal(seen.length, before);
});

test('says so when no site can be reached', async () => {
  const down = async () => { throw new Error('offline'); };
  await assert.rejects(discover(['prawns'], { addAvoid: (r) => r, isSaved: () => false, fetchPage: down, wait: 0 }), /None of the recipe sites/);
});
