import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EmptyState from './EmptyState.svelte';

describe('EmptyState', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountEmptyState(
    props: Partial<ComponentProps<typeof EmptyState>> = {},
  ) {
    const onImportAudio = vi.fn();
    mounted = mount(EmptyState, {
      target,
      props: {
        onImportAudio,
        ...props,
      },
    });
    flushSync();
    return { onImportAudio };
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

  it('shows terse studio copy in the empty workspace', () => {
    mountEmptyState();

    expect(target.textContent).toContain('Drop audio files to start');
    expect(target.textContent).toContain('FLAC, MP3, or WAV');
    expect(target.textContent).not.toContain('read-only in place');
  });

  it('starts audio import when clicking the import button', () => {
    const { onImportAudio } = mountEmptyState();

    target.querySelector<HTMLButtonElement>('.import-primary-btn')?.click();
    expect(onImportAudio).toHaveBeenCalledTimes(1);
  });

  it('omits the MIDI setup button when MIDI configuration is unavailable', () => {
    mountEmptyState();
    expect(target.querySelector('.midi-secondary-btn')).toBeNull();
  });

  it('opens MIDI setup when clicking the optional configure MIDI button', () => {
    const onConfigureMidi = vi.fn();
    mountEmptyState({ onConfigureMidi });

    target.querySelector<HTMLButtonElement>('.midi-secondary-btn')?.click();
    expect(onConfigureMidi).toHaveBeenCalledTimes(1);
  });

  it('highlights the dropzone while files are dragged over it', () => {
    mountEmptyState({ isDragOver: true });

    expect(
      target
        .querySelector('.empty-dropzone')
        ?.classList.contains('is-drag-over'),
    ).toBe(true);
  });
});
