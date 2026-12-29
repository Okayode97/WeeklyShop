import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export class InputError extends Error {}

const LIST_FIELDS = ['ingredients', 'steps', 'tags'];
const COLUMNS = {
  title: 'title', description: 'description', sourceUrl: 'source_url', imageUrl: 'image_url',
  servings: 'servings', totalMinutes: 'total_minutes', ingredients: 'ingredients',
  steps: 'steps', tags: 'tags', notes: 'notes', favourite: 'favourite', suggest: 'suggest',
};

const SELECT = `
  SELECT r.*, MAX(c.cooked_on) AS last_cooked, COUNT(c.id) AS times_cooked
  FROM recipes r LEFT JOIN cooks c ON c.recipe_id = r.id`;

function cleanUrl(value) {
  if (!value) return '';
  let url;
  try { url = new URL(String(value).trim()); } catch { throw new InputError('That link is not a valid web address.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new InputError('Links must start with http:// or https://');
  return url.href;
}

function cleanNumber(value, label) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 100000) throw new InputError(`${label} must be a positive number.`);
  return Math.round(n);
}

function cleanList(value) {
  if (!Array.isArray(value)) throw new InputError('Expected a list.');
  return value.map((v) => String(v).trim()).filter(Boolean);
}

/** Validates the known fields that are present, and ignores anything else. */
function cleanRecipe(input) {
  const out = {};
  for (const key of Object.keys(COLUMNS)) {
    if (!(key in input)) continue;
    const value = input[key];
    if (key === 'title') {
      out.title = String(value ?? '').trim();
      if (!out.title) throw new InputError('Please give the recipe a name.');
    } else if (LIST_FIELDS.includes(key)) out[key] = JSON.stringify(cleanList(value));
    else if (key === 'sourceUrl' || key === 'imageUrl') out[key] = cleanUrl(value);
    else if (key === 'servings') out[key] = cleanNumber(value, 'Servings');
    else if (key === 'totalMinutes') out[key] = cleanNumber(value, 'Time');
    else if (key === 'favourite' || key === 'suggest') out[key] = value ? 1 : 0;
    else out[key] = String(value ?? '').trim();
  }
  return out;
}

function toRecipe(row) {
  const recipe = { id: row.id, createdAt: row.created_at, lastCooked: row.last_cooked, timesCooked: row.times_cooked };
  for (const [key, column] of Object.entries(COLUMNS)) {
    recipe[key] = LIST_FIELDS.includes(key) ? JSON.parse(row[column]) : row[column];
  }
  recipe.favourite = Boolean(row.favourite);
  recipe.suggest = Boolean(row.suggest);
  return recipe;
}

const toPlan = (row) => ({
  id: row.id, answers: JSON.parse(row.answers), items: JSON.parse(row.items), extras: JSON.parse(row.extras), ticked: JSON.parse(row.ticked),
});

