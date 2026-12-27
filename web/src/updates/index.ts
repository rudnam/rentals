// Notes on what's new in the app, one JSON file each beside this one, named
// by date: 2026-12-26-how-do-i.json. scripts/update_note.py checks them.
import { useSyncExternalStore } from 'react';
import type { Language } from '../language';

export interface Update {
  /** The file's name: its date, then what it's about. */
  id: string;
  date: string;
  text: Record<Language, string>;
}

const files = import.meta.glob<Record<Language, string>>('./*.json', { eager: true, import: 'default' });
/** Every note, newest first. */
export const updates: Update[] = Object.entries(files)
  .map(([path, text]) => ({ id: path.slice(2, -5), date: path.slice(2, 12), text }))
  .sort((a, b) => (a.id < b.id ? 1 : -1))
  .sort((a, b) => b.date.localeCompare(a.date));

const key = 'rentals.updates';
const all = () => new Set(updates.map((u) => u.id));
function read(): Set<string> {
  try {
    const kept = localStorage.getItem(key);
    if (kept) return new Set(JSON.parse(kept) as string[]);
    // Used before there were notes (it has shown the help): all are new to it.
    if (localStorage.getItem('rentals.help')) return new Set();
    localStorage.setItem(key, JSON.stringify([...all()]));
  } catch {
    // Storage blocked: don't mark them new every time.
  }
  return all();
}
let seen = read();
const listeners = new Set<() => void>();

export const isNew = (u: Update) => !seen.has(u.id);
export function seeAll() {
  seen = all();
  try {
    localStorage.setItem(key, JSON.stringify([...seen]));
  } catch {
    // Seen until the page is closed.
  }
  for (const f of listeners) f();
}
/** Whether any note hasn't been opened in this browser. */
export const useUnseen = () =>
  useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => updates.some(isNew),
  );
