import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { openStore, InputError } from '../src/db.js';
import { createApp } from '../src/server.js';
import { importFromUrl } from '../src/importer.js';
import { fetchPage, isPublicAddress } from '../src/fetch-page.js';
import { minutesFromDuration, recipeFromHtml, recipeFromText } from '../src/parse.js';

const page = (data) => `<html><script type="application/ld+json">${JSON.stringify(data)}</script></html>`;

test('reads recipe data nested in a graph with sections', () => {
  const r = recipeFromHtml(page({ '@graph': [{ '@type': 'WebPage' }, {
    '@type': ['Recipe', 'NewsArticle'], name: 'Mac &amp; cheese', recipeYield: ['4', '4 servings'],
    prepTime: 'PT10M', cookTime: 'PT1H', image: [{ url: '/a.jpg' }],
    recipeIngredient: ['200g <b>pasta</b>', '&frac12; onion'],
    recipeInstructions: [{ '@type': 'HowToSection', itemListElement: [{ text: 'Boil.' }, { text: 'Bake.' }] }],
  }] }), 'https://example.com/r');
  assert.equal(r.title, 'Mac & cheese');
  assert.equal(r.servings, 4);
  assert.equal(r.totalMinutes, 70);
  assert.equal(r.imageUrl, 'https://example.com/a.jpg');
  assert.deepEqual(r.ingredients, ['200g pasta', '½ onion']);
  assert.deepEqual(r.steps, ['Boil.', 'Bake.']);
});

test('skips broken data blocks and pages with no recipe', () => {
  assert.equal(recipeFromHtml('<script type="application/ld+json">{oops</script>', 'https://e.com'), null);
  assert.equal(minutesFromDuration('PT1H30M'), 90);
  assert.equal(minutesFromDuration('soon'), null);
});

test('sorts captions with and without headings', () => {
  const a = recipeFromText('Lemon chicken 🍋\nSo easy!\nServes 2\n\nIngredients:\n- 2 chicken breasts\n• 1 lemon\n\nMethod\n1. Slice it.\n2) Fry it.\n\nNotes\nFreezes well\n#dinner #easy');
  assert.equal(a.title, 'Lemon chicken 🍋');
  assert.equal(a.servings, 2);
  assert.equal(a.description, 'So easy!');
  assert.deepEqual(a.ingredients, ['2 chicken breasts', '1 lemon']);
  assert.deepEqual(a.steps, ['Slice it.', 'Fry it.']);
  const b = recipeFromText('Dal\n200g lentils\n1 onion\n1. Simmer.');
  assert.deepEqual(b.ingredients, ['200g lentils', '1 onion']);
  assert.deepEqual(b.steps, ['Simmer.']);
});

test('imports from video sites and explains failures', async () => {
  const yt = await importFromUrl('https://youtu.be/abcdefghijk?si=x', async (url) => {
    assert.equal(url, 'https://www.youtube.com/watch?v=abcdefghijk');
    return { status: 200, text: `<meta property="og:title" content="Stew"><script>{"shortDescription":${JSON.stringify('Hi\nIngredients\n1 leek\nMethod\nCook "it"')}}</script>` };
  });
  assert.equal(yt.recipe.title, 'Stew');
  assert.deepEqual(yt.recipe.steps, ['Cook "it"']);
  const tiktok = await importFromUrl('https://www.tiktok.com/@a/video/1', async () => ({
    status: 200,
    text: `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: { desc: 'Ramen\nIngredients\n1 egg\nMethod\nBoil' } } } } })}</script>`,
  }));
  assert.deepEqual([tiktok.recipe.title, tiktok.recipe.ingredients], ['Ramen', ['1 egg']]);
  const insta = await importFromUrl('instagram.com/reel/x', () => assert.fail('should not fetch'));
  assert.match(insta.warning, /Paste text/);
  await assert.rejects(importFromUrl('https://e.com', async () => ({ status: 403, text: '' })), /would not let/);
  await assert.rejects(importFromUrl('file:///c:/x'), InputError);
});

