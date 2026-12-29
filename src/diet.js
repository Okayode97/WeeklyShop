import { singular } from './ingredients.js';

// The 14 allergens that UK food law requires businesses to declare. `safe` phrases are ignored before matching.
const ALLERGENS = {
  celery: { label: 'Celery', words: 'celery|celeriac|stock|broth|bouillon' },
  gluten: {
    label: 'Cereals containing gluten',
    words: 'wheat|flour|bread\\w*|pasta|spaghetti|lasagn[ea]|macaroni|penne|rigatoni|fusilli|linguine|tagliatelle|orzo|gnocchi|noodles?|couscous|bulgur|semolina|barley|rye|spelt|oats?|oatmeal|panko|pastry|tortillas?|wraps?|naans?|pitt?as?|baguettes?|ciabatta|buns?|rolls?|croutons?|crackers?|biscuits?|beer|ale|soy sauce|stock cubes?|seitan|filo|cake',
    safe: '(?:corn|rice|coconut|almond|chickpea|gram|buckwheat|tapioca|potato) flour|rice noodles?|corn tortillas?',
  },
  crustaceans: { label: 'Crustaceans', words: 'prawns?|shrimps?|crabs?|lobsters?|crayfish|langoustines?|scampi' },
  eggs: { label: 'Eggs', words: 'eggs?|mayonnaise|mayo|meringues?|aioli|hollandaise' },
  fish: { label: 'Fish', words: 'fish|salmon|tuna|cod|haddock|mackerel|sardines?|anchov(?:y|ies)|trout|sea ?bass|bream|halibut|plaice|pollock|kippers?|worcestershire|tilapia|monkfish|hake' },
  lupin: { label: 'Lupin', words: 'lupins?' },
  milk: {
    label: 'Milk',
    words: 'milk|butter|buttermilk|cream|cheese|cheddar|parmesan|parmigiano|pecorino|mozzarella|feta|halloumi|ricotta|mascarpone|gruy[eè]re|brie|camembert|gouda|paneer|stilton|yogh?urt|cr[eè]me|ghee|custard|whey|fromage|quark|kefir|chocolate',
    safe: '(?:coconut|almond|oat|soya?|rice|cashew|hazelnut) (?:milk|cream|yogh?urt)|(?:peanut|almond|cashew|nut|cocoa|apple) butter|butter ?beans?|butter lettuce|cream of tartar|creamed coconut',
  },
  molluscs: { label: 'Molluscs', words: 'mussels?|clams?|oysters?|scallops?|squid|calamari|octopus|cockles?|whelks?|snails?' },
  mustard: { label: 'Mustard', words: 'mustard|curry powder|piccalilli|mayonnaise|mayo' },
  nuts: { label: 'Tree nuts', words: 'nuts?|almonds?|hazelnuts?|walnuts?|cashews?|pecans?|pistachios?|macadamias?|marzipan|frangipane|praline|nutella|pesto|amaretti' },
  peanuts: { label: 'Peanuts', words: 'peanuts?|groundnuts?|satay' },
  sesame: { label: 'Sesame', words: 'sesame|tahini|hummus|houmous|halva|za.?atar' },
  soya: { label: 'Soya', words: 'soya?|tofu|edamame|miso|tempeh|tamari|teriyaki|hoisin' },
  sulphites: { label: 'Sulphites', words: 'sul(?:ph|f)ites?|wine|cider|dried (?:fruit|apricots?)|raisins|sultanas|vinegar|prosecco|sherry|port' },
};
const FREE_FROM = { gluten: 'gluten|wheat', milk: 'dairy|milk|lactose', eggs: 'egg', nuts: 'nut', soya: 'soya?' };
const compiled = Object.entries(ALLERGENS).map(([id, a]) => ({
  id,
  label: a.label,
  re: new RegExp(`\\b(?:${a.words})\\b`, 'i'),
  safe: a.safe && new RegExp(`\\b(?:${a.safe})\\b`, 'gi'),
  free: new RegExp(`\\b(?:${FREE_FROM[id] ?? id})[- ]free\\b(?:[ \\t]+\\w+)?`, 'gi'),
}));

export const ALLERGEN_OPTIONS = compiled.map(({ id, label }) => ({ id, label }));

/** Names of the user's avoided foods that seem to be in a recipe. Matches on words, so it can miss things. */
export function conflicts(recipe, { allergens, avoid }) {
  const text = [recipe.title, ...recipe.ingredients].join('\n');
  const found = compiled.filter((a) => allergens.includes(a.id)
    && a.re.test((a.safe ? text.replace(a.safe, ' ') : text).replace(a.free, ' '))).map((a) => a.label);
  for (const food of avoid) {
    const stem = singular(food.toLowerCase()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/y$/, '(?:y|ie)');
    if (new RegExp(`(?<!\\p{L})${stem}(?:e?s)?(?!\\p{L})`, 'iu').test(text)) found.push(food);
  }
  return found;
}
