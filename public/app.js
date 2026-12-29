const main = document.querySelector('#main');
const toastBox = document.querySelector('#toast');

/** Builds an element. Text is always set as text, never HTML, because recipes come from other sites. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key in el && !key.startsWith('aria')) el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return el;
}

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new Error('The app is not running. Start WeeklyShop on your computer and try again.'); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

let toastTimer;
function toast(message) {
  toastBox.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastBox.textContent = ''; }, 3500);
}

/** Runs an action with its button disabled, showing any failure. */
async function busy(button, action, showError = toast) {
  button.disabled = true;
  try { await action(); } catch (error) { showError(error.message); } finally { button.disabled = false; }
}

function today() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}
const formatDate = (iso) => new Date(`${iso}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function ago(iso) {
  const days = Math.round((new Date(`${today()}T00:00`) - new Date(`${iso}T00:00`)) / 864e5);
  if (days < 0) return `planned for ${formatDate(iso)}`;
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return formatDate(iso);
}
const madeText = (r) => (r.lastCooked ? `Last made ${ago(r.lastCooked)}` : 'Not made yet');
function duration(minutes) {
  if (!minutes) return '';
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours} hr`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ');
}

function photo(recipe) {
  return h('div', { class: 'photo' },
    h('span', { 'aria-hidden': 'true' }, recipe.title.charAt(0).toUpperCase()),
    recipe.imageUrl && h('img', { src: recipe.imageUrl, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', onerror: (e) => e.target.remove() }));
}

function show(title, ...children) {
  document.title = title === 'WeeklyShop' ? title : `${title} · WeeklyShop`;
  main.replaceChildren(...children);
  window.scrollTo(0, 0);
}

// ---------- Library ----------
const view = { query: '', filter: 'all', sort: 'new' };
const FILTERS = {
  all: ['All', () => true],
  favourite: ['Favourites', (r) => r.favourite],
  unmade: ['Not made yet', (r) => !r.lastCooked],
};
const SORTS = {
  new: ['Newest first', (a, b) => b.id - a.id],
  stale: ['Longest since made', (a, b) => (a.lastCooked ?? '').localeCompare(b.lastCooked ?? '')],
  name: ['A to Z', (a, b) => a.title.localeCompare(b.title)],
};

async function libraryPage() {
  const recipes = await api('GET', '/recipes');
  if (!recipes.length) {
    return () => show('WeeklyShop', h('div', { class: 'empty' },
      h('h1', {}, 'Start your recipe collection'),
      h('p', {}, 'Paste a link to a recipe you like, copy in a video caption, or type one up from a cookbook.'),
      h('a', { class: 'button primary', href: '#/add' }, 'Add your first recipe')));
  }

  const results = h('div');
  const draw = () => {
    const words = view.query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = recipes.filter(FILTERS[view.filter][1]).filter((r) => {
      const text = [r.title, ...r.tags, ...r.ingredients].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    }).sort(SORTS[view.sort][1]);
    results.replaceChildren(matches.length
      ? h('ul', { class: 'grid' }, matches.map((r) => h('li', {}, h('a', { class: 'card', href: `#/recipe/${r.id}` },
        photo(r),
        h('div', { class: 'card-body' },
          h('h2', {}, r.title),
          h('p', { class: 'meta' }, [duration(r.totalMinutes), r.favourite && 'Favourite'].filter(Boolean).join(' · ')),
          h('p', { class: 'meta' }, madeText(r)),
          r.avoid.length > 0 && h('p', { class: 'error' }, `Contains: ${r.avoid.join(', ')}`))))))
      : h('p', { class: 'empty' }, 'No recipes match. Try a different search or filter.'));
  };

  const chips = Object.entries(FILTERS).map(([key, [label]]) => h('button', {
    type: 'button', 'aria-pressed': String(view.filter === key),
    onclick: (e) => {
      view.filter = key;
      chips.forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget)));
      draw();
    },
  }, label));

  return () => {
    show('WeeklyShop',
      h('div', { class: 'heading' }, h('h1', {}, 'Your recipes'), h('a', { class: 'button', href: '#/pantry' }, 'What can I make?')),
      h('div', { class: 'tools' },
        h('input', { type: 'search', value: view.query, placeholder: 'Search by name, ingredient or tag', 'aria-label': 'Search recipes', oninput: (e) => { view.query = e.target.value; draw(); } }),
        h('select', { 'aria-label': 'Sort recipes', onchange: (e) => { view.sort = e.target.value; draw(); } },
          Object.entries(SORTS).map(([key, [label]]) => h('option', { value: key, selected: view.sort === key }, label)))),
      h('div', { class: 'chips' }, chips),
      results);
    draw();
  };
}

// ---------- Add and edit ----------
const lines = (value) => value.split('\n').map((l) => l.trim()).filter(Boolean);

