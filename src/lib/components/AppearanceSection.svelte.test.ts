import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppearanceSection from './AppearanceSection.svelte';

describe('AppearanceSection', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountSection(
    props: Partial<ComponentProps<typeof AppearanceSection>> = {},
  ) {
    const callbacks = { onSelectTheme: vi.fn() };
    const instance = mount(AppearanceSection, {
      target,
      props: { theme: 'dark', ...callbacks, ...props },
    });
    mounted = instance;
    flushSync();
    return callbacks;
  }

  function themeButtons(): HTMLButtonElement[] {
    return [...target.querySelectorAll<HTMLButtonElement>('.segment-btn')];
  }

  beforeEach(() => {
    target = document.createElement('div');
    document.body.appendChild(target);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    target.remove();
    vi.restoreAllMocks();
  });

  it('shows both theme options with the current theme pressed', () => {
    mountSection({ theme: 'dark' });

    const group = target.querySelector<HTMLElement>('[role="group"]')!;
    expect(group.getAttribute('aria-label')).toBe('Appearance theme');

    const buttons = themeButtons();
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'Dark Studio',
      'Warm Paper Light',
    ]);
    expect(
      buttons.map((button) => button.getAttribute('aria-pressed')),
    ).toEqual(['true', 'false']);
  });

  it('when a theme option is chosen, requests that theme', () => {
    const { onSelectTheme } = mountSection({ theme: 'dark' });

    themeButtons()[1].click();
    expect(onSelectTheme).toHaveBeenCalledWith('light');

    unmount(mounted!);
    mounted = null;
    const second = mountSection({ theme: 'light' });
    themeButtons()[0].click();
    expect(second.onSelectTheme).toHaveBeenCalledWith('dark');
  });
});
