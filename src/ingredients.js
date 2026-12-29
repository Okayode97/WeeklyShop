const FRACTIONS = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
const NUM = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)`;

// [pattern, kind, factor]. Weights become grams; volumes become ml; everything else is counted.
const UNITS = [
  ['kg|kilos?|kilograms?', 'g', 1000], ['g|grams?|grammes?', 'g', 1],
  ['fl\\.?\\s*oz|fluid ounces?', 'ml', 28.4], ['oz|ounces?', 'g', 28.35], ['lbs?|pounds?', 'g', 453.6],
  ['ml|millilitres?|milliliters?', 'ml', 1], ['cl', 'ml', 10], ['l|litres?|liters?', 'ml', 1000],
  ['pints?', 'ml', 568], ['cups?', 'ml', 240],
  ['tbsps?|tablespoons?|tbs', 'spoon', 15], ['tsps?|teaspoons?', 'spoon', 5],
  ['cloves?', 'clove'], ['heads?', 'head'], ['bulbs?', 'bulb'], ['sticks?|stalks?', 'stick'], ['sprigs?', 'sprig'],
  ['bunch(?:es)?', 'bunch'], ['handfuls?', 'handful'], ['slices?', 'slice'], ['rashers?', 'rasher'],
  ['tins?|cans?', 'tin'], ['jars?', 'jar'], ['pack(?:et|age)?s?', 'pack'], ['pouch(?:es)?', 'pouch'],
  ['cubes?', 'cube'], ['cm', 'cm'], ['pinch(?:es)?|dash(?:es)?|splash(?:es)?|drizzles?|knobs?', 'little'],
].map(([pattern, kind, factor = 1]) => ({ re: new RegExp(`^(?:${pattern})\\b\\.?`), kind, factor }));

const FILLER = new RegExp(`\\b(?:${[
  'finely', 'roughly', 'coarsely', 'thinly', 'thickly', 'freshly ground', 'freshly', 'fresh', 'chopped', 'sliced', 'diced', 'grated',
  'crushed', 'minced', 'peeled', 'shredded', 'melted', 'softened', 'halved', 'quartered', 'trimmed', 'washed', 'drained', 'rinsed',
  'cooked', 'beaten', 'cubed', 'deseeded', 'large', 'medium-sized', 'medium', 'small', 'level', 'heaped', 'ripe', 'sharp', 'mature',
  'boneless', 'skinless', 'bone-in', 'skin-on', 'free-range', 'organic', 'good-quality', 'good quality', 'extra[- ]virgin', 'virgin', 'extra', 'hot', 'cold', 'warm',
  'boiling', 'unsweetened', 'low-sodium', 'reduced-salt', 'optional', 'to taste', 'to serve', 'to garnish', 'plus more', 'of your choice',
].join('|')})\\b`, 'g');

const SAME = {
  'all-purpose flour': 'plain flour', 'all purpose flour': 'plain flour', 'unsalted butter': 'butter', 'salted butter': 'butter',
  'ground beef': 'beef mince', 'minced beef': 'beef mince', 'ground pork': 'pork mince', 'ground turkey': 'turkey mince', 'ground lamb': 'lamb mince',
  'yellow onion': 'onion', 'brown onion': 'onion', 'white onion': 'onion', scallion: 'spring onion', 'green onion': 'spring onion',
  cilantro: 'coriander', 'cilantro leaf': 'coriander', zucchini: 'courgette', eggplant: 'aubergine', arugula: 'rocket',
  'kosher salt': 'salt', 'sea salt': 'salt', 'table salt': 'salt', pepper: 'black pepper', 'ground black pepper': 'black pepper', 'cracked black pepper': 'black pepper',
  'cheddar cheese': 'cheddar', 'parmesan cheese': 'parmesan', 'gruyere cheese': 'gruyere', 'mozzarella cheese': 'mozzarella',
  'heavy cream': 'double cream', 'heavy whipping cream': 'double cream', cornstarch: 'cornflour', 'corn starch': 'cornflour',
  'garbanzo bean': 'chickpea', shrimp: 'prawn', 'tomato paste': 'tomato purée', 'tomato puree': 'tomato purée', 'whole milk': 'milk', 'semi-skimmed milk': 'milk',
  'yukon gold potato': 'potato', 'flat-leaf parsley': 'parsley',
};

const DENSITY = [
  [/flour/, 0.53], [/^butter$/, 0.95], [/sugar/, 0.85], [/\brice\b/, 0.8], [/cheddar|parmesan|gruyere|mozzarella/, 0.42], [/\boats?\b/, 0.4],
];

export const BASICS = 'Cupboard basics: check what you have';
const AISLES = [
  ['Fruit and veg', /sugar ?snap|mange ?tout/],
  [BASICS, /vinegar|red pepper flake/],
  ['Tins, pasta and grains', /coconut milk|butter bean|peanut butter|chopped tomato|tinned|passata|tomato pur|\b(?:pasta|spaghetti|lasagne|lasagna|macaroni|penne|noodle|rice|couscous|quinoa|bulgur|oat|lentil|chickpea|kidney bean|black bean|cannellini|bread|breadcrumb|tortilla|wrap|naan|pitta)s?\b/],
  [BASICS, /\bsalt\b|black pepper|white pepper|\boil\b|vinegar|stock|broth|flour|sugar|baking|yeast|mustard|soy sauce|fish sauce|worcestershire|honey|syrup|jelly|ketchup|mayonnaise|powder|\bdried\b|ground |cumin|paprika|turmeric|cinnamon|nutmeg|oregano|garam masala|cayenne|chilli flake|bay lea|curry paste|\bspice/],
  ['Fruit and veg', /onion|garlic|shallot|leek|potato|carrot|celery|tomato|pepper|courgette|aubergine|mushroom|spinach|kale|cabbage|broccoli|cauliflower|lettuce|rocket|cucumber|avocado|bean|\bpeas?\b|sweetcorn|squash|pumpkin|parsnip|beetroot|ginger|chilli|lemon|lime|orange|apple|banana|berr|mango|parsley|coriander|basil|thyme|rosemary|mint|dill|chive|sage\b|asparagus|fennel|salad/],
  ['Meat and fish', /beef|chicken|pork|lamb|turkey|duck|bacon|sausage|ham\b|chorizo|pancetta|mince|steak|salmon|tuna|cod\b|haddock|fish|prawn|mussel|squid|mackerel/],
  ['Dairy, eggs and chilled', /milk|butter|cheese|cheddar|parmesan|gruyere|mozzarella|feta|halloumi|ricotta|mascarpone|cream|crème|yogh?urt|\beggs?\b|tofu|pastry/],
];
export const AISLE_ORDER = ['Fruit and veg', 'Meat and fish', 'Dairy, eggs and chilled', 'Tins, pasta and grains', 'Other', BASICS];

export function singular(text) {
  return text.replace(/(\p{L}+)$/u, (w) => {
    if (w.length < 4 || /(?:ss|us|is)$/.test(w) || /^(?:molasses|oats|swiss)$/.test(w)) return w;
    if (/ies$/.test(w) && w.length > 4) return w.replace(/ies$/, 'y');
    if (/leaves$/.test(w)) return w.replace(/leaves$/, 'leaf');
    if (/(?:oes|shes|ches|xes)$/.test(w)) return w.replace(/es$/, '');
    return w.replace(/s$/, '');
  });
}

/** Removes bracketed notes, including nested ones like "(200g (7oz))". */
function withoutBrackets(text) {
  let before;
  let s = text;
  do { before = s; s = s.replace(/\([^()]*\)/g, ' '); } while (s !== before);
  return s.replace(/\([^)]*$/, ' ').replace(/[()]/g, ' ');
}

function toNumber(text) {
  return text.trim().split(/\s+/).reduce((sum, part) => {
    const [a, b] = part.split('/').map(Number);
    return sum + (b ? a / b : a);
  }, 0);
}

function tidyName(text, keepChopped) {
  for (const part of text.replace(/\s+(?:plus|for (?:the|serving|frying|greasing|garnish))\b.*$/, '').split(/,|;| [-–] /)) {
    let name = part.split(/\s+or\s+|\s+\/\s+/).find((p) => p.trim()) ?? '';
    name = keepChopped ? name : name.replace(FILLER, ' ');
    name = name.replace(/^\s*of\s+/, ' ').replace(/[*.:]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:and|or|a|an|the)\s+|\s+(?:and|or)$/g, '');
    if (name) return name;
  }
  return '';
}

/** Splits one recipe line into things to buy: [{ key, name, kind, amount }]. Sub-headings give []. */
export function parseIngredient(line) {
  const original = String(line).trim();
  if (!original || /:$/.test(original) || /\bpan (?:juices|drippings)\b/i.test(original)) return [];
  let s = withoutBrackets(original.toLowerCase()).replace(/[½¼¾⅓⅔⅛⅜⅝⅞]/g, (f) => ` ${FRACTIONS[f]}`).replace(/⁄/g, '/')
    .replace(/\s+/g, ' ').trim();
  if (/^(?:[a-z]+ )?salt (?:and|&) .*pepper/.test(s)) {
    return [{ key: 'salt', name: 'salt', kind: 'little', amount: 0 }, { key: 'black pepper', name: 'black pepper', kind: 'little', amount: 0 }];
  }
  s = s.replace(/^(?:about|approx\.?|approximately|around)\s+/, '')
    .replace(/^(?:finely grated |freshly squeezed )?(?:(?:zest|juice)(?: (?:and|&) (?:zest|juice))?) of\s+/, '')
    .replace(/^(?:an?|one)\s+/, '1 ').replace(/^half\s+(?:an?\s+)?/, '1/2 ').replace(/^two\s+/, '2 ').replace(/^three\s+/, '3 ');

  let amount = 0;
  let kind = 'little';
  const packs = new RegExp(`^(${NUM})\\s*x\\s*(${NUM})\\s*(kg|g|ml|l)\\b(?:\\s*\\/\\s*${NUM}\\s*[a-z]+)?\\s*`).exec(s);
  const counted = packs ?? new RegExp(`^(${NUM})(?:\\s*(?:-|–|to)\\s*(${NUM}))?\\s*`).exec(s);
  if (packs) {
    s = s.slice(packs[0].length);
    const container = /^(?:tins?|cans?)\b\s*/.exec(s);
    if (container) {
      s = s.slice(container[0].length);
      [amount, kind] = [toNumber(packs[1]), `${packs[2]}${packs[3]} tin`];
    } else {
      const unit = UNITS.find((u) => u.re.test(packs[3]));
      [amount, kind] = [toNumber(packs[1]) * toNumber(packs[2]) * unit.factor, unit.kind];
    }
  } else if (counted) {
    amount = toNumber(counted[2] ?? counted[1]);
    kind = '';
    s = s.slice(counted[0].length).replace(/^(?:(?:large|medium|small|level|heaped|generous|big|very|tightly|loosely|packed)\s+)+/, '');
  }
  const unit = packs ? null : UNITS.find((u) => u.re.test(s));
  if (unit) {
    // Drop the second half of "900g/2lb".
    s = s.replace(unit.re, '').replace(new RegExp(`^\\s*\\/\\s*${NUM}\\s*(?:fl\\.?\\s*oz|[a-z]+)\\b\\.?`), '').trim();
    const size = counted && ['g', 'ml'].includes(unit.kind) && /^(?:tins?|cans?)\b\s*/.exec(s);
    if (size) {
      [amount, kind] = [1, `${Math.round(amount * unit.factor)}${unit.kind} tin`];
      s = s.slice(size[0].length);
    } else {
      kind = unit.kind;
      amount = (counted ? amount : 1) * unit.factor;
    }
  }

  // "piece of ginger" and "nests of egg noodles" are bought as ginger and egg noodles.
  s = s.replace(/^\s*(?:thumb[- ]sized?\s+)?(?:(?:pieces?|nests?)\s+(?:of\s+)?|(?:chunks?|lumps?|thumbs?|blocks?|balls?)\s+of\s+)(?=\S)/, '');

  const name = tidyName(s, /tin$/.test(kind));
  if (!name) return [{ key: original.toLowerCase(), name: original, kind: 'little', amount: 0 }];
  let key = singular(name);
  if (key === 'water') return [];
  const trailing = kind === '' && /^(.+) (clove|stick|stalk|sprig)$/.exec(key);
  if (trailing) { key = trailing[1]; kind = trailing[2] === 'stalk' ? 'stick' : trailing[2]; }
  if (kind === 'stick' && /butter/.test(key)) { kind = 'g'; amount *= 113; }
  if (/ shrimp$/.test(key)) key = key.replace(/shrimp$/, 'prawn');
  const same = SAME[key];
  return [{ key: same ?? key, name: same ?? (trailing ? key : name), kind, amount: kind === 'little' ? 0 : amount }];
}

const plural = (n, word) => (n === 1 ? word : /(?:ch|sh)$/.test(word) ? `${word}es` : `${word}s`);
const halves = (n) => { const h = Math.ceil(n * 2 - 0.01) / 2; return `${Math.floor(h) || ''}${h % 1 ? '½' : ''}`; };

function metric(value, small, large) {
  const rounded = Math.max(5, Math.ceil(value / 5 - 0.1) * 5);
  return rounded >= 1000 ? `${Number((rounded / 1000).toFixed(2))}${large}` : `${rounded}${small}`;
}

function describe(key, amounts) {
  const a = { ...amounts };
  const density = DENSITY.find(([re]) => re.test(key))?.[1];
  if (a.ml && density) { a.g = (a.g ?? 0) + a.ml * density; delete a.ml; }
  if (a.spoon && a.g && density) { a.g += a.spoon * density; delete a.spoon; }
  if (a.spoon && a.ml) { a.ml += a.spoon; delete a.spoon; }
  return Object.entries(a).filter(([, v]) => v > 0).map(([kind, v]) => {
    if (kind === 'g') return metric(v, 'g', 'kg');
    if (kind === 'ml') return metric(v, 'ml', ' litres');
    if (kind === 'spoon') return v >= 15 ? `${halves(v / 15)} tbsp` : `${halves(v / 5)} tsp`;
    if (kind === 'cm') return `${Math.ceil(v)}cm`;
    const n = Math.ceil(v - 0.01);
    if (!kind) return String(n);
    return /^\d/.test(kind) ? `${n} × ${plural(n, kind)}` : `${n} ${plural(n, kind)}`;
  }).join(' + ');
}

/** "2 Onion" reads badly, so counted things take a plural. Herbs like rosemary do not. */
function displayName(name, amounts) {
  const label = amounts[''] > 1 && name === singular(name) && !/(?:y|s|sh|garlic|thyme|basil|mint|ginger)$/.test(name)
    ? `${name}${/(?:potato|tomato)$/.test(name) ? 'es' : 's'}` : name;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function aisleFor(key, amounts) {
  if (Object.keys(amounts).some((k) => /tin$/.test(k))) return 'Tins, pasta and grains';
  return AISLES.find(([, re]) => re.test(key))?.[0] ?? 'Other';
}

/** Adds up [{ title, ingredients, scale }] into aisles, keeping the original lines for checking. */
export function buildShoppingList(dishes) {
  const items = new Map();
  for (const { title, ingredients, scale } of dishes) {
    for (const line of ingredients) {
      for (const { key, name, kind, amount } of parseIngredient(line)) {
        if (!items.has(key)) items.set(key, { key, name, amounts: {}, from: [] });
        const item = items.get(key);
        item.amounts[kind] = (item.amounts[kind] ?? 0) + amount * scale;
        item.from.push(`${title}: ${line}`);
      }
    }
  }
  const list = [...items.values()].map(({ key, name, amounts, from }) => ({
    key, name: displayName(name, amounts), amount: describe(key, amounts), aisle: aisleFor(key, amounts), from,
  }));
  return AISLE_ORDER.map((aisle) => ({
    aisle, items: list.filter((i) => i.aisle === aisle).sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((group) => group.items.length);
}
