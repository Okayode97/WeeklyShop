import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../src/db.js';
import { createApp } from '../src/server.js';
import { conflicts } from '../src/diet.js';
import { buildShoppingList, parseIngredient } from '../src/ingredients.js';
import { choosePlan, mainFood, varietyTip } from '../src/planner.js';

const parsed = (line) => parseIngredient(line).map((i) => `${i.key}|${i.kind}|${Math.round(i.amount * 100) / 100}`).join(' & ');

test('reads real-world ingredient lines', () => {
  const cases = {
    '900g/2lb beef mince': 'beef mince|g|900',
    '750ml/1¼ pints hot milk': 'milk|ml|750',
    '400ml/14fl oz stock (made from stock cube. Ideally beef, but any will do)': 'stock|ml|400',
    '100g/3½oz carrot, grated': 'carrot|g|100',
    '2 x 400g tins chopped tomatoes': 'chopped tomato|400g tin|2',
    '1 x 400g/14oz tin chickpeas': 'chickpea|400g tin|1',
    '400g tin chopped tomatoes': 'chopped tomato|400g tin|1',
    '2 garlic cloves, crushed': 'garlic|clove|2',
    '4 cloves garlic (minced)': 'garlic|clove|4',
    '2 level tbsp plain flour': 'plain flour|spoon|30',
    '¼ cup all-purpose flour': 'plain flour|ml|60',
    '2 ½ pounds Yukon gold potatoes (6 to 7), sliced into ⅛-inch-thick rounds': 'potato|g|1134',
    '½ medium yellow onion, thinly sliced': 'onion||0.5',
    'boneless, skinless chicken thighs': 'chicken thigh|little|0',
    '2-3 carrots': 'carrot||3',
    'Juice of 1 lemon': 'lemon||1',
    '400g/14oz dried spaghetti (or pasta shape of your choice': 'dried spaghetti|g|400',
    'salt and freshly ground black pepper': 'salt|little|0 & black pepper|little|0',
    '4cm piece of ginger': 'ginger|cm|4',
    '2.5cm/1in piece fresh ginger, grated': 'ginger|cm|2.5',
    'thumb-sized piece of ginger': 'ginger|little|0',
    '2 x 60g nests of medium egg noodles': 'egg noodle|g|120',
    '2 salmon fillets': 'salmon fillet||2',
    '200g / 7oz prawns (small (peeled, about 20))': 'prawn|g|200',
    '1 avocado ((large), sliced)': 'avocado||1',
    '500g jumbo shrimp': 'jumbo prawn|g|500',
    '1 cup coriander / cilantro leaves': 'coriander|ml|240',
    '2 tbsp extra-virgin olive oil': 'olive oil|spoon|30',
    'Sauce:': '',
    'Remaining pan juices (from the roasting pan)': '',
    '200ml boiling water': '',
  };
  for (const [line, expected] of Object.entries(cases)) assert.equal(parsed(line), expected, line);
});

test('adds up, scales and groups the shopping list', () => {
  const list = buildShoppingList([
    { title: 'A', scale: 0.5, ingredients: ['2 onions', '50g butter', '4 tbsp olive oil', '2 x 400g tins chopped tomatoes'] },
    { title: 'B', scale: 1, ingredients: ['1 onion, chopped', '1 cup unsalted butter', '1 mystery thing', 'black pepper', '½ yellow onion'] },
    { title: 'C', scale: 1, ingredients: ['½ yellow onion', '2 white onions'] },
  ]);
  const find = (key) => list.flatMap((g) => g.items.map((i) => ({ ...i, aisle: g.aisle }))).find((i) => i.key === key);
  assert.equal(find('onion').amount, '5');
  assert.equal(find('onion').name, 'Onions');
  assert.equal(find('onion').from.length, 5);
  assert.equal(find('butter').amount, '255g');
  assert.equal(find('olive oil').amount, '2 tbsp');
  assert.equal(find('chopped tomato').amount, '1 × 400g tin');
  assert.equal(find('mystery thing').aisle, 'Other');
  assert.equal(find('black pepper').amount, '');
  assert.equal(buildShoppingList([{ title: 'D', scale: 1, ingredients: ['100g sugar snap peas'] }])[0].aisle, 'Fruit and veg');
});

test('spots allergens and disliked foods without common false alarms', () => {
  const check = (ingredients, allergens, avoid = []) => conflicts({ title: 'Dish', ingredients }, { allergens, avoid });
  assert.deepEqual(check(['50g Parmesan'], ['milk']), ['Milk']);
  assert.deepEqual(check(['1 tin coconut milk', '2 tbsp peanut butter', 'butter beans'], ['milk']), []);
  assert.deepEqual(check(['200ml whole milk or almond milk'], ['milk', 'nuts']), ['Milk', 'Tree nuts']);
  assert.deepEqual(check(['butternut squash', 'nutmeg'], ['nuts', 'milk']), []);
  assert.deepEqual(check(['200g gluten-free pasta'], ['gluten']), []);
  assert.deepEqual(check(['cooking spray, gluten-free', 'flour'], ['gluten']), ['Cereals containing gluten']);
  assert.deepEqual(check(['3 anchovies', '200g cherry tomatoes'], [], ['anchovy', 'Tomatoes', 'olive']), ['anchovy', 'Tomatoes']);
});

