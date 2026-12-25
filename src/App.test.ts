import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY } from './lib/theme';
import { resetAppApiMocks } from './test/app-test-harness';

const apiMocks = await vi.hoisted(async () => {
  const { createAppApiMocks } = await import('./test/app-test-harness');
  return createAppApiMocks();
});

vi.mock('./lib/api', async () => {
  const actual = await vi.importActual<typeof import('./lib/api')>('./lib/api');
  return {
    ...actual,
    ...apiMocks,
  };
});

import App from './App.svelte';

describe('App studio shell behavior', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  beforeEach(() => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark" />';
    document.body.innerHTML = '<div id="app"></div>';
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();
    target = document.getElementById('app')!;
    resetAppApiMocks(apiMocks);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';
    localStorage.clear();
  });

  function openSettingsThemeOption(label: 'Dark Studio' | 'Warm Paper Light') {
    const settingsBtn =
      target.querySelector<HTMLButtonElement>('#settings-btn')!;
    const dialog = target.querySelector<HTMLDialogElement>(
      'dialog.settings-modal',
    )!;
    if (!dialog.hasAttribute('open')) {
      settingsBtn.click();
      flushSync();
    }
    [...dialog.querySelectorAll<HTMLButtonElement>('.category-btn')]
      .find((button) => button.textContent?.trim() === 'Appearance')!
      .click();
    flushSync();
    return [...dialog.querySelectorAll<HTMLButtonElement>('.segment-btn')].find(
      (button) => button.textContent?.trim() === label,
    )!;
  }

  it('applies a saved light theme on startup', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    mounted = mount(App, { target });
    flushSync();

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(target.querySelector('#theme-toggle-btn')).toBeNull();
    expect(
      openSettingsThemeOption('Warm Paper Light').getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('switches between dark and light themes from Settings', () => {
    mounted = mount(App, { target });
    flushSync();

    openSettingsThemeOption('Warm Paper Light').click();
    flushSync();

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(
      openSettingsThemeOption('Warm Paper Light').getAttribute('aria-pressed'),
    ).toBe('true');

    openSettingsThemeOption('Dark Studio').click();
    flushSync();

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(
      openSettingsThemeOption('Dark Studio').getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('still switches the active theme when browser storage cannot persist preferences', () => {
    mounted = mount(App, { target });
    flushSync();

    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });

    const lightButton = openSettingsThemeOption('Warm Paper Light');
    expect(() => {
      lightButton.click();
      flushSync();
    }).not.toThrow();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('falls back to dark theme on startup when browser storage cannot be read', () => {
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

  it('toggles the left songs rail open and closed', () => {
    mounted = mount(App, { target });
    flushSync();

    const toggle = target.querySelector<HTMLButtonElement>(
      'button[aria-label="Toggle sidebar"]',
    )!;
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('songs-rail')).not.toBeNull();

    toggle.click();
    flushSync();

    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(document.getElementById('songs-rail')).toBeNull();

    toggle.click();
    flushSync();

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('songs-rail')).not.toBeNull();
  });
});