function recipeForm(recipe, { warning, existingId, onSave, cancelHref }) {
  const error = h('p', { class: 'error', role: 'alert' });
  const area = (name, label, hint, value, rows) => h('label', {}, label, hint && h('span', { class: 'hint' }, hint), h('textarea', { name, rows, value }));
  const save = h('button', { class: 'primary' }, 'Save recipe');
  return h('form', {
    class: 'panel',
    onsubmit: (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const data = Object.fromEntries(['title', 'description', 'sourceUrl', 'imageUrl', 'servings', 'totalMinutes'].map((k) => [k, f.get(k).trim()]));
      data.ingredients = lines(f.get('ingredients'));
      data.steps = lines(f.get('steps'));
      data.tags = f.get('tags').split(',').map((t) => t.trim()).filter(Boolean);
      data.suggest = f.has('suggest');
      error.textContent = '';
      busy(save, () => onSave(data), (message) => { error.textContent = message; });
    },
  },
  existingId && h('p', { class: 'notice' }, 'You already saved a recipe from this link. ', h('a', { href: `#/recipe/${existingId}` }, 'Open it')),
  warning && h('p', { class: 'notice' }, warning),
  h('label', {}, 'Name', h('input', { name: 'title', required: true, value: recipe.title ?? '' })),
  h('div', { class: 'pair' },
    h('label', {}, 'Serves', h('input', { name: 'servings', type: 'number', min: 1, value: recipe.servings ?? '' })),
    h('label', {}, 'Total minutes', h('input', { name: 'totalMinutes', type: 'number', min: 1, value: recipe.totalMinutes ?? '' }))),
  area('ingredients', 'Ingredients', 'One per line', (recipe.ingredients ?? []).join('\n'), 9),
  area('steps', 'Method', 'One step per line', (recipe.steps ?? []).join('\n'), 9),
  h('label', {}, 'Tags', h('span', { class: 'hint' }, 'Separate with commas, e.g. quick, freezer-friendly, cheesy'), h('input', { name: 'tags', value: (recipe.tags ?? []).join(', ') })),
  h('div', { class: 'ticks' }, h('label', {}, h('input', { type: 'checkbox', name: 'suggest', checked: recipe.suggest !== false }), 'Suggest in meal plans')),
  area('description', 'Description', '', recipe.description ?? '', 3),
  h('label', {}, 'Recipe link', h('input', { name: 'sourceUrl', type: 'url', value: recipe.sourceUrl ?? '' })),
  h('label', {}, 'Photo link', h('input', { name: 'imageUrl', type: 'url', value: recipe.imageUrl ?? '' })),
  error,
  h('div', { class: 'row' }, save, h('a', { class: 'button', href: cancelHref }, 'Cancel')));
}

function addPage(link) {
  const body = h('div');
  const review = (result) => {
    body.replaceChildren(recipeForm(result.recipe, {
      ...result,
      cancelHref: '#/',
      onSave: async (data) => {
        const saved = await api('POST', '/recipes', data);
        toast('Recipe saved');
        location.hash = `#/recipe/${saved.id}`;
      },
    }));
    body.querySelector('input').focus();
  };

  const importer = (label, hint, control, key, action, working) => {
    const error = h('p', { class: 'error', role: 'alert' });
    const button = h('button', { class: 'primary' }, action);
    return h('form', {
      class: 'panel',
      onsubmit: (e) => {
        e.preventDefault();
        error.textContent = '';
        button.textContent = working;
        busy(button, async () => review(await api('POST', '/import', { [key]: control.value })), (message) => { error.textContent = message; })
          .finally(() => { button.textContent = action; });
      },
    }, h('label', {}, label, h('span', { class: 'hint' }, hint), control), error, h('div', { class: 'row' }, button));
  };

  const modes = {
    'From a link': () => importer('Recipe link', 'Works best with recipe websites. YouTube and TikTok work when the recipe is written in the caption.',
      h('input', { required: true, inputMode: 'url', placeholder: 'https://', autocomplete: 'off' }), 'url', 'Get recipe', 'Reading the page…'),
    'Paste text': () => importer('Recipe text', 'Copy an Instagram or video caption, a message, or any recipe text. It will be sorted into ingredients and method.',
      h('textarea', { required: true, rows: 12 }), 'text', 'Sort recipe', 'Sorting…'),
    'Type it in': null,
  };
  const chips = Object.entries(modes).map(([label, build], index) => h('button', {
    type: 'button', 'aria-pressed': String(index === 0),
    onclick: (e) => {
      chips.forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget)));
      if (build) body.replaceChildren(build()); else review({ recipe: {} });
    },
  }, label));
  body.append(modes['From a link']());
  return () => {
    show('Add recipe', h('div', { class: 'stack' }, h('h1', {}, 'Add a recipe'), h('div', { class: 'chips' }, chips), body));
    if (!link) return;
    // A form can only be submitted once it is on the page.
    body.querySelector('input').value = link;
    body.querySelector('form').requestSubmit();
  };
}

async function editPage(id) {
  const recipe = await api('GET', `/recipes/${id}`);
  return () => show('Edit recipe', h('div', { class: 'stack' }, h('h1', {}, 'Edit recipe'), recipeForm(recipe, {
    cancelHref: `#/recipe/${id}`,
    onSave: async (data) => {
      await api('PATCH', `/recipes/${id}`, data);
      toast('Changes saved');
      location.hash = `#/recipe/${id}`;
    },
  })));
}

