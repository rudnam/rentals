// Which language the app speaks: the one picked in Settings, kept in this
// browser so signing in uses it too, or else English.

export type Language = 'en' | 'fil';

/** Each language under its own name, as Settings lists them. */
export const languages: [Language, string][] = [
  ['en', 'English'],
  ['fil', 'Filipino'],
];

const storageKey = 'rentals:language';

function saved(): Language {
  try {
    return localStorage.getItem(storageKey) === 'fil' ? 'fil' : 'en';
  } catch {
    return 'en'; // storage blocked
  }
}

let current: Language = saved();
const listeners = new Set<() => void>();
document.documentElement.lang = current;

/** The language in use now. */
export function language(): Language {
  return current;
}

/** Picks a language and redraws everything that uses it. */
export function setLanguage(l: Language) {
  try {
    localStorage.setItem(storageKey, l);
  } catch {
    // Not kept, but still used until the page is closed.
  }
  if (l === current) return;
  current = l;
  document.documentElement.lang = l;
  for (const f of listeners) f();
}

/** Calls f whenever the language changes; returns a function that stops it. */
export function onLanguageChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
