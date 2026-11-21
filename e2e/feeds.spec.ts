import { expect, test } from '@playwright/test';
import {
  appRow,
  callsFor,
  feedSearch,
  feedTargetRow,
  landRoute,
  openApp,
  railRow,
  resetCalls,
  stopAllRail,
} from './fixtures';

/**
 * Sending one programme's audio into another's input — the "programme to
 * programme" half of the product.
 *
 * A feed is an additional path: the source keeps playing on its own devices,
 * and the target's input is replaced outright. On the rack it lives in its own
 * group at the bottom — one row per candidate programme, the wires already
 * feeding it named underneath, each with its own way out. The 送入 socket is
 * the one verb that works on the selection from the left list.
 *
 * What these specs hold the UI to is that shape, plus the honest states for
 * the ways a recorded feed can be silent.
 */

test('a programme can be sent into another programme’s input, and taken back', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  await feedTargetRow(page, 'game.exe').locator('[data-feed-plug]').click();

  // Landed at once: the backend was asked, the rule is in the memory, and the
  // wire names its source under the target.
  const feeds = await callsFor(page, 'set_feed_target');
  expect(feeds).toHaveLength(1);
  expect(feeds[0]?.args).toMatchObject({
    sourcePid: 1001,
    sourceExe: 'music.exe',
    targetPid: 1002,
    targetExe: 'game.exe',
  });
  const wire = feedTargetRow(page, 'game.exe').locator('[data-feed-wire="music.exe"]');
  await expect(wire).toContainText('Feeding');

  // The wire's own ✕ is the way out, and it lands the same way.
  await wire.locator('[data-feed-cut]').click();
  const removed = await callsFor(page, 'remove_feed_target');
  expect(removed).toHaveLength(1);
  expect(removed[0]?.args).toMatchObject({ sourcePid: 1001, targetPid: 1002 });
  await expect(wire).toHaveCount(0);
});

test('a feed plug keeps the same undo courtesy: one card takes the whole gesture back', async ({
  page,
}) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  await feedTargetRow(page, 'game.exe').locator('[data-feed-plug]').click();

  const undo = page.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeVisible();

  // The undo runs the wire down through the same path the ✕ uses — the rule
  // leaves the memory with it.
  await undo.click();
  const removed = await callsFor(page, 'remove_feed_target');
  expect(removed).toHaveLength(1);
  expect(removed[0]?.args).toMatchObject({ sourcePid: 1001, targetPid: 1002 });
  await expect(feedTargetRow(page, 'game.exe').locator('[data-feed-wire="music.exe"]')).toHaveCount(
    0,
  );
});

test('a feed with no carrier configured is recorded and says why it is silent', async ({
  page,
}) => {
  await openApp(page, { feedCarrier: { render: null, capture: null } });
  await appRow(page, 'music.exe').click();

  await feedTargetRow(page, 'game.exe').locator('[data-feed-plug]').click();

  // Recorded: the rule is in the memory and on the rack. Honest: the wire says
  // the rule has nothing to carry it yet, rather than showing one that moves
  // no sound — and the card names the way out instead of leaving the reason
  // on a lamp.
  expect(await callsFor(page, 'set_feed_target')).toHaveLength(1);
  const wire = feedTargetRow(page, 'game.exe').locator('[data-feed-wire="music.exe"]');
  await expect(wire).toContainText('Not connected');
  await expect(page.getByText('Open Settings')).toBeVisible();
});

test('the wire a sibling process shows is its programme’s own, and its cut lands from there', async ({
  page,
}) => {
  await openApp(page, {
    sessions: [
      { pid: 1001, exe_name: 'music.exe' },
      { pid: 1003, exe_name: 'music.exe' },
      { pid: 1002, exe_name: 'game.exe' },
    ],
    feeds: [['music.exe', 'game.exe']],
  });

  // A feed is the program's, addressed at its lowest pid. The rail folds to
  // one row per program, so the click lands on the program's own row — the
  // wire under game.exe is still that wire, and the cut addresses the wire,
  // not the process on screen, which is the press that used to do nothing at
  // all.
  await railRow(page, 1001).locator('button').first().click();
  const wire = feedTargetRow(page, 'game.exe').locator('[data-feed-wire="music.exe"]');
  await expect(wire).toBeVisible();
  await resetCalls(page);

  await wire.locator('[data-feed-cut]').click();

  const removed = await callsFor(page, 'remove_feed_target');
  expect(removed).toHaveLength(1);
  expect(removed[0]?.args).toMatchObject({ sourcePid: 1001, targetPid: 1002 });
  await expect(wire).toHaveCount(0);
});