// ---------- One recipe ----------
async function recipePage(id) {
  let recipe = await api('GET', `/recipes/${id}`);

  const made = h('p', { class: 'made' });
  const log = h('div');
  const drawLog = () => {
    made.textContent = recipe.timesCooked ? `${madeText(recipe)} · made ${recipe.timesCooked} ${recipe.timesCooked === 1 ? 'time' : 'times'}` : 'Not made yet';
    log.replaceChildren(recipe.cooks.length
      ? h('ul', { class: 'log' }, recipe.cooks.map((c) => h('li', {},
        h('span', {}, h('strong', {}, formatDate(c.cookedOn)), c.side > 0 && ' (as a side)', c.comment && `: ${c.comment}`),
        h('button', {
          type: 'button', class: 'link', 'aria-label': `Remove entry for ${formatDate(c.cookedOn)}`,
          onclick: (e) => busy(e.currentTarget, async () => {
            await api('DELETE', `/cooks/${c.id}`);
            recipe = await api('GET', `/recipes/${id}`);
            drawLog();
          }),
        }, 'Remove'))))
      : h('p', { class: 'meta' }, 'Nothing logged yet.'));
  };
  drawLog();

  const favourite = h('button', {
    type: 'button', 'aria-pressed': String(recipe.favourite),
    onclick: () => busy(favourite, async () => {
      recipe = await api('PATCH', `/recipes/${id}`, { favourite: !recipe.favourite });
      favourite.textContent = recipe.favourite ? '★ Favourite' : '☆ Add to favourites';
      favourite.setAttribute('aria-pressed', String(recipe.favourite));
    }),
  }, recipe.favourite ? '★ Favourite' : '☆ Add to favourites');

  const logButton = h('button', { class: 'primary' }, 'I made this');
  const logForm = h('form', {
    class: 'panel',
    onsubmit: (e) => {
      e.preventDefault();
      const f = new FormData(logForm);
      busy(logButton, async () => {
        recipe = await api('POST', `/recipes/${id}/cooks`, { cookedOn: f.get('date'), comment: f.get('comment') });
        logForm.elements.comment.value = '';
        drawLog();
        toast('Added to your cooking log');
      });
    },
  },
  h('h2', {}, 'Cooking log'),
  h('label', {}, 'Date', h('input', { type: 'date', name: 'date', value: today(), max: today(), required: true })),
  h('label', {}, 'How did it go?', h('span', { class: 'hint' }, 'Optional'), h('input', { name: 'comment' })),
  h('div', { class: 'row' }, logButton), log);

  const notes = h('textarea', { rows: 6, value: recipe.notes, 'aria-label': 'Your notes', placeholder: 'Swaps, timings, what to change next time' });
  const saveNotes = h('button', {}, 'Save notes');
  const notesForm = h('form', {
    class: 'panel',
    onsubmit: (e) => {
      e.preventDefault();
      busy(saveNotes, async () => { recipe = await api('PATCH', `/recipes/${id}`, { notes: notes.value }); toast('Notes saved'); });
    },
  }, h('h2', {}, 'Your notes'), notes, h('div', { class: 'row' }, saveNotes));

  const tagList = h('ul', { class: 'tags', 'aria-label': 'Tags' });
  const tagInput = h('input', { 'aria-label': 'Add a tag', placeholder: 'Add a tag', required: true });
  const addTag = h('button', {}, 'Add');
  const saveTags = (control, tags) => busy(control, async () => { recipe = await api('PATCH', `/recipes/${id}`, { tags }); drawTags(); });
  const drawTags = () => tagList.replaceChildren(...recipe.tags.map((tag) => h('li', {}, tag, h('button', {
    type: 'button', class: 'link', 'aria-label': `Remove tag ${tag}`,
    onclick: (e) => saveTags(e.currentTarget, recipe.tags.filter((t) => t !== tag)),
  }, '×'))));
  drawTags();
  const tagForm = h('form', {
    class: 'inline',
    onsubmit: (e) => {
      e.preventDefault();
      const has = (list, tag) => list.some((t) => t.toLowerCase() === tag.toLowerCase());
      const tags = [...recipe.tags];
      for (const tag of tagInput.value.split(',').map((t) => t.trim()).filter(Boolean)) if (!has(tags, tag)) tags.push(tag);
      saveTags(addTag, tags).then(() => { tagInput.value = ''; });
    },
  }, tagInput, addTag);

  const facts = [recipe.servings && `Serves ${recipe.servings}`, duration(recipe.totalMinutes), !recipe.suggest && 'Not suggested in meal plans'].filter(Boolean).join(' · ');
  return () => show(recipe.title,
    h('div', { class: 'hero' }, photo(recipe), h('div', { class: 'hero-text' },
      h('h1', {}, recipe.title),
      facts && h('p', { class: 'meta' }, facts),
      made,
      tagList,
      tagForm,
      recipe.avoid.length > 0 && h('p', { class: 'error' }, `Contains foods you avoid: ${recipe.avoid.join(', ')}`),
      recipe.description && h('p', {}, recipe.description),
      h('div', { class: 'row' }, favourite, h('a', { class: 'button', href: `#/edit/${id}` }, 'Edit')),
      recipe.sourceUrl && h('a', { href: recipe.sourceUrl, target: '_blank', rel: 'noopener noreferrer' }, `Original at ${new URL(recipe.sourceUrl).hostname.replace(/^www\./, '')}`))),
    h('div', { class: 'columns' },
      h('section', {}, h('h2', {}, 'Ingredients'), recipe.ingredients.length
        ? h('ul', { class: 'checks' }, recipe.ingredients.map((i) => h('li', {}, h('label', {}, h('input', { type: 'checkbox' }), h('span', {}, i)))))
        : h('p', { class: 'meta' }, 'None added.')),
      h('section', {}, h('h2', {}, 'Method'), recipe.steps.length
        ? h('ol', { class: 'steps' }, recipe.steps.map((s) => h('li', {}, s)))
        : h('p', { class: 'meta' }, 'None added.'))),
    h('div', { class: 'stack' }, logForm, notesForm, h('div', {}, h('button', {
      type: 'button', class: 'danger',
      onclick: (e) => {
        if (!confirm(`Delete “${recipe.title}” and its cooking log? This cannot be undone.`)) return;
        busy(e.currentTarget, async () => { await api('DELETE', `/recipes/${id}`); toast('Recipe deleted'); location.hash = '#/'; });
      },
    }, 'Delete recipe'))));
}

