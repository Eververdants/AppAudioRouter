import { expect, test } from '@playwright/test';

import { openApp } from './fixtures';

/**
 * The first frame is decided by the inline boot script, before React and the
 * theme hook exist. A stored choice wins; with no choice the script must agree
 * with the hook's initial reading of the system palette, or the window paints
 * one theme and immediately snaps to the other.
 */
test('a first run follows the system palette before React mounts', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);

  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('a stored theme wins over the system palette', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('aar-theme', 'light'));
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);

  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
