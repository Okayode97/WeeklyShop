import { InputError } from './db.js';
import { fetchPage as realFetch } from './fetch-page.js';
import { metaContent, plain, recipeFromHtml, recipeFromText } from './parse.js';

const PASTE = 'You can also copy the caption or recipe text and use "Paste text".';
const EMPTY = { title: '', description: '', sourceUrl: '', imageUrl: '', servings: null, totalMinutes: null, ingredients: [], steps: [] };

const onSite = (url, ...domains) => domains.some((d) => url.hostname === d || url.hostname.endsWith(`.${d}`));

function youtubeId(url) {
  const id = onSite(url, 'youtu.be')
    ? url.pathname.split('/')[1]
    : url.searchParams.get('v') ?? /^\/(?:shorts|embed|live)\/([^/]+)/.exec(url.pathname)?.[1];
  return /^[\w-]{6,20}$/.test(id ?? '') ? id : null;
}

function tiktokCaption(html) {
  const body = /<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  try {
    return JSON.parse(body).__DEFAULT_SCOPE__['webapp.video-detail'].itemInfo.itemStruct.desc;
  } catch { return ''; }
}

/** Some sites publish "head to page 162 of the book" where the method should be. */
function isPlaceholderMethod(steps) {
  const text = steps.join(' ');
  return steps.length > 0 && steps.length <= 2 && text.length < 200
    && /\b(?:full (?:recipe|method|instructions)|find the recipe|(?:head|go) (?:over )?to (?:page|the|our|my)|(?:on|see|turn to) page \d|click (?:here|the link)|link in (?:my |the )?bio|(?:see|visit|watch) (?:the |our |my )?(?:website|book|video|link)|(?:log|sign) ?in to)\b/i.test(text);
}

function normalise(input) {
  let url;
  const text = String(input ?? '').trim();
  try { url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`); } catch { throw new InputError('That does not look like a web link.'); }
  if (!/^https?:$/.test(url.protocol)) throw new InputError('Links must start with http:// or https://');
  for (const key of [...url.searchParams.keys()]) if (/^(?:utm_|fbclid$|gclid$|igsh)/.test(key)) url.searchParams.delete(key);
  url.hash = '';
  const id = onSite(url, 'youtube.com', 'youtu.be') ? youtubeId(url) : null;
  return id ? new URL(`https://www.youtube.com/watch?v=${id}`) : url;
}

/** Returns { recipe, warning } for the user to check; nothing is saved here. */
export async function importFromUrl(input, fetchPage = realFetch) {
  const url = normalise(input);
  const base = { ...EMPTY, sourceUrl: url.href };

  const load = async (address) => {
    let page;
    try { page = await fetchPage(address); } catch (error) {
      if (error instanceof InputError) throw error;
      throw new InputError(`Could not reach that site. Check the link. ${PASTE}`);
    }
    if (page.status === 404) throw new InputError('That page was not found. Check the link.');
    if (page.status >= 400) throw new InputError(`That site would not let the app read the page. ${PASTE}`);
    return page;
  };

  const fromCaption = (caption, extra) => {
    const parsed = recipeFromText(caption);
    const complete = parsed.ingredients.length > 0 && parsed.steps.length > 0;
    return {
      recipe: { ...base, ...parsed, ...extra },
      warning: complete ? 'Read from the video’s text. Please check it before saving.'
        : `The full recipe is not in the video’s text, so some parts are missing. Add them below. ${PASTE}`,
    };
  };

  if (onSite(url, 'instagram.com', 'facebook.com', 'fb.watch')) {
    return { recipe: base, warning: `Instagram and Facebook do not let apps read posts. ${PASTE} The link has been kept.` };
  }

  if (onSite(url, 'tiktok.com')) {
    const caption = tiktokCaption((await load(url.href)).text);
    if (!caption) throw new InputError(`TikTok did not return a caption for that link. ${PASTE}`);
    // Thumbnail links from TikTok expire, so they are not stored.
    return fromCaption(caption, {});
  }

  const page = await load(url.href);

  if (onSite(url, 'youtube.com')) {
    const raw = /"shortDescription":("(?:\\.|[^"\\])*")/.exec(page.text)?.[1];
    const title = metaContent(page.text, 'og:title');
    if (!raw || !title) throw new InputError(`YouTube did not return a description for that video. ${PASTE}`);
    return fromCaption(JSON.parse(raw), { title, imageUrl: metaContent(page.text, 'og:image') });
  }

  const recipe = recipeFromHtml(page.text, url.href);
  if (recipe) {
    const missing = [!recipe.ingredients.length && 'ingredients', !recipe.steps.length && 'steps'].filter(Boolean);
    const warnings = [
      missing.length && `The page did not include the ${missing.join(' or ')}. Please add them below.`,
      isPlaceholderMethod(recipe.steps) && 'The method looks incomplete: the page points somewhere else for the full recipe. Please check the method below and replace it if needed.',
    ].filter(Boolean);
    return { recipe: { ...base, ...recipe }, warning: warnings.join(' ') };
  }
  const title = metaContent(page.text, 'og:title') || plain(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(page.text)?.[1]);
  return { recipe: { ...base, title }, warning: `No recipe data was found on that page. Fill it in below. ${PASTE}` };
}

export function importFromText(text) {
  if (!String(text ?? '').trim()) throw new InputError('Paste some recipe text first.');
  const recipe = { ...EMPTY, ...recipeFromText(text) };
  const complete = recipe.ingredients.length && recipe.steps.length;
  return { recipe, warning: complete ? '' : 'Some of the text could not be sorted into ingredients and steps. Please check it below.' };
}
