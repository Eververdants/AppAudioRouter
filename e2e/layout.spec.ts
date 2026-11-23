import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { landRoute, openApp, pairRow } from './fixtures';

/**
 * The window's own minimum has to have room for the one column and the rack
 * beside it.
 *
 * The tables and device cards this rack replaced had no fixed width either,
 * and the budget they left — the rail plus a readable column — carries over:
 * the rack's programme cards are plates that take what the window gives them
 * and never ask for more, so the only budget is the rail plus a column narrow
 * enough to still read.
 */

/** The app list, as laid out in App.tsx. */
const RAIL_W = 320;
/** The narrowest the rack stays legible at: a card with its rows and figures. */
const RACK_MIN_W = 520;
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

test('the shipped window has a minimum the rack fits in', () => {
  // Guards the derivation above: a config that stopped naming a window, or a
  // minimum that shrank under the two pieces, would leave the tests below
  // measuring a size the app never has to draw.
  expect(MIN_WINDOW_W).toBeGreaterThanOrEqual(RAIL_W + RACK_MIN_W);
});

test('at the minimum window size the rack is inside the window', async ({ page }) => {
  await page.setViewportSize({ width: MIN_WINDOW_W, height: MIN_WINDOW_H });
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV']);

  const railBox = await page.locator('[data-rail]').boundingBox();
  expect(railBox?.width).toBe(RAIL_W);
  expect(railBox?.x).toBe(0);

  // The rack scrolls its cards, never itself: a horizontal bar here would mean
  // a card had been pushed past the edge where nobody can drag it back.
  const rackEl = page.locator('main [data-rack]');
  const metrics = await rackEl.evaluate((el) => ({
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
  }));
  expect(metrics.clientWidth).toBeGreaterThanOrEqual(RACK_MIN_W);
  expect(metrics.scrollWidth).toBe(metrics.clientWidth);

  await expect(pairRow(page, 'TV', 'music.exe')).toBeVisible();
});

test('the work area never overflows the window it was given', async ({ page }) => {
  // Deliberately shorter than the window may be dragged to: the layout is asked
  // to survive a size the app never hands it, because the failure this guards —
  // a rail pushed to a negative x and the rest of the page scrolled out of its
  // own clip box — is not something a few pixels of margin would catch.
  await page.setViewportSize({ width: MIN_WINDOW_W, height: 560 });
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV']);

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