// ---------- Foods to avoid ----------
async function avoidPage() {
  const diet = await api('GET', '/diet');
  const error = h('p', { class: 'error', role: 'alert' });
  const save = h('button', { class: 'primary' }, 'Save');
  return () => show('Foods to avoid', h('div', { class: 'stack' },
    h('h1', {}, 'Foods to avoid'),
    h('p', {}, 'Recipes containing these are marked, and left out when a meal plan is made. You can change this at any time.'),
    h('form', {
      class: 'panel',
      onsubmit: (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        error.textContent = '';
        busy(save, async () => {
          await api('PUT', '/diet', { allergens: f.getAll('allergens'), avoid: f.get('avoid').split(/[,\n]/) });
          toast('Foods to avoid saved');
        }, (message) => { error.textContent = message; });
      },
    },
    h('fieldset', { class: 'ticks' }, h('legend', {}, 'Allergies'), diet.options.map((o) => h('label', {},
      h('input', { type: 'checkbox', name: 'allergens', value: o.id, checked: diet.allergens.includes(o.id) }), o.label))),
    h('label', {}, 'Anything else you avoid or dislike', h('span', { class: 'hint' }, 'Separate with commas, e.g. mushrooms, olives'),
      h('textarea', { name: 'avoid', rows: 3, value: diet.avoid.join(', ') })),
    h('p', { class: 'notice' }, 'This looks for words in the ingredients, so it can miss things. If someone has an allergy, always check the recipe and the packets.'),
    error, h('div', { class: 'row' }, save))));
}

