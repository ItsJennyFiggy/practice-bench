import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MidiLearnTarget } from '../midi-learn';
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
    };
    mounted = mount(MidiMapDrawer, {
      target,
      props: {
        activeSongId: 'song-1',
        activeSongTitle: 'Alicia',
        effectiveBindings: makeBindings(),
        bindingsStatus: 'ready',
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the four core practice actions by default', () => {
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
  });

  it('shows binding pills for globally bound actions by default', () => {
    mountDrawer();

    expect(target.querySelector('.bound-count')?.textContent?.trim()).toBe(
      '3 bound',
    );
    expect(
      target.querySelector('[data-midi-action="PlayPause"] .binding-pill')
        ?.textContent,
    ).toContain('Sostenuto (CC66)');
  });

  it('shows + Bind for unbound actions by default', () => {
    mountDrawer();

    expect(
      target.querySelector('[data-midi-action="NextCheckpoint"] .bind-btn')
        ?.textContent,
    ).toContain('+ Bind');
  });

  it('shows a pedal-combo binding pill with its pedal-plus-notes label', () => {
    mountDrawer({
      effectiveBindings: makeBindings({
        NextCheckpoint: {
          origin: 'global',
          trigger: {
            PedalCombo: { controller: 64, threshold: 64, notes: [60, 64] },
          },
          label: 'Sustain (CC64) + C4 + E4',
          globalTrigger: {
            PedalCombo: { controller: 64, threshold: 64, notes: [60, 64] },
          },
          globalLabel: 'Sustain (CC64) + C4 + E4',
        },
      }),
    });

    expect(
      target.querySelector('[data-midi-action="NextCheckpoint"] .binding-pill')
        ?.textContent,
    ).toContain('Sustain (CC64) + C4 + E4');
  });

  it('requests clearing a global binding when Clear is clicked in Global Defaults', () => {
    const { onClearGlobal } = mountDrawer();

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Clear global binding for Play / Pause"]',
      )
      ?.click();
    expect(onClearGlobal).toHaveBeenCalledWith('PlayPause');
  });

  it('requests arming an unbound action in Global Defaults when + Bind is clicked', () => {
    const { onArmAction } = mountDrawer();

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Bind Next checkpoint"]',
      )
      ?.click();
    expect(onArmAction).toHaveBeenCalledWith('NextCheckpoint', 'global');
  });

  it('shows song overrides and disabled defaults when switching to This Song scope', () => {
    const { onScopeChange } = mountDrawer();

    const songTab = target.querySelector<HTMLButtonElement>(
      '#midi-scope-tab-song',
    )!;
    songTab.click();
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
  });

  it('requests disabling an inherited global binding for the active song when Disable is clicked', () => {
    const { onDisableForSong } = mountDrawer({ scope: 'song' });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Disable Play / Pause for this song"]',
      )
      ?.click();
    expect(onDisableForSong).toHaveBeenCalledWith('PlayPause');
  });

  it('requests resetting a song override back to the global default when Reset is clicked', () => {
    const { onResetSongOverride } = mountDrawer({ scope: 'song' });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Reset Previous checkpoint override"]',
      )
      ?.click();
    expect(onResetSongOverride).toHaveBeenCalledWith('PrevCheckpoint');
  });

  it('requests arming a disabled action in This Song scope when its pill is clicked', () => {
    const { onArmAction } = mountDrawer({ scope: 'song' });

    target
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Bind Restart checkpoint for this song"]',
      )
      ?.click();
    expect(onArmAction).toHaveBeenCalledWith('RestartCheckpoint', 'song');
  });

  it('disables the This Song tab when no song is active', () => {
    mountDrawer({ activeSongId: null, activeSongTitle: null, scope: 'song' });

    const globalTab = target.querySelector<HTMLButtonElement>(
      '#midi-scope-tab-global',
    )!;
    const songTab = target.querySelector<HTMLButtonElement>(
      '#midi-scope-tab-song',
    )!;
    expect(globalTab.getAttribute('aria-selected')).toBe('true');
    expect(globalTab.tabIndex).toBe(0);
    expect(songTab.disabled).toBe(true);
    expect(songTab.tabIndex).toBe(-1);
  });

  it('navigates between scope tabs with arrow, Home, and End keys following WAI-ARIA tabs', () => {
    const { onScopeChange } = mountDrawer();

    const globalTab = target.querySelector<HTMLButtonElement>(
      '#midi-scope-tab-global',
    )!;
    const songTab = target.querySelector<HTMLButtonElement>(
      '#midi-scope-tab-song',
    )!;
    const panel = target.querySelector<HTMLElement>('[role="tabpanel"]')!;

    expect(globalTab.getAttribute('aria-controls')).toBe('midi-scope-panel');
    expect(panel.getAttribute('aria-labelledby')).toBe('midi-scope-tab-global');

    globalTab.focus();
    globalTab.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    );
    flushSync();

    expect(onScopeChange).toHaveBeenLastCalledWith('song');
    expect(document.activeElement).toBe(songTab);
    expect(songTab.tabIndex).toBe(0);
    expect(globalTab.tabIndex).toBe(-1);
    expect(panel.getAttribute('aria-labelledby')).toBe('midi-scope-tab-song');

    songTab.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    flushSync();

    expect(onScopeChange).toHaveBeenLastCalledWith('global');
    expect(document.activeElement).toBe(globalTab);

    globalTab.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true }),
    );
    flushSync();

    expect(onScopeChange).toHaveBeenLastCalledWith('song');
    expect(document.activeElement).toBe(songTab);
  });

  it('shows a loading message instead of stale song bindings while song bindings are loading', () => {
    mountDrawer({ scope: 'song', bindingsStatus: 'loading' });

    expect(target.querySelector('.mapping-status')?.textContent?.trim()).toBe(
      'Loading bindings…',
    );
    expect(target.querySelectorAll('.mapping-row')).toHaveLength(0);
    expect(target.querySelector('.override-dot')).toBeNull();
  });

  it('shows an error message instead of stale song bindings when loading song bindings fails', () => {
    mountDrawer({ scope: 'song', bindingsStatus: 'error' });

    expect(target.querySelector('.mapping-status')?.textContent?.trim()).toBe(
      'Unable to load bindings for this song.',
    );
    expect(target.querySelectorAll('.mapping-row')).toHaveLength(0);
  });

  it('moves focus to Cancel when an action is armed and restores focus to its bind button when cancelled', async () => {
    const reactiveProps = $state({
      activeSongId: 'song-1' as string | null,
      activeSongTitle: 'Alicia' as string | null,
      effectiveBindings: makeBindings(),
      bindingsStatus: 'ready' as const,
      armedTarget: null as MidiLearnTarget | null,
      ports: ['Roland FP-60X (USB)'],
      connectionState: { Connected: { port_name: 'Roland FP-60X (USB)' } },
      preferredPort: 'Roland FP-60X (USB)' as string | null,
      monitorEntries: [] as string[],
      scope: 'global' as const,
      onScopeChange: vi.fn(),
      onArmAction: vi.fn((action) => {
        reactiveProps.armedTarget = { scope: 'global', songId: null, action };
      }),
      onCancelArm: vi.fn(() => {
        reactiveProps.armedTarget = null;
      }),
      onClearGlobal: vi.fn(),
      onDisableForSong: vi.fn(),
      onResetSongOverride: vi.fn(),
      onSelectPort: vi.fn(),
      onRefreshPorts: vi.fn(),
    });
    mounted = mount(MidiMapDrawer, { target, props: reactiveProps });
    flushSync();

    const triggerBtn = target.querySelector<HTMLButtonElement>(
      '[data-midi-action="PlayPause"] .row-trigger-btn',
    )!;
    triggerBtn.click();
    flushSync();
    await tick();

    const cancelBtn = target.querySelector<HTMLButtonElement>(
      '[data-midi-action="PlayPause"] .row-cancel-btn',
    )!;
    expect(document.activeElement).toBe(cancelBtn);
    expect(
      target
        .querySelector('[data-midi-action="PlayPause"] .listening-text')
        ?.textContent?.trim(),
    ).toBe('Press key, chord, or pedal + keys…');

    cancelBtn.click();
    flushSync();
    await tick();

    const restoredTrigger = target.querySelector<HTMLButtonElement>(
      '[data-midi-action="PlayPause"] .row-trigger-btn',
    )!;
    expect(reactiveProps.onCancelArm).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(restoredTrigger);
  });

  it('requests cancelling the armed action when switching scope tabs', () => {
    const { onCancelArm } = mountDrawer({
      scope: 'global',
      armedTarget: { scope: 'global', songId: null, action: 'PlayPause' },
    });

    target.querySelector<HTMLButtonElement>('#midi-scope-tab-song')?.click();
    expect(onCancelArm).toHaveBeenCalledTimes(1);
  });

  it('preserves a disconnected preferred MIDI port in the device selector', () => {
    mountDrawer({
      preferredPort: 'Unplugged Synth',
      connectionState: 'Disconnected',
    });

    const select = target.querySelector<HTMLSelectElement>(
      'select[aria-label="MIDI input device"]',
    )!;
    expect(select.value).toBe('Unplugged Synth');
    expect(select.selectedOptions[0]?.textContent).toContain('Disconnected');
  });

  it('requests selecting Auto or a connected MIDI input port from the device selector', () => {
    const { onSelectPort } = mountDrawer();

    const select = target.querySelector<HTMLSelectElement>(
      'select[aria-label="MIDI input device"]',
    )!;
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onSelectPort).toHaveBeenLastCalledWith(null);

    select.value = 'Arturia KeyStep 37';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onSelectPort).toHaveBeenLastCalledWith('Arturia KeyStep 37');
  });

  it('throttles MIDI port refreshes on repeated focus within two seconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const { onRefreshPorts } = mountDrawer();

    const select = target.querySelector<HTMLSelectElement>(
      'select[aria-label="MIDI input device"]',
    )!;
    select.dispatchEvent(new FocusEvent('focus'));
    select.dispatchEvent(new FocusEvent('focus'));
    expect(onRefreshPorts).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2000);
    select.dispatchEvent(new FocusEvent('focus'));
    expect(onRefreshPorts).toHaveBeenCalledTimes(2);
  });

  it('displays the latest two live MIDI monitor entries inside a polite live log region', () => {
    mountDrawer({
      monitorEntries: [
        'Note C3 (Ch 1) vel 80',
        'CC 66 (Ch 1) val 127',
        'Note A0 (Ch 1) vel 94',
      ],
    });

    const logRegion = target.querySelector('.monitor-entries')!;
    expect(logRegion.getAttribute('role')).toBe('log');
    expect(logRegion.getAttribute('aria-live')).toBe('polite');

    const lines = Array.from(target.querySelectorAll('.monitor-text')).map(
      (el) => el.textContent?.trim(),
    );
    expect(lines).toEqual(['Note A0 (Ch 1) vel 94', 'CC 66 (Ch 1) val 127']);
  });
});
