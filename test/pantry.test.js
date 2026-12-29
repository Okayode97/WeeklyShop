import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../src/db.js';
import { covers, pantryKey, whatCanIMake } from '../src/pantry.js';
import { createApp } from '../src/server.js';

test('matches what you have to what a recipe needs', () => {
  const check = (have, need) => covers(pantryKey(have), pantryKey(need));
  for (const [have, need] of [
    ['onions', '2 onions, chopped'], ['red onion', '1 onion'], ['Chicken', '4 chicken thighs'], ['chicken', '1 whole chicken'], ['prawns', '165g raw peeled jumbo king prawns'],
    ['noodles', '2 x 60g nests of medium egg noodles'], ['edamame', '160g frozen edamame beans'], ['mince', '400g beef mince'], ['beef', '400g beef mince'],
    ['tinned tomatoes', '2 x 400g tins chopped tomatoes'], ['pasta', '400g dried spaghetti'], ['peppers', '1 red pepper'], ['cheese', '75g mature cheddar'], ['2 eggs', '1 egg'], ['ginger', '1 tsp ginger puree'], ['prawns', '500g jumbo shrimp'],
  ]) assert.ok(check(have, need), `${have} should cover ${need}`);
  for (const [have, need] of [
    ['potatoes', '2 sweet potatoes'], ['sweet potato', '500g potatoes'], ['milk', '1 tin coconut milk'], ['onion', '4 spring onions'], ['butter', '2 tbsp peanut butter'], ['eggs', '200g egg noodles'],
    ['chicken thighs', '2 chicken breasts'], ['chicken thighs', '1 whole chicken'], ['rice', '200g rice noodles'], ['peppers', 'black pepper'], ['beef', '500g pork mince'], ['cream', '100ml sour cream'],
  ]) assert.ok(!check(have, need), `${have} should not cover ${need}`);
});

const recipe = (id, title, ingredients, extra = {}) => ({ id, title, ingredients, avoid: [], imageUrl: '', totalMinutes: 30, lastCooked: null, ...extra });

test('ranks recipes by how little needs buying', () => {
  const recipes = [
    recipe(1, 'Bolognese', ['400g beef mince', '1 onion', '400g spaghetti', '2 tbsp olive oil', '1 stick celery (optional)']),
    recipe(2, 'Onion soup', ['4 onions', '500ml beef stock', 'salt and pepper']),
    recipe(3, 'Fruit salad', ['2 apples']),
    recipe(4, 'Satay', ['1 onion', 'peanuts'], { avoid: ['Peanuts'] }),
  ];
  const out = whatCanIMake(recipes, ['Onions', 'pasta']);
  assert.deepEqual(out.results.map((r) => [r.id, r.missing.map((m) => m.name)]), [[2, []], [1, ['Beef mince']]]);
  assert.ok(out.results[0].basics.includes('Beef stock'));
  assert.equal(out.leftOut, 1);
  assert.deepEqual(out.ideas, ['apple', 'beef mince']);
  assert.deepEqual(whatCanIMake(recipes, []).results, []);
});

test('remembers what you have', async (t) => {
  const store = openStore(':memory:');
  const server = createApp(store);
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => { server.close(); server.closeAllConnections(); store.close(); });
  const call = async (method, body) => (await fetch(`http://127.0.0.1:${server.address().port}/api/pantry`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  store.create({ title: 'Soup', ingredients: ['1 onion'] });
  assert.deepEqual((await call('PATCH', { add: [' Onions ', 'onion', '', 'rice'] })).items, ['Onions', 'rice']);
  assert.equal((await call('PATCH', { remove: 'rice' })).results[0].title, 'Soup');
  assert.deepEqual((await call('GET')).items, ['Onions']);
  assert.deepEqual((await call('PATCH', { clear: true })).items, []);
});
