import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Song, Track } from '../src/lib/api';
import { installTauriMock } from './tauri-mock';

const TAURI_CONFIG = JSON.parse(
  fs.readFileSync(
    new URL('../src-tauri/tauri.conf.json', import.meta.url),
    'utf8',
  ),
) as { app: { windows: Array<{ minWidth: number }> } };
const MIN_WINDOW_WIDTH = TAURI_CONFIG.app.windows[0].minWidth;

function seedSongWithTrack(overrides?: {
  song?: Partial<Song>;
  track?: Partial<Track>;
}): { song: Song; track: Track } {
  const now = Date.now();
  const song: Song = {
    id: 'song-seed-1',
    title: 'Autumn Leaves',
    active_track_id: 'track-seed-1',
    created_at: now,
    updated_at: now,
    ...overrides?.song,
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
    ...overrides?.track,
  };
  return { song, track };
}

test('when starting empty and importing audio, playback works and checkpoints can be added and jumped to', async ({
  page,
}) => {
  await installTauriMock(page, {
    dialogOpenQueue: [['/music/midnight-etude.wav']],
  });
  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: 'Drop audio files to start' }),
  ).toBeVisible();

  await page
    .getByRole('region', { name: 'Import audio dropzone' })
    .getByRole('button', { name: /Import audio/i })
    .click();

  await expect(
    page.getByRole('heading', { name: 'midnight-etude' }),
  ).toBeVisible();
  await expect(
    page.getByRole('tab', { name: /Original · WAV/i }),
  ).toHaveAttribute('aria-selected', 'true');

  const playButton = page.getByRole('button', { name: 'Play', exact: true });
  await expect(playButton).toBeEnabled();
  await playButton.click();

  const pauseButton = page.getByRole('button', { name: 'Pause playback' });
  await expect(pauseButton).toBeVisible();
  await pauseButton.click();
  await expect(playButton).toBeVisible();

  await page.getByRole('button', { name: 'Add', exact: true }).click();

  const checkpointsPanel = page.getByRole('complementary', {
    name: 'Checkpoints',
  });
  const firstAddedButton = checkpointsPanel.getByRole('button', {
    name: /^1 Checkpoint\b/i,
  });
  await expect(firstAddedButton).toBeVisible();
  await expect(firstAddedButton).toHaveAttribute('aria-expanded', 'true');

  await checkpointsPanel.getByRole('spinbutton', { name: 'Timestamp' }).click();
  const timestampInput = checkpointsPanel.getByRole('textbox', {
    name: 'Timestamp',
  });
  await timestampInput.fill('00:34.2');
  await timestampInput.press('Enter');
  await expect(firstAddedButton).toContainText('00:34.2');

  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const checkpointRows = checkpointsPanel.locator('.checkpoint-row-btn');
  await expect(checkpointRows).toHaveCount(2);

  const earlierCheckpointButton = checkpointRows.nth(0);
  const laterCheckpointButton = checkpointRows.nth(1);
  await expect(earlierCheckpointButton.locator('.checkpoint-badge')).toHaveText(
    '1',
  );
  await expect(earlierCheckpointButton.locator('.checkpoint-name')).toHaveText(
    'Checkpoint',
  );
  await expect(earlierCheckpointButton).toContainText('00:00.0');
  await expect(laterCheckpointButton.locator('.checkpoint-badge')).toHaveText(
    '2',
  );
  await expect(laterCheckpointButton.locator('.checkpoint-name')).toHaveText(
    'Checkpoint',
  );
  await expect(laterCheckpointButton).toContainText('00:34.2');

  const mainTimecode = page.locator('#main-timecode');
  await expect(laterCheckpointButton).not.toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(mainTimecode).toHaveText('00:00.0');

  await laterCheckpointButton.click();
  await expect(laterCheckpointButton).toHaveAttribute('aria-current', 'true');
  await expect(mainTimecode).toHaveText('00:34.2');
});

