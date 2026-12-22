import { expect, test } from '@playwright/test';
import type { Song, Track } from '../src/lib/api';
import { installTauriMock } from './tauri-mock';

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
  await expect(checkpointsPanel.getByText('Checkpoint 1')).toBeVisible();

  const checkpointRow = checkpointsPanel
    .getByRole('listitem')
    .first()
    .getByRole('button')
    .first();
  await checkpointRow.click();
  await expect(checkpointRow).toHaveAttribute('aria-current', 'true');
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
    inspector.getByText('Press key, chord, or pedal…'),
  ).toBeVisible();

  await page.evaluate(() => {
    window.__PB_E2E__?.emitMidiInput({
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
    inspector.getByRole('button', { name: 'Bind Play / Pause for this song' }),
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

  await offlineBanner.getByRole('button', { name: 'Retry' }).click();
  await expect(offlineBanner).toBeVisible();
  await expect(playButton).toBeDisabled();

  await offlineBanner.getByRole('button', { name: 'Relocate file…' }).click();
  await expect(offlineBanner).toBeHidden();
  await expect(playButton).toBeEnabled();
});
