import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EffectiveMidiBinding } from '../stores/midi-bindings.svelte';
import MidiMapDrawer from './MidiMapDrawer.svelte';

function makeBindings(
  overrides: Partial<
    Record<EffectiveMidiBinding['action'], Partial<EffectiveMidiBinding>>
  > = {},
): EffectiveMidiBinding[] {
  const defaults: EffectiveMidiBinding[] = [
    {
      action: 'PlayPause',
      origin: 'global',
      trigger: { ControlChange: { controller: 66, threshold: 64 } },
      label: 'Sostenuto (CC66)',
      globalTrigger: { ControlChange: { controller: 66, threshold: 64 } },
      globalLabel: 'Sostenuto (CC66)',
      songOverride: null,
    },
    {
      action: 'PrevCheckpoint',
      origin: 'override',
      trigger: { Chord: [21, 23] },
      label: 'A0 + B0',
      globalTrigger: { Note: 21 },
      globalLabel: 'A0',
      songOverride: {
        id: 'ov-1',
        song_id: 'song-1',
        action: 'PrevCheckpoint',
        trigger_spec: 'chord:21+23',
        disabled: false,
      },
    },
    {
      action: 'RestartCheckpoint',
      origin: 'disabled',
      trigger: null,
      label: null,
      globalTrigger: { Note: 22 },
      globalLabel: 'A#0',
      songOverride: {
        id: 'ov-2',
        song_id: 'song-1',
        action: 'RestartCheckpoint',
        trigger_spec: null,
        disabled: true,
      },
    },
    {
      action: 'NextCheckpoint',
      origin: 'unbound',
      trigger: null,
      label: null,
      globalTrigger: null,
      globalLabel: null,
      songOverride: null,
    },
  ];
  return defaults.map((entry) => ({
    ...entry,
    ...(overrides[entry.action] ?? {}),
  }));
}

