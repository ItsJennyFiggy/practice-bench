import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  applyTheme,
  persistTheme,
  readStoredTheme,
} from './theme';

describe('theme storage and DOM application', () => {
  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  it('defaults to dark theme and recovers when localStorage.getItem throws', () => {
    expect(readStoredTheme()).toBe('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    expect(readStoredTheme()).toBe('light');

    expect(readStoredTheme(null)).toBe('dark');
    expect(readStoredTheme({ getItem: () => 'sepia' })).toBe('dark');

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    expect(readStoredTheme()).toBe('dark');
  });

  it('persists theme mode and returns false cleanly on missing or throwing storage', () => {
    expect(persistTheme('light')).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(persistTheme('dark', null)).toBe(false);

    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new DOMException('quota exceeded', 'QuotaExceededError');
      },
    });
    expect(persistTheme('dark')).toBe(false);
  });

  it('updates root data-theme, style.colorScheme, and queried color-scheme meta tag', () => {
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="color-scheme"]',
    )!;

    applyTheme(document.documentElement, 'light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(meta.getAttribute('content')).toBe('light');

    applyTheme(document.documentElement, 'dark', null);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(meta.getAttribute('content')).toBe('light');

    applyTheme(document.documentElement, 'dark');
    expect(meta.getAttribute('content')).toBe('dark');
  });
});
