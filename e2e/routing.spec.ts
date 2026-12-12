import { expect, test } from '@playwright/test';
import {
  appRow,
  callsFor,
  deviceCard,
  emit,
  landRoute,
  openApp,
  pairRow,
  plug,
  rack,
  railRow,
  selectionStrip,
  selectionToggle,
  setSessions,
  stopAllRail,
} from './fixtures';

/**
 * The plugboard: clicking a plug lands the route immediately, and the toast
 * offers the way back. There is no plan to stage and no apply to press — so
 * these specs are about what a click asks the backend for, what the rack shows
 * once it has landed, and the two halves of the interaction: the plug, which
 * works on the selection from the left list, and the unplug / make-main pair,
 * which belong to the (device, program) row they sit on.
 *
 * The audio backend behind them is the fake runtime in `e2e/tauri/bridge.ts`, so
 * these run the same on any machine — including CI.
 */

test('an empty selection leaves the rack ready but idle', async ({ page }) => {
  await openApp(page);

  await expect(rack(page)).toBeVisible();
  // The rack says what is missing. Chips live inside a selected programme's
  // group, so with no hand on one there is nothing for a plug to land on and
  // none is drawn.
  await expect(rack(page)).toContainText('No app selected');
  await expect(page.locator('main [data-plug]')).toHaveCount(0);
  expect(await callsFor(page, 'apply_route')).toHaveLength(0);
});

test('plugging lands the route at once, with the undo offer beside it', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();
  await expect(page.locator('main [data-program-preview="music.exe"]')).toContainText('music.exe');

  await plug(page, 'TV');

  const applied = await callsFor(page, 'apply_route');
  expect(applied).toHaveLength(1);
  expect(applied[0]?.args).toMatchObject({
    pid: 1001,
    exeName: 'music.exe',
    deviceIds: ['tv'],
  });
  // The rack shows the pair on the device it landed on, and the undo offer
  // stands for eight seconds — the safety the old apply button used to be.
  await expect(pairRow(page, 'TV', 'music.exe')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  // The rail's second fact names where the programme now plays, not a count.
  await expect(railRow(page, 1001)).toContainText('TV');
});

test('one programme per click: each selection gets its own route', async ({ page }) => {
  await openApp(page);

  // The everyday path — Music to the TV, then Game to the TV as well — is two
  // selections and two plugs, with no mode to leave and nothing to accumulate.
  await landRoute(page, 'music.exe', ['TV']);

  await appRow(page, 'game.exe').click();
  await plug(page, 'TV');

  const applied = await callsFor(page, 'apply_route');
  expect(applied).toHaveLength(2);
  expect(applied[0]?.args).toMatchObject({ pid: 1001, deviceIds: ['tv'] });
  expect(applied[1]?.args).toMatchObject({ pid: 1002, deviceIds: ['tv'] });
});

test('a second plug joins as a copy; the seat never moves on its own', async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV']);

  await plug(page, 'Speakers');

  const applied = await callsFor(page, 'apply_route');
  expect(applied).toHaveLength(2);
  // The route keeps its order: the TV stays the device Windows plays directly,
  // and the Speakers join the tail as a copy.
  expect(applied[1]?.args.deviceIds).toEqual(['tv', 'speakers']);
  await expect(pairRow(page, 'TV', 'music.exe').locator('[data-make-main]')).toHaveCount(0);
  await expect(pairRow(page, 'Speakers', 'music.exe').locator('[data-make-main]')).toBeVisible();
});

test('the checkbox selects several programmes, and one plug lands on all of them', async ({
  page,
}) => {
  await openApp(page);

  await selectionToggle(page, 'music.exe').click();
  await selectionToggle(page, 'game.exe').click();
  await expect(selectionStrip(page)).toContainText('2 selected');

  await plug(page, 'TV');

  const applied = await callsFor(page, 'apply_route');
  expect(applied).toHaveLength(2);
  expect(applied[0]?.args).toMatchObject({ pid: 1001, deviceIds: ['tv'] });
  expect(applied[1]?.args).toMatchObject({ pid: 1002, deviceIds: ['tv'] });
  // One undo offer for the whole gesture: it puts both programmes back.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
});

test('an output the route already has is not offered again', async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV']);

  // The programme is on the TV now: that row is in its group, and the add row
  // under it holds only the outputs the route is not on. An invitation to do
  // nothing is not an invitation.
  await appRow(page, 'music.exe').click();
  await expect(deviceCard(page, 'TV')).toHaveCount(0);
  await expect(deviceCard(page, 'Speakers')).toBeVisible();
  expect(await callsFor(page, 'apply_route')).toHaveLength(1);
});

