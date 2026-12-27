import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PREVIEW_MODES = [
  'empty',
  'workstation',
  'offline',
  'popover',
  'midi-map',
  'settings',
] as const;

const THEMES = ['light', 'dark'] as const;

const SCREENSHOT_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'test-results',
  'screenshots',
);

async function capturePreview(
  page: Page,
  mode: (typeof PREVIEW_MODES)[number],
  theme: (typeof THEMES)[number],
): Promise<void> {
  await page.addInitScript((themeMode: string) => {
    localStorage.setItem('pb-theme', themeMode);
  }, theme);
  await page.goto(`/?preview=${mode}`);
  await page.waitForLoadState('networkidle');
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