const recipe = (id, title, extra = {}) => ({ id, title, tags: [], ingredients: [], avoid: [], lastCooked: null, favourite: false, suggest: true, totalMinutes: 30, servings: 2, ...extra });
const answers = { startOn: '2026-12-28', weeks: 1, people: 2, mealsPerWeek: 5, dishes: 3, maxMinutes: null, fancy: '' };

test('plans varied dishes and respects the limits', () => {
  const pool = [
    recipe(1, 'Beef stew'), recipe(2, 'Beef chilli'), recipe(3, 'Beef pie'), recipe(4, 'Baked salmon'), recipe(5, 'Lentil dal'),
    recipe(6, 'Potato gratin', { suggest: false }), recipe(7, 'Satay noodles', { avoid: ['Peanuts'] }), recipe(8, 'Slow lamb', { totalMinutes: 240 }),
    recipe(9, 'Chicken pie', { lastCooked: '2026-12-26' }),
  ];
  const { items } = choosePlan(pool, { ...answers, maxMinutes: 60 }, { random: () => 0 });
  assert.deepEqual(items.map((i) => i.recipeId).sort(), [1, 4, 5]);
  assert.deepEqual(items.map((i) => i.meals), [2, 2, 1]);
  assert.equal(choosePlan(pool, { ...answers, fancy: 'chicken' }, { random: () => 0 }).items[0].recipeId, 9);
  const gratin = recipe(10, 'Potato gratin', { tags: ['side', 'dessert', 'cheesy'] });
  assert.equal(choosePlan([gratin], answers).items[0].recipeId, 10);
  assert.match(choosePlan(pool.slice(0, 1), answers).message, /Only 1/);
  assert.throws(() => choosePlan(pool.slice(5, 7), answers), /None of your saved recipes/);
  assert.equal(mainFood(recipe(1, 'Soup', { ingredients: ['500ml chicken stock', '2 leeks'] })), 'vegetarian');
  assert.match(varietyTip(pool.slice(0, 3)), /3 of these 3 dishes are beef.*fish/);
});

test('plans, ticks and edits through the API', async (t) => {
  const store = openStore(':memory:');
  const server = createApp(store);
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  t.after(() => { server.close(); server.closeAllConnections(); store.close(); });
  const call = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return [res.status, await res.json()];
  };
  const [, stew] = await call('POST', '/recipes', { title: 'Beef stew', servings: 4, ingredients: ['800g beef', '1 onion'] });
  const [, dal] = await call('POST', '/recipes', { title: 'Peanut dal', servings: 2, ingredients: ['200g lentils', 'peanuts'] });
  assert.equal((await call('PUT', '/diet', { allergens: ['nope'], avoid: [] }))[0], 400);
  await call('PUT', '/diet', { allergens: ['peanuts'], avoid: [' ', 'olives'] });
  const [, diet] = await call('GET', '/diet');
  assert.deepEqual([diet.allergens, diet.avoid], [['peanuts'], ['olives']]);

  const [status, plan] = await call('POST', '/plans', { startOn: '2026-12-28', weeks: '1', people: '2', mealsPerWeek: '4', dishes: '2', maxMinutes: '' });
  assert.equal(status, 200);
  assert.deepEqual(plan.items.map((i) => [i.recipeId, i.meals, i.portions, i.scale]), [[stew.id, 4, 8, 2]]);
  const path = `/plans/${plan.id}`;
  await call('PATCH', path, { tick: { key: 'beef', on: true } });
  await call('PATCH', path, { tick: { key: 'onion', on: true } });
  await call('PATCH', path, { tick: { key: 'onion', on: false } });
  await call('PATCH', path, { addExtra: 'Bin bags' });
  const [, edited] = await call('PATCH', path, { items: [{ recipeId: dal.id, meals: 1 }] });
  assert.deepEqual([edited.ticked, edited.extras, edited.items[0].avoid], [['beef'], ['Bin bags'], ['Peanuts']]);
  assert.equal((await call('PATCH', path, { items: [{ recipeId: 99, meals: 1 }] }))[0], 400);
  assert.equal((await call('POST', '/plans', { weeks: 9 }))[0], 400);
  await call('DELETE', `/recipes/${dal.id}`);
  assert.deepEqual((await call('GET', path))[1].items, []);
  assert.equal((await call('DELETE', path))[0], 200);
  assert.equal((await call('GET', path))[0], 404);
});