// ---------- Plan and shop ----------
function nextMonday() {
  const d = new Date();
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

function planQuestions(last) {
  const a = { weeks: 1, people: 2, mealsPerWeek: 5, dishes: 3, maxMinutes: '', ...last };
  const error = h('p', { class: 'error', role: 'alert' });
  const button = h('button', { class: 'primary' }, 'Make my plan');
  const number = (name, label, hint, max) => h('label', {}, label, h('span', { class: 'hint' }, hint), h('input', { type: 'number', name, min: 1, max, required: true, value: a[name] }));
  const choice = (name, label, hint, options) => h('label', {}, label, h('span', { class: 'hint' }, hint), h('select', { name },
    options.map(([value, text]) => h('option', { value, selected: String(a[name] ?? '') === String(value) }, text))));
  return () => show('New plan', h('div', { class: 'stack' }, h('h1', {}, 'Plan your meals'), h('form', {
    class: 'panel',
    onsubmit: (e) => {
      e.preventDefault();
      error.textContent = '';
      busy(button, async () => {
        const plan = await api('POST', '/plans', Object.fromEntries(new FormData(e.target)));
        if (plan.message) toast(plan.message);
        location.hash = `#/plan/${plan.id}`;
      }, (message) => { error.textContent = message; });
    },
  },
  h('div', { class: 'pair' },
    choice('weeks', 'Shopping for', 'One shop covers', [[1, 'One week'], [2, 'Two weeks']]),
    h('label', {}, 'Starting', h('span', { class: 'hint' }, 'First day of eating'), h('input', { type: 'date', name: 'startOn', value: nextMonday(), required: true }))),
  h('div', { class: 'pair' },
    number('mealsPerWeek', 'Meals a week', 'To cover from this plan', 14),
    number('people', 'People', 'Eating each meal', 20)),
  h('div', { class: 'pair' },
    number('dishes', 'Different dishes', 'More dishes, more cooking', 14),
    choice('maxMinutes', 'Longest cooking time', 'For any one dish', [['', 'Any'], [30, '30 minutes'], [45, '45 minutes'], [60, '1 hour'], [90, '1½ hours']])),
  h('label', {}, 'Anything you fancy or need to use up?', h('span', { class: 'hint' }, 'Optional, e.g. salmon, spinach'), h('input', { name: 'fancy' })),
  error, h('div', { class: 'row' }, button, h('a', { href: '#/avoid' }, 'Edit foods to avoid')))));
}

async function planPage(id) {
  const plans = await api('GET', '/plans');
  if (id === 'new' || !plans.length) return planQuestions(plans[0]?.answers);
  const planId = id || plans[0].id;
  let [plan, recipes] = await Promise.all([api('GET', `/plans/${planId}`), api('GET', '/recipes')]);
  recipes = recipes.sort((a, b) => a.title.localeCompare(b.title));

  const summary = h('div', { class: 'stack' });
  const dishes = h('section');
  const shop = h('section', { class: 'shop' });
  const change = (control, body) => busy(control, async () => { plan = await api('PATCH', `/plans/${planId}`, body); draw(); });
  const plainSide = ({ recipeId, name }) => (name ? { name } : { recipeId });
  const items = () => plan.items.map(({ recipeId, meals, sides }) => ({ recipeId, meals, sides: sides.map(plainSide) }));
  const mealWord = (n) => (n === 1 ? 'meal' : 'meals');

  function amountText(item) {
    if (!item.servings) return 'This recipe does not say how many it serves, so amounts are for one full batch.';
    const batch = item.scale === 1 ? 'one full batch' : item.scale === 0.5 ? 'half the recipe' : `${Number(item.scale.toFixed(2))} × the recipe`;
    return `Cook ${item.portions} portions: ${batch} (it serves ${item.servings}).`;
  }

  function sidesPart(item, edit) {
    const input = h('input', { 'aria-label': `Add a side to ${item.title}`, placeholder: 'e.g. green salad, or a saved recipe', required: true });
    input.setAttribute('list', 'side-ideas');
    const add = h('button', {}, 'Add side');
    const sides = item.sides.map(plainSide);
    return [
      item.sides.length > 0 && h('ul', { class: 'sides', 'aria-label': `Sides with ${item.title}` }, item.sides.map((side, n) => h('li', {},
        h('span', {}, 'With ', side.recipeId ? h('a', { href: `#/recipe/${side.recipeId}` }, side.title) : side.title,
          side.avoid.length > 0 && h('span', { class: 'error' }, ` Contains: ${side.avoid.join(', ')}`)),
        h('button', { type: 'button', class: 'link', 'aria-label': `Remove ${side.title}`, onclick: (e) => edit(e.currentTarget, { sides: sides.filter((_, x) => x !== n) }) }, 'Remove')))),
      h('form', {
        class: 'inline',
        onsubmit: (e) => {
          e.preventDefault();
          const text = input.value.trim();
          const saved = recipes.find((r) => r.title.toLowerCase() === text.toLowerCase());
          edit(add, { sides: [...sides, saved ? { recipeId: saved.id } : { name: text }] });
        },
      }, input, add),
    ];
  }

  function drawDishes() {
    const picker = (label, selected, onPick) => h('select', { 'aria-label': label, onchange: (e) => e.target.value && onPick(e.target, Number(e.target.value)) },
      selected ? null : h('option', { value: '' }, 'Add another dish…'),
      recipes.map((r) => h('option', { value: r.id, selected: r.id === selected }, r.avoid.length ? `${r.title} (contains ${r.avoid.join(', ')})` : r.title)));
    dishes.replaceChildren(
      h('h2', {}, 'What to cook'),
      h('ul', { class: 'dishes' }, plan.items.map((item, index) => {
        const edit = (control, part) => change(control, { items: items().map((x, n) => (n === index ? { ...x, ...part } : x)) });
        const made = h('button', { type: 'button', onclick: () => busy(made, async () => {
          await api('POST', `/recipes/${item.recipeId}/cooks`, { cookedOn: today() });
          for (const side of item.sides) {
            if (side.recipeId && side.lastCooked !== today()) await api('POST', `/recipes/${side.recipeId}/cooks`, { cookedOn: today(), side: true });
          }
          plan = await api('GET', `/plans/${planId}`);
          draw();
          toast('Added to your cooking log');
        }) }, 'I made this');
        return h('li', { class: 'dish' },
          h('h3', {}, h('a', { href: `#/recipe/${item.recipeId}` }, item.title)),
          h('p', { class: 'meta' }, [duration(item.totalMinutes), madeText(item)].filter(Boolean).join(' · ')),
          item.avoid.length > 0 && h('p', { class: 'error' }, `Contains: ${item.avoid.join(', ')}`),
          h('p', {}, amountText(item)),
          h('div', { class: 'row' },
            h('label', {}, 'Covers', h('select', { onchange: (e) => edit(e.target, { meals: Number(e.target.value) }) },
              Array.from({ length: Math.max(14, item.meals) }, (_, n) => h('option', { value: n + 1, selected: n + 1 === item.meals }, `${n + 1} ${mealWord(n + 1)}`)))),
            h('label', {}, 'Swap', picker(`Swap ${item.title}`, item.recipeId, (control, recipeId) => edit(control, { recipeId, sides: item.sides.map(plainSide).filter((s) => s.recipeId !== recipeId) })))),
          ...sidesPart(item, edit),
          h('div', { class: 'row' },
            item.lastCooked === today() ? h('span', { class: 'made' }, 'Made today') : made,
            h('button', { type: 'button', class: 'link', 'aria-label': `Remove ${item.title}`, onclick: (e) => change(e.currentTarget, { items: items().filter((_, n) => n !== index) }) }, 'Remove')));
      })),
      h('div', {}, picker('Add another dish', null, (control, recipeId) => change(control, { items: [...items(), { recipeId, meals: 1 }] }))),
      h('datalist', { id: 'side-ideas' }, recipes.map((r) => h('option', { value: r.title }))),
      h('p', { class: 'hint' }, 'Cooking ahead? Chill leftovers quickly, and freeze any portions you won’t eat within two days.'));
  }

  function tickRow(key, amount, name, ...rest) {
    return h('li', {}, h('label', {}, h('input', {
      type: 'checkbox', checked: plan.ticked.includes(key),
      onchange: (e) => {
        const box = e.target;
        busy(box, async () => { plan = await api('PATCH', `/plans/${planId}`, { tick: { key, on: box.checked } }); },
          (message) => { box.checked = !box.checked; toast(message); });
      },
    }), h('span', {}, amount && h('b', {}, `${amount} `), name)), ...rest);
  }

  function drawShop() {
    const extra = h('input', { 'aria-label': 'Add something else to buy', placeholder: 'e.g. milk, washing-up liquid', required: true });
    const add = h('button', {}, 'Add');
    const sources = h('button', {
      type: 'button', 'aria-pressed': String(shop.classList.contains('show-from')),
      onclick: () => sources.setAttribute('aria-pressed', String(shop.classList.toggle('show-from'))),
    }, 'Show which recipe each item is for');
    const text = () => [...plan.shopping.flatMap((g) => ['', g.aisle, ...g.items.map((i) => `- ${[i.amount, i.name].filter(Boolean).join(' ')}`)]),
      ...(plan.extras.length ? ['', 'Also', ...plan.extras.map((e) => `- ${e}`)] : [])].join('\n').trim();
    shop.replaceChildren(
      h('h2', {}, 'Shopping list'),
      plan.shopping.length ? h('div', {}, sources) : h('p', { class: 'meta' }, 'Add a dish to see what to buy.'),
      ...plan.shopping.map((group) => h('div', {}, h('h3', {}, group.aisle), h('ul', { class: 'checks' }, group.items.map((item) => tickRow(item.key, item.amount, item.name,
        h('div', { class: 'from' }, item.from.map((line) => h('p', {}, line)))))))),
      h('div', {}, h('h3', {}, 'Also'), h('ul', { class: 'checks' }, plan.extras.map((name) => tickRow(`extra:${name}`, '', name,
        h('button', { type: 'button', class: 'link', 'aria-label': `Remove ${name}`, onclick: (e) => change(e.currentTarget, { removeExtra: name }) }, 'Remove'))))),
      h('form', { class: 'inline', onsubmit: (e) => { e.preventDefault(); change(add, { addExtra: extra.value }); } }, extra, add),
      // Browsers only allow copying on the computer itself, not over plain Wi-Fi.
      navigator.clipboard ? h('div', {}, h('button', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => { await navigator.clipboard.writeText(text()); toast('Shopping list copied'); }) }, 'Copy list')) : '');
  }

  function draw() {
    const { answers } = plan;
    const covered = plan.items.reduce((sum, i) => sum + i.meals, 0);
    const target = answers.weeks * answers.mealsPerWeek;
    const older = plans.filter((p) => p.id !== plan.id);
    summary.replaceChildren(
      h('h1', {}, `${answers.weeks === 2 ? 'Two weeks' : 'Week'} from ${formatDate(answers.startOn)}`),
      h('p', {}, `${covered} of ${target} ${mealWord(target)} covered for ${answers.people} ${answers.people === 1 ? 'person' : 'people'}.`),
      plan.tip ? h('p', { class: 'notice' }, plan.tip) : '',
      h('div', { class: 'row' }, h('a', { class: 'button', href: '#/plan/new' }, 'Make a new plan'),
        h('button', { type: 'button', class: 'link', onclick: (e) => {
          if (!confirm('Delete this plan and its shopping list? Your recipes are kept.')) return;
          busy(e.currentTarget, async () => { await api('DELETE', `/plans/${planId}`); toast('Plan deleted'); if (id) location.hash = '#/plan'; else route(); });
        } }, 'Delete plan'),
        older.length > 0 && h('select', { 'aria-label': 'Open another plan', onchange: (e) => { if (e.target.value) location.hash = `#/plan/${e.target.value}`; } },
          h('option', { value: '' }, 'Other plans…'), older.map((p) => h('option', { value: p.id }, `From ${formatDate(p.answers.startOn)}`)))));
    drawDishes();
    drawShop();
  }
  draw();
  return () => show('Plan and shop', summary, h('div', { class: 'plan' }, dishes, shop));
}

