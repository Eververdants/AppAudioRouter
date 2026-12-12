import { expect, test } from '@playwright/test';
import { callsFor, landRoute, openApp } from './fixtures';

/**
 * The route record, end to end: what a plug writes when "auto-remember" is on,
 * where the app shows what it wrote, and the way back out of one entry.
 *
 * The backend side is the fake in `e2e/tauri/` — `apply_route` writes the
 * remembered book the way `commands/routes.rs` does (one entry per executable,
 * written only after the landing has taken), so this walks the same wire the
 * product uses. The restore half — what a *later boot* does with the book — is
 * decided by the store and covered by its own suite; here the record is the
 * thing under test.
 */

/** Put the auto-remember switch in the state a test needs, then go back to the
 *  rack.
 *
 *  Read, not blind-toggled: remembering is now the default, and a helper that
 *  assumed the starting state would flip the switch the wrong way — which is
 *  exactly what happened to this file when that default changed. */
async function setAutoRemember(page: import('@playwright/test').Page, on: boolean) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('[data-settings-rail]').getByRole('button', { name: 'Routing' }).click();
  const toggle = page.getByRole('switch', { name: 'Auto-remember' });
  if ((await toggle.getAttribute('aria-checked')) !== String(on)) {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute('aria-checked', String(on));
  await page.locator('header [data-view="router"]').click();
}

async function openRememberedSection(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('[data-settings-rail]').getByRole('button', { name: 'Routing' }).click();
}

test('a plug with auto-remember on writes the record, and the record can be cleared', async ({
  page,
}) => {
  await openApp(page);
  await setAutoRemember(page, true);

  // Nothing has been landed yet, so there is no record to show.
  await openRememberedSection(page);
  await expect(
    page.getByRole('button', { name: 'Clear the route remembered for music.exe' }),
  ).toHaveCount(0);
  await page.locator('header [data-view="router"]').click();

  // Plug a route: the record is written by the landing, naming the executable
  // and the devices it went to.
  await landRoute(page, 'music.exe', ['TV']);

  await openRememberedSection(page);
  const forget = page.getByRole('button', { name: 'Clear the route remembered for music.exe' });
  await expect(forget).toBeVisible();
  // The chip says what was remembered, in the order it will come back in; the
  // sentence lives on the chip, the ✕ inside it only carries the forget label.
  const chip = page.locator('span', { has: forget });
  await expect(chip).toHaveAttribute('title', 'music.exe → TV');

  // The way out of one entry asks nobody: it clears the record then and there.
  await forget.click();
  await expect(forget).toHaveCount(0);
  expect(await callsFor(page, 'clear_route')).toHaveLength(1);
});

test('a plug with auto-remember off writes no record', async ({ page }) => {
  await openApp(page);
  await setAutoRemember(page, false);

  await landRoute(page, 'music.exe', ['TV']);

  await openRememberedSection(page);
  await expect(
    page.getByRole('button', { name: 'Clear the route remembered for music.exe' }),
  ).toHaveCount(0);
  expect(await callsFor(page, 'clear_route')).toHaveLength(0);
});
