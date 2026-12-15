import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EmptyState from './EmptyState.svelte';

describe('EmptyState', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    target = document.getElementById('app')!;
  });

  afterEach(() => {
    if (mounted) {
      unmount(mounted);
      mounted = null;
    }
  });

  it('triggers audio import when Import audio is clicked', () => {
    const onImportAudio = vi.fn();
    mounted = mount(EmptyState, {
      target,
      props: { onImportAudio },
    });
    flushSync();

    expect(target.textContent).toContain('Drop audio files to start');
    expect(target.textContent).toContain('FLAC, MP3, or WAV');
    expect(target.textContent).not.toContain('Configure MIDI');

    const btn = Array.from(target.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Import audio…',
    )!;
    btn.click();

    expect(onImportAudio).toHaveBeenCalledTimes(1);
  });

  it('renders Configure MIDI and triggers MIDI settings only when MIDI setup is available', () => {
    const onConfigureMidi = vi.fn();
    mounted = mount(EmptyState, {
      target,
      props: { onImportAudio: vi.fn(), onConfigureMidi },
    });
    flushSync();

    const btn = Array.from(target.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Configure MIDI',
    )!;
    btn.click();

    expect(onConfigureMidi).toHaveBeenCalledTimes(1);
  });
});