test('when adding a second version, tracks can be switched and the song can be renamed', async ({
  page,
}) => {
  const { song, track } = seedSongWithTrack();
  await installTauriMock(page, {
    songs: [song],
    tracks: [track],
    dialogOpenQueue: [['/music/autumn-leaves-slow.mp3']],
  });
  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: 'Autumn Leaves' }),
  ).toBeVisible();

  await page.getByRole('button', { name: '+ Version' }).click();

  const secondTab = page.getByRole('tab', {
    name: /autumn-leaves-slow · MP3/i,
  });
  await expect(secondTab).toBeVisible();
  await secondTab.click();
  await expect(secondTab).toHaveAttribute('aria-selected', 'true');

  const firstTab = page.getByRole('tab', { name: /Original · FLAC/i });
  await firstTab.click();
  await expect(firstTab).toHaveAttribute('aria-selected', 'true');

  await page
    .getByRole('button', { name: 'Song actions for Autumn Leaves' })
    .click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();

  const renameInput = page.getByRole('textbox', { name: 'Rename song' });
  await expect(renameInput).toBeVisible();
  await renameInput.fill('Autumn Leaves Trio');
  await renameInput.press('Enter');

  await expect(
    page.getByRole('heading', { name: 'Autumn Leaves Trio' }),
  ).toBeVisible();
});

test('when opening MIDI Map, a global action can be bound via MIDI input and disabled for the active song', async ({
  page,
}) => {
  const { song, track } = seedSongWithTrack();
  await installTauriMock(page, {
    songs: [song],
    tracks: [track],
  });
  await page.goto('/');

  await page.getByRole('button', { name: 'MIDI Map' }).click();
  const inspector = page.getByRole('complementary', {
    name: 'MIDI Mappings Inspector',
  });
  await expect(inspector).toBeVisible();

  await inspector.getByRole('button', { name: 'Bind Play / Pause' }).click();
  await expect(
    inspector.getByText('Press key, chord, or pedal + keys…'),
  ).toBeVisible();

  await page.evaluate(() => {
    if (!window.__PB_E2E__) {
      throw new Error('E2E mock handle window.__PB_E2E__ is not installed');
    }
    window.__PB_E2E__.emitMidiInput({
      event: { NoteOn: { channel: 0, note: 60, velocity: 100 } },
      monitor_entry: 'Note On C4 (vel 100)',
      triggered_actions: [],
    });
  });

  await expect(
    inspector.getByRole('button', { name: 'Rebind Play / Pause (C4)' }),
  ).toBeVisible();

  await inspector.getByRole('tab', { name: /This Song/i }).click();
  await inspector
    .getByRole('button', { name: 'Disable Play / Pause for this song' })
    .click();

  await expect(
    inspector.getByRole('button', {
      name: 'Bind Play / Pause for this song',
      exact: true,
    }),
  ).toContainText('Disabled for song');
});

test('when an active track is offline, retrying keeps the banner until relocating restores playback', async ({
  page,
}) => {
  const { song, track } = seedSongWithTrack({
    track: {
      id: 'track-offline-1',
      file_path: '/missing/autumn-leaves-original.flac',
    },
    song: {
      active_track_id: 'track-offline-1',
    },
  });
  await installTauriMock(page, {
    songs: [song],
    tracks: [track],
    offlineTrackIds: [track.id],
    dialogOpenQueue: [['/recovered/autumn-leaves-original.flac']],
  });
  await page.goto('/');

  const offlineBanner = page.getByRole('alert');
  await expect(offlineBanner).toContainText('Audio file offline:');

  const playButton = page.getByRole('button', { name: 'Play', exact: true });
  await expect(playButton).toBeDisabled();

  const initialOfflineChecks = await page.evaluate(() => {
    if (!window.__PB_E2E__) {
      throw new Error('E2E mock handle window.__PB_E2E__ is not installed');
    }
    return window.__PB_E2E__.getCallCount('list_offline_tracks');
  });

  await offlineBanner.getByRole('button', { name: 'Retry' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        if (!window.__PB_E2E__) {
          throw new Error('E2E mock handle window.__PB_E2E__ is not installed');
        }
        return window.__PB_E2E__.getCallCount('list_offline_tracks');
      }),
    )
    .toBeGreaterThan(initialOfflineChecks);
  await expect(offlineBanner).toBeVisible();
  await expect(playButton).toBeDisabled();

  await offlineBanner.getByRole('button', { name: 'Relocate file…' }).click();
  await expect(offlineBanner).toBeHidden();
  await expect(playButton).toBeEnabled();
});

