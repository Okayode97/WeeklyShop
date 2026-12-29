import { conflicts } from './diet.js';
import { buildShoppingList } from './ingredients.js';
import { mainFood } from './planner.js';

const LABELS = { fish: 'Fish and seafood' };
const label = (food) => LABELS[food] ?? food.charAt(0).toUpperCase() + food.slice(1);
// Foods worth rotating in, pointed out when none have been cooked.
const WORTH_HAVING = ['fish', 'beans and lentils', 'vegetarian'];
const FLAVOURING = /garlic|ginger|chilli|lemon|lime|parsley|coriander|basil|thyme|rosemary|\bmint\b|\bdill\b|chive|\bsage\b/;

/** Sums up what was cooked. `cooks` is [{ recipeId, side }] for the period; sides don't count as meals. */
export function summariseVariety(cooks, recipes, diet) {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const foods = new Map();
  const plants = new Set();
  let meals = 0;
  for (const { recipeId, side } of cooks) {
    const recipe = byId.get(recipeId);
    for (const group of buildShoppingList([{ title: '', ingredients: recipe.ingredients, scale: 1 }])) {
      if (group.aisle !== 'Fruit and veg') continue;
      for (const { key } of group.items) if (!FLAVOURING.test(key)) plants.add(key.replace(/^frozen /, ''));
    }
    if (side) continue;
    meals += 1;
    const food = mainFood(recipe);
    if (!foods.has(food)) foods.set(food, { label: label(food), count: 0, recipes: new Map() });
    const entry = foods.get(food);
    entry.count += 1;
    entry.recipes.set(recipeId, { id: recipeId, title: recipe.title, count: (entry.recipes.get(recipeId)?.count ?? 0) + 1 });
  }

  const missing = WORTH_HAVING
    .filter((food) => !foods.has(food) && !conflicts({ title: food, ingredients: [] }, diet).length)
    .map((food) => ({
      label: label(food),
      recipes: recipes.filter((r) => r.suggest && !r.avoid.length && mainFood(r) === food).slice(0, 4).map(({ id, title }) => ({ id, title })),
    }));
  const list = [...foods.values()].map((f) => ({ ...f, recipes: [...f.recipes.values()].sort((a, b) => b.count - a.count) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { meals, foods: list, plants: [...plants].sort(), missing };
}