describe('MidiMapDrawer', () => {
  let target: HTMLElement;
  let mounted: ReturnType<typeof mount> | null = null;

  function mountDrawer(
    props: Partial<ComponentProps<typeof MidiMapDrawer>> = {},
  ) {
    const callbacks = {
      onScopeChange: vi.fn(),
      onArmAction: vi.fn(),
      onCancelArm: vi.fn(),
      onClearGlobal: vi.fn(),
      onDisableForSong: vi.fn(),
      onResetSongOverride: vi.fn(),
      onSelectPort: vi.fn(),
      onRefreshPorts: vi.fn(),
      onClearMonitor: vi.fn(),
    };
    mounted = mount(MidiMapDrawer, {
      target,
      props: {
        activeSongId: 'song-1',
        activeSongTitle: 'Alicia',
        effectiveBindings: makeBindings(),
        armedTarget: null,
        ports: ['Roland FP-60X (USB)', 'Arturia KeyStep 37'],
        connectionState: { Connected: { port_name: 'Roland FP-60X (USB)' } },
        preferredPort: 'Roland FP-60X (USB)',
        monitorEntries: ['CC 66 (Ch 1) val 127', 'Note A0 (Ch 1) vel 94'],
        ...callbacks,
        ...props,
      },
    });
    flushSync();
    return callbacks;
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

  it('shows the four core practice actions and global binding pills by default', () => {
    mountDrawer();

    const rows = Array.from(target.querySelectorAll('.mapping-row'));
    expect(rows).toHaveLength(4);
    expect(
      rows.map((row) => row.querySelector('.action-name')?.textContent?.trim()),
    ).toEqual([
      'Play / Pause',
      'Previous checkpoint',
      'Restart checkpoint',
      'Next checkpoint',
    ]);
    expect(target.querySelector('.bound-count')?.textContent?.trim()).toBe(
      '3 bound',
    );
    expect(
      target.querySelector('[data-midi-action="PlayPause"] .binding-pill')
        ?.textContent,
    ).toContain('Sostenuto (CC66)');
    expect(
      target.querySelector('[data-midi-action="NextCheckpoint"] .bind-btn')
        ?.textContent,
    ).toContain('+ Bind');
  });

  it('clears a global binding and arms an unbound action from Global Defaults', () => {
    const { onClearGlobal, onArmAction } = mountDrawer();

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Clear global binding for Play / Pause"]',
      )
      ?.click();
    expect(onClearGlobal).toHaveBeenCalledWith('PlayPause');

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Bind Next checkpoint"]',
      )
      ?.click();
    expect(onArmAction).toHaveBeenCalledWith('NextCheckpoint', 'global');
  });

  it('switches to This Song scope to show song overrides, disable inherited defaults, and reset overrides', () => {
    const {
      onScopeChange,
      onDisableForSong,
      onResetSongOverride,
      onArmAction,
    } = mountDrawer();

    const songTab = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
    ).find((tab) => tab.textContent?.includes('This Song (Alicia)'));
    songTab?.click();
    flushSync();

    expect(onScopeChange).toHaveBeenCalledWith('song');
    expect(target.querySelector('.bound-count')?.textContent?.trim()).toBe(
      '2 bound',
    );
    expect(
      target.querySelector('[data-midi-action="PrevCheckpoint"] .binding-pill')
        ?.textContent,
    ).toContain('A0 + B0');
    expect(
      target.querySelector(
        '[data-midi-action="RestartCheckpoint"] .disabled-pill',
      )?.textContent,
    ).toContain('Disabled for song');

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Disable Play / Pause for this song"]',
      )
      ?.click();
    expect(onDisableForSong).toHaveBeenCalledWith('PlayPause');

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Reset Previous checkpoint override"]',
      )
      ?.click();
    expect(onResetSongOverride).toHaveBeenCalledWith('PrevCheckpoint');

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Bind Restart checkpoint for this song"]',
      )
      ?.click();
    expect(onArmAction).toHaveBeenCalledWith('RestartCheckpoint', 'song');
  });

  it('disables the This Song tab when no song is active', () => {
    mountDrawer({ activeSongId: null, activeSongTitle: null, scope: 'song' });

    const tabs = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
    );
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    expect(tabs[1]?.disabled).toBe(true);
  });

  it('shows listening state for an armed action and cancels when Cancel is clicked or scope changes', () => {
    const { onCancelArm } = mountDrawer({
      scope: 'global',
      armedTarget: { scope: 'global', songId: null, action: 'PlayPause' },
    });

    const armedRow = target.querySelector('[data-midi-action="PlayPause"]');
    expect(armedRow?.classList.contains('is-armed')).toBe(true);
    expect(
      armedRow?.querySelector('.listening-text')?.textContent?.trim(),
    ).toBe('Press key, chord, or pedal…');

    armedRow?.querySelector<HTMLButtonElement>('.row-text-btn')?.click();
    expect(onCancelArm).toHaveBeenCalledTimes(1);

    const songTab = Array.from(
      target.querySelectorAll<HTMLButtonElement>('button[role="tab"]'),
    ).find((tab) => tab.textContent?.includes('This Song'));
    songTab?.click();
    expect(onCancelArm).toHaveBeenCalledTimes(2);
  });

  it('selects MIDI input ports, preserves disconnected preferred ports, and refreshes on focus', () => {
    const { onSelectPort, onRefreshPorts } = mountDrawer({
      preferredPort: 'Unplugged Synth',
      connectionState: 'Disconnected',
    });

    const select = target.querySelector<HTMLSelectElement>(
      'select[aria-label="MIDI input device"]',
    )!;
    expect(select.value).toBe('Unplugged Synth');
    expect(select.selectedOptions[0]?.textContent).toContain('Disconnected');

    select.dispatchEvent(new FocusEvent('focus'));
    expect(onRefreshPorts).toHaveBeenCalledTimes(1);

    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onSelectPort).toHaveBeenCalledWith(null);

    select.value = 'Arturia KeyStep 37';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onSelectPort).toHaveBeenCalledWith('Arturia KeyStep 37');
  });

  it('displays the latest two live MIDI monitor entries and clears them on request', () => {
    const { onClearMonitor } = mountDrawer({
      monitorEntries: [
        'Note C3 (Ch 1) vel 80',
        'CC 66 (Ch 1) val 127',
        'Note A0 (Ch 1) vel 94',
      ],
    });

    const lines = Array.from(target.querySelectorAll('.monitor-text')).map(
      (el) => el.textContent?.trim(),
    );
    expect(lines).toEqual(['Note A0 (Ch 1) vel 94', 'CC 66 (Ch 1) val 127']);

    target.querySelector<HTMLButtonElement>('.monitor-clear-btn')?.click();
    expect(onClearMonitor).toHaveBeenCalledTimes(1);
  });
});