export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      servings INTEGER,
      total_minutes INTEGER,
      ingredients TEXT NOT NULL DEFAULT '[]',
      steps TEXT NOT NULL DEFAULT '[]',
      tags TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      favourite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS cooks (
      id INTEGER PRIMARY KEY,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      cooked_on TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      side INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS cooks_by_recipe ON cooks(recipe_id, cooked_on);
    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY,
      answers TEXT NOT NULL,
      items TEXT NOT NULL,
      extras TEXT NOT NULL DEFAULT '[]',
      ticked TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);

  // Libraries made before these columns existed need them added.
  for (const [table, column, fallback] of [['recipes', 'suggest', 1], ['cooks', 'side', 0]]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER NOT NULL DEFAULT ${fallback}`);
    }
  }

  const store = {
    list: () => db.prepare(`${SELECT} GROUP BY r.id ORDER BY r.id DESC`).all().map(toRecipe),

    get(id) {
      const row = db.prepare(`${SELECT} WHERE r.id = ? GROUP BY r.id`).get(id);
      if (!row) return null;
      const cooks = db.prepare(
        'SELECT id, cooked_on AS cookedOn, comment, side FROM cooks WHERE recipe_id = ? ORDER BY cooked_on DESC, id DESC',
      ).all(id);
      return { ...toRecipe(row), cooks };
    },

    findBySource(url) {
      return db.prepare("SELECT id FROM recipes WHERE source_url = ? AND source_url <> ''").get(url)?.id ?? null;
    },

    create(input) {
      const data = cleanRecipe({ title: '', ...input });
      const keys = Object.keys(data);
      const { lastInsertRowid } = db.prepare(
        `INSERT INTO recipes (${keys.map((k) => COLUMNS[k]).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
      ).run(...Object.values(data));
      return store.get(Number(lastInsertRowid));
    },

    update(id, input) {
      const data = cleanRecipe(input);
      const keys = Object.keys(data);
      if (keys.length) {
        db.prepare(`UPDATE recipes SET ${keys.map((k) => `${COLUMNS[k]} = ?`).join(', ')} WHERE id = ?`)
          .run(...Object.values(data), id);
      }
      return store.get(id);
    },

    remove: (id) => db.prepare('DELETE FROM recipes WHERE id = ?').run(id).changes > 0,

    addCook(recipeId, { cookedOn, comment, side }) {
      const valid = /^\d{4}-\d{2}-\d{2}$/.test(cookedOn ?? '')
        && !Number.isNaN(Date.parse(cookedOn))
        && new Date(cookedOn).toISOString().startsWith(cookedOn);
      if (!valid) throw new InputError('Please choose a valid date.');
      if (!store.get(recipeId)) return null;
      db.prepare('INSERT INTO cooks (recipe_id, cooked_on, comment, side) VALUES (?, ?, ?, ?)')
        .run(recipeId, cookedOn, String(comment ?? '').trim(), side ? 1 : 0);
      return store.get(recipeId);
    },

    removeCook: (id) => db.prepare('DELETE FROM cooks WHERE id = ?').run(id).changes > 0,

    cooksBetween: (from, to) => db.prepare(
      'SELECT recipe_id AS recipeId, side FROM cooks WHERE cooked_on BETWEEN ? AND ?',
    ).all(from, to),

    /** Copies the whole library to a new file, then opens the copy to prove it reads back. */
    backupTo(file) {
      db.prepare('VACUUM INTO ?').run(file);
      const copy = new DatabaseSync(file, { readOnly: true });
      try { return copy.prepare('SELECT COUNT(*) AS n FROM recipes').get().n; } finally { copy.close(); }
    },

    setting(key, fallback) {
      const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
      return row ? JSON.parse(row.value) : fallback;
    },

    saveSetting(key, value) {
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
      return value;
    },

    diet: () => store.setting('diet', { allergens: [], avoid: [] }),

    saveDiet({ allergens, avoid }) {
      return store.saveSetting('diet', { allergens: cleanList(allergens), avoid: [...new Set(cleanList(avoid))] });
    },

    plans: () => db.prepare('SELECT * FROM plans ORDER BY id DESC').all().map(toPlan),

    getPlan(id) {
      const row = db.prepare('SELECT * FROM plans WHERE id = ?').get(id);
      return row ? toPlan(row) : null;
    },

    createPlan(answers, items) {
      const { lastInsertRowid } = db.prepare('INSERT INTO plans (answers, items) VALUES (?, ?)').run(JSON.stringify(answers), JSON.stringify(items));
      return store.getPlan(Number(lastInsertRowid));
    },

    updatePlan(id, changes) {
      for (const key of ['items', 'extras', 'ticked']) {
        if (key in changes) db.prepare(`UPDATE plans SET ${key} = ? WHERE id = ?`).run(JSON.stringify(changes[key]), id);
      }
      return store.getPlan(id);
    },

    removePlan: (id) => db.prepare('DELETE FROM plans WHERE id = ?').run(id).changes > 0,
    close: () => db.close(),
  };
  return store;
}
