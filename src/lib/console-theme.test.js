import test from 'node:test';
import assert from 'node:assert/strict';
import { CONSOLE_THEME_KEY, applyConsoleTheme, readConsoleTheme, saveConsoleTheme } from './console-theme.js';

function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
  };
}

test('console theme preference defaults to light and persists only the selected dark mode', () => {
  const prefs = storage();
  assert.equal(readConsoleTheme(prefs), 'light');
  saveConsoleTheme('dark', prefs);
  assert.equal(prefs.getItem(CONSOLE_THEME_KEY), 'dark');
  assert.equal(readConsoleTheme(prefs), 'dark');
  saveConsoleTheme('light', prefs);
  assert.equal(readConsoleTheme(prefs), 'light');
});

test('theme marker is limited to the console and is removed on exit', () => {
  const root = { dataset: {} };
  const meta = { content: '' };
  const doc = { documentElement: root, querySelector: () => meta };
  applyConsoleTheme(true, 'dark', doc);
  assert.equal(root.dataset.consoleTheme, 'dark');
  assert.equal(meta.content, '#111418');
  applyConsoleTheme(false, 'dark', doc);
  assert.equal(root.dataset.consoleTheme, undefined);
  assert.equal(meta.content, '#fcfbf9');
});
