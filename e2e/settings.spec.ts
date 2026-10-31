import { expect, test } from '@playwright/test';
import { callsFor, emit, openApp, setDevices, setFailing } from './fixtures';
import type { BridgeDevice } from './tauri/bridge';

/**
 * The settings page's one custom control: the feed carrier's endpoint pickers.
 *
 * It is the app's only combobox, and the list behind it is whatever the machine
 * has — past a handful of endpoints the menu scrolls, which is where a keyboard
 * highlight stops being reachable by itself, and where a device unplugged
 * mid-walk stops being a row at all.
 */

const MANY_DEVICES: BridgeDevice[] = Array.from({ length: 8 }, (_, i) => ({
  id: `dev-${i}`,
  name: `Device ${i + 1}`,
}));

/**
 * Open the playback-side picker and hand back its trigger.
 *
 * The pointer is parked afterwards on purpose: a row sliding under a cursor
 * that still sits on the menu takes the highlight back (`onMouseEnter`), and
 * these two specs are about the keyboard.
 */
async function openCarrierPicker(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('[data-settings-rail]').getByRole('button', { name: 'Routing' }).click();
  const combo = page.getByRole('combobox', { name: 'Playback side' });
  await combo.click();
  await page.mouse.move(4, 4);
  return combo;
}

/** The row the trigger names with `aria-activedescendant`. */
async function highlighted(
  page: import('@playwright/test').Page,
  combo: {
    getAttribute(name: string): Promise<string | null>;
  },
) {
  const activeId = await combo.getAttribute('aria-activedescendant');
  expect(activeId, 'an open combobox names the row it is on').not.toBeNull();
  return page.locator(`[id="${activeId}"]`);
}

test('the carrier picker scrolls the keyboard highlight into view', async ({ page }) => {
  await openApp(page, { devices: MANY_DEVICES, defaultDeviceId: 'dev-0' });
  const combo = await openCarrierPicker(page);
  const menu = page.getByRole('listbox', { name: 'Playback side' });

  // Nine rows do not fit the menu, and the focus never leaves the trigger — so
  // nothing scrolls after the highlight unless the control does it. The menu's
  // own box is re-read each time: scrolling the page moves the menu with it.
  for (let i = 0; i < 8; i += 1) await page.keyboard.press('ArrowDown');
  const last = await highlighted(page, combo);
  await expect(last).toHaveText('Device 8');
  const lastMenu = await menu.boundingBox();
  const lastBox = await last.boundingBox();
  expect(lastMenu).not.toBeNull();
  expect(lastBox).not.toBeNull();
  expect(lastBox!.y + lastBox!.height).toBeLessThanOrEqual(lastMenu!.y + lastMenu!.height + 1);

  await page.keyboard.press('Home');
  const first = await highlighted(page, combo);
  await expect(first).toHaveText('Not configured');
  const firstMenu = await menu.boundingBox();
  const firstBox = await first.boundingBox();
  expect(firstBox!.y).toBeGreaterThanOrEqual(firstMenu!.y - 1);
});

test('a device list that shrinks under an open picker leaves a row to choose', async ({ page }) => {
  await openApp(page, { devices: MANY_DEVICES, defaultDeviceId: 'dev-0' });
  const combo = await openCarrierPicker(page);

  await page.keyboard.press('End');
  await setDevices(page, MANY_DEVICES.slice(0, 3));
  await emit(page, 'audio-changed', { devices: true, sessions: false });
  await expect(page.getByRole('option', { name: 'Device 8' })).toHaveCount(0);

  // The highlight follows the list down rather than pointing at a row that is
  // gone, so `Enter` still hands the carrier a device that exists.
  const row = await highlighted(page, combo);
  await expect(row).toHaveText('Device 3');
  await page.keyboard.press('Enter');

  const set = await callsFor(page, 'set_feed_carrier');
  expect(set).toHaveLength(1);
  expect(set[0]?.args).toMatchObject({ render: 'dev-2' });
});

test('the carrier’s own playback endpoint stays in the settings picker', async ({ page }) => {
  // The board withholds the carrier from its candidate lists; this page is
  // where it is chosen and cleared, so the name has to stay reachable here —
  // a filter that reached the store's device list would leave the carrier
  // configured in a place the user can no longer see or change.
  await openApp(page);
  await openCarrierPicker(page);

  await expect(
    page
      .getByRole('listbox', { name: 'Playback side' })
      .getByRole('option', { name: 'CABLE Input (VB-Audio Virtual Cable)' }),
  ).toBeVisible();
});

test('the about section keeps the two ways back to an explanation', async ({ page }) => {
  // The tour is acknowledged once per version and there is nothing else in the
  // window that explains the board, so both ways to ask again — replay it, or
  // open the README — live beside the version number a bug report would quote.
  await openApp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'About' }).click();

  await page.getByRole('button', { name: 'Show the tour' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to App Audio Router' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip the tour' }).click();

  // Leaving by `Skip` acknowledges the notice exactly like finishing it, or the
  // same four steps would walk the user through on every later launch.
  expect(await callsFor(page, 'ack_startup_notice')).toHaveLength(1);

  // The tour replaces the work area, so the page under it starts from its
  // first section on the way back — the same thing leaving for the board has
  // always done. What matters is that the user lands back in Settings.
  await expect(page.getByRole('heading', { name: 'Appearance' })).toBeVisible();
  await page.getByRole('button', { name: 'About' }).click();
  await expect(page.getByRole('button', { name: 'Open the documentation' })).toBeVisible();

  // The frontend hands over a key and nothing else: the URL is an allowlist on
  // the Rust side, so a pressed link can never be made to open somewhere else.
  await page.getByRole('button', { name: 'Open the documentation' }).click();
  const opened = await callsFor(page, 'open_help_page');
  expect(opened).toHaveLength(1);
  expect(opened[0]?.args).toEqual({ key: 'readme' });

  // And a browser that will not take it is told, not swallowed: this is a thing
  // the user just asked for that did not happen.
  await setFailing(page, ['open_help_page']);
  await page.getByRole('button', { name: 'Open the documentation' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});
