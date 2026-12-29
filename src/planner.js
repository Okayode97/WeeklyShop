import { InputError } from './db.js';

const FOODS = [
  ['beef', /\b(?:beef|steak|brisket|oxtail)\b/], ['chicken', /\bchicken\b/], ['turkey', /\bturkey\b/], ['duck', /\bduck\b/], ['lamb', /\blamb\b/],
  ['pork', /\b(?:pork|bacon|sausages?|ham|chorizo|pancetta|gammon)\b/],
  ['fish', /\b(?:fish|salmon|tuna|cod|haddock|mackerel|sardines?|trout|sea ?bass|prawns?|shrimp|mussels?|squid)\b/],
  ['beans and lentils', /\b(?:lentils?|dal|dhal|chickpeas?|(?:kidney|black|butter|cannellini|haricot|pinto) beans?)\b/], ['tofu', /\btofu\b/],
];
const NOT_A_MEAL = /^(?:sides?|side dish|desserts?|puddings?|snacks?|breakfasts?|drinks?|sauces?|baking)$/i;

/** The food a dish is built around, used to avoid three beef dinners in a row. */
export function mainFood(recipe) {
  const strip = (t) => t.toLowerCase().replace(/\b(?:beef|chicken|fish|lamb|turkey|pork|ham)\s+(?:stock|broth|fat|gravy|sauce)\b/g, '');
  for (const text of [recipe.title, ...recipe.ingredients].map(strip)) {
    const hit = FOODS.find(([, re]) => re.test(text));
    if (hit) return hit[0];
  }
  return 'vegetarian';
}

const isMeal = (recipe) => !recipe.tags.some((t) => NOT_A_MEAL.test(t));

function whole(value, min, max, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new InputError(`${label} must be between ${min} and ${max}.`);
  return n;
}

export function readAnswers(input) {
  const answers = {
    startOn: String(input.startOn ?? ''),
    weeks: whole(input.weeks, 1, 2, 'Weeks'),
    people: whole(input.people, 1, 20, 'People'),
    mealsPerWeek: whole(input.mealsPerWeek, 1, 14, 'Meals a week'),
    dishes: whole(input.dishes, 1, 14, 'Different dishes'),
    maxMinutes: input.maxMinutes ? whole(input.maxMinutes, 1, 1440, 'Cooking time') : null,
    fancy: String(input.fancy ?? '').trim().slice(0, 200),
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(answers.startOn) || Number.isNaN(Date.parse(answers.startOn))) throw new InputError('Please choose a valid date.');
  return answers;
}

/** Picks dishes: longest since made first, spread across main foods. Returns { items, message }. */
export function choosePlan(recipes, answers, { recentIds = [], random = Math.random } = {}) {
  const meals = answers.weeks * answers.mealsPerWeek;
  const wanted = Math.min(answers.dishes, meals);
  const pool = recipes.filter((r) => isMeal(r) && !r.avoid.length && !(answers.maxMinutes && r.totalMinutes > answers.maxMinutes));
  if (!pool.length) throw new InputError('None of your saved recipes fit. Add more recipes, allow more cooking time, or check your foods to avoid.');

  const words = answers.fancy.toLowerCase().split(/[\s,]+/).filter((w) => w.length > 2 && !['and', 'the', 'with', 'some', 'something'].includes(w));
  const scored = pool.map((r) => {
    const text = [r.title, ...r.tags, ...r.ingredients].join(' ').toLowerCase();
    // A recipe with no log could be old or new, so it sits in the middle.
    const days = r.lastCooked ? Math.max(0, (Date.parse(answers.startOn) - Date.parse(r.lastCooked)) / 864e5) : 45;
    return {
      id: r.id,
      food: mainFood(r),
      score: Math.min(days, 60) + (r.favourite ? 10 : 0) + (words.some((w) => text.includes(w.replace(/s$/, ''))) ? 80 : 0)
        - (recentIds.includes(r.id) ? 25 : 0) + random() * 8,
    };
  });

  const chosen = [];
  while (chosen.length < wanted && scored.length) {
    const value = (r) => r.score - 40 * chosen.filter((c) => c.food === r.food).length;
    scored.sort((a, b) => value(b) - value(a));
    chosen.push(scored.shift());
  }
  const each = Math.floor(meals / chosen.length);
  const items = chosen.map((c, i) => ({ recipeId: c.id, meals: each + (i < meals % chosen.length ? 1 : 0) }));
  const message = chosen.length < wanted
    ? `Only ${chosen.length} of your recipes fit, so ${chosen.length === 1 ? 'it covers' : 'they cover'} more meals each. Add more recipes for a more varied plan.` : '';
  return { items, message };
}

/** One plain sentence about repetition, or '' when the plan is already mixed. */
export function varietyTip(recipes) {
  const foods = recipes.map(mainFood);
  const top = [...new Set(foods)].map((f) => [f, foods.filter((x) => x === f).length]).sort((a, b) => b[1] - a[1])[0];
  if (!top || top[1] < 2) return '';
  const ideas = ['fish', 'beans and lentils', 'vegetarian', 'chicken'].filter((f) => !foods.includes(f)).slice(0, 2);
  return `${top[1]} of these ${recipes.length} dishes are ${top[0]}.${ideas.length ? ` For more variety, try swapping one for something ${ideas.map((f) => (f === 'vegetarian' ? f : `with ${f}`)).join(' or ')}.` : ''}`;
}
