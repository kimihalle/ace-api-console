export const CONSOLE_THEME_KEY = 'relay.console.theme';

export function readConsoleTheme(storage) {
  try { return (storage ?? window.localStorage).getItem(CONSOLE_THEME_KEY) === 'dark' ? 'dark' : 'light'; }
  catch { return 'light'; }
}

export function saveConsoleTheme(theme, storage) {
  try { (storage ?? window.localStorage).setItem(CONSOLE_THEME_KEY, theme); }
  catch { /* A blocked preference store must not prevent switching in memory. */ }
}

// Applied to the root, not just the shell, so body portals use the same palette.
export function applyConsoleTheme(inConsole, theme, doc = document) {
  const dark = inConsole && theme === 'dark';
  if (dark) doc.documentElement.dataset.consoleTheme = 'dark';
  else delete doc.documentElement.dataset.consoleTheme;
  const bar = doc.querySelector('meta[name="theme-color"]');
  if (bar) bar.content = dark ? '#111418' : '#fcfbf9';
}
