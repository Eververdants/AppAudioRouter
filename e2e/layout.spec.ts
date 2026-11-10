import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { appRow, applyPlan, changePrimary, deviceRowShell, openApp } from './fixtures';

/**
 * The window's own minimum has to have room for the one column and the table
 * beside it.
 *
 * The board this replaced was a fixed 640 px canvas beside a 236 px rail beside
 * a 196 px sidebar — 1072 px of layout, and the window had to be at least that
 * wide or the board was clipped with no scrollbar able to bring it back. The
 * table has no fixed width: it takes what the window gives it and never asks
 * for more, so the only budget is the rail plus a table narrow enough to still
 * read.
 */

/** The app list, as laid out in App.tsx. */
const RAIL_W = 304;
/** The narrowest the table stays legible at: five columns of figures. */
const TABLE_MIN_W = 520;
/**
 * The narrowest the window is allowed to be, read from the window it ships
 * with: a number written down twice — here and in `tauri.conf.json` — is a
 * spec that keeps passing after the app stops being able to be that narrow.
 */
const shippedWindow = (
  JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf-8')) as {
    app: { windows: { minWidth?: number; minHeight?: number }[] };
  }
).app.windows[0];
const MIN_WINDOW_W = shippedWindow?.minWidth ?? 0;
const MIN_WINDOW_H = shippedWindow?.minHeight ?? 0;

test('the shipped window has a minimum the table fits in', () => {
  // Guards the derivation above: a config that stopped naming a window, or a
  // minimum that shrank under the two pieces, would leave the tests below
  // measuring a size the app never has to draw.
  expect(MIN_WINDOW_W).toBeGreaterThanOrEqual(RAIL_W + TABLE_MIN_W);
});

test('at the minimum window size the table is inside the window', async ({ page }) => {
  await page.setViewportSize({ width: MIN_WINDOW_W, height: MIN_WINDOW_H });
  await openApp(page);
  await appRow(page, 'music.exe').click();
  await changePrimary(page, 'Speakers', 'TV');

  const railBox = await page.locator('[data-rail]').boundingBox();
  expect(railBox?.width).toBe(RAIL_W);
  expect(railBox?.x).toBe(0);

  // The table scrolls its rows, never itself: a horizontal bar here would mean
  // a column had been pushed past the edge where nobody can drag it back.
  const table = page.locator('main [data-output-table]');
  const metrics = await table.evaluate((el) => ({
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }));
  expect(metrics.clientWidth).toBeGreaterThanOrEqual(TABLE_MIN_W);
  expect(metrics.scrollWidth).toBe(metrics.clientWidth);

  await expect(deviceRowShell(page, 'TV')).toBeVisible();
});

test('the work area never overflows the window it was given', async ({ page }) => {
  // Deliberately shorter than the window may be dragged to: the layout is asked
  // to survive a size the app never hands it, because the failure this guards —
  // a rail pushed to a negative x and the rest of the page scrolled out of its
  // own clip box — is not something a few pixels of margin would catch.
  await page.setViewportSize({ width: MIN_WINDOW_W, height: 560 });
  await openApp(page);
  await appRow(page, 'music.exe').click();
  await changePrimary(page, 'Speakers', 'TV');
  await applyPlan(page);

  // The root clips anything past its edge, so an overflowing layout is not a
  // scrollbar — it is content nobody can reach.
  const geometry = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    railLeft: document.querySelector('[data-rail]')?.getBoundingClientRect().left ?? null,
  }));
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.innerWidth);
  expect(geometry.railLeft).toBe(0);
});
