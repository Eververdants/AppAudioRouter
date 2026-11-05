import { expect, test, type Page } from '@playwright/test';
import type { BridgeOsSupport } from './tauri/types';
import { addDevice, appRow, callsFor, changePrimary, hub, openApp } from './fixtures';

/**
 * A Windows without process loopback — Windows 10, the machine the README
 * promises single-device routing on. The fake stages one through `osSupport`
 * (build 19045, loopback absent), and the refusals it rehearses are the ones
 * the real backend raises at the engine door (`duplication/start.rs`) and at
 * the routing channel (`routing/policy.rs`): nothing here may die seconds
 * after reporting success, and the reason lands on the screen, not only in a
 * tab. Single-device routing, which needs none of that machinery, still lands.
 */

const WIN10: BridgeOsSupport = { build: 19045, loopback: false, routing: true };

/** Stage one programme's input onto the plan, through the dashed card. */
async function addFeedTarget(page: Page, process: string) {
  await page.locator('main').getByRole('button', { name: 'Add destination' }).click();
  // Scoped to the menu: the change-primary picker can still be mid-exit when
  // this opens, and both lists carry the same programme names.
  await page
    .getByRole('menu', { name: 'Add destination' })
    .getByRole('menuitem', { name: `${process}'s input` })
    .click();
}

test('the add-destination picker says what this Windows cannot carry', async ({ page }) => {
  await openApp(page, { osSupport: WIN10 });
  await appRow(page, 'music.exe').click();

  await page.locator('main').getByRole('button', { name: 'Add destination' }).click();

  // The notice names the machine, before a plan that cannot land is built —
  // the same words the real picker shows on a loopback-less Windows.
  await expect(
    page
      .getByRole('menu', { name: 'Add destination' })
      .getByText('cannot carry multi-device output or feeds'),
  ).toBeVisible();
});

test('a single-device route lands with no engine behind it', async ({ page }) => {
  await openApp(page, { osSupport: WIN10 });

  await appRow(page, 'music.exe').click();
  await changePrimary(page, 'Speakers', 'TV');
  await hub(page).click();

  // The route is real: the per-app endpoint is the whole of it on this
  // Windows, Windows plays the device itself, and no engine ever runs.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  expect(await callsFor(page, 'apply_route')).toHaveLength(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a multi-device route is refused with the reason on the screen', async ({ page }) => {
  await openApp(page, { osSupport: WIN10 });
  await appRow(page, 'music.exe').click();
  await changePrimary(page, 'Speakers', 'TV');
  await addDevice(page, 'Speakers');

  await hub(page).click();

  // The attempt was made and the backend refused it; the undo offer is for a
  // route that exists, and none does.
  expect(await callsFor(page, 'apply_route')).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
  await expect(page.getByRole('alert')).toContainText('Routing failed');
  // The engine door's own words travel with the sentence: the machine, not a
  // cryptic HRESULT, is what the card names.
  await expect(page.getByRole('alert')).toContainText('multi-device output needs process loopback');
  await expect(page.getByRole('alert')).toContainText('this machine reports 19045');
});

test('a feed is refused at the landing, rule and all', async ({ page }) => {
  await openApp(page, { osSupport: WIN10 });
  await appRow(page, 'music.exe').click();

  await addFeedTarget(page, 'game.exe');
  await hub(page).click();

  // The tap that would deliver the feed needs loopback; the backend refused
  // and its rollback took the rule with it, so the same machine asked again
  // would be refused the same way.
  expect(await callsFor(page, 'set_feed_target')).toHaveLength(1);
  await expect(page.getByRole('alert')).toContainText('Failed to record the feed');
  // The engine door's own words travel with the sentence.
  await expect(page.getByRole('alert')).toContainText(
    "feeding a program's input needs process loopback",
  );
});
