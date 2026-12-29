import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { TransportSnapshot } from '../src/lib/api';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: <T = unknown>(
        cmd: string,
        args?: Record<string, unknown>,
      ) => Promise<T>;
    };
  }
}

function getRunDir(): string {
  const runDir = process.env.PRACTICE_BENCH_E2E_RUN_DIR;
  if (!runDir) {
    throw new Error('PRACTICE_BENCH_E2E_RUN_DIR is not set');
  }
  return runDir;
}

/**
 * Invokes a real Tauri backend command inside the live WebView. Used for
 * file-path commands (`import_track_as_song`, `export_library_to_file`,
 * `import_library_from_file`) whose UI buttons open OS-native file pickers
 * that WebDriver cannot interact with, and for reading live backend
 * `get_transport_snapshot` timestamps during playback progression checks.
 */
async function invokeTauriCommand<T>(
  cmd: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const result = (await browser.execute(
    async (command: string, commandArgs: Record<string, unknown>) => {
      const internals = window.__TAURI_INTERNALS__;
      if (!internals || typeof internals.invoke !== 'function') {
        return {
          error: 'Tauri IPC bridge (__TAURI_INTERNALS__.invoke) missing',
        };
      }
      try {
        const value = await internals.invoke(command, commandArgs);
        return { value };
      } catch (err: unknown) {
        return {
          error:
            err instanceof Error
              ? err.message
              : typeof err === 'string'
                ? err
                : JSON.stringify(err),
        };
      }
    },
    cmd,
    args,
  )) as { value?: T; error?: string };

  if (result.error) {
    throw new Error(`Tauri invoke(${cmd}) failed: ${result.error}`);
  }
  return result.value as T;
}

async function editExpandedCheckpointTimestamp(
  timecode: string,
): Promise<void> {
  const timestampSpin = await $(
    'button[role="spinbutton"][aria-label="Timestamp"]',
  );
  await timestampSpin.waitForClickable();
  await timestampSpin.click();

  const timestampInput = await $('input[aria-label="Timestamp"]');
  await timestampInput.waitForDisplayed();
  await browser.execute((nextValue: string) => {
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-label="Timestamp"]',
    );
    if (!input) {
      throw new Error('input[aria-label="Timestamp"] not found');
    }
    input.value = nextValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
  }, timecode);
}

function getTransportSnapshot(): Promise<TransportSnapshot> {
  return invokeTauriCommand<TransportSnapshot>('get_transport_snapshot');
}

async function waitForSnapshot(
  predicate: (snap: TransportSnapshot) => boolean,
  timeoutMsg: string,
): Promise<void> {
  await browser.waitUntil(async () => predicate(await getTransportSnapshot()), {
    timeout: 10_000,
    timeoutMsg,
  });
}

async function setTempoPercentViaScrubber(percent: string): Promise<void> {
  const tempoSpin = await $(
    'button[role="spinbutton"][aria-label="Tempo percentage"]',
  );
  await tempoSpin.waitForClickable();
  await tempoSpin.click();
  await $('input[aria-label="Tempo percentage"]').waitForDisplayed();
  await browser.execute((nextValue: string) => {
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-label="Tempo percentage"]',
    );
    if (!input) {
      throw new Error('input[aria-label="Tempo percentage"] not found');
    }
    input.value = nextValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
  }, percent);
}

async function assertWallClockPlaybackAdvances(
  label: string,
  expectedTempoRatio: number,
): Promise<void> {
  const playBtn = await $('button[aria-label="Play"]');
  await playBtn.waitForClickable();
  const mainTimecode = await $('#main-timecode');
  const startTimecode = await mainTimecode.getText();

  await playBtn.click();
  const pauseBtn = await $('button[aria-label="Pause playback"]');
  await pauseBtn.waitForDisplayed({ timeout: 10_000 });

  try {
    const t0 = await getTransportSnapshot();
    await browser.pause(350);
    const t1 = await getTransportSnapshot();
    await browser.pause(350);
    const t2 = await getTransportSnapshot();
    const endTimecode = await mainTimecode.getText();

    assert.ok(
      t0.is_playing && t1.is_playing && t2.is_playing,
      `${label}: expected is_playing=true across samples`,
    );
    assert.ok(
      Math.abs(t2.tempo_ratio - expectedTempoRatio) < 0.01,
      `${label}: expected tempo_ratio ~${expectedTempoRatio}, got ${t2.tempo_ratio}`,
    );
    assert.ok(
      t1.position_ms > t0.position_ms + 80 &&
        t2.position_ms > t1.position_ms + 80 &&
        t2.position_ms - t0.position_ms >= 250,
      `${label}: backend position_ms stalled or oscillated: ${t0.position_ms} -> ${t1.position_ms} -> ${t2.position_ms}`,
    );
    assert.notEqual(
      endTimecode,
      startTimecode,
      `${label}: expected #main-timecode to advance beyond ${startTimecode}`,
    );
  } finally {
    if (await pauseBtn.isDisplayed()) {
      await pauseBtn.click();
      await playBtn.waitForDisplayed({ timeout: 10_000 });
    }
  }
}