// ---------- What can I make? ----------
async function pantryPage() {
  let [data, plans] = await Promise.all([api('GET', '/pantry'), api('GET', '/plans')]);
  const chips = h('div', { class: 'stack' });
  const results = h('div', { class: 'stack' });
  const input = h('input', { 'aria-label': 'Add what you have', placeholder: 'e.g. chicken, onions, rice', required: true, autocomplete: 'off' });
  const add = h('button', { class: 'primary' }, 'Add');
  const change = (control, body) => busy(control, async () => { data = await api('PATCH', '/pantry', body); online = null; draw(); });

  let online = null;
  const dishName = (r) => (r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, r.title) : h('a', { href: `#/recipe/${r.id}` }, r.title));

  function dish(r) {
    const buy = h('button', { type: 'button', onclick: () => busy(buy, async () => {
      for (const m of r.missing) await api('PATCH', `/plans/${plans[0].id}`, { addExtra: `${[m.amount, m.name].filter(Boolean).join(' ')} (for ${r.title})` });
      toast('Added to your shopping list, under “Also”');
    }) }, r.missing.length === 1 ? 'Add it to my shopping list' : 'Add these to my shopping list');
    return h('li', { class: 'dish with-photo' }, photo(r), h('div', { class: 'dish-text' },
      h('h3', {}, dishName(r)),
      h('p', { class: 'meta' }, [duration(r.totalMinutes), r.url ? `From ${r.site}` : madeText(r)].filter(Boolean).join(' · ')),
      h('p', {}, h('strong', {}, 'Uses: '), r.uses.join(', ')),
      r.missing.length > 0 && h('p', {}, h('strong', {}, 'To buy: '), r.missing.map((m) => m.name).join(', ')),
      r.basics.length > 0 && h('p', { class: 'meta' }, `Assumes you have: ${r.basics.join(', ')}`),
      h('div', { class: 'row' }, r.url && h('a', { class: 'button', href: `#/add/${encodeURIComponent(r.url)}` }, 'Check and save'), r.missing.length > 0 && plans.length > 0 && buy)));
  }

  function draw() {
    chips.replaceChildren(...[
      data.items.length > 0 && h('ul', { class: 'tags', 'aria-label': 'What you have' }, data.items.map((name) => h('li', {}, name,
        h('button', { type: 'button', class: 'link', 'aria-label': `Remove ${name}`, onclick: (e) => change(e.currentTarget, { remove: name }) }, '×')))),
      data.items.length > 0 && h('div', {}, h('button', { type: 'button', class: 'link', onclick: (e) => change(e.currentTarget, { clear: true }) }, 'Clear the list')),
      data.ideas.length > 0 && h('div', {}, h('p', { class: 'hint' }, 'Used in your recipes. Tap any you have:'),
        h('div', { class: 'chips ideas' }, data.ideas.map((name) => h('button', { type: 'button', onclick: (e) => change(e.currentTarget, { add: [name] }) }, `+ ${name}`)))),
    ].filter(Boolean));

    if (!data.items.length) { results.replaceChildren(); return; }
    const group = (title, list) => list.length > 0 && h('section', { class: 'stack' }, h('h2', {}, title), h('ul', { class: 'dishes' }, list.map(dish)));
    const lookStatus = h('p', { role: 'status', class: 'hint' });
    const look = h('button', { type: 'button', class: 'primary', onclick: () => {
      lookStatus.textContent = 'Reading recipe websites…';
      const asked = data.items.join();
      busy(look, async () => {
        const found = await api('POST', '/discover', {});
        if (asked !== data.items.join()) return; // the list changed while waiting
        online = found;
        draw();
        [...results.querySelectorAll('h2')].at(-1).scrollIntoView({ block: 'start' });
      }, (message) => { lookStatus.textContent = message; });
    } }, online ? 'Look again' : 'Look online for me');
    const search = `https://www.google.com/search?q=${encodeURIComponent(`recipe with ${data.items.slice(0, 6).join(', ')}`)}`;
    results.replaceChildren(...[
      group('You can make these now', data.results.filter((r) => !r.missing.length)),
      group('You only need a few things', data.results.filter((r) => r.missing.length > 0 && r.missing.length <= 3)),
      group('These need a bigger shop', data.results.filter((r) => r.missing.length > 3)),
      !data.results.length && h('p', { class: 'empty' }, 'None of your saved recipes use these yet. Try searching the web below.'),
      h('p', { class: 'hint' }, 'This checks which ingredients you have, not how much of each.'),
      data.leftOut > 0 && h('p', { class: 'hint' }, `${data.leftOut} ${data.leftOut === 1 ? 'recipe was' : 'recipes were'} left out because of your foods to avoid.`),
      h('section', { class: 'panel' }, h('h2', {}, 'Find something new'),
        h('p', {}, 'WeeklyShop can read a few recipe websites and pick out what suits the food you have. It takes up to half a minute.'),
        h('div', { class: 'row' }, look), lookStatus,
        h('p', { class: 'hint' }, 'Or ', h('a', { href: search, target: '_blank', rel: 'noopener noreferrer' }, 'search the web yourself'), ' and ', h('a', { href: '#/add' }, 'add what you find from its link'), '.')),
      online && h('section', { class: 'stack' }, h('h2', {}, 'Found online'),
        online.results.length ? h('ul', { class: 'dishes' }, online.results.map(dish)) : h('p', { class: 'empty' }, 'Nothing suitable turned up this time. Try adding or removing an ingredient.'),
        h('p', { class: 'hint' }, [`Searched for “${online.terms.join('” and “')}” and read ${online.read} recipes.`,
          online.leftOut > 0 && `${online.leftOut} left out because of your foods to avoid.`,
          online.failed.length > 0 && `Could not read ${online.failed.join(' or ')}.`].filter(Boolean).join(' '))),
    ].filter(Boolean));
  }
  draw();
  return () => show('What can I make?', h('div', { class: 'stack' }, h('h1', {}, 'What can I make?'),
    h('form', { class: 'panel', onsubmit: (e) => {
      e.preventDefault();
      const names = input.value.split(/[,\n]/);
      change(add, { add: names }).then(() => { input.value = ''; input.focus(); });
    } }, h('label', {}, 'What have you got?', h('span', { class: 'hint' }, 'Separate with commas. No need to list oil, salt, flour or spices.'), input), h('div', { class: 'row' }, add), chips),
    results));
}