test('a device route and a feed are two verbs, and neither takes the other down', async ({
  page,
}) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV']);
  await resetCalls(page);

  // The feed is an additional path: no route is asked for again. The way back
  // rides the same toast every other verb uses — its own spec below holds the
  // card to the whole gesture.
  await appRow(page, 'music.exe').click();
  await feedTargetRow(page, 'game.exe').locator('[data-feed-plug]').click();

  expect(await callsFor(page, 'apply_route')).toHaveLength(0);
  expect(await callsFor(page, 'set_feed_target')).toHaveLength(1);

  // And stopping the route leaves the wire alone: the backend puts the tap back
  // on an engine of its own, so the rack has nothing to change. The header's
  // stop is confirm-once — the first press only arms it, so without the second
  // the route is never stopped and the assertion below would be vacuous.
  await stopAllRail(page).click();
  expect(await callsFor(page, 'stop_route')).toHaveLength(0);
  await stopAllRail(page).click();
  expect(await callsFor(page, 'stop_route')).toHaveLength(1);
  await expect(
    feedTargetRow(page, 'game.exe').locator('[data-feed-wire="music.exe"]'),
  ).toContainText('Feeding');
  expect(await callsFor(page, 'remove_feed_target')).toHaveLength(0);
});

test('a feed target that has never made a sound is found by search, and lands', async ({
  page,
}) => {
  // obs.exe holds no audio session — the session list cannot name it. The
  // windowed pool is the second tier, reached through the search box, and the
  // capture pin it receives covers sessions started after it.
  await openApp(page, { windowApps: [{ pid: 1004, exe_name: 'obs.exe' }] });
  await appRow(page, 'music.exe').click();

  await feedSearch(page).fill('obs');
  await feedTargetRow(page, 'obs.exe').locator('[data-feed-plug]').click();

  const feeds = await callsFor(page, 'set_feed_target');
  expect(feeds).toHaveLength(1);
  expect(feeds[0]?.args).toMatchObject({
    sourcePid: 1001,
    targetPid: 1004,
    targetExe: 'obs.exe',
  });
});

test('the search narrows both tiers, and Escape clears it', async ({ page }) => {
  await openApp(page, { windowApps: [{ pid: 1004, exe_name: 'obs.exe' }] });
  await appRow(page, 'music.exe').click();

  await feedSearch(page).fill('obs');
  await expect(feedTargetRow(page, 'game.exe')).toHaveCount(0);
  await expect(feedTargetRow(page, 'obs.exe')).toBeVisible();

  // Escape belongs to the field first: it clears the query instead of
  // dismissing whatever stands behind the rack.
  await feedSearch(page).press('Escape');
  await expect(feedTargetRow(page, 'game.exe')).toBeVisible();
});

test('a remembered feed to a running-but-silent app shows on the rack, and is pinned', async ({
  page,
}) => {
  await openApp(page, {
    windowApps: [{ pid: 1004, exe_name: 'obs.exe' }],
    feeds: [['music.exe', 'obs.exe']],
  });
  await appRow(page, 'music.exe').click();

  // The pool resolves the target half at boot, so the wire is on the rack —
  // and the restore pinned it, which the session list alone could never do.
  const wire = feedTargetRow(page, 'obs.exe').locator('[data-feed-wire="music.exe"]');
  await expect(wire).toBeVisible();
  await expect
    .poll(async () => (await callsFor(page, 'set_feed_target')).length, { timeout: 5_000 })
    .toBe(1);
  const feeds = await callsFor(page, 'set_feed_target');
  expect(feeds[0]?.args).toMatchObject({ sourcePid: 1001, targetPid: 1004 });
});

/** The carrier's playback side as the machine names it. */
const CARRIER = 'CABLE Input (VB-Audio Virtual Cable)';
/**
 * The carrier is a pipe, not an output.
 *
 * The user named its playback side in settings, so the rack must not hand it
 * back as a destination — a programme routed into the pipe is a feed's job, and
 * a feed owns both of its ends. The device cards are where the rack offers
 * outputs, so the name has to be missing there; the feed group is where it
 * belongs.
 */
test('the rack does not offer the carrier as a destination', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  await expect(deviceCardByName(page, 'TV')).toBeVisible();
  await expect(deviceCardByName(page, CARRIER)).toHaveCount(0);
});

/** A card by name without colliding with the feed group's own rows. */
function deviceCardByName(page: import('@playwright/test').Page, name: string) {
  return page.locator('main [data-device-card]').filter({ hasText: name });
}
