import {
  createRawSnippet,
  flushSync,
  mount,
  tick,
  unmount,
  type ComponentProps,
} from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ActionMenu from './ActionMenu.svelte';

function makeMenuItemsSnippet() {
  return createRawSnippet(() => ({
    render: () =>
      '<button type="button" role="menuitem" class="action-menu-item">First</button>',
    setup: (firstBtn) => {
      const disabledBtn = document.createElement('button');
      disabledBtn.type = 'button';
      disabledBtn.setAttribute('role', 'menuitem');
      disabledBtn.className = 'action-menu-item';
      disabledBtn.disabled = true;
      disabledBtn.textContent = 'Disabled';

      const lastBtn = document.createElement('button');
      lastBtn.type = 'button';
      lastBtn.setAttribute('role', 'menuitem');
      lastBtn.className = 'action-menu-item';
      lastBtn.textContent = 'Last';

      firstBtn.after(disabledBtn, lastBtn);
      return () => {
        disabledBtn.remove();
        lastBtn.remove();
      };
    },
  }));
}

describe('ActionMenu', () => {
  let target: HTMLElement;
  let triggerBtn: HTMLButtonElement;
  let outsideEl: HTMLButtonElement;
  let mounted: ReturnType<typeof mount> | null = null;
  let originalInnerWidth: PropertyDescriptor | undefined;
  let originalInnerHeight: PropertyDescriptor | undefined;

  function setViewport(width: number, height: number): void {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: width,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: height,
    });
  }

  function mockTriggerRect(rect: Partial<DOMRect>): void {
    vi.spyOn(triggerBtn, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 24,
      bottom: 24,
      width: 24,
      height: 24,
      x: 0,
      y: 0,
      toJSON: () => ({}),
      ...rect,
    });
  }

  function mountMenu(props: Partial<ComponentProps<typeof ActionMenu>> = {}) {
    const callbacks = {
      onClose: vi.fn(),
    };
    mounted = mount(ActionMenu, {
      target,
      props: {
        label: 'Test menu',
        triggerEl: triggerBtn,
        children: makeMenuItemsSnippet(),
        ...callbacks,
        ...props,
      },
    });
    flushSync();
    return callbacks;
  }

  beforeEach(() => {
    originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    originalInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      'innerHeight',
    );
    target = document.createElement('div');
    triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.textContent = 'Trigger';
    outsideEl = document.createElement('button');
    outsideEl.type = 'button';
    outsideEl.textContent = 'Outside';
    document.body.appendChild(triggerBtn);
    document.body.appendChild(outsideEl);
    document.body.appendChild(target);
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
    target.remove();
    triggerBtn.remove();
    outsideEl.remove();
    if (originalInnerWidth) {
      Object.defineProperty(window, 'innerWidth', originalInnerWidth);
    } else {
      delete (window as { innerWidth?: number }).innerWidth;
    }
    if (originalInnerHeight) {
      Object.defineProperty(window, 'innerHeight', originalInnerHeight);
    } else {
      delete (window as { innerHeight?: number }).innerHeight;
    }
    vi.restoreAllMocks();
  });

  it('flips right-aligned menus upward when near the bottom of the viewport', () => {
    setViewport(400, 300);
    mockTriggerRect({
      left: 300,
      top: 250,
      right: 324,
      bottom: 274,
      width: 24,
      height: 24,
    });
    mountMenu({ align: 'right' });

    const menu = target.querySelector<HTMLElement>('[role="menu"]')!;
    // Bottom space (300 - 274 = 26) < 168 estimated height, top (250) > 168 => opens upward.
    expect(menu.style.bottom).toBe('54px');
    expect(menu.style.top).toBe('');
    expect(menu.style.right).toBe('76px');
  });

  it('clamps left-aligned menus inside the right edge of the viewport', () => {
    setViewport(400, 300);
    mockTriggerRect({
      left: 350,
      top: 40,
      right: 380,
      bottom: 64,
      width: 30,
      height: 24,
    });
    mountMenu({ align: 'left' });

    const menu = target.querySelector<HTMLElement>('[role="menu"]')!;
    // Left clamped to viewportWidth (400) - menuWidth (176) - 8 = 216px.
    expect(menu.style.left).toBe('216px');
    expect(menu.style.top).toBe('68px');
  });

  it('cycles roving focus across enabled menu items with ArrowDown, ArrowUp, Home, and End', async () => {
    mountMenu({ focusFirstItem: true });
    await tick();

    const menu = target.querySelector<HTMLElement>('[role="menu"]')!;
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'),
    );
    const first = items[0]!;
    const last = items[2]!;
    expect(document.activeElement).toBe(first);

    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(document.activeElement).toBe(last);

    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    expect(document.activeElement).toBe(first);

    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
    );
    expect(document.activeElement).toBe(last);

    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    expect(document.activeElement).toBe(first);

    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    expect(document.activeElement).toBe(last);
  });

  it('when Escape is pressed, requests closing and restores focus to the trigger even if closing clears the trigger ref', async () => {
    const props = $state({
      label: 'Test menu',
      triggerEl: triggerBtn as HTMLElement | null,
      focusFirstItem: true,
      children: makeMenuItemsSnippet(),
      onClose: vi.fn(() => {
        props.triggerEl = null;
      }),
    });
    mounted = mount(ActionMenu, { target, props });
    flushSync();
    await tick();

    const menu = target.querySelector<HTMLElement>('[role="menu"]')!;
    const first = menu.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]',
    )!;
    expect(document.activeElement).toBe(first);

    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(triggerBtn);
  });

  it('when Tab is pressed, requests closing without refocusing the trigger', async () => {
    const { onClose } = mountMenu({ focusFirstItem: true });
    await tick();

    const menu = target.querySelector<HTMLElement>('[role="menu"]')!;
    const first = menu.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]',
    )!;
    expect(document.activeElement).toBe(first);

    menu.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(first);
  });

  it('when unmounted, ignores outside clicks and window resizes', async () => {
    const { onClose } = mountMenu();

    // Positive control: before unmount, clicking outside and resizing close the menu.
    outsideEl.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 1,
        buttons: 1,
        detail: 1,
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('resize'));
    expect(onClose).toHaveBeenCalledTimes(2);

    onClose.mockClear();
    unmount(mounted!);
    mounted = null;

    outsideEl.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 2,
        buttons: 1,
        detail: 1,
      }),
    );
    window.dispatchEvent(new Event('resize'));

    await vi.waitFor(() => {
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