// ---------- Variety ----------
async function varietyPage() {
  const periods = [[28, 'Last 4 weeks'], [91, 'Last 3 months'], [365, 'Last year']];
  const results = h('div', { class: 'stack' });
  const links = (recipes) => recipes.flatMap((r, n) => [n > 0 && ', ', h('a', { href: `#/recipe/${r.id}` }, r.title), r.count > 1 && ` × ${r.count}`]);
  const period = h('select', { 'aria-label': 'Period', onchange: () => busy(period, load) }, periods.map(([days, label]) => h('option', { value: days }, label)));

  async function load() {
    const data = await api('GET', `/variety?days=${period.value}`);
    if (!data.meals) {
      results.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'No meals logged in this period'),
        h('p', {}, 'Open a recipe you have cooked, choose the date and press “I made this”. Your meals will add up here.'),
        h('a', { class: 'button', href: '#/' }, 'Go to your recipes')));
      return;
    }
    const most = data.foods[0].count;
    results.replaceChildren(
      h('p', {}, `You logged ${data.meals} ${data.meals === 1 ? 'meal' : 'meals'}.${data.meals < 5 ? ' That is only a few, so take this as a rough picture.' : ''}`),
      h('section', { class: 'panel' }, h('h2', {}, 'Main foods, by times cooked'), h('ul', { class: 'bars' }, data.foods.map((f) => {
        const bar = h('div', { class: 'bar-fill' });
        bar.style.width = `${(f.count / most) * 100}%`;
        return h('li', {}, h('div', { class: 'name' }, h('span', {}, f.label), h('span', {}, String(f.count))),
          h('div', { class: 'track', 'aria-hidden': 'true' }, bar), h('p', { class: 'meta' }, links(f.recipes)));
      }))),
      data.missing.length ? h('section', { class: 'panel' }, h('h2', {}, 'Not cooked in this period'), data.missing.map((m) => h('p', {}, h('strong', {}, m.label), ': ',
        m.recipes.length ? ['you have ', ...links(m.recipes)] : 'none saved yet, so one to look out for'))) : '',
      h('section', { class: 'panel' }, h('h2', {}, `${data.plants.length} different fruit and veg`),
        h('p', {}, data.plants.length ? data.plants.join(', ') : 'None found in the ingredients of these meals.'),
        h('p', { class: 'hint' }, 'Counted from recipe ingredients, leaving out garlic, herbs and other flavourings.')));
  }
  await load();
  return () => show('Variety', h('div', { class: 'stack' }, h('h1', {}, 'What you’ve been eating'), h('div', { class: 'row' }, h('div', {}, period)), results));
}

