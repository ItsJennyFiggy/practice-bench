import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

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
 * Invokes a real Tauri backend command inside the live WebView. Used only for
 * file-path commands (`import_track_as_song`, `export_library_to_file`,
 * `import_library_from_file`) whose UI buttons open OS-native file pickers
 * that WebDriver cannot interact with.
 */
async function invokeTauriCommand<T>(
  cmd: string,
  args: Record<string, unknown>,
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

    const timestampSpin = await $(
      'button[role="spinbutton"][aria-label="Timestamp"]',
    );
    await timestampSpin.waitForClickable();
    await timestampSpin.click();

    const timestampInput = await $('input[aria-label="Timestamp"]');
    await timestampInput.waitForDisplayed();
    await browser.execute(() => {
      const input = document.querySelector<HTMLInputElement>(
        'input[aria-label="Timestamp"]',
      );
      if (!input) {
        throw new Error('input[aria-label="Timestamp"] not found');
      }
      input.value = '00:02.0';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });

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

    const rows = await checkpointsPanel.$$('.checkpoint-row-btn');
    const targetRow = rows[1];
    assert.ok(
      (await targetRow.getText()).includes('00:02.0'),
      'Expected second sorted checkpoint row to be at 00:02.0',
    );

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

  it('sets and resets a per-track volume override', async () => {
    const volumeBtn = await $('#volume-btn');
    await volumeBtn.waitForClickable();
    await volumeBtn.click();

    const popover = await $('section[aria-label="Volume and output popover"]');
    await popover.waitForDisplayed();

    assert.equal(await popover.$('.track-override-badge').isExisting(), false);

    const slider = await $('#track-volume-slider');
    const initialValueText = await slider.getAttribute('aria-valuetext');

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
    const exportedJson = readFileSync(exportJsonPath, 'utf8');
    assert.ok(
      exportedJson.includes('practice-fixture'),
      'Expected exported JSON to include imported song',
    );
    assert.ok(
      exportedJson.includes('2000'),
      'Expected exported JSON to include 00:02.0 checkpoint timestamp',
    );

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
