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

  describe('readStoredTheme', () => {
    it.each([
      { label: 'null storage', storage: null },
      { label: 'empty localStorage', storage: undefined },
      {
        label: 'unrecognized stored value',
        storage: { getItem: () => 'sepia' },
      },
    ])('defaults to dark for $label', ({ storage }) => {
      expect(readStoredTheme(storage)).toBe('dark');
    });

    it('returns light when light is stored in localStorage', () => {
      localStorage.setItem(THEME_STORAGE_KEY, 'light');
      expect(readStoredTheme()).toBe('light');
    });

    it('falls back to dark when localStorage.getItem throws', () => {
      vi.stubGlobal('localStorage', {
        getItem: () => {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
      expect(readStoredTheme()).toBe('dark');
    });
  });

  describe('persistTheme', () => {
    it('writes theme mode to localStorage and returns true', () => {
      expect(persistTheme('light')).toBe(true);
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    });

    it('returns false without throwing when storage is unavailable or setItem throws', () => {
      expect(persistTheme('dark', null)).toBe(false);

      vi.stubGlobal('localStorage', {
        setItem: () => {
          throw new DOMException('quota exceeded', 'QuotaExceededError');
        },
      });
      expect(persistTheme('dark')).toBe(false);
    });
  });

  describe('applyTheme', () => {
    it('updates data-theme, style.colorScheme, and queried color-scheme meta tag', () => {
      const meta = document.querySelector<HTMLMetaElement>(
        'meta[name="color-scheme"]',
      )!;

      applyTheme(document.documentElement, 'light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(document.documentElement.style.colorScheme).toBe('light');
      expect(meta.getAttribute('content')).toBe('light');
    });

    it('leaves color-scheme meta tag unchanged when null is passed explicitly', () => {
      const meta = document.querySelector<HTMLMetaElement>(
        'meta[name="color-scheme"]',
      )!;

      applyTheme(document.documentElement, 'light');
      applyTheme(document.documentElement, 'dark', null);

      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(document.documentElement.style.colorScheme).toBe('dark');
      expect(meta.getAttribute('content')).toBe('light');
    });
  });
});