test('when clicking tempo increment twice at a fixed cursor position, steps tempo twice without shifting into reset', async ({
  page,
}) => {
  const { song, track } = seedSongWithTrack({
    track: {
      default_bpm: 120,
      tempo_ratio: 1,
    },
  });
  await installTauriMock(page, {
    songs: [song],
    tracks: [track],
  });
  await page.goto('/');

  const tempoReadout = page.getByRole('spinbutton', {
    name: 'Tempo percentage',
  });
  await expect(tempoReadout).toHaveText('100% · 120 BPM');

  const tempoUp = page.locator('#tempo-up');
  const initialBox = await tempoUp.boundingBox();
  expect(initialBox).not.toBeNull();
  const cx = initialBox!.x + initialBox!.width / 2;
  const cy = initialBox!.y + initialBox!.height / 2;

  await page.mouse.click(cx, cy);
  await expect(tempoReadout).toHaveText('105% · 126 BPM');
  const afterFirstBox = await tempoUp.boundingBox();
  expect(afterFirstBox?.x).toBe(initialBox!.x);

  await page.mouse.click(cx, cy);
  await expect(tempoReadout).toHaveText('110% · 132 BPM');
  const afterSecondBox = await tempoUp.boundingBox();
  expect(afterSecondBox?.x).toBe(initialBox!.x);
});

test('at minimum window width with worst-case transport readouts, controls fit without clipping with sidebar open or closed', async ({
  page,
}) => {
  const { song, track } = seedSongWithTrack({
    track: {
      default_bpm: 120,
      tempo_ratio: 1,
      pitch_semitones: 12,
      fine_tune_cents: -50,
      loop_start_ms: 10_000,
      loop_end_ms: 30_000,
      loop_repeat_mode: 'seamless',
      loop_gap_ms: 1500,
      loop_count_in_beats: 4,
      ramp_start_ratio: 0.7,
      ramp_target_ratio: 1.0,
      ramp_step_ratio: 0.05,
      ramp_repeats_per_step: 2,
      ramp_bump_mode: 'count_in',
      ramp_completion_mode: 'hold_tempo',
    },
  });
  await installTauriMock(page, {
    songs: [song],
    tracks: [track],
  });
  await page.setViewportSize({ width: MIN_WINDOW_WIDTH, height: 640 });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  await page.locator('#trainer-toggle-btn').click();
  await expect(page.locator('.ramp-toggle-btn.is-active')).toBeVisible();
  await expect(page.locator('#pitch-readout')).toHaveText('+12 st · -50¢');
  await expect(
    page.getByRole('spinbutton', { name: 'Tempo percentage' }),
  ).toHaveText('70% · 84 BPM');
  await expect(page.locator('#trainer-toggle-btn')).toContainText('1/14');

  const sidebarToggle = page.getByRole('button', { name: 'Toggle sidebar' });
  await expect(sidebarToggle).toHaveAttribute('aria-pressed', 'true');

  const measureBar = () =>
    page.evaluate(() => {
      const bar = document.querySelector('.transport-bar') as HTMLElement;
      const settings = document.querySelector('#settings-btn') as HTMLElement;
      const encLabel = document.querySelector('.encoder-label') as HTMLElement;
      const rampLabel = document.querySelector(
        '.ramp-toggle-label',
      ) as HTMLElement;
      return {
        scrollWidth: bar.scrollWidth,
        clientWidth: bar.clientWidth,
        settingsRight: settings.getBoundingClientRect().right,
        encLabelWidth: encLabel.getBoundingClientRect().width,
        rampLabelWidth: rampLabel.getBoundingClientRect().width,
      };
    });

  // Sidebar open at minWidth: labels compact cleanly and right edge stays inside viewport.
  const openMetrics = await measureBar();
  expect(openMetrics.scrollWidth).toBeLessThanOrEqual(openMetrics.clientWidth);
  expect(openMetrics.settingsRight).toBeLessThanOrEqual(MIN_WINDOW_WIDTH);
  expect(openMetrics.rampLabelWidth).toBeLessThanOrEqual(1);

  // Sidebar closed at minWidth: still no overflow (Speed Ramp stays compacted while fine-tune cents are active).
  await sidebarToggle.click();
  await expect(sidebarToggle).toHaveAttribute('aria-pressed', 'false');
  const closedMetrics = await measureBar();
  expect(closedMetrics.scrollWidth).toBeLessThanOrEqual(
    closedMetrics.clientWidth,
  );
  expect(closedMetrics.settingsRight).toBeLessThanOrEqual(MIN_WINDOW_WIDTH);
  expect(closedMetrics.rampLabelWidth).toBeLessThanOrEqual(1);

  // Default 1280×800 with sidebar open and wide readouts: encoder labels remain visible while ramp label compacts to prevent overflow.
  await sidebarToggle.click();
  await expect(sidebarToggle).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect
    .poll(async () => (await measureBar()).encLabelWidth)
    .toBeGreaterThan(20);
  const wideOpenMetrics = await measureBar();
  expect(wideOpenMetrics.scrollWidth).toBeLessThanOrEqual(
    wideOpenMetrics.clientWidth,
  );
  expect(wideOpenMetrics.settingsRight).toBeLessThanOrEqual(1280);
  expect(wideOpenMetrics.rampLabelWidth).toBeLessThanOrEqual(1);
});