test('warns when a page points elsewhere for the method', async () => {
  const warningFor = async (...steps) => (await importFromUrl('https://e.com/r', async () => ({
    status: 200, url: 'https://e.com/r', text: page({ '@type': 'Recipe', name: 'X', recipeIngredient: ['1 egg'], recipeInstructions: steps }),
  }))).warning;
  assert.match(await warningFor('Find the recipe!For the full recipe, head to page 162 of ONE.'), /method looks incomplete/);
  assert.match(await warningFor('Click here for the method.'), /method looks incomplete/);
  assert.equal(await warningFor('Boil the egg for 6 minutes.'), '');
  assert.equal(await warningFor('Heat the oven.', 'Turn the heat to low.', 'Watch the video for tips on folding.'), '');
  assert.match(await warningFor(), /did not include the steps/);
});

test('refuses private network addresses', async () => {
  for (const a of ['127.0.0.1', '192.168.1.1', '10.0.0.5', '172.20.0.1', '169.254.169.254', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2002:7f00:1::']) {
    assert.equal(isPublicAddress(a), false, a);
  }
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('2a00:1450:4009::1'), true);
  await assert.rejects(fetchPage('http://127.0.0.1:1/'), /private/);
  await assert.rejects(fetchPage('http://[::1]:1/'), /private/);
  await assert.rejects(fetchPage('http://2130706433/'), /private/);
  await assert.rejects(fetchPage('http://localhost:1/'), /private/);
});

test('saves, edits, logs and deletes through the API', async (t) => {
  const store = openStore(':memory:');
  const server = createApp(store);
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => { server.close(); server.closeAllConnections(); store.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return [res.status, await res.json()];
  };

  const [status, made] = await call('POST', '/api/recipes', { title: ' Dal ', ingredients: ['lentils', ' '], servings: '2' });
  assert.equal(status, 200);
  assert.equal(made.title, 'Dal');
  assert.deepEqual(made.ingredients, ['lentils']);
  const path = `/api/recipes/${made.id}`;

  const [, edited] = await call('PATCH', path, { notes: 'More cumin', favourite: true });
  assert.deepEqual([edited.notes, edited.favourite, edited.title], ['More cumin', true, 'Dal']);

  await call('POST', `${path}/cooks`, { cookedOn: '2026-12-20', comment: 'Good' });
  const [, cooked] = await call('POST', `${path}/cooks`, { cookedOn: '2026-12-01' });
  assert.deepEqual([cooked.lastCooked, cooked.timesCooked], ['2026-12-20', 2]);
  await call('DELETE', `/api/cooks/${cooked.cooks[0].id}`);
  assert.equal((await call('GET', '/api/recipes'))[1][0].lastCooked, '2026-12-01');

  assert.equal((await call('POST', `${path}/cooks`, { cookedOn: '2026-02-31' }))[0], 400);
  assert.equal((await call('POST', '/api/recipes', { title: '' }))[0], 400);
  assert.equal((await call('POST', '/api/recipes', { title: 'x', sourceUrl: 'javascript:alert(1)' }))[0], 400);
  assert.equal((await call('POST', '/api/recipes', { title: 'x' }, { Origin: 'https://evil.example' }))[0], 403);
  assert.equal((await call('GET', '/package.json'))[0], 404);

  assert.equal((await call('DELETE', path))[0], 200);
  assert.equal((await call('GET', path))[0], 404);
});

test('upgrades a library saved by the first version without losing anything', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'recipes-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, 'old.db');
  const first = openStore(path);
  first.create({ title: 'Gratin', tags: ['side', 'cheesy'], notes: 'Extra gruyere' });
  first.close();
  const old = new DatabaseSync(path);
  old.exec('ALTER TABLE recipes DROP COLUMN suggest');
  old.exec("INSERT INTO cooks (recipe_id, cooked_on, comment) VALUES (1, '2026-12-01', 'Good')");
  old.exec('ALTER TABLE cooks DROP COLUMN side');
  old.close();

  const store = openStore(path);
  const [recipe] = store.list();
  assert.deepEqual([recipe.title, recipe.tags, recipe.notes, recipe.suggest], ['Gratin', ['side', 'cheesy'], 'Extra gruyere', true]);
  assert.equal(store.update(recipe.id, { suggest: false }).suggest, false);
  assert.deepEqual([store.get(1).cooks[0].comment, store.get(1).cooks[0].side], ['Good', 0]);
  store.close();
});
