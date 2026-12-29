import { BASICS, buildShoppingList, parseIngredient, singular } from './ingredients.js';

// Words that don't change what an ingredient is when you check the cupboard.
const STATE = /\b(?:frozen|raw|dried|tinned|canned|jumbo|king|baby|whole|leftover)\b/g;
// "chicken" covers chicken thighs, but "egg" does not cover egg noodles.
const CUTS = /^(?:breast|thigh|leg|drumstick|wing|fillet|mince|steak|chop|joint|leaf|floret|sheet|bean|cheese|bulb|stalk)$/;
// Extra words that make it a different food: sweet potato, coconut milk, spring onion, peanut butter.
const DIFFERENT = /^(?:sweet|spring|coconut|almond|oat|soya?|condensed|evaporated|peanut|nut|sour|ice|fish|black|baked)$/;
const KINDS = {
  pasta: ['spaghetti', 'penne', 'fusilli', 'macaroni', 'linguine', 'tagliatelle', 'rigatoni'],
  cheese: ['cheddar', 'mozzarella', 'red leicester'],
};

const tidy = (key) => key.replace(/^(garlic|ginger) (?:pur[ée]e|paste|granule)$/, '$1').replace(STATE, ' ').replace(/\s+/g, ' ').trim() || key;

/** Turns what someone typed ("2 red onions") into the name to match on ("red onion"). */
export function pantryKey(text) {
  if (/^\s*(?:\d+\s+)?peppers?\s*$/i.test(text)) return 'pepper'; // the vegetable, not black pepper
  return tidy(parseIngredient(text)[0]?.key ?? singular(text.trim().toLowerCase()));
}

/** Whether having `have` covers a recipe that needs `need`. Both are tidied names. */
export function covers(have, need) {
  if (have === need || KINDS[have]?.includes(need)) return true;
  if (need === 'black pepper' || have === 'black pepper') return false;
  const [short, long] = have.length < need.length ? [have, need] : [need, have];
  const extra = (words) => words.trim().split(' ');
  if (long.endsWith(` ${short}`)) return !extra(long.slice(0, -short.length)).some((w) => DIFFERENT.test(w));
  // A broad word covers a specific cut, but one cut does not stand in for a different need.
  return short === have && long.startsWith(`${short} `) && extra(long.slice(short.length)).every((w) => CUTS.test(w));
}

/** Sorts recipes by how little needs buying. Amounts are not checked, and cupboard basics are assumed. */
export function whatCanIMake(recipes, items) {
  const have = items.map(pantryKey);
  const results = [];
  const common = new Map();
  let leftOut = 0;
  for (const recipe of recipes) {
    if (recipe.avoid.length) { leftOut += 1; continue; }
    const groups = buildShoppingList([{ title: '', ingredients: recipe.ingredients, scale: 1 }]);
    const basics = groups.filter((g) => g.aisle === BASICS).flatMap((g) => g.items.map((i) => i.name));
    const uses = [];
    const missing = [];
    for (const item of groups.filter((g) => g.aisle !== BASICS).flatMap((g) => g.items)) {
      const need = tidy(item.key);
      const owned = have.some((h) => covers(h, need));
      if (owned) uses.push(item.name);
      else if (!item.from.every((line) => /\boptional\b/i.test(line))) {
        missing.push({ name: item.name, amount: item.amount });
        common.set(need, (common.get(need) ?? 0) + 1);
      }
    }
    if (uses.length) results.push({ id: recipe.id, title: recipe.title, imageUrl: recipe.imageUrl, totalMinutes: recipe.totalMinutes, lastCooked: recipe.lastCooked, uses, missing, basics });
  }
  results.sort((a, b) => a.missing.length - b.missing.length || b.uses.length - a.uses.length || a.title.localeCompare(b.title));
  const ideas = [...common].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 14).map(([name]) => name);
  return { items, results, ideas, leftOut };
}