test('unplug takes one device off; the last one stops the whole route', async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  // One pair, one way out: the row's own unplug, whatever the selection is.
  await pairRow(page, 'TV', 'music.exe').locator('[data-unplug]').click();
  const applied = await callsFor(page, 'apply_route');
  expect(applied.at(-1)?.args.deviceIds).toEqual(['speakers']);
  await expect(pairRow(page, 'TV', 'music.exe')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();

  // The program's only device: pulling it takes the route down, so it asks
  // first — the same courtesy a stop has always shown.
  const last = pairRow(page, 'Speakers', 'music.exe').locator('[data-unplug] button');
  await last.click();
  expect(await callsFor(page, 'stop_route')).toHaveLength(0);
  await last.click();
  expect(await callsFor(page, 'stop_route')).toHaveLength(1);
  await expect(pairRow(page, 'Speakers', 'music.exe')).toHaveCount(0);

  // And the undo covers the last move — it puts back the route as it stood
  // when the final device left: one output, still on the Speakers.
  await page.getByRole('button', { name: 'Undo' }).click();
  const restored = await callsFor(page, 'apply_route');
  expect(restored.at(-1)?.args.deviceIds).toEqual(['speakers']);
  await expect(pairRow(page, 'Speakers', 'music.exe')).toBeVisible();
});

test('the open socket of a copy moves the seat there', async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  await pairRow(page, 'Speakers', 'music.exe').locator('[data-make-main]').click();

  const applied = await callsFor(page, 'apply_route');
  expect(applied.at(-1)?.args.deviceIds).toEqual(['speakers', 'tv']);
  // Roles have swapped in place: the Speakers' socket is lit now, the TV's is
  // open and offering the move back.
  await expect(pairRow(page, 'Speakers', 'music.exe').locator('[data-make-main]')).toHaveCount(0);
  await expect(pairRow(page, 'TV', 'music.exe').locator('[data-make-main]')).toBeVisible();
});

test('an unrouted programme names the output it is on, and keeps it as the seat', async ({
  page,
}) => {
  // A reading is not a destination. Windows is already playing this programme
  // somewhere, and the stage says where and who is driving it — but the chip
  // for that same output is still offered, because pressing it is how a
  // programme is *pinned* there. Counting the reading as a destination hid
  // every chip and left such a programme unroutable from the stage.
  //
  // What the first plug elsewhere must not do is turn the heard output into a
  // copy: it stays in front, as the seat Windows plays natively, because a copy
  // is the only seat a software delay can hold and a slow device handed that
  // seat can never be brought into step.
  await openApp(page, {
    sessions: [
      { pid: 1001, exe_name: 'music.exe', device_ids: ['speakers'] },
      { pid: 1002, exe_name: 'game.exe' },
    ],
  });
  await appRow(page, 'music.exe').click();

  const preview = page.locator('main [data-program-preview="music.exe"]');
  await expect(preview).toContainText('Speakers');
  await expect(preview).toContainText('System');
  await expect(deviceCard(page, 'Speakers')).toBeVisible();

  await plug(page, 'TV');

  const applied = await callsFor(page, 'apply_route');
  expect(applied).toHaveLength(1);
  expect(applied[0]?.args.deviceIds).toEqual(['speakers', 'tv']);
});

test('the activity tab shows what the app did', async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV']);

  await page.locator('[data-view="activity"]').click();
  await expect(page.getByText('Plugged music.exe into TV')).toBeVisible();

  await page.locator('[data-view="router"]').click();
  await expect(pairRow(page, 'TV', 'music.exe')).toBeVisible();
});

test('the rail header offers a way back for everything, and asks once before taking it', async ({
  page,
}) => {
  await openApp(page);

  // Nothing is routed, so there is nothing to take back.
  await expect(stopAllRail(page)).toBeHidden();

  await landRoute(page, 'music.exe', ['TV']);

  // The way out of every route at once sits in the list header.
  await expect(stopAllRail(page)).toBeVisible();
  await stopAllRail(page).click();
  // First press only asks.
  expect(await callsFor(page, 'stop_route')).toHaveLength(0);

  await stopAllRail(page).click();
  expect(await callsFor(page, 'stop_route')).toHaveLength(1);
  // And with nothing left routed, the offer goes away with it.
  await expect(stopAllRail(page)).toBeHidden();
});

test('a backend notification brings a newly playing app onto the list', async ({ page }) => {
  await openApp(page);

  await setSessions(page, [
    { pid: 1001, exe_name: 'music.exe' },
    { pid: 1002, exe_name: 'game.exe' },
    { pid: 1003, exe_name: 'browser.exe' },
  ]);
  await emit(page, 'audio-changed', { devices: false, sessions: true });

  await expect(appRow(page, 'browser.exe')).toBeVisible();
});