// Sequential end-to-end session against a single launched app instance and
// isolated PRACTICE_BENCH_DATA_DIR: later steps build on the imported song and
// checkpoints created in earlier steps.
describe('PracticeBench real Tauri desktop E2E', () => {
  const runDir = getRunDir();
  const wavFixturePath = path.join(runDir, 'fixtures', 'practice-fixture.wav');
  const exportJsonPath = path.join(runDir, 'library-backup.json');

  before(async () => {
    await browser.switchToWindow('main');
    const emptyHeading = await $('h1=Drop audio files to start');
    await emptyHeading.waitForDisplayed({ timeout: 15_000 });
  });

  it('launches empty and imports a generated WAV fixture through real IPC and SQLite', async () => {
    const dropzone = await $('[aria-label="Import audio dropzone"]');
    const importBtn = await dropzone.$('button*=Import audio');
    await importBtn.waitForDisplayed();

    await invokeTauriCommand('import_track_as_song', {
      path: wavFixturePath,
    });
    await browser.refresh();

    const songHeading = await $('h2=practice-fixture');
    await songHeading.waitForDisplayed({ timeout: 15_000 });

    const originalTab = await $('button[role="tab"][aria-selected="true"]');
    await originalTab.waitForDisplayed();
    const tabText = await originalTab.getText();
    assert.ok(
      tabText.includes('practice-fixture') && tabText.includes('WAV'),
      `Expected active tab to include practice-fixture and WAV, got: ${tabText}`,
    );

    const playBtn = await $('button[aria-label="Play"]');
    await playBtn.waitForEnabled({ timeout: 15_000 });
  });

  it('starts and pauses playback, then adds, edits, and jumps to checkpoints', async () => {
    const playBtn = await $('button[aria-label="Play"]');
    await playBtn.waitForClickable();
    await playBtn.click();

    const pauseBtn = await $('button[aria-label="Pause playback"]');
    await pauseBtn.waitForDisplayed({ timeout: 10_000 });
    await pauseBtn.click();
    await playBtn.waitForDisplayed({ timeout: 10_000 });

    const checkpointsPanel = await $('aside[aria-label="Checkpoints"]');
    const addCheckpointBtn = await $('#add-checkpoint-btn');
    await addCheckpointBtn.waitForClickable();
    await addCheckpointBtn.click();

    const firstRow = await checkpointsPanel.$('.checkpoint-row-btn');
    await firstRow.waitForDisplayed();
    assert.equal(await firstRow.getAttribute('aria-expanded'), 'true');

    await editExpandedCheckpointTimestamp('00:02.0');

    await browser.waitUntil(
      async () => (await firstRow.getText()).includes('00:02.0'),
      {
        timeout: 10_000,
        timeoutMsg: 'Expected edited checkpoint to show 00:02.0',
      },
    );

    await addCheckpointBtn.click();
    await browser.waitUntil(
      async () =>
        (await checkpointsPanel.$$('.checkpoint-row-btn')).length === 2,
      {
        timeout: 10_000,
        timeoutMsg: 'Expected 2 checkpoints after adding a second one',
      },
    );

    await editExpandedCheckpointTimestamp('00:01.0');

    await browser.waitUntil(
      async () => {
        const rows = await checkpointsPanel.$$('.checkpoint-row-btn');
        if (rows.length !== 2) {
          return false;
        }
        const firstText = await rows[0].getText();
        const secondText = await rows[1].getText();
        return firstText.includes('00:01.0') && secondText.includes('00:02.0');
      },
      {
        timeout: 10_000,
        timeoutMsg:
          'Expected checkpoints to sort deterministically as 00:01.0 then 00:02.0',
      },
    );

    const rows = await checkpointsPanel.$$('.checkpoint-row-btn');
    const targetRow = rows[1];

    await targetRow.click();

    const mainTimecode = await $('#main-timecode');
    await browser.waitUntil(
      async () =>
        (await mainTimecode.getText()) === '00:02.0' &&
        (await targetRow.getAttribute('aria-current')) === 'true',
      {
        timeout: 10_000,
        timeoutMsg: 'Expected playhead to jump to 00:02.0 checkpoint',
      },
    );
  });

  it('advances live playback clock across 100%, 70% tempo, Speed Ramp on->off, and Speed Ramp on', async () => {
    // 1. 100% bypass playback from 00:02.0.
    await assertWallClockPlaybackAdvances('100% bypass', 1.0);

    // 2. Plain Tempo 70% playback.
    await setTempoPercentViaScrubber('70');
    await waitForSnapshot(
      (snap) => Math.abs(snap.tempo_ratio - 0.7) < 0.01,
      'Expected Tempo 70% to apply to backend snapshot',
    );
    await assertWallClockPlaybackAdvances('Tempo 70%', 0.7);

    // Reset back to 100% before driving Speed Ramp toggles.
    const tempoResetBtn = await $('#tempo-reset');
    await tempoResetBtn.waitForClickable();
    await tempoResetBtn.click();
    await waitForSnapshot(
      (snap) => Math.abs(snap.tempo_ratio - 1.0) < 0.01,
      'Expected Tempo reset to restore 100%',
    );

    // 3. Speed Ramp on -> off -> Play (retains 70% start ratio, non-bypass).
    const tempoReadout = await $(
      'button[role="spinbutton"][aria-label="Tempo percentage"]',
    );
    const speedRampBtn = await $('#trainer-toggle-btn');
    await speedRampBtn.waitForClickable();
    await speedRampBtn.click();
    await waitForSnapshot(
      (snap) =>
        snap.speed_ramp.enabled && Math.abs(snap.tempo_ratio - 0.7) < 0.01,
      'Expected Speed Ramp to arm at 70%',
    );
    await browser.waitUntil(
      async () => (await tempoReadout.getText()).startsWith('70%'),
      {
        timeout: 10_000,
        timeoutMsg:
          'Expected Tempo readout to show 70% when Speed Ramp is armed',
      },
    );
    await speedRampBtn.click();
    await waitForSnapshot(
      (snap) =>
        !snap.speed_ramp.enabled && Math.abs(snap.tempo_ratio - 0.7) < 0.01,
      'Expected Speed Ramp to disarm while retaining 70% tempo',
    );
    await browser.waitUntil(
      async () => (await tempoReadout.getText()).startsWith('70%'),
      {
        timeout: 10_000,
        timeoutMsg:
          'Expected Tempo readout to remain 70% after Speed Ramp disarms',
      },
    );
    await assertWallClockPlaybackAdvances('Speed Ramp on->off', 0.7);

    // 4. Speed Ramp on -> Play.
    await speedRampBtn.click();
    await waitForSnapshot(
      (snap) =>
        snap.speed_ramp.enabled && Math.abs(snap.tempo_ratio - 0.7) < 0.01,
      'Expected Speed Ramp to re-arm',
    );
    await assertWallClockPlaybackAdvances('Speed Ramp on', 0.7);

    // Restore neutral state (Speed Ramp off, Loop off, Tempo 100%) before later tests.
    await speedRampBtn.click();
    await waitForSnapshot(
      (snap) => !snap.speed_ramp.enabled,
      'Expected Speed Ramp to disarm during cleanup',
    );
    const loopToggleBtn = await $('#loop-toggle-btn');
    await loopToggleBtn.waitForClickable();
    if ((await loopToggleBtn.getAttribute('aria-pressed')) === 'true') {
      await loopToggleBtn.click();
    }
    const resetAfterRamp = await $('#tempo-reset');
    await resetAfterRamp.waitForClickable({ timeout: 10_000 });
    await resetAfterRamp.click();
    await waitForSnapshot(
      (snap) =>
        !snap.speed_ramp.enabled &&
        !snap.loop_state.enabled &&
        Math.abs(snap.tempo_ratio - 1.0) < 0.01,
      'Expected Speed Ramp off, Loop A-B off, and Tempo 100% after cleanup',
    );
  });

  it('sets and resets a per-track volume override', async () => {
    const volumeBtn = await $('#volume-btn');
    await volumeBtn.waitForClickable();
    await volumeBtn.click();

    const popover = await $('section[aria-label="Volume and output popover"]');
    await popover.waitForDisplayed();

    const slider = await $('#track-volume-slider');
    await slider.waitForDisplayed();
    await browser.waitUntil(
      async () => Boolean(await slider.getAttribute('aria-valuetext')),
      {
        timeout: 10_000,
        timeoutMsg: 'Expected track volume slider value text to be ready',
      },
    );
    const initialValueText = await slider.getAttribute('aria-valuetext');

    assert.equal(await popover.$('.track-override-badge').isExisting(), false);

    await browser.execute(() => {
      const el = document.querySelector<HTMLInputElement>(
        '#track-volume-slider',
      );
      if (!el) {
        throw new Error('#track-volume-slider not found');
      }
      el.value = '0.35';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const overrideBadge = await popover.$('.track-override-badge');
    await overrideBadge.waitForDisplayed({ timeout: 10_000 });
    assert.equal(await slider.getAttribute('aria-valuetext'), '35%');

    const resetOverrideBtn = await popover.$(
      'button[aria-label="Reset track volume override to default"]',
    );
    await resetOverrideBtn.waitForClickable();
    await resetOverrideBtn.click();

    await browser.waitUntil(
      async () => !(await popover.$('.track-override-badge').isExisting()),
      {
        timeout: 10_000,
        timeoutMsg: 'Expected track volume override badge to clear after reset',
      },
    );
    assert.equal(await slider.getAttribute('aria-valuetext'), initialValueText);

    await volumeBtn.click();
    await popover.waitForDisplayed({ reverse: true });
  });

  it('round-trips the library through JSON export and import', async () => {
    const settingsBtn = await $('button[aria-label="Settings"]');
    await settingsBtn.waitForClickable();
    await settingsBtn.click();

    const libraryTab = await $('button=Library & backups');
    await libraryTab.waitForClickable();
    await libraryTab.click();

    await $('button=Export library JSON…').waitForDisplayed();
    await $('button=Import…').waitForDisplayed();

    await invokeTauriCommand('export_library_to_file', {
      path: exportJsonPath,
    });

    assert.ok(
      existsSync(exportJsonPath),
      'Expected exported library JSON file to exist on disk',
    );
    const exported = JSON.parse(readFileSync(exportJsonPath, 'utf8')) as {
      songs: Array<{
        title: string;
        tracks: Array<{ checkpoints: Array<{ timestamp_ms: number }> }>;
      }>;
    };
    const exportedSong = exported.songs.find(
      (song) => song.title === 'practice-fixture',
    );
    assert.ok(exportedSong, 'Expected exported JSON to include imported song');
    const checkpointTimestamps = exportedSong.tracks.flatMap((track) =>
      track.checkpoints.map((cp) => cp.timestamp_ms),
    );
    assert.deepEqual(checkpointTimestamps, [1000, 2000]);

    await browser.keys('Escape');

    const songActionsBtn = await $(
      'button[aria-label="Song actions for practice-fixture"]',
    );
    await songActionsBtn.waitForClickable();
    await songActionsBtn.click();

    const deleteSongItem = await $(
      '//*[@role="menuitem" and contains(., "Delete song")]',
    );
    await deleteSongItem.waitForClickable();
    await deleteSongItem.click();

    const emptyHeading = await $('h1=Drop audio files to start');
    await emptyHeading.waitForDisplayed({ timeout: 10_000 });

    const importSummary = await invokeTauriCommand<{
      songs_imported: number;
      songs_skipped: number;
    }>('import_library_from_file', { path: exportJsonPath });
    assert.equal(importSummary.songs_imported, 1);
    assert.equal(importSummary.songs_skipped, 0);

    await browser.refresh();

    const restoredSongHeading = await $('h2=practice-fixture');
    await restoredSongHeading.waitForDisplayed({ timeout: 15_000 });

    const checkpointsPanel = await $('aside[aria-label="Checkpoints"]');
    await browser.waitUntil(
      async () => (await checkpointsPanel.getText()).includes('00:02.0'),
      {
        timeout: 10_000,
        timeoutMsg:
          'Expected 00:02.0 checkpoint to be restored after JSON import',
      },
    );
  });
});
