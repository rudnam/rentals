// The colours someone picked, kept in this browser. public/theme.js applies
// them when a page opens.
export type Theme = 'device' | 'light' | 'dark';

const key = 'rentals:theme';

export function theme(): Theme {
  try {
    const v = localStorage.getItem(key);
    return v === 'light' || v === 'dark' ? v : 'device';
  } catch {
    return 'device';
  }
}

export function setTheme(t: Theme) {
  if (t === 'device') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  try {
    if (t === 'device') localStorage.removeItem(key);
    else localStorage.setItem(key, t);
  } catch {
    // Not kept, but still used until the page is closed.
  }
}
