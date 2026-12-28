import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Song, Track } from '../src/lib/api';
import { installTauriMock } from './tauri-mock';

interface InvokeResult {
  ok: boolean;
  value?: unknown;
  error?: { code?: string; message?: string };
}

async function invokeMock(
  page: Page,
  cmd: string,
  args: Record<string, unknown>,
): Promise<InvokeResult> {
  return page.evaluate(
    async ({ cmd, args }) => {
      const internals = (
        window as unknown as {
          __TAURI_INTERNALS__: {
            invoke: (
              cmd: string,
              args: Record<string, unknown>,
            ) => Promise<unknown>;
          };
        }
      ).__TAURI_INTERNALS__;
      try {
        return { ok: true, value: await internals.invoke(cmd, args) };
      } catch (error) {
        return {
          ok: false,
          error: error as { code?: string; message?: string },
        };
      }
    },
    { cmd, args },
  );
}

function seedSongWithTrack(): { song: Song; track: Track } {
  const now = Date.now();
  const song: Song = {
    id: 'song-seed-1',
    title: 'Autumn Leaves',
    active_track_id: 'track-seed-1',
    created_at: now,
    updated_at: now,
  };
  const track: Track = {
    id: 'track-seed-1',
    song_id: song.id,
    label: 'Original',
    file_path: '/music/autumn-leaves-original.flac',
    file_size: 2_048_000,
    fingerprint: 'fp-seed-1',
    default_bpm: 120,
    volume_override: null,
    tempo_ratio: null,
    pitch_semitones: null,
    fine_tune_cents: null,
    loop_start_ms: null,
    loop_end_ms: null,
    loop_repeat_mode: null,
    loop_gap_ms: null,
    loop_count_in_beats: null,
    ramp_start_ratio: null,
    ramp_target_ratio: null,
    ramp_step_ratio: null,
    ramp_repeats_per_step: null,
    ramp_bump_mode: null,
    ramp_completion_mode: null,
    sort_order: 0,
    created_at: now,
    updated_at: now,
  };
  return { song, track };
}

async function installSeededMock(
  page: Page,
): Promise<{ song: Song; track: Track }> {
  const { song, track } = seedSongWithTrack();
  await installTauriMock(page, { songs: [song], tracks: [track] });
  await page.goto('/');
  return { song, track };
}

