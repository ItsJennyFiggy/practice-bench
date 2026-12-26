import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryImportSummary } from '../api';
import LibrarySection from './LibrarySection.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('LibrarySection', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountSection(
    props: Partial<ComponentProps<typeof LibrarySection>> = {},
  ) {
    const callbacks = {
      onExportLibrary: vi.fn<() => Promise<string | null>>(),
      onImportLibrary: vi.fn<() => Promise<LibraryImportSummary | null>>(),
    };
    callbacks.onExportLibrary.mockResolvedValue(null);
    callbacks.onImportLibrary.mockResolvedValue(null);
    const instance = mount(LibrarySection, {
      target,
      props: { ...callbacks, ...props },
    });
    mounted = instance;
    flushSync();
    return { instance, callbacks };
  }

  function button(label: string): HTMLButtonElement {
    return [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    )!;
  }

  function status(): HTMLElement | null {
    return target.querySelector<HTMLElement>('.backup-status');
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the library data row with its description and both backup controls', () => {
    mountSection();

    const section = target.querySelector<HTMLElement>(
      '[data-section="library"]',
    )!;
    expect(section.textContent).toContain('Library Data');
    expect(section.textContent).toContain(
      'Songs & checkpoints stored locally (read-only audio files)',
    );
    expect(button('Export library JSON…')).toBeDefined();
    expect(button('Import…')).toBeDefined();
    expect(status()).toBeNull();
  });

  it('when an export completes, confirms the saved file name', async () => {
    const { callbacks } = mountSection();
    callbacks.onExportLibrary.mockResolvedValue('practice-bench-library.json');

    button('Export library JSON…').click();
    await vi.waitFor(() => {
      expect(status()?.textContent?.trim()).toBe(
        'Exported to practice-bench-library.json',
      );
    });
    expect(status()?.getAttribute('role')).toBe('status');
    expect(callbacks.onExportLibrary).toHaveBeenCalledTimes(1);
  });

  it('when the export picker is dismissed, leaves no status and no error', async () => {
    const gate = deferred<string | null>();
    const { callbacks } = mountSection();
    callbacks.onExportLibrary.mockReturnValue(gate.promise);

    button('Export library JSON…').click();
    flushSync();
    expect(callbacks.onExportLibrary).toHaveBeenCalledTimes(1);

    // Resolve the dismissal and let the handler's continuation (attached
    // before this await) run to completion before asserting absence.
    gate.resolve(null);
    await gate.promise;
    flushSync();
    expect(status()).toBeNull();
    expect(button('Export library JSON…').disabled).toBe(false);
  });

  it('when an export fails, surfaces the failure message as an alert', async () => {
    const { callbacks } = mountSection();
    callbacks.onExportLibrary.mockRejectedValue({
      code: 'io',
      message: 'disk full',
    });

    button('Export library JSON…').click();
    await vi.waitFor(() => {
      expect(status()?.textContent?.trim()).toBe('Export failed: disk full');
    });
    expect(status()?.getAttribute('role')).toBe('alert');
  });

  it('when an import completes, summarizes the imported and skipped songs', async () => {
    const { callbacks } = mountSection();
    callbacks.onImportLibrary.mockResolvedValue({
      songs_imported: 3,
      songs_skipped: 1,
    });

    button('Import…').click();
    await vi.waitFor(() => {
      expect(status()?.textContent?.trim()).toBe(
        'Imported 3 songs · skipped 1 already in library',
      );
    });
    expect(status()?.getAttribute('role')).toBe('status');
  });

  it('when an import completes with one song and none skipped, uses singular wording without a skipped clause', async () => {
    const { callbacks } = mountSection();
    callbacks.onImportLibrary.mockResolvedValue({
      songs_imported: 1,
      songs_skipped: 0,
    });

    button('Import…').click();
    await vi.waitFor(() => {
      expect(status()?.textContent?.trim()).toBe('Imported 1 song');
    });
  });

  it('when the import picker is dismissed, leaves no status and no error', async () => {
    const gate = deferred<LibraryImportSummary | null>();
    const { callbacks } = mountSection();
    callbacks.onImportLibrary.mockReturnValue(gate.promise);

    button('Import…').click();
    flushSync();
    expect(callbacks.onImportLibrary).toHaveBeenCalledTimes(1);

    gate.resolve(null);
    await gate.promise;
    flushSync();
    expect(status()).toBeNull();
    expect(button('Import…').disabled).toBe(false);
  });

  it('when an import fails, surfaces the failure message as an alert', async () => {
    const { callbacks } = mountSection();
    callbacks.onImportLibrary.mockRejectedValue({
      code: 'invalid_export',
      message: 'unsupported format_version 2',
    });

    button('Import…').click();
    await vi.waitFor(() => {
      expect(status()?.textContent?.trim()).toBe(
        'Import failed: unsupported format_version 2',
      );
    });
    expect(status()?.getAttribute('role')).toBe('alert');
  });

  it('when a backup action is already in flight, ignores a second activation and disables both controls', async () => {
    const gate = deferred<string | null>();
    const { callbacks } = mountSection();
    callbacks.onExportLibrary.mockReturnValue(gate.promise);

    // Both activations land in the same task, before the disabled state
    // renders — the in-flight guard is what blocks the second one.
    button('Export library JSON…').click();
    button('Import…').click();
    expect(callbacks.onExportLibrary).toHaveBeenCalledTimes(1);
    expect(callbacks.onImportLibrary).not.toHaveBeenCalled();

    flushSync();
    expect(button('Export library JSON…').disabled).toBe(true);
    expect(button('Import…').disabled).toBe(true);

    // Positive control: once the in-flight action settles, the controls
    // re-enable and a new activation runs.
    gate.resolve('backup.json');
    await gate.promise;
    flushSync();
    expect(button('Import…').disabled).toBe(false);
    button('Import…').click();
    await vi.waitFor(() => {
      expect(callbacks.onImportLibrary).toHaveBeenCalledTimes(1);
    });
  });

  it('when an export is already in flight, ignores a second export activation', async () => {
    const gate = deferred<string | null>();
    const { callbacks } = mountSection();
    callbacks.onExportLibrary.mockReturnValue(gate.promise);

    // Both activations land in the same task, before the disabled state
    // renders — the in-flight guard is what blocks the second one.
    button('Export library JSON…').click();
    button('Export library JSON…').click();
    expect(callbacks.onExportLibrary).toHaveBeenCalledTimes(1);
    expect(callbacks.onImportLibrary).not.toHaveBeenCalled();

    // Positive control: once the in-flight export settles, a fresh export
    // activation runs again.
    gate.resolve('backup.json');
    await gate.promise;
    flushSync();
    button('Export library JSON…').click();
    await vi.waitFor(() => {
      expect(callbacks.onExportLibrary).toHaveBeenCalledTimes(2);
    });
  });

  it('when a new backup action starts, clears the previous status message', async () => {
    const gate = deferred<string | null>();
    const { callbacks } = mountSection();
    callbacks.onImportLibrary.mockResolvedValue({
      songs_imported: 2,
      songs_skipped: 0,
    });

    button('Import…').click();
    await vi.waitFor(() => {
      expect(status()?.textContent?.trim()).toBe('Imported 2 songs');
    });

    callbacks.onExportLibrary.mockReturnValue(gate.promise);
    button('Export library JSON…').click();
    flushSync();
    expect(status()).toBeNull();

    gate.resolve(null);
    await gate.promise;
    flushSync();
    expect(status()).toBeNull();
  });

  it('auto-dismisses backup confirmations after 5 seconds', async () => {
    vi.useFakeTimers();
    const gate = deferred<string | null>();
    const { callbacks } = mountSection();
    callbacks.onExportLibrary.mockReturnValue(gate.promise);

    button('Export library JSON…').click();
    gate.resolve('library.json');
    await gate.promise;
    await tick();
    flushSync();
    expect(status()?.textContent?.trim()).toBe('Exported to library.json');

    vi.advanceTimersByTime(4999);
    flushSync();
    expect(status()?.textContent?.trim()).toBe('Exported to library.json');

    vi.advanceTimersByTime(1);
    flushSync();
    expect(status()).toBeNull();
  });

  it('keeps backup error messages shown past 5 seconds until a new action starts', async () => {
    vi.useFakeTimers();
    const importGate = deferred<LibraryImportSummary | null>();
    const exportGate = deferred<string | null>();
    const { callbacks } = mountSection();
    callbacks.onImportLibrary.mockReturnValue(importGate.promise);

    button('Import…').click();
    importGate.reject({
      code: 'io',
      message: 'read failed',
    });
    await importGate.promise.catch(() => {});
    await tick();
    flushSync();
    expect(status()?.textContent?.trim()).toBe('Import failed: read failed');

    vi.advanceTimersByTime(10_000);
    flushSync();
    expect(status()?.textContent?.trim()).toBe('Import failed: read failed');

    callbacks.onExportLibrary.mockReturnValue(exportGate.promise);
    button('Export library JSON…').click();
    flushSync();
    expect(status()).toBeNull();

    exportGate.resolve(null);
    await exportGate.promise;
  });

  it('resets the confirmation auto-dismiss timer when a new backup action completes', async () => {
    vi.useFakeTimers();
    const importGate = deferred<LibraryImportSummary | null>();
    const exportGate = deferred<string | null>();
    const { callbacks } = mountSection();
    callbacks.onImportLibrary.mockReturnValue(importGate.promise);
    callbacks.onExportLibrary.mockReturnValue(exportGate.promise);

    button('Import…').click();
    importGate.resolve({
      songs_imported: 1,
      songs_skipped: 0,
    });
    await importGate.promise;
    await tick();
    flushSync();
    expect(status()?.textContent?.trim()).toBe('Imported 1 song');

    vi.advanceTimersByTime(3000);
    button('Export library JSON…').click();
    exportGate.resolve('backup.json');
    await exportGate.promise;
    await tick();
    flushSync();
    expect(status()?.textContent?.trim()).toBe('Exported to backup.json');

    vi.advanceTimersByTime(2500);
    flushSync();
    expect(status()?.textContent?.trim()).toBe('Exported to backup.json');

    vi.advanceTimersByTime(2500);
    flushSync();
    expect(status()).toBeNull();
  });

  it('cancels an active confirmation auto-dismiss timer when unmounted', async () => {
    vi.useFakeTimers();
    const gate = deferred<string | null>();
    const { callbacks } = mountSection();
    callbacks.onExportLibrary.mockReturnValue(gate.promise);

    button('Export library JSON…').click();
    gate.resolve('library.json');
    await gate.promise;
    await tick();
    flushSync();
    expect(vi.getTimerCount()).toBe(1);

    unmount(mounted!);
    mounted = null;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not schedule a confirmation timer when an in-flight export resolves after unmount', async () => {
    vi.useFakeTimers();
    const gate = deferred<string | null>();
    const { callbacks } = mountSection();
    callbacks.onExportLibrary.mockReturnValue(gate.promise);

    button('Export library JSON…').click();
    unmount(mounted!);
    mounted = null;

    gate.resolve('library.json');
    await gate.promise;
    await tick();
    flushSync();
    expect(vi.getTimerCount()).toBe(0);
  });
});
