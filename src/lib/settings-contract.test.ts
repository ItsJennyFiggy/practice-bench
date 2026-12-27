import { describe, expect, it } from 'vitest';
import chordWindowContract from '../../shared/chord-window-contract.json';
import factoryDefaults from '../../shared/factory-defaults.json';
import { CAPTURE_CC_THRESHOLD } from './midi-capture';
import {
  DEFAULT_CHORD_WINDOW_MS,
  DEFAULT_CLICK_SOUND,
  DEFAULT_CUE_VOLUME,
  DEFAULT_TRACK_VOLUME,
  DEFAULT_WAVEFORM_WHEEL_MODE,
  MAX_CHORD_WINDOW_MS,
  MIN_CHORD_WINDOW_MS,
  parseBooleanFlag,
  parseChordWindowMs,
  parseVolume01,
  parseWaveformWheelMode,
} from './settings-contract';
import {
  AudioSettingsStore,
  DEFAULT_MIXER_SETTINGS,
  type AudioSettingsApi,
} from './stores/audio-settings.svelte';
import { SettingsStore, type SettingsStoreApi } from './stores/settings.svelte';
import { DEFAULT_THEME, readStoredTheme, resolveTheme } from './theme';

describe('chord-window contract', () => {
  it('matches the shared chord-window contract the Rust matcher tests enforce', () => {
    expect(MIN_CHORD_WINDOW_MS).toBe(chordWindowContract.minChordWindowMs);
    expect(MAX_CHORD_WINDOW_MS).toBe(chordWindowContract.maxChordWindowMs);
    expect(DEFAULT_CHORD_WINDOW_MS).toBe(
      chordWindowContract.defaultChordWindowMs,
    );
  });
});

describe('factory-defaults contract', () => {
  it('matches the shared factory-defaults contract enforced by Rust and TypeScript', () => {
    expect(Object.keys(factoryDefaults).sort()).toEqual([
      'ccThreshold',
      'chordWindowMs',
      'clickSound',
      'cueMuted',
      'cueVolume',
      'theme',
      'trackMuted',
      'trackVolume',
    ]);

    expect(DEFAULT_TRACK_VOLUME).toBe(factoryDefaults.trackVolume);
    expect(DEFAULT_CUE_VOLUME).toBe(factoryDefaults.cueVolume);
    expect(DEFAULT_CLICK_SOUND).toBe(factoryDefaults.clickSound);
    expect(DEFAULT_CHORD_WINDOW_MS).toBe(factoryDefaults.chordWindowMs);
    expect(CAPTURE_CC_THRESHOLD).toBe(factoryDefaults.ccThreshold);
    expect(DEFAULT_THEME).toBe(factoryDefaults.theme);

    expect(factoryDefaults.chordWindowMs).toBe(
      chordWindowContract.defaultChordWindowMs,
    );

    expect(DEFAULT_MIXER_SETTINGS).toEqual({
      track_volume: factoryDefaults.trackVolume,
      cue_volume: factoryDefaults.cueVolume,
      track_muted: factoryDefaults.trackMuted,
      cue_muted: factoryDefaults.cueMuted,
    });

    const unexpected = (name: string) => async () => {
      throw new Error(`Unexpected ${name} call`);
    };
    const audioApi = {
      setMixer: unexpected('setMixer'),
      setClickSound: unexpected('setClickSound'),
      listAudioOutputDevices: unexpected('listAudioOutputDevices'),
      selectAudioOutputDevice: unexpected('selectAudioOutputDevice'),
    } satisfies AudioSettingsApi;
    const settingsApi = {
      listSettings: unexpected('listSettings'),
      setSetting: unexpected('setSetting'),
      deleteSetting: unexpected('deleteSetting'),
    } satisfies SettingsStoreApi;

    const audioSettings = new AudioSettingsStore(audioApi);
    expect(audioSettings.mixer).toEqual({
      track_volume: factoryDefaults.trackVolume,
      cue_volume: factoryDefaults.cueVolume,
      track_muted: factoryDefaults.trackMuted,
      cue_muted: factoryDefaults.cueMuted,
    });
    expect(audioSettings.clickSound).toBe(factoryDefaults.clickSound);

    const settings = new SettingsStore(settingsApi);
    expect(settings.chordWindowMs).toBe(factoryDefaults.chordWindowMs);
    expect(settings.defaultTrackVolume).toBe(factoryDefaults.trackVolume);
    expect(settings.defaultCueVolume).toBe(factoryDefaults.cueVolume);

    expect(resolveTheme(undefined)).toBe(factoryDefaults.theme);
    expect(resolveTheme(null)).toBe(factoryDefaults.theme);
    expect(readStoredTheme(null)).toBe(factoryDefaults.theme);
  });
});

