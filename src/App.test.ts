import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.svelte';
import { THEME_STORAGE_KEY } from './lib/theme';

describe('App studio shell behavior', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    target = document.getElementById('app')!;
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  it('hydrates a persisted light theme and toggles between light and dark with persistence', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    mounted = mount(App, { target });
    flushSync();

    const button = target.querySelector<HTMLButtonElement>(
      'button[aria-label*="theme"]',
    )!;
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(button.getAttribute('aria-label')).toBe(
      'Switch to dark studio theme',
    );

    button.click();
    flushSync();

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(button.getAttribute('aria-label')).toBe(
      'Switch to light paper theme',
    );
  });

  it('still toggles theme in the DOM when localStorage.setItem throws', () => {
    mounted = mount(App, { target });
    flushSync();

    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });

    const button = target.querySelector<HTMLButtonElement>(
      'button[aria-label*="theme"]',
    )!;
    expect(() => {
      button.click();
      flushSync();
    }).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('falls back to dark theme on mount when localStorage.getItem throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      setItem: () => {},
    });

    expect(() => {
      mounted = mount(App, { target });
      flushSync();
    }).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('toggles the songs rail open/closed and keeps ARIA state synchronized', () => {
    mounted = mount(App, { target });
    flushSync();

    const toggle = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle songs rail"]',
    )!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe('songs-rail');
    expect(document.getElementById('songs-rail')).not.toBeNull();

    toggle.click();
    flushSync();

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBeNull();
    expect(document.getElementById('songs-rail')).toBeNull();

    toggle.click();
    flushSync();

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe('songs-rail');
    expect(document.getElementById('songs-rail')).not.toBeNull();
  });
});
