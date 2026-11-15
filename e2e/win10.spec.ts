import { expect, test, type Page } from '@playwright/test';
import type { BridgeOsSupport } from './tauri/types';
import { appRow, callsFor, landRoute, openApp, pairRow, plug } from './fixtures';

/**
 * A Windows without process loopback — Windows 10, the machine the README
 * promises single-device routing on. The fake stages one through `osSupport`
 * (build 19045, loopback absent), and the refusals it rehearses are the ones
 * the real backend raises at the engine door (`duplication/start.rs`) and at
 * the routing channel (`routing/policy.rs`): nothing here may die seconds
 * after reporting success, and the reason lands on the screen, not only in a
 * tab. Single-device routing, which needs none of that machinery, still lands.
 */

const WIN10: BridgeOsSupport = {
  build: 19045,
  loopback: false,
  routing: true,
  webviewVersion: '109.0.1518.78',
};

test('the rack says what this Windows cannot carry', async ({ page }) => {
  await openApp(page, { osSupport: WIN10 });
  await appRow(page, 'music.exe').click();

  // The notice names the machine, before a plug that cannot land is pressed —
  // the same words the old picker showed on a loopback-less Windows, moved to
  // the head of the rack where the plugs live now.
  await expect(page.getByText('cannot carry multi-device output or feeds')).toBeVisible();
});

test('a single-device plug lands with no engine behind it', async ({ page }) => {
  await openApp(page, { osSupport: WIN10 });

  await landRoute(page, 'music.exe', ['TV']);

  // The route is real: the per-app endpoint is the whole of it on this
  // Windows, Windows plays the device itself, and no engine ever runs.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  expect(await callsFor(page, 'apply_route')).toHaveLength(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a second plug is refused with the reason on the screen', async ({ page }) => {
  await openApp(page, { osSupport: WIN10 });
  await landRoute(page, 'music.exe', ['TV']);

  await plug(page, 'Speakers');

  // The attempt was made and the backend refused it. The rack is honest about
  // it: the route is still the single device that landed, and no pair exists
  // for the copy that never started.
  expect(await callsFor(page, 'apply_route')).toHaveLength(2);
  await expect(pairRow(page, 'TV', 'music.exe')).toBeVisible();
  await expect(pairRow(page, 'Speakers', 'music.exe')).toHaveCount(0);
  // The undo offer still standing is the first plug's — undoing it takes the
  // one working route down, which is exactly what it says it does.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Routing failed');
  // The engine door's own words travel with the sentence: the machine, not a
  // cryptic HRESULT, is what the card names.
  await expect(page.getByRole('alert')).toContainText('multi-device output needs process loopback');
  await expect(page.getByRole('alert')).toContainText('this machine reports 19045');
});

test('a feed is refused at the plug, rule and all', async ({ page }) => {
  await openApp(page, { osSupport: WIN10 });
  await appRow(page, 'music.exe').click();

  await feedTargetRow(page, 'game.exe').locator('[data-feed-plug]').click();

  // The tap that would deliver the feed needs loopback; the backend refused
  // and its rollback took the rule with it, so the same machine asked again
  // would be refused the same way.
  expect(await callsFor(page, 'set_feed_target')).toHaveLength(1);
  await expect(page.getByRole('alert')).toContainText('Failed to record the feed');
  // The engine door's own words travel with the sentence.
  await expect(page.getByRole('alert')).toContainText(
    "feeding a program's input needs process loopback",
  );
  // And the rollback is real, not only a sentence: the rule this plug would
  // have recorded is gone from the memory, so nothing is left to resurrect on
  // the next boot and the same machine asked again is refused the same way.
  const feeds = await page.evaluate(() => window.__AAR__?.state.feeds ?? []);
  expect(feeds).toHaveLength(0);
});

/** The rack's feed group, addressed by the target program's exe. */
function feedTargetRow(page: Page, exeName: string) {
  return page.locator(`main [data-feed-target="${exeName}"]`);
}