test('at minimum window width without fine-tune cents, collapsing the sidebar reveals the Speed Ramp label without overflow', async ({
  page,
}) => {
  const { song, track } = seedSongWithTrack({
    track: {
      default_bpm: 120,
      tempo_ratio: 1,
      pitch_semitones: 12,
      fine_tune_cents: 0,
      loop_start_ms: 10_000,
      loop_end_ms: 30_000,
      loop_repeat_mode: 'seamless',
      loop_gap_ms: 1500,
      loop_count_in_beats: 4,
      ramp_start_ratio: 0.7,
      ramp_target_ratio: 1.0,
      ramp_step_ratio: 0.05,
      ramp_repeats_per_step: 2,
      ramp_bump_mode: 'count_in',
      ramp_completion_mode: 'hold_tempo',
    },
  });
  await installTauriMock(page, {
    songs: [song],
    tracks: [track],
  });
  await page.setViewportSize({ width: MIN_WINDOW_WIDTH, height: 640 });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  await page.locator('#trainer-toggle-btn').click();
  await expect(page.locator('.ramp-toggle-btn.is-active')).toBeVisible();

  const measureBar = () =>
    page.evaluate(() => {
      const bar = document.querySelector('.transport-bar') as HTMLElement;
      const settings = document.querySelector('#settings-btn') as HTMLElement;
      const rampLabel = document.querySelector(
        '.ramp-toggle-label',
      ) as HTMLElement;
      return {
        scrollWidth: bar.scrollWidth,
        clientWidth: bar.clientWidth,
        settingsRight: settings.getBoundingClientRect().right,
        rampLabelWidth: rampLabel.getBoundingClientRect().width,
      };
    });

  const openMetrics = await measureBar();
  expect(openMetrics.scrollWidth).toBeLessThanOrEqual(openMetrics.clientWidth);
  expect(openMetrics.settingsRight).toBeLessThanOrEqual(MIN_WINDOW_WIDTH);
  expect(openMetrics.rampLabelWidth).toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await expect
    .poll(async () => (await measureBar()).rampLabelWidth)
    .toBeGreaterThan(20);
  const closedMetrics = await measureBar();
  expect(closedMetrics.scrollWidth).toBeLessThanOrEqual(
    closedMetrics.clientWidth,
  );
  expect(closedMetrics.settingsRight).toBeLessThanOrEqual(MIN_WINDOW_WIDTH);
});

