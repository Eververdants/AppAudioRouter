import { expect, test } from '@playwright/test';
import {
  appRow,
  callsFor,
  feedSearch,
  feedTargetRow,
  landRoute,
  openApp,
  pairRow,
  railRow,
  selectionToggle,
} from './fixtures';

/**
 * Every entry point reachable without a pointer: the nav keys, the checkboxes
 * that make a selection, the plug and unplug buttons on the rack (all of them
 * ordinary buttons in the tab order), the search box's Escape — and a machine
 * that reports `hover: none`, where an affordance the mouse reveals has to be
 * painted from the start.
 *
 * The audio backend behind them is the fake runtime in `e2e/tauri/bridge.ts`.
 */

test.describe('a machine with no hover to ask with', () => {
  // A touch screen reports `hover: none`: nothing arrives by resting the
  // pointer somewhere, so every affordance the mouse reveals has to be there
  // from the start — and nothing invisible may stay in the way.
  test.use({ hasTouch: true });

  test('the row’s way back is ordinary, not something to discover', async ({ page }) => {
    await openApp(page);
    await landRoute(page, 'music.exe', ['TV']);

    // No pointer has rested anywhere, so this is the touch screen's first look
    // at the row: the ✕ is painted, and it is live. (Opacity, not the box —
    // a zero-opacity element still has a bounding box.)
    const stop = railRow(page, 1001).getByRole('button', {
      name: /^Stop and return to the system default$|^Click again to confirm$/,
    });
    await expect(stop).toHaveCSS('opacity', '1');
    await stop.click();
    // The first press only asks, exactly as it does under a pointer.
    expect(await callsFor(page, 'stop_route')).toHaveLength(0);
    await stop.click();
    expect(await callsFor(page, 'stop_route')).toHaveLength(1);
  });

  test('the selection checkbox is visible without a pointer on the row', async ({ page }) => {
    await openApp(page);
    const toggle = selectionToggle(page, 'music.exe');
    await expect(toggle).toHaveCSS('opacity', '1');
  });

  test('the unplug button is visible without a pointer on the pair', async ({ page }) => {
    await openApp(page);
    await landRoute(page, 'music.exe', ['TV', 'Speakers']);

    const unplug = pairRow(page, 'TV', 'music.exe').locator('[data-unplug]');
    await expect(unplug).toBeVisible();
    await unplug.click();
    // Immediate, and honest about it: the pair leaves with the click.
    await expect(pairRow(page, 'TV', 'music.exe')).toHaveCount(0);
  });
});

test('the tab row is walkable, and Enter switches the surface', async ({ page }) => {
  await openApp(page);
  // Routing is the surface the app opens on; focusing its nav key is how the
  // walk starts from a known place.
  const routing = page.locator('[data-view="router"]');
  await routing.focus();
  await page.keyboard.press('Tab');
  const activity = page.locator('[data-view="activity"]');
  await expect(activity).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(activity).toHaveAttribute('aria-current', 'page');
  await expect(routing).not.toHaveAttribute('aria-current', 'page');
});

test('the rack is walkable, and Enter on a plug lands the route', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  // The plug sockets are ordinary buttons in the tab order: focus one, press
  // Enter, and the route lands — the same landing a pointer's click gets.
  const plug = page
    .locator('main [data-device-card]')
    .filter({ hasText: 'TV' })
    .locator('[data-plug]');
  await plug.focus();
  await page.keyboard.press('Enter');

  expect(await callsFor(page, 'apply_route')).toHaveLength(1);
  await expect(pairRow(page, 'TV', 'music.exe')).toBeVisible();
});

test('the checkbox is keyboard-reachable, and the strip says what a plug will do', async ({
  page,
}) => {
  await openApp(page);

  // The checkboxes are a keyboard user's multi-select: Tab to one, Space to
  // toggle, and the strip counts what a plug will now land on.
  await selectionToggle(page, 'music.exe').focus();
  await page.keyboard.press('Space');
  await selectionToggle(page, 'game.exe').focus();
  await page.keyboard.press('Space');

  await expect(page.locator('main [data-selection-strip]')).toContainText('2 programmes selected');
});

test('search narrows the app list', async ({ page }) => {
  await openApp(page);

  await page.getByLabel('Search apps').fill('game');

  await expect(appRow(page, 'game.exe')).toBeVisible();
  await expect(appRow(page, 'music.exe')).toBeHidden();
  await expect(page.getByText('No app matches the search')).toBeHidden();

  // Escape clears the box the way it does everywhere else.
  await page.getByLabel('Search apps').press('Escape');
  await expect(appRow(page, 'music.exe')).toBeVisible();
});

test('the feed search narrows the rack’s targets, and Escape clears it', async ({ page }) => {
  await openApp(page, { windowApps: [{ pid: 1004, exe_name: 'obs.exe' }] });
  await appRow(page, 'music.exe').click();

  await feedSearch(page).fill('obs');
  await expect(feedTargetRow(page, 'obs.exe')).toBeVisible();
  await expect(feedTargetRow(page, 'game.exe')).toHaveCount(0);

  // Escape belongs to the field first: the query goes, the rows come back.
  await feedSearch(page).press('Escape');
  await expect(feedTargetRow(page, 'game.exe')).toBeVisible();
});
