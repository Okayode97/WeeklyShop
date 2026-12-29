import { mkdirSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { InputError } from './db.js';

const isFolder = (path) => { try { return statSync(path).isDirectory(); } catch { return false; } };

/** A synced folder on this computer, if there is an obvious one. */
export const suggestedFolder = () => [process.env.OneDrive].find((f) => f && isFolder(f)) ?? '';

export function checkFolder(value) {
  const folder = String(value ?? '').trim().replace(/^"(.*)"$/, '$1');
  if (!folder || !isAbsolute(folder)) throw new InputError('Please enter the full folder address, such as D:\\Backups.');
  if (!isFolder(folder)) throw new InputError('That folder was not found. Check the address, or create the folder first.');
  return folder;
}

/** Writes a new dated copy each time and never touches earlier ones. */
export function makeBackup(store, folder) {
  if (!isFolder(folder)) throw new InputError('The backup folder is not there any more. If it is on a USB drive, plug it in, or choose another folder.');
  const now = new Date();
  const part = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())} ${part(now.getHours())}.${part(now.getMinutes())}.${part(now.getSeconds())}`;
  const target = join(folder, 'WeeklyShop backups');
  const file = join(target, `weeklyshop ${stamp}.db`);
  let recipes;
  try {
    mkdirSync(target, { recursive: true });
    recipes = store.backupTo(file);
  } catch (error) {
    console.error(error);
    throw new InputError('The backup could not be saved there. Check there is space and that you can save files in that folder.');
  }
  return { file, recipes, at: now.toISOString() };
}
