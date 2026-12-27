const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', deg: '°', frac12: '½', frac14: '¼', frac34: '¾',
  eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ntilde: 'ñ', uuml: 'ü', ouml: 'ö',
  icirc: 'î', iuml: 'ï', ocirc: 'ô', ucirc: 'û', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  hellip: '…', times: '×', pound: '£',
};

function decodeEntities(text) {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z0-9]+));/gi, (whole, hex, dec, name) => {
    if (name) return NAMED[name] ?? NAMED[name.toLowerCase()] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** Turns an HTML fragment into tidy plain text. Decodes twice, as some sites double-encode. */
export function plain(value) {
  if (value === null || value === undefined) return '';
  const text = decodeEntities(decodeEntities(String(value)));
  return text.replace(/<[a-z/!][^>]*>/gi, ' ').replace(/\s+/g, ' ').replace(/ ([,.;:])/g, '$1').replace(/\(\s*,\s*/g, '(').trim();
}

const asArray = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

export function minutesFromDuration(value) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:[\d.]+S)?)?$/i.exec(String(value ?? '').trim());
  if (!m) return null;
  return Math.round(Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) || null;
}

function findRecipe(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) { const hit = findRecipe(item); if (hit) return hit; }
    return null;
  }
  if (asArray(node['@type']).some((t) => /(^|\/)Recipe$/i.test(String(t)))) return node;
  return findRecipe(node['@graph']) ?? findRecipe(node.mainEntity) ?? findRecipe(node.mainEntityOfPage);
}

function stepsFrom(value) {
  return asArray(value).flatMap((step) => {
    if (typeof step === 'string') {
      return step.split(/\r?\n|<br\s*\/?>|<\/(?:p|li)>/i).map(plain);
    }
    if (!step || typeof step !== 'object') return [];
    if (step.itemListElement) return stepsFrom(step.itemListElement);
    return [plain(step.text ?? step.name)];
  }).filter(Boolean);
}

function imageFrom(value) {
  const first = asArray(value)[0];
  const url = typeof first === 'object' && first ? asArray(first.url ?? first.contentUrl)[0] : first;
  return typeof url === 'string' ? decodeEntities(url) : '';
}

function absoluteUrl(value, base) {
  try {
    const url = new URL(value, base);
    return value && /^https?:$/.test(url.protocol) ? url.href : '';
  } catch { return ''; }
}

export function metaContent(html, name) {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = (key) => {
      const m = new RegExp(`\\b${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
      return m ? m[1] ?? m[2] : null;
    };
    if ((attr('property') ?? attr('name')) === name) return decodeEntities(attr('content') ?? '').trim();
  }
  return '';
}

/** Reads the schema.org Recipe data that recipe sites publish for search engines. */
export function recipeFromHtml(html, pageUrl) {
  for (const [, body] of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try {
      // Raw line breaks inside strings are invalid JSON but common in the wild.
      data = JSON.parse(body.replace(/[\u0000-\u001f]+/g, ' ').replace(/^\s*<!--|-->\s*$/g, ''));
    } catch { continue; }
    const found = findRecipe(data);
    if (!found) continue;

    const servings = asArray(found.recipeYield).map((y) => /\d+/.exec(String(y))?.[0]).find(Boolean);
    const total = minutesFromDuration(found.totalTime)
      ?? ((minutesFromDuration(found.prepTime) ?? 0) + (minutesFromDuration(found.cookTime) ?? 0) || null);
    return {
      title: plain(found.name),
      description: plain(found.description),
      sourceUrl: pageUrl,
      imageUrl: absoluteUrl(imageFrom(found.image) || metaContent(html, 'og:image'), pageUrl),
      servings: Number(servings) || null,
      totalMinutes: total,
      ingredients: asArray(found.recipeIngredient ?? found.ingredients).map(plain).filter(Boolean),
      steps: stepsFrom(found.recipeInstructions),
    };
  }
  return null;
}

const INGREDIENTS = /^(?:the\s+)?(?:ingredients?|you(?:'|’)?(?:ll| will) need|what you need|shopping list)\b[^.]{0,40}$/i;
const STEPS = /^(?:the\s+)?(?:method|instructions?|directions?|steps|preparation|how to make(?: it)?|recipe steps)\b[^.]{0,30}$/i;
const END = /^(?:nutrition(?:al)?(?: info(?:rmation)?)?|macros|notes?|tips?|music|follow me|subscribe|equipment|chapters|timestamps)\b[^.]{0,30}$/i;
const QUANTITY = /^(?:\d|[½¼¾⅓⅔⅛]|(?:a|an|one|two|three|half)\s+(?:pinch|handful|tin|can|cup|tsp|tbsp|clove|splash|drizzle|knob|bunch)|(?:pinch|handful|splash|drizzle|knob|bunch) of)/i;

const stripBullet = (line) => line.replace(/^(?:[-*•‣▪◦·–—✅✔➡👉]|\p{Extended_Pictographic})\uFE0F?\s*/u, '').trim();
const stripNumber = (line) => line.replace(/^(?:step\s*)?\d+\s*[.):-]\s*/i, '').trim();
const isNumbered = (line) => /^(?:step\s*\d+|\d+\s*[.)](?!\d))/i.test(line);

/** Best-effort split of a caption, video description or typed-up recipe. */
export function recipeFromText(text) {
  const result = { title: '', description: '', servings: null, ingredients: [], steps: [] };
  const intro = [];
  let section = 'intro';

  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = stripBullet(raw.trim());
    if (!line || /^(?:#[\p{L}\p{N}_]+\s*)+$/u.test(line)) continue;
    const serves = /^(?:serves|servings|makes)\s*:?\s*(\d{1,2})(?:\s*(?:people|servings|portions))?\.?$/i.exec(line);
    if (serves) { result.servings = Number(serves[1]); continue; }
    const heading = line.replace(/[:\-–—\s]+$/, '');
    if (INGREDIENTS.test(heading)) { section = 'ingredients'; continue; }
    if (STEPS.test(heading)) { section = 'steps'; continue; }
    if (section !== 'intro' && END.test(heading)) { section = 'end'; continue; }

    if (section === 'ingredients') result.ingredients.push(line);
    else if (section === 'steps') result.steps.push(stripNumber(line));
    else if (section === 'intro') {
      if (isNumbered(line)) result.steps.push(stripNumber(line));
      else if (result.title || intro.length) (QUANTITY.test(line) ? result.ingredients : intro).push(line);
      else if (QUANTITY.test(line) && line.length < 40 && /\d\s*(?:g|kg|ml|l|tsp|tbsp|cups?|oz)\b/i.test(line)) result.ingredients.push(line);
      else result.title = line.replace(/\s*(?:#[\p{L}\p{N}_]+\s*)+$/u, '').slice(0, 120);
    }
  }
  result.steps = result.steps.filter(Boolean);
  result.description = intro.join(' ').slice(0, 600);
  return result;
}