test('with contract-max Speed Ramp pass counts, controls fit without overflow at default and narrow widths', async ({
  page,
}) => {
  const { song, track } = seedSongWithTrack({
    track: {
      default_bpm: 120,
      tempo_ratio: 1,
      pitch_semitones: 12,
      fine_tune_cents: 0,
      loop_start_ms: 10_000,
      loop_end_ms: 30_000,
      loop_repeat_mode: 'seamless',
      loop_gap_ms: 1500,
      loop_count_in_beats: 4,
      ramp_start_ratio: 0.3,
      ramp_target_ratio: 1.5,
      ramp_step_ratio: 0.01,
      ramp_repeats_per_step: 20,
      ramp_bump_mode: 'count_in',
      ramp_completion_mode: 'hold_tempo',
    },
  });
  await installTauriMock(page, {
    songs: [song],
    tracks: [track],
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  await page.locator('#trainer-toggle-btn').click();
  await expect(page.locator('#trainer-toggle-btn')).toContainText('1/2420');
  await page.evaluate(() => {
    const pass = document.querySelector('.ramp-toggle-pass');
    if (pass) {
      pass.textContent = ' · 2420/2420';
    }
  });

  const measureBar = () =>
    page.evaluate(() => {
      const bar = document.querySelector('.transport-bar') as HTMLElement;
      const settings = document.querySelector('#settings-btn') as HTMLElement;
      const encLabel = document.querySelector('.encoder-label') as HTMLElement;
      const rampLabel = document.querySelector(
        '.ramp-toggle-label',
      ) as HTMLElement;
      return {
        scrollWidth: bar.scrollWidth,
        clientWidth: bar.clientWidth,
        settingsRight: settings.getBoundingClientRect().right,
        encLabelWidth: encLabel.getBoundingClientRect().width,
        rampLabelWidth: rampLabel.getBoundingClientRect().width,
      };
    });

  // Default 1280×800 open with 0¢ and 2420/2420: ramp label compacts, encoder labels stay visible, zero overflow.
  const open1280 = await measureBar();
  expect(open1280.scrollWidth).toBeLessThanOrEqual(open1280.clientWidth);
  expect(open1280.settingsRight).toBeLessThanOrEqual(1280);
  expect(open1280.encLabelWidth).toBeGreaterThan(20);
  expect(open1280.rampLabelWidth).toBeLessThanOrEqual(1);

  // Collapsing the sidebar at 1280×800 restores the full 2420/2420 pass label with zero overflow.
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await expect
    .poll(async () => (await measureBar()).rampLabelWidth)
    .toBeGreaterThan(20);
  const closed1280 = await measureBar();
  expect(closed1280.scrollWidth).toBeLessThanOrEqual(closed1280.clientWidth);
  expect(closed1280.settingsRight).toBeLessThanOrEqual(1280);
});

test('with fine-tune cents and contract-max Speed Ramp pass counts, controls fit across the 1330px open band', async ({
  page,
}) => {
  const { song, track } = seedSongWithTrack({
    track: {
      default_bpm: 120,
      tempo_ratio: 1,
      pitch_semitones: 12,
      fine_tune_cents: -50,
      loop_start_ms: 10_000,
      loop_end_ms: 30_000,
      loop_repeat_mode: 'seamless',
      loop_gap_ms: 1500,
      loop_count_in_beats: 4,
      ramp_start_ratio: 0.3,
      ramp_target_ratio: 1.5,
      ramp_step_ratio: 0.01,
      ramp_repeats_per_step: 20,
      ramp_bump_mode: 'count_in',
      ramp_completion_mode: 'hold_tempo',
    },
  });
  await installTauriMock(page, {
    songs: [song],
    tracks: [track],
  });
  await page.setViewportSize({ width: 1330, height: 800 });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  await page.locator('#trainer-toggle-btn').click();
  await expect(page.locator('#trainer-toggle-btn')).toContainText('1/2420');
  await page.evaluate(() => {
    const pass = document.querySelector('.ramp-toggle-pass');
    if (pass) {
      pass.textContent = ' · 2420/2420';
    }
  });

  const open1330 = await page.evaluate(() => {
    const bar = document.querySelector('.transport-bar') as HTMLElement;
    const settings = document.querySelector('#settings-btn') as HTMLElement;
    const encLabel = document.querySelector('.encoder-label') as HTMLElement;
    const rampLabel = document.querySelector(
      '.ramp-toggle-label',
    ) as HTMLElement;
    return {
      scrollWidth: bar.scrollWidth,
      clientWidth: bar.clientWidth,
      settingsRight: settings.getBoundingClientRect().right,
      encLabelWidth: encLabel.getBoundingClientRect().width,
      rampLabelWidth: rampLabel.getBoundingClientRect().width,
    };
  });
  expect(open1330.scrollWidth).toBeLessThanOrEqual(open1330.clientWidth);
  expect(open1330.settingsRight).toBeLessThanOrEqual(1330);
  expect(open1330.encLabelWidth).toBeGreaterThan(20);
  expect(open1330.rampLabelWidth).toBeLessThanOrEqual(1);
});

test('dragging across desktop chrome selects no text, leaves waveform canvases painted, and keeps text inputs selectable', async ({
  page,
}) => {
  const { song, track } = seedSongWithTrack();
  await installTauriMock(page, {
    songs: [song],
    tracks: [track],
  });
  await page.goto('/');

  const overviewCanvas = page.locator('.overview-canvas');
  const mainCanvas = page.locator('.waveform-canvas');
  await expect(overviewCanvas).toBeVisible();
  await expect(mainCanvas).toBeVisible();

  const countPaintedPixels = async (selector: string) =>
    page.evaluate((sel) => {
      const canvas = document.querySelector(sel) as HTMLCanvasElement | null;
      if (!canvas || canvas.width === 0 || canvas.height === 0) {
        return 0;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return 0;
      }
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let nonZeroAlpha = 0;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 0) {
          nonZeroAlpha += 1;
        }
      }
      return nonZeroAlpha;
    }, selector);

  await expect
    .poll(() => countPaintedPixels('.overview-canvas'))
    .toBeGreaterThan(0);
  await expect
    .poll(() => countPaintedPixels('.waveform-canvas'))
    .toBeGreaterThan(0);

  const checkpointsHeading = page.getByText('CHECKPOINTS', { exact: true });
  const mainTimecode = page.locator('#main-timecode');
  const headingUserSelect = await checkpointsHeading.evaluate(
    (el) => getComputedStyle(el).userSelect,
  );
  expect(headingUserSelect).toBe('none');

  const startBox = await checkpointsHeading.boundingBox();
  const endBox = await mainTimecode.boundingBox();
  expect(startBox).not.toBeNull();
  expect(endBox).not.toBeNull();

  await page.mouse.move(
    startBox!.x + startBox!.width / 2,
    startBox!.y + startBox!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    endBox!.x + endBox!.width / 2,
    endBox!.y + endBox!.height / 2,
    { steps: 10 },
  );
  await page.mouse.up();

  const selectedChromeText = await page.evaluate(
    () => window.getSelection()?.toString() ?? '',
  );
  expect(selectedChromeText).toBe('');

  expect(await countPaintedPixels('.overview-canvas')).toBeGreaterThan(0);
  expect(await countPaintedPixels('.waveform-canvas')).toBeGreaterThan(0);

  const filterInput = page.getByRole('searchbox', { name: 'Filter songs' });
  const inputUserSelect = await filterInput.evaluate(
    (el) => getComputedStyle(el).userSelect,
  );
  expect(inputUserSelect).toBe('text');

  await filterInput.focus();
  await filterInput.fill('Test');
  await filterInput.dblclick();
  const inputSelection = await filterInput.evaluate((el) => {
    const input = el as HTMLInputElement;
    return {
      start: input.selectionStart,
      end: input.selectionEnd,
      selectedText: input.value.slice(
        input.selectionStart ?? 0,
        input.selectionEnd ?? 0,
      ),
    };
  });
  expect(inputSelection).toEqual({
    start: 0,
    end: 4,
    selectedText: 'Test',
  });
});
