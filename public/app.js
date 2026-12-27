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
          h('p', { class: 'meta' }, madeText(r)))))))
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
      h('h1', {}, 'Your recipes'),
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
  h('label', {}, 'Tags', h('span', { class: 'hint' }, 'Separate with commas, e.g. fish, quick, freezer-friendly'), h('input', { name: 'tags', value: (recipe.tags ?? []).join(', ') })),
  area('description', 'Description', '', recipe.description ?? '', 3),
  h('label', {}, 'Recipe link', h('input', { name: 'sourceUrl', type: 'url', value: recipe.sourceUrl ?? '' })),
  h('label', {}, 'Photo link', h('input', { name: 'imageUrl', type: 'url', value: recipe.imageUrl ?? '' })),
  error,
  h('div', { class: 'row' }, save, h('a', { class: 'button', href: cancelHref }, 'Cancel')));
}

function addPage() {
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
  return () => show('Add recipe', h('div', { class: 'stack' }, h('h1', {}, 'Add a recipe'), h('div', { class: 'chips' }, chips), body));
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
        h('span', {}, h('strong', {}, formatDate(c.cookedOn)), c.comment && `: ${c.comment}`),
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

  const facts = [recipe.servings && `Serves ${recipe.servings}`, duration(recipe.totalMinutes), ...recipe.tags].filter(Boolean).join(' · ');
  return () => show(recipe.title,
    h('div', { class: 'hero' }, photo(recipe), h('div', { class: 'hero-text' },
      h('h1', {}, recipe.title),
      facts && h('p', { class: 'meta' }, facts),
      made,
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

// ---------- Routing ----------
let navigation = 0;
async function route(moveFocus = true) {
  const current = ++navigation;
  const [, page = '', id] = location.hash.split('/');
  let render;
  try {
    if (page === 'add') render = addPage();
    else if (page === 'edit') render = await editPage(id);
    else if (page === 'recipe') render = await recipePage(id);
    else render = await libraryPage();
  } catch (error) {
    render = () => show('WeeklyShop', h('div', { class: 'empty' }, h('h1', {}, 'That did not load'), h('p', {}, error.message), h('a', { class: 'button', href: '#/' }, 'Back to your recipes')));
  }
  // Ignore a slow page if the user has already moved on.
  if (current !== navigation) return;
  render();
  if (moveFocus) main.focus({ preventScroll: true });
}
window.addEventListener('hashchange', () => route());
route(false);
