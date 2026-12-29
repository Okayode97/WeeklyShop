import { InputError } from './db.js';
import { fetchPage as realFetch } from './fetch-page.js';
import { buildShoppingList } from './ingredients.js';
import { covers, pantryKey, whatCanIMake } from './pantry.js';
import { plain, recipeFromHtml } from './parse.js';

// Checked by hand in December 2026: each site's robots.txt allows this search, and no terms were found against it.
// Check both before adding another. Many large recipe sites do not allow automated searching.
const SITES = [
  { name: 'RecipeTin Eats', host: 'www.recipetineats.com' },
  { name: 'The Mediterranean Dish', host: 'www.themediterraneandish.com', american: true },
  { name: 'Taming Twins', host: 'www.tamingtwins.com' },
];
const AMERICAN = { prawn: 'shrimp', courgette: 'zucchini', aubergine: 'eggplant', 'beef mince': 'ground beef', 'pork mince': 'ground pork', 'spring onion': 'green onion' };
const inAmerican = (term) => Object.entries(AMERICAN).reduce((t, [uk, us]) => t.replace(uk, us), term);
const PAGES_PER_SITE = 4;
const PRIORITY = ['Meat and fish', 'Tins, pasta and grains', 'Fruit and veg', 'Dairy, eggs and chilled', 'Other'];
const FLAVOURING = /garlic|ginger|chilli|lemon|lime|parsley|coriander|basil|thyme|rosemary|\bmint\b|\bdill\b|chive|\bsage\b|\bonion/;

/** Two searches: the most meal-defining thing you have, alone and with the next one. */
export function searchTerms(items) {
  const known = buildShoppingList([{ title: '', ingredients: items, scale: 1 }]).flatMap((g) => g.items.map((i) => ({ key: i.key, aisle: g.aisle })));
  const main = known.filter((i) => PRIORITY.includes(i.aisle) && !FLAVOURING.test(i.key))
    .sort((a, b) => PRIORITY.indexOf(a.aisle) - PRIORITY.indexOf(b.aisle)).map((i) => i.key.replace(/^frozen /, ''));
  if (!main.length) return known.slice(0, 1).map((i) => i.key);
  return main.length > 1 ? [`${main[0]} ${main[1]}`, main[0]] : main;
}

async function searchSite(site, terms, { fetchPage, pause, skip }) {
  const links = [];
  for (const term of terms) {
    const page = await fetchPage(`https://${site.host}/wp-json/wp/v2/posts?search=${encodeURIComponent(site.american ? inAmerican(term) : term)}&per_page=6&orderby=relevance&_fields=link`);
    await pause();
    if (page.status !== 200) throw new Error(`${site.host} search returned ${page.status}`);
    for (const { link } of JSON.parse(page.text)) {
      if (new URL(link).hostname === site.host && !links.includes(link) && !skip(link)) links.push(link);
    }
  }
  const recipes = [];
  for (const link of links.slice(0, PAGES_PER_SITE)) {
    try {
      const page = await fetchPage(link);
      const recipe = page.status === 200 ? recipeFromHtml(page.text, link) : null;
      if (recipe?.title && recipe.ingredients.length && recipe.steps.length) recipes.push({ ...recipe, site: site.name });
    } catch { /* one unreadable page should not lose the rest */ }
    await pause();
  }
  return recipes;
}

/** Reads a few recipes from each site and ranks them by what you already have. */
export async function discover(items, { addAvoid, isSaved, fetchPage = realFetch, wait = 400 }) {
  if (!items.length) throw new InputError('Add what you have first.');
  const terms = searchTerms(items);
  const pause = () => new Promise((resolve) => { setTimeout(resolve, wait); });
  const answers = await Promise.allSettled(SITES.map((site) => searchSite(site, terms, { fetchPage, pause, skip: isSaved })));
  const failed = SITES.filter((_, n) => answers[n].status === 'rejected').map((s) => s.name);
  if (failed.length === SITES.length) throw new InputError('None of the recipe sites could be reached. Check your internet connection and try again.');

  const found = answers.flatMap((a) => a.value ?? []).map((r, id) => addAvoid({ ...r, id, title: plain(r.title), lastCooked: null }));
  const { results, leftOut } = whatCanIMake(found, items);
  // Dishes built around the thing searched for come first, then the least to buy.
  const main = pantryKey(terms.at(-1));
  const rank = (r) => r.missing.length - r.uses.length / 2 - (r.uses.some((u) => covers(main, pantryKey(u))) ? 6 : 0);
  const ranked = results.map((r) => ({ ...r, id: undefined, url: found[r.id].sourceUrl, site: found[r.id].site }))
    .sort((a, b) => rank(a) - rank(b));
  return { terms, read: found.length, results: ranked.slice(0, 8), leftOut, failed };
}
