import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test.use({ viewport: { width: 1280, height: 800 } });

const PREVIEW_MODES = [
  'empty',
  'workstation',
  'offline',
  'popover',
  'midi-map',
  'settings',
] as const;

type PreviewMode = (typeof PREVIEW_MODES)[number];

const THEMES = ['light', 'dark'] as const;

const SCREENSHOT_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'test-results',
  'screenshots',
);

function getModeLandmark(page: Page, mode: PreviewMode): Locator {
  switch (mode) {
    case 'empty':
      return page.getByRole('heading', { name: 'Drop audio files to start' });
    case 'workstation':
      return page.getByRole('tablist');
    case 'offline':
      return page.getByRole('alert');
    case 'popover':
      return page.locator('[aria-label="Volume and output popover"]');
    case 'midi-map':
      return page.locator('[aria-label="MIDI Map Mode"]');
    case 'settings':
      return page.getByRole('heading', { name: 'Settings' });
  }
}

async function capturePreview(
  page: Page,
  mode: PreviewMode,
  theme: (typeof THEMES)[number],
): Promise<void> {
  await page.addInitScript((themeMode: string) => {
    localStorage.setItem('pb-theme', themeMode);
  }, theme);
  await page.goto(`/?preview=${mode}`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await expect(getModeLandmark(page, mode)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${mode}-${theme}.png`),
    animations: 'disabled',
  });
}

for (const mode of PREVIEW_MODES) {
  for (const theme of THEMES) {
    test(`@visual ${mode} (${theme})`, async ({ page }) => {
      await capturePreview(page, mode, theme);
    });
  }
}