// ---------- Backup ----------
async function backupPage() {
  let info = await api('GET', '/backup');
  const body = h('div', { class: 'stack' });
  const result = h('p', { class: 'path', role: 'status' });
  const error = h('p', { class: 'error', role: 'alert' });
  const fail = (message) => { error.textContent = message; };

  function draw() {
    const now = h('button', { type: 'button', class: 'primary', onclick: () => busy(now, async () => {
      error.textContent = '';
      result.textContent = '';
      info = await api('POST', '/backup', {});
      draw();
      result.textContent = `Saved ${info.recipes} ${info.recipes === 1 ? 'recipe' : 'recipes'}, with your notes, cooking log and plans.${info.file ? ` The copy is at ${info.file}` : ''}`;
    }, fail) }, 'Back up now');
    const folder = h('input', { name: 'folder', required: true, value: info.folder || info.suggested, placeholder: 'D:\\Backups', autocomplete: 'off' });
    const save = h('button', { class: info.ready ? '' : 'primary' }, info.ready ? 'Change folder' : 'Use this folder');
    body.replaceChildren(...[
      info.ready && h('section', { class: 'panel' },
        h('p', {}, info.lastAt ? `Last backup: ${new Date(info.lastAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'No backup made yet.'),
        h('div', { class: 'row' }, now)),
      result, error,
      info.here ? h('form', { class: 'panel', onsubmit: (e) => {
        e.preventDefault();
        error.textContent = '';
        busy(save, async () => { info = await api('PUT', '/backup', { folder: folder.value }); draw(); toast('Backup folder saved'); }, fail);
      } }, h('label', {}, 'Backup folder', h('span', { class: 'hint' }, 'Pick somewhere that is not only on this computer, such as OneDrive or a USB drive. Backups go in a “WeeklyShop backups” folder inside it.'), folder), h('div', { class: 'row' }, save))
        : !info.ready && h('p', { class: 'notice' }, 'Choose a backup folder first, on the computer that runs WeeklyShop. After that you can back up from here too.'),
      h('section', { class: 'panel' }, h('h2', {}, 'Getting your recipes back'),
        h('p', {}, 'Close WeeklyShop. Copy the backup you want into the app’s “data” folder and rename it weeklyshop.db, moving any existing weeklyshop.db somewhere safe first. Then start WeeklyShop.')),
    ].filter(Boolean));
  }
  draw();
  return () => show('Back up', h('div', { class: 'stack' }, h('h1', {}, 'Back up your recipes'), h('p', {}, 'Your recipes are stored only on the computer that runs WeeklyShop. Each backup is a new, separate copy.'), body));
}

// ---------- Routing ----------
let navigation = 0;
async function route(moveFocus = true) {
  const current = ++navigation;
  const [, page = '', id] = location.hash.split('/');
  let render;
  try {
    if (page === 'add') render = addPage(id && decodeURIComponent(id));
    else if (page === 'edit') render = await editPage(id);
    else if (page === 'recipe') render = await recipePage(id);
    else if (page === 'plan') render = await planPage(id);
    else if (page === 'avoid') render = await avoidPage();
    else if (page === 'pantry') render = await pantryPage();
    else if (page === 'variety') render = await varietyPage();
    else if (page === 'backup') render = await backupPage();
    else render = await libraryPage();
  } catch (error) {
    render = () => show('WeeklyShop', h('div', { class: 'empty' }, h('h1', {}, 'That did not load'), h('p', {}, error.message), h('a', { class: 'button', href: '#/' }, 'Back to your recipes')));
  }
  // Ignore a slow page if the user has already moved on.
  if (current !== navigation) return;
  render();
  const section = ['plan', 'variety', 'avoid', 'backup'].includes(page) ? `#/${page}` : '#/';
  document.querySelectorAll('nav a').forEach((a) => (a.getAttribute('href') === section ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (moveFocus) main.focus({ preventScroll: true });
}
window.addEventListener('hashchange', () => route());
route(false);