test('set_track_volume_override accepts boundary values and rejects out-of-range or non-finite input', async ({
  page,
}) => {
  const { track } = await installSeededMock(page);

  for (const accepted of [0, 0.5, 1, null]) {
    const result = await invokeMock(page, 'set_track_volume_override', {
      trackId: track.id,
      volumeOverride: accepted,
    });
    expect(result.ok, `expected ${accepted} to be accepted`).toBe(true);
  }

  for (const rejected of [-0.1, 1.1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const result = await invokeMock(page, 'set_track_volume_override', {
      trackId: track.id,
      volumeOverride: rejected,
    });
    expect(result.ok, `expected ${rejected} to be rejected`).toBe(false);
    expect(result.error?.code).toBe('invalid_input');
  }
});

test('update_track_dsp accepts boundary values and rejects out-of-range, non-integer, or non-finite input', async ({
  page,
}) => {
  const { track } = await installSeededMock(page);

  for (const accepted of [
    { tempoRatio: 0.3, pitchSemitones: -12, fineTuneCents: -50 },
    { tempoRatio: 1.0, pitchSemitones: 0, fineTuneCents: 0 },
    { tempoRatio: 1.5, pitchSemitones: 12, fineTuneCents: 50 },
    { tempoRatio: null, pitchSemitones: null, fineTuneCents: null },
  ]) {
    const result = await invokeMock(page, 'update_track_dsp', {
      trackId: track.id,
      ...accepted,
    });
    expect(
      result.ok,
      `expected ${JSON.stringify(accepted)} to be accepted`,
    ).toBe(true);
    const updated = result.value as Track;
    expect(updated.tempo_ratio).toBe(accepted.tempoRatio);
    expect(updated.pitch_semitones).toBe(accepted.pitchSemitones);
    expect(updated.fine_tune_cents).toBe(accepted.fineTuneCents);
  }

  const seeded = await invokeMock(page, 'update_track_dsp', {
    trackId: track.id,
    tempoRatio: 0.8,
    pitchSemitones: -2,
    fineTuneCents: 15,
  });
  expect(seeded.ok).toBe(true);

  for (const rejected of [
    { tempoRatio: 0.29, pitchSemitones: null, fineTuneCents: null },
    { tempoRatio: 1.51, pitchSemitones: null, fineTuneCents: null },
    { tempoRatio: Number.NaN, pitchSemitones: null, fineTuneCents: null },
    {
      tempoRatio: Number.POSITIVE_INFINITY,
      pitchSemitones: null,
      fineTuneCents: null,
    },
    { tempoRatio: null, pitchSemitones: -13, fineTuneCents: null },
    { tempoRatio: null, pitchSemitones: 13, fineTuneCents: null },
    { tempoRatio: null, pitchSemitones: 1.5, fineTuneCents: null },
    { tempoRatio: null, pitchSemitones: null, fineTuneCents: -51 },
    { tempoRatio: null, pitchSemitones: null, fineTuneCents: 51 },
    { tempoRatio: null, pitchSemitones: null, fineTuneCents: 0.5 },
  ]) {
    const result = await invokeMock(page, 'update_track_dsp', {
      trackId: track.id,
      ...rejected,
    });
    expect(
      result.ok,
      `expected ${JSON.stringify(rejected)} to be rejected`,
    ).toBe(false);
    expect(result.error?.code).toBe('invalid_input');
  }

  const persisted = await invokeMock(page, 'get_track', { trackId: track.id });
  expect(persisted.ok).toBe(true);
  const current = persisted.value as Track;
  expect(current.tempo_ratio).toBe(0.8);
  expect(current.pitch_semitones).toBe(-2);
  expect(current.fine_tune_cents).toBe(15);
});

test('update_track_loop accepts boundary values, clears fields, and rejects invalid bounds or settings', async ({
  page,
}) => {
  const { track } = await installSeededMock(page);

  for (const accepted of [
    {
      startMs: 0,
      endMs: 500,
      settings: { repeat_mode: 'seamless', gap_ms: 500, count_in_beats: 1 },
    },
    {
      startMs: 10_000,
      endMs: 42_000,
      settings: { repeat_mode: 'count_in', gap_ms: 5000, count_in_beats: 16 },
    },
    {
      startMs: null,
      endMs: null,
      settings: { repeat_mode: 'gap', gap_ms: 1500, count_in_beats: 4 },
    },
    { startMs: null, endMs: null, settings: null },
  ]) {
    const result = await invokeMock(page, 'update_track_loop', {
      trackId: track.id,
      ...accepted,
    });
    expect(
      result.ok,
      `expected ${JSON.stringify(accepted)} to be accepted`,
    ).toBe(true);
    const updated = result.value as Track;
    expect(updated.loop_start_ms).toBe(accepted.startMs);
    expect(updated.loop_end_ms).toBe(accepted.endMs);
    expect(updated.loop_repeat_mode).toBe(
      accepted.settings?.repeat_mode ?? null,
    );
    expect(updated.loop_gap_ms).toBe(accepted.settings?.gap_ms ?? null);
    expect(updated.loop_count_in_beats).toBe(
      accepted.settings?.count_in_beats ?? null,
    );
  }

  const seeded = await invokeMock(page, 'update_track_loop', {
    trackId: track.id,
    startMs: 1_000,
    endMs: 6_000,
    settings: { repeat_mode: 'gap', gap_ms: 2000, count_in_beats: 4 },
  });
  expect(seeded.ok).toBe(true);

  for (const rejected of [
    { startMs: 1_000, endMs: null, settings: null },
    { startMs: null, endMs: 2_000, settings: null },
    { startMs: 1_000, endMs: 1_499, settings: null },
    { startMs: 2_000, endMs: 2_000, settings: null },
    { startMs: 2_000, endMs: 1_000, settings: null },
    {
      startMs: null,
      endMs: null,
      settings: { repeat_mode: 'gap', gap_ms: 499, count_in_beats: 4 },
    },
    {
      startMs: null,
      endMs: null,
      settings: { repeat_mode: 'gap', gap_ms: 5001, count_in_beats: 4 },
    },
    {
      startMs: null,
      endMs: null,
      settings: { repeat_mode: 'count_in', gap_ms: 1500, count_in_beats: 0 },
    },
    {
      startMs: null,
      endMs: null,
      settings: { repeat_mode: 'count_in', gap_ms: 1500, count_in_beats: 17 },
    },
  ]) {
    const result = await invokeMock(page, 'update_track_loop', {
      trackId: track.id,
      ...rejected,
    });
    expect(
      result.ok,
      `expected ${JSON.stringify(rejected)} to be rejected`,
    ).toBe(false);
    expect(result.error?.code).toBe('invalid_input');
  }

  // Serde arg-deserialization rejections (negative u64, unknown enum string)
  // surface as `internal` over real Tauri IPC, so assert rejection only.
  for (const rejected of [
    { startMs: -1, endMs: 1_000, settings: null },
    {
      startMs: null,
      endMs: null,
      settings: { repeat_mode: 'bogus', gap_ms: 1500, count_in_beats: 4 },
    },
  ]) {
    const result = await invokeMock(page, 'update_track_loop', {
      trackId: track.id,
      ...rejected,
    });
    expect(
      result.ok,
      `expected ${JSON.stringify(rejected)} to be rejected`,
    ).toBe(false);
  }

  const persisted = await invokeMock(page, 'get_track', { trackId: track.id });
  expect(persisted.ok).toBe(true);
  const current = persisted.value as Track;
  expect(current.loop_start_ms).toBe(1_000);
  expect(current.loop_end_ms).toBe(6_000);
  expect(current.loop_repeat_mode).toBe('gap');
  expect(current.loop_gap_ms).toBe(2000);
  expect(current.loop_count_in_beats).toBe(4);
});

test('update_track_speed_ramp accepts boundary configs, clears fields, and rejects invalid input', async ({
  page,
}) => {
  const { track } = await installSeededMock(page);

  for (const config of [
    {
      start_ratio: 0.3,
      target_ratio: 1.5,
      step_ratio: 0.01,
      repeats_per_step: 1,
      bump_mode: 'seamless',
      completion_mode: 'hold_tempo',
    },
    {
      start_ratio: 0.7,
      target_ratio: 1.0,
      step_ratio: 0.5,
      repeats_per_step: 20,
      bump_mode: 'count_in',
      completion_mode: 'restart_cycle',
    },
    null,
  ]) {
    const result = await invokeMock(page, 'update_track_speed_ramp', {
      trackId: track.id,
      config,
    });
    expect(result.ok, `expected ${JSON.stringify(config)} to be accepted`).toBe(
      true,
    );
    const updated = result.value as Track;
    expect(updated.ramp_start_ratio).toBe(config?.start_ratio ?? null);
    expect(updated.ramp_target_ratio).toBe(config?.target_ratio ?? null);
    expect(updated.ramp_step_ratio).toBe(config?.step_ratio ?? null);
    expect(updated.ramp_repeats_per_step).toBe(
      config?.repeats_per_step ?? null,
    );
    expect(updated.ramp_bump_mode).toBe(config?.bump_mode ?? null);
    expect(updated.ramp_completion_mode).toBe(config?.completion_mode ?? null);
  }

  const validSeed = {
    start_ratio: 0.7,
    target_ratio: 1.0,
    step_ratio: 0.05,
    repeats_per_step: 2,
    bump_mode: 'count_in',
    completion_mode: 'stop_playback',
  };
  expect(
    (
      await invokeMock(page, 'update_track_speed_ramp', {
        trackId: track.id,
        config: validSeed,
      })
    ).ok,
  ).toBe(true);

  for (const rejected of [
    { ...validSeed, start_ratio: 0.29 },
    { ...validSeed, target_ratio: 1.51 },
    { ...validSeed, start_ratio: 1.0, target_ratio: 1.0 },
    { ...validSeed, start_ratio: 1.1, target_ratio: 1.0 },
    { ...validSeed, step_ratio: 0.009 },
    { ...validSeed, step_ratio: 0.51 },
    { ...validSeed, repeats_per_step: 0 },
    { ...validSeed, repeats_per_step: 21 },
  ]) {
    const result = await invokeMock(page, 'update_track_speed_ramp', {
      trackId: track.id,
      config: rejected,
    });
    expect(
      result.ok,
      `expected ${JSON.stringify(rejected)} to be rejected`,
    ).toBe(false);
    expect(result.error?.code).toBe('invalid_input');
  }

  // Serde arg-deserialization rejections (non-finite f64, fractional u32,
  // unknown enum strings) surface as `internal` over real Tauri IPC, so
  // assert rejection only.
  for (const rejected of [
    { ...validSeed, start_ratio: Number.NaN },
    { ...validSeed, target_ratio: Number.POSITIVE_INFINITY },
    { ...validSeed, repeats_per_step: 2.5 },
    { ...validSeed, bump_mode: 'bogus' },
    { ...validSeed, completion_mode: 'bogus' },
  ]) {
    const result = await invokeMock(page, 'update_track_speed_ramp', {
      trackId: track.id,
      config: rejected,
    });
    expect(
      result.ok,
      `expected ${JSON.stringify(rejected)} to be rejected`,
    ).toBe(false);
  }

  const persisted = await invokeMock(page, 'get_track', { trackId: track.id });
  expect(persisted.ok).toBe(true);
  const current = persisted.value as Track;
  expect(current.ramp_start_ratio).toBe(0.7);
  expect(current.ramp_target_ratio).toBe(1.0);
  expect(current.ramp_step_ratio).toBe(0.05);
  expect(current.ramp_repeats_per_step).toBe(2);
  expect(current.ramp_bump_mode).toBe('count_in');
  expect(current.ramp_completion_mode).toBe('stop_playback');
});

test('set_track_default_bpm accepts positive finite values and rejects zero, negative, and non-finite input', async ({
  page,
}) => {
  const { track } = await installSeededMock(page);

  for (const accepted of [0.1, 120, 999, null]) {
    const result = await invokeMock(page, 'set_track_default_bpm', {
      trackId: track.id,
      defaultBpm: accepted,
    });
    expect(result.ok, `expected ${accepted} to be accepted`).toBe(true);
  }

  for (const rejected of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const result = await invokeMock(page, 'set_track_default_bpm', {
      trackId: track.id,
      defaultBpm: rejected,
    });
    expect(result.ok, `expected ${rejected} to be rejected`).toBe(false);
    expect(result.error?.code).toBe('invalid_input');
  }
});

const INVALID_CHECKPOINT_CASES: Array<{
  label: string;
  args: Record<string, unknown>;
}> = [
  {
    label: 'blank name',
    args: { name: '   ', timestampMs: 0, countInBeats: 0 },
  },
  {
    label: 'zero bpm',
    args: { name: 'A', timestampMs: 0, bpmOverride: 0, countInBeats: 0 },
  },
  {
    label: 'infinite bpm',
    args: {
      name: 'A',
      timestampMs: 0,
      bpmOverride: Number.POSITIVE_INFINITY,
      countInBeats: 0,
    },
  },
  {
    label: 'count-in above max',
    args: { name: 'A', timestampMs: 0, countInBeats: 65 },
  },
  {
    label: 'negative count-in',
    args: { name: 'A', timestampMs: 0, countInBeats: -1 },
  },
  {
    label: 'non-numeric count-in (null)',
    args: { name: 'A', timestampMs: 0, countInBeats: null },
  },
  {
    label: 'non-numeric count-in (boolean)',
    args: { name: 'A', timestampMs: 0, countInBeats: true },
  },
  {
    label: 'negative timestamp',
    args: { name: 'A', timestampMs: -1, countInBeats: 0 },
  },
  {
    label: 'non-finite timestamp',
    args: { name: 'A', timestampMs: Number.NaN, countInBeats: 0 },
  },
  {
    label: 'fractional timestamp',
    args: { name: 'A', timestampMs: 12.5, countInBeats: 0 },
  },
  {
    label: 'non-numeric timestamp (string)',
    args: { name: 'A', timestampMs: '0', countInBeats: 0 },
  },
];

test('import_track_as_song and add_version reject invalid defaultBpm and explicit blank names', async ({
  page,
}) => {
  const { song } = await installSeededMock(page);

  for (const rejected of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const importResult = await invokeMock(page, 'import_track_as_song', {
      path: '/music/new-tune.wav',
      defaultBpm: rejected,
    });
    expect(importResult.ok, `import: expected ${rejected} to be rejected`).toBe(
      false,
    );
    expect(importResult.error?.code).toBe('invalid_input');

    const versionResult = await invokeMock(page, 'add_version', {
      songId: song.id,
      path: '/music/new-tune.wav',
      defaultBpm: rejected,
    });
    expect(
      versionResult.ok,
      `add_version: expected ${rejected} to be rejected`,
    ).toBe(false);
    expect(versionResult.error?.code).toBe('invalid_input');
  }

  for (const blank of ['', '   ']) {
    const blankTitle = await invokeMock(page, 'import_track_as_song', {
      path: '/music/new-tune.wav',
      title: blank,
    });
    expect(
      blankTitle.ok,
      `import title: expected ${JSON.stringify(blank)} to be rejected`,
    ).toBe(false);
    expect(blankTitle.error?.code).toBe('invalid_input');

    const blankImportLabel = await invokeMock(page, 'import_track_as_song', {
      path: '/music/new-tune.wav',
      label: blank,
    });
    expect(
      blankImportLabel.ok,
      `import label: expected ${JSON.stringify(blank)} to be rejected`,
    ).toBe(false);
    expect(blankImportLabel.error?.code).toBe('invalid_input');

    const blankVersionLabel = await invokeMock(page, 'add_version', {
      songId: song.id,
      path: '/music/new-tune.wav',
      label: blank,
    });
    expect(
      blankVersionLabel.ok,
      `add_version label: expected ${JSON.stringify(blank)} to be rejected`,
    ).toBe(false);
    expect(blankVersionLabel.error?.code).toBe('invalid_input');
  }

  const acceptedImport = await invokeMock(page, 'import_track_as_song', {
    path: '/music/new-tune.wav',
    defaultBpm: 128,
  });
  expect(acceptedImport.ok).toBe(true);

  const acceptedVersion = await invokeMock(page, 'add_version', {
    songId: song.id,
    path: '/music/alt-take.wav',
    label: '  Alt Take  ',
    defaultBpm: 110,
  });
  expect(acceptedVersion.ok).toBe(true);
  expect((acceptedVersion.value as { label: string }).label).toBe('Alt Take');
});

test('rename_song and rename_track reject blank titles and labels', async ({
  page,
}) => {
  const { song, track } = await installSeededMock(page);

  for (const blank of ['', '   ']) {
    const songResult = await invokeMock(page, 'rename_song', {
      songId: song.id,
      newTitle: blank,
    });
    expect(
      songResult.ok,
      `rename_song: expected ${JSON.stringify(blank)} to be rejected`,
    ).toBe(false);
    expect(songResult.error?.code).toBe('invalid_input');

    const trackResult = await invokeMock(page, 'rename_track', {
      trackId: track.id,
      newLabel: blank,
    });
    expect(
      trackResult.ok,
      `rename_track: expected ${JSON.stringify(blank)} to be rejected`,
    ).toBe(false);
    expect(trackResult.error?.code).toBe('invalid_input');
  }

  const acceptedSong = await invokeMock(page, 'rename_song', {
    songId: song.id,
    newTitle: '  Autumn Leaves Trio  ',
  });
  expect(acceptedSong.ok).toBe(true);
  expect((acceptedSong.value as { title: string }).title).toBe(
    'Autumn Leaves Trio',
  );

  const acceptedTrack = await invokeMock(page, 'rename_track', {
    trackId: track.id,
    newLabel: '  Slow Take  ',
  });
  expect(acceptedTrack.ok).toBe(true);
  expect((acceptedTrack.value as { label: string }).label).toBe('Slow Take');
});

test('add_checkpoint accepts boundary count-in and timestamp values', async ({
  page,
}) => {
  const { track } = await installSeededMock(page);

  const minBoundary = await invokeMock(page, 'add_checkpoint', {
    trackId: track.id,
    name: 'Intro',
    timestampMs: 0,
    bpmOverride: null,
    countInBeats: 0,
    cueDuringPlayback: false,
  });
  expect(minBoundary.ok).toBe(true);

  const maxBoundary = await invokeMock(page, 'add_checkpoint', {
    trackId: track.id,
    name: 'Outro',
    timestampMs: 180_000,
    bpmOverride: 132,
    countInBeats: 64,
    cueDuringPlayback: true,
  });
  expect(maxBoundary.ok).toBe(true);
  expect((maxBoundary.value as { count_in_beats: number }).count_in_beats).toBe(
    64,
  );
});

test('add_checkpoint rejects blank names, invalid bpm, out-of-range count-in, and invalid timestamps', async ({
  page,
}) => {
  const { track } = await installSeededMock(page);

  for (const { label, args } of INVALID_CHECKPOINT_CASES) {
    const result = await invokeMock(page, 'add_checkpoint', {
      trackId: track.id,
      bpmOverride: null,
      cueDuringPlayback: false,
      ...args,
    });
    expect(result.ok, `expected ${label} to be rejected`).toBe(false);
    expect(result.error?.code, `expected ${label} to be invalid_input`).toBe(
      'invalid_input',
    );
  }
});

test('update_checkpoint enforces the same validation as add_checkpoint and leaves state unchanged on failure', async ({
  page,
}) => {
  const { track } = await installSeededMock(page);

  const created = await invokeMock(page, 'add_checkpoint', {
    trackId: track.id,
    name: 'Intro',
    timestampMs: 0,
    bpmOverride: null,
    countInBeats: 0,
    cueDuringPlayback: false,
  });
  expect(created.ok).toBe(true);
  const checkpointId = (created.value as { id: string }).id;

  const accepted = await invokeMock(page, 'update_checkpoint', {
    checkpointId,
    name: 'Intro (rehearsal)',
    timestampMs: 5_000,
    bpmOverride: 96,
    countInBeats: 4,
    cueDuringPlayback: true,
  });
  expect(accepted.ok).toBe(true);
  const expectedCheckpoint = accepted.value;

  for (const { label, args } of INVALID_CHECKPOINT_CASES) {
    const rejected = await invokeMock(page, 'update_checkpoint', {
      checkpointId,
      bpmOverride: null,
      cueDuringPlayback: false,
      ...args,
    });
    expect(rejected.ok, `expected ${label} to be rejected`).toBe(false);
    expect(rejected.error?.code, `expected ${label} to be invalid_input`).toBe(
      'invalid_input',
    );

    const listed = await invokeMock(page, 'list_checkpoints', {
      trackId: track.id,
    });
    expect(listed.ok).toBe(true);
    expect(listed.value, `expected state unchanged after ${label}`).toEqual([
      expectedCheckpoint,
    ]);
  }
});

test('set_midi_chord_window accepts 0..=500 and rejects out-of-range or non-integer values', async ({
  page,
}) => {
  await installSeededMock(page);

  for (const accepted of [0, 80, 500]) {
    const result = await invokeMock(page, 'set_midi_chord_window', {
      windowMs: accepted,
    });
    expect(result.ok, `expected ${accepted} to be accepted`).toBe(true);
  }

  for (const rejected of [-1, 501, 80.5, Number.NaN, null, '', false, '80']) {
    const result = await invokeMock(page, 'set_midi_chord_window', {
      windowMs: rejected,
    });
    expect(
      result.ok,
      `expected ${JSON.stringify(rejected)} to be rejected`,
    ).toBe(false);
    expect(result.error?.code).toBe('invalid_input');
  }
});

test('upsert_global_midi_binding accepts valid trigger specs and rejects malformed ones', async ({
  page,
}) => {
  await installSeededMock(page);

  const validSpecs = [
    '{"Note":60}',
    '{"Note":0}',
    '{"Note":127}',
    '{"Chord":[21,23]}',
    '{"Chord":[23,21,23]}',
    '{"ControlChange":{"controller":66,"threshold":64}}',
    '{"ControlChange":{"controller":0,"threshold":1}}',
    '{"ControlChange":{"controller":127,"threshold":127}}',
    '{"PedalCombo":{"controller":64,"threshold":64,"notes":[60]}}',
    '{"PedalCombo":{"controller":0,"threshold":1,"notes":[0]}}',
    '{"PedalCombo":{"controller":127,"threshold":127,"notes":[127]}}',
    '{"PedalCombo":{"controller":64,"threshold":64,"notes":[64,60,64]}}',
  ];
  for (const spec of validSpecs) {
    const result = await invokeMock(page, 'upsert_global_midi_binding', {
      action: 'PlayPause',
      triggerSpec: spec,
    });
    expect(result.ok, `expected ${spec} to be accepted`).toBe(true);
  }

  const invalidSpecs = [
    'not json',
    '{"Note":128}',
    '{"Note":-1}',
    '{"Note":60.5}',
    '{"Chord":[60]}',
    '{"Chord":[60,60]}',
    '{"Chord":[60,128]}',
    '{"Chord":[]}',
    '{"ControlChange":{"controller":66,"threshold":0}}',
    '{"ControlChange":{"controller":128,"threshold":64}}',
    '{"ControlChange":{"controller":66,"threshold":128}}',
    '{"ControlChange":{"controller":66}}',
    '{"PedalCombo":{"controller":64,"threshold":64,"notes":[]}}',
    '{"PedalCombo":{"controller":128,"threshold":64,"notes":[60]}}',
    '{"PedalCombo":{"controller":64,"threshold":0,"notes":[60]}}',
    '{"PedalCombo":{"controller":64,"threshold":128,"notes":[60]}}',
    '{"PedalCombo":{"controller":64,"threshold":64,"notes":[60,128]}}',
    '{"PedalCombo":{"controller":64,"threshold":64,"notes":[-1]}}',
    '{"PedalCombo":{"controller":64,"threshold":64}}',
    '{"PedalCombo":{"controller":64,"threshold":64,"notes":[60],"extra":1}}',
    '{"Bogus":1}',
    '{"Note":60,"Chord":[21,23]}',
    '42',
    'null',
  ];
  for (const spec of invalidSpecs) {
    const result = await invokeMock(page, 'upsert_global_midi_binding', {
      action: 'PlayPause',
      triggerSpec: spec,
    });
    expect(result.ok, `expected ${spec} to be rejected`).toBe(false);
    expect(result.error?.code).toBe('invalid_input');
  }
});

test('upsert_song_midi_override validates trigger specs and rejects mismatched disabled combinations', async ({
  page,
}) => {
  const { song } = await installSeededMock(page);

  const valid = await invokeMock(page, 'upsert_song_midi_override', {
    songId: song.id,
    action: 'PlayPause',
    triggerSpec: '{"Note":60}',
    disabled: false,
  });
  expect(valid.ok).toBe(true);

  const invalid = await invokeMock(page, 'upsert_song_midi_override', {
    songId: song.id,
    action: 'PlayPause',
    triggerSpec: '{"Note":128}',
    disabled: false,
  });
  expect(invalid.ok).toBe(false);
  expect(invalid.error?.code).toBe('invalid_input');

  const disabledWithInvalidSpec = await invokeMock(
    page,
    'upsert_song_midi_override',
    {
      songId: song.id,
      action: 'PlayPause',
      triggerSpec: '{"Note":128}',
      disabled: true,
    },
  );
  expect(disabledWithInvalidSpec.ok).toBe(false);
  expect(disabledWithInvalidSpec.error?.code).toBe('invalid_input');

  const disabledWithSpec = await invokeMock(page, 'upsert_song_midi_override', {
    songId: song.id,
    action: 'PlayPause',
    triggerSpec: '{"Note":60}',
    disabled: true,
  });
  expect(disabledWithSpec.ok).toBe(false);
  expect(disabledWithSpec.error?.code).toBe('invalid_input');

  const enabledWithoutSpec = await invokeMock(
    page,
    'upsert_song_midi_override',
    {
      songId: song.id,
      action: 'PlayPause',
      triggerSpec: null,
      disabled: false,
    },
  );
  expect(enabledWithoutSpec.ok).toBe(false);
  expect(enabledWithoutSpec.error?.code).toBe('invalid_input');

  const validPedalCombo = await invokeMock(page, 'upsert_song_midi_override', {
    songId: song.id,
    action: 'PlayPause',
    triggerSpec: '{"PedalCombo":{"controller":64,"threshold":64,"notes":[60]}}',
    disabled: false,
  });
  expect(validPedalCombo.ok).toBe(true);

  const invalidPedalCombo = await invokeMock(
    page,
    'upsert_song_midi_override',
    {
      songId: song.id,
      action: 'PlayPause',
      triggerSpec: '{"PedalCombo":{"controller":64,"threshold":64,"notes":[]}}',
      disabled: false,
    },
  );
  expect(invalidPedalCombo.ok).toBe(false);
  expect(invalidPedalCombo.error?.code).toBe('invalid_input');

  const disabledWithoutSpec = await invokeMock(
    page,
    'upsert_song_midi_override',
    {
      songId: song.id,
      action: 'PlayPause',
      triggerSpec: null,
      disabled: true,
    },
  );
  expect(disabledWithoutSpec.ok).toBe(true);
  expect((disabledWithoutSpec.value as { disabled: boolean }).disabled).toBe(
    true,
  );
});