describe('parseChordWindowMs', () => {
  it('rejects a whitespace-padded value instead of trimming it', () => {
    expect(parseChordWindowMs(' 80 ')).toBeNull();

    // Positive control: the same parser accepts the unpadded value, so the
    // rejection above is strict matching rather than a dead parser.
    expect(parseChordWindowMs('80')).toBe(80);
  });
});

describe('parseBooleanFlag', () => {
  it.each([
    { raw: undefined, expected: null },
    { raw: '', expected: null },
    { raw: 'true', expected: true },
    { raw: 'false', expected: false },
    { raw: 'TRUE', expected: null },
    { raw: 'False', expected: null },
    { raw: ' true ', expected: null },
    { raw: '1', expected: null },
    { raw: '0', expected: null },
    { raw: 'yes', expected: null },
  ])('parses $raw as $expected', ({ raw, expected }) => {
    expect(parseBooleanFlag(raw)).toBe(expected);
  });

  it('round-trips both boolean values through String(value)', () => {
    expect(parseBooleanFlag(String(true))).toBe(true);
    expect(parseBooleanFlag(String(false))).toBe(false);
  });
});

describe('parseWaveformWheelMode', () => {
  it.each([
    { raw: undefined, expected: null },
    { raw: '', expected: null },
    { raw: 'zoom', expected: 'zoom' },
    { raw: 'pan', expected: 'pan' },
    { raw: 'ZOOM', expected: null },
    { raw: 'Pan', expected: null },
    { raw: ' pan ', expected: null },
    { raw: 'scroll', expected: null },
    { raw: 'true', expected: null },
  ])('parses $raw as $expected', ({ raw, expected }) => {
    expect(parseWaveformWheelMode(raw)).toBe(expected);
  });

  it('defaults to zoom mode', () => {
    expect(DEFAULT_WAVEFORM_WHEEL_MODE).toBe('zoom');
  });
});

describe('parseVolume01', () => {
  it.each([
    { raw: undefined, expected: null },
    { raw: '', expected: null },
    { raw: '   ', expected: null },
    { raw: 'abc', expected: null },
    { raw: '0.5.2', expected: null },
    { raw: '-0.2', expected: null },
    { raw: '1.5', expected: null },
    { raw: '2', expected: null },
    { raw: '0x1', expected: null },
    { raw: '1e-1', expected: null },
    { raw: '0', expected: 0 },
    { raw: '1', expected: 1 },
    { raw: '0.82', expected: 0.82 },
    { raw: '0.65', expected: 0.65 },
    { raw: '0.30000000000000004', expected: 0.30000000000000004 },
    { raw: ' 0.5 ', expected: 0.5 },
  ])('parses $raw as $expected', ({ raw, expected }) => {
    expect(parseVolume01(raw)).toBe(expected);
  });

  it('round-trips every slider-stepped gain through String(value)', () => {
    for (let step = 0; step <= 100; step += 1) {
      const value = step / 100;
      expect(parseVolume01(String(value))).toBe(value);
    }
  });
});
