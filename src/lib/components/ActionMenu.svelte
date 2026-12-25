<script lang="ts">
  import { tick, type Snippet } from 'svelte';

  interface Props {
    label: string;
    triggerEl: HTMLElement | null;
    align?: 'left' | 'right';
    focusFirstItem?: boolean;
    onClose: () => void;
    children: Snippet;
  }

  let {
    label,
    triggerEl,
    align = 'left',
    focusFirstItem = false,
    onClose,
    children,
  }: Props = $props();

  let menuEl = $state<HTMLElement | null>(null);
  let position = $state<{
    left?: number;
    right?: number;
    top?: number;
    bottom?: number;
  }>({});

  function syncPosition(): void {
    if (!triggerEl) {
      return;
    }
    const rect = triggerEl.getBoundingClientRect();
    if (align === 'right') {
      const estimatedHeight = 168;
      const openUp =
        rect.bottom + estimatedHeight > window.innerHeight - 8 &&
        rect.top > estimatedHeight;
      const maxMenuWidth = Math.min(220, Math.max(164, window.innerWidth - 16));
      const maxRight = Math.max(8, window.innerWidth - maxMenuWidth - 8);
      const right = Math.min(
        maxRight,
        Math.max(8, window.innerWidth - rect.right),
      );
      position = openUp
        ? { right, bottom: Math.max(8, window.innerHeight - rect.top + 4) }
        : { right, top: Math.min(window.innerHeight - 8, rect.bottom + 4) };
      return;
    }
    const menuWidth = 176;
    const left = Math.max(
      8,
      Math.min(window.innerWidth - menuWidth - 8, rect.left),
    );
    position = {
      left,
      top: Math.min(window.innerHeight - 16, rect.bottom + 4),
    };
  }

  function focusFirstMenuItem(): void {
    const firstItem = menuEl?.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]:not(:disabled)',
    );
    firstItem?.focus();
  }

  export async function focusFirst(): Promise<void> {
    await tick();
    focusFirstMenuItem();
  }

  function close(restoreFocus: boolean): void {
    const trigger = triggerEl;
    onClose();
    if (restoreFocus) {
      trigger?.focus();
    }
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (!menuEl) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      close(false);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return;
    }
    const items = Array.from(
      menuEl.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not(:disabled)',
      ),
    );
    if (items.length === 0) {
      return;
    }
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex = 0;
    if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = items.length - 1;
    } else if (event.key === 'ArrowDown') {
      nextIndex = current < 0 ? 0 : (current + 1) % items.length;
    } else {
      nextIndex = current <= 0 ? items.length - 1 : current - 1;
    }
    event.preventDefault();
    items[nextIndex]?.focus();
  }

  $effect(() => {
    void triggerEl;
    void align;
    syncPosition();
  });

  $effect(() => {
    const shouldFocusFirst = focusFirstItem;
    let cancelled = false;
    void tick().then(() => {
      if (cancelled) {
        return;
      }
      if (shouldFocusFirst) {
        focusFirstMenuItem();
      } else {
        menuEl?.focus({ preventScroll: true });
      }
    });
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    const handleOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (menuEl?.contains(target) || triggerEl?.contains(target)) {
        return;
      }
      close(false);
    };
    const handleResize = () => {
      close(false);
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('resize', handleResize);
    };
  });
</script>

<div
  bind:this={menuEl}
  class="action-menu"
  role="menu"
  tabindex="-1"
  aria-label={label}
  style:left={position.left !== undefined ? `${position.left}px` : undefined}
  style:right={position.right !== undefined ? `${position.right}px` : undefined}
  style:top={position.top !== undefined ? `${position.top}px` : undefined}
  style:bottom={position.bottom !== undefined
    ? `${position.bottom}px`
    : undefined}
  onkeydown={handleKeydown}
>
  {@render children()}
</div>

<style>
  .action-menu {
    position: fixed;
    z-index: 40;
    min-width: 164px;
    max-width: min(220px, calc(100vw - 16px));
    max-height: 220px;
    overflow-y: auto;
    padding: 4px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--color-border-strong);
    background: var(--color-surface-elevated);
    box-shadow: var(--shadow-popover);
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .action-menu :global(.action-menu-item) {
    flex-shrink: 0;
    width: 100%;
    text-align: left;
    padding: 6px 8px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-ink-primary);
    font-family: var(--font-sans);
    font-size: var(--text-label-md-size);
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .action-menu :global(.action-menu-item:hover),
  .action-menu :global(.action-menu-item:focus-visible) {
    background: var(--color-surface-hover);
  }

  .action-menu :global(.action-menu-item.is-danger) {
    color: var(--color-accent-error);
  }

  .action-menu :global(.action-menu-item.is-back) {
    color: var(--color-ink-muted);
  }

  .action-menu :global(.action-menu-sep) {
    border: 0;
    border-top: 1px solid var(--color-border-subtle);
    margin: 3px 4px;
  }
</style>
