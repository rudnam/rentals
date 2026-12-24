// Light or dark, when someone picked one in Settings (src/theme.ts); the
// device's otherwise. A file of its own, before the page is drawn, so the
// other colours never flash.
try {
  const theme = localStorage.getItem('rentals:theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {
  // Storage is blocked: follow the device.
}
