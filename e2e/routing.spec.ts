import { expect, test } from '@playwright/test';
import {
  addDevice,
  appRow,
  applyButton,
  applyPlan,
  availableRow,
  callsFor,
  changePrimary,
  deviceRowShell,
  emit,
  hub,
  openApp,
  setSessions,
} from './fixtures';

/**
 * The plan/fact two-step at the centre of the table: what the app list reports,
 * what picking a programme stages, and what pressing apply actually asks the
 * backend for.
 *
 * Staging is a question and the route is the answer, so these tests are about
 * when an apply button exists at all — and about the one record a landed route
 * leaves on the screen. The table, unlike the board it replaced, always lists
 * every output: the ones the plan reaches as rows, the rest as available
 * buttons. "Is it on the plan" is therefore answered by which collection a
 * device sits in, not by whether it is drawn.
 *
 * The audio backend behind them is the fake runtime in `e2e/tauri/bridge.ts`, so
 * these run the same on any machine — including CI.
 */

test('shows the apps the backend reports, and stages a plan once one is picked', async ({
  page,
}) => {
  await openApp(page);

  await expect(appRow(page, 'music.exe')).toBeVisible();
  await expect(appRow(page, 'game.exe')).toBeVisible();
  // Nothing is picked, so nothing is staged: an empty table is a heading asking
  // for a programme, not an inventory of hardware with nowhere to be.
  await expect(deviceRowShell(page, 'Speakers')).toHaveCount(0);
  await expect(applyButton(page)).toHaveCount(0);

  // Picking a programme stages the device it already plays through, and that is
  // what turns it into the seat. The row is where the plan is read, not where a
  // device is switched off — the seat has no remove button at all.
  await appRow(page, 'music.exe').click();
  await expect(deviceRowShell(page, 'Speakers')).toBeVisible();
  await expect(deviceRowShell(page, 'Speakers')).toContainText('Main');

  // A device the plan does not reach is an *available* row rather than a row on
  // the plan, and it is one press away.
  await expect(deviceRowShell(page, 'TV')).toHaveCount(0);
  await expect(availableRow(page, 'TV')).toBeVisible();
});

test('selecting an app stages the device it plays through, without routing it', async ({
  page,
}) => {
  await openApp(page);

  await appRow(page, 'music.exe').click();

  // The system default is what an unrouted app plays through, and it is what
  // the table stages — the screen opens on the reality, not on a guess.
  await expect(hub(page)).toHaveAttribute('aria-label', /Speakers/);
  // The app list stays quiet about it: every unrouted programme plays through
  // the same system default, so replaying that down the list would be a column
  // of identical text.
  await expect(appRow(page, 'music.exe')).not.toContainText('Speakers');

  // One assigned row, and no button to press: where the sound already goes is
  // not a change.
  await expect(page.locator('main [data-device-row]')).toHaveCount(1);
  await expect(applyButton(page)).toHaveCount(0);
  expect(await callsFor(page, 'apply_route')).toHaveLength(0);
});

test('shows an unrouted app on the device its own session is on', async ({ page }) => {
  // The multi-sound-card shape from issue #2: a program with its own device
  // menu (a game, a recorder) plays through the TV without ever writing the
  // per-app assignment Windows keeps, so the system default — the speakers —
  // is not where its sound goes. The list and the table have to say TV; the
  // system default was the answer that put the program under the wrong device.
  await openApp(page, {
    sessions: [{ pid: 1001, exe_name: 'music.exe', device_ids: ['tv'] }],
  });

  // The list only speaks when the answer is surprising: an unrouted program
  // heard on the default says nothing, this one names the device.
  await expect(appRow(page, 'music.exe')).toContainText('TV');

  await appRow(page, 'music.exe').click();

  // The seat is the endpoint the sound is really on, and nothing is asked:
  // where the audio already goes is not a change.
  await expect(deviceRowShell(page, 'TV')).toContainText('Main');
  await expect(deviceRowShell(page, 'Speakers')).toHaveCount(0);
  await expect(applyButton(page)).toHaveCount(0);
  expect(await callsFor(page, 'apply_route')).toHaveLength(0);
});

test('a plan that is where the sound already goes is not a question', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  // Pressing here would move nothing audible and would pin the programme to the
  // endpoint it is already on — the state the startup notice apologises for. So
  // the control does not exist, which is a stronger statement than "disabled".
  await expect(applyButton(page)).toHaveCount(0);
  expect(await callsFor(page, 'apply_route')).toHaveLength(0);
});

test('applying routes a real change, and a re-selected app is not asked again', async ({
  page,
}) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();
  // Naming another device as the seat is the change: the plan now departs from
  // where the sound is going, and the press is a question again.
  await changePrimary(page, 'Speakers', 'TV');
  await expect(applyButton(page)).toHaveCount(1);

  await applyPlan(page);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();

  const applied = await callsFor(page, 'apply_route');
  expect(applied).toHaveLength(1);
  expect(applied[0]?.args).toMatchObject({
    pid: 1001,
    exeName: 'music.exe',
    deviceIds: ['tv'],
  });

  // What was staged is now playing, so the press is gone — asking would be
  // asking the user to confirm what they can hear.
  await expect(applyButton(page)).toHaveCount(0);

  // Another app stages its own target...
  await appRow(page, 'game.exe').click();
  await expect(hub(page)).toContainText('game.exe');
  // ...and coming back to the routed one does not ask to confirm what the user
  // is already looking at.
  await appRow(page, 'music.exe').click();
  await expect(applyButton(page)).toHaveCount(0);
  // The rail now says where the programme is going, because now there is
  // somewhere to name.
  await expect(appRow(page, 'music.exe')).toContainText('TV');
});

test('the row that carries the route is the one that names the seat', async ({ page }) => {
  await openApp(page);

  await appRow(page, 'music.exe').click();
  // "Play through the TV instead" is said through the add menu's switch
  // section: a device from outside the plan takes the seat and the staged
  // guess — the app's own guess, nothing the user asked for — leaves with it.
  await changePrimary(page, 'Speakers', 'TV');
  await expect(hub(page)).toHaveAttribute('aria-label', /TV/);

  await applyPlan(page);

  await expect(deviceRowShell(page, 'TV')).toContainText('Main');
  await expect(deviceRowShell(page, 'Speakers')).toHaveCount(0);
});

test('naming another device as main replaces the staged guess', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  // The table staged "Speakers" on its own — the app's guess about where the
  // programme plays, not something the user asked for. Handing the seat to the
  // TV must mean "play through the TV instead", never "play through both": a
  // second copy on a device nobody picked is the one mistake this screen exists
  // to prevent.
  await changePrimary(page, 'Speakers', 'TV');
  await expect(hub(page)).toHaveAttribute('aria-label', /TV/);
  await expect(hub(page)).not.toHaveAttribute('aria-label', /Speakers/);

  await applyPlan(page);
  const applied = await callsFor(page, 'apply_route');
  expect(applied).toHaveLength(1);
  expect(applied[0]?.args.deviceIds).toEqual(['tv']);
});

test('adding a device appends a copy and leaves the seat alone', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  await addDevice(page, 'TV');
  await expect(hub(page)).toHaveAttribute('aria-label', /TV/);
  // The add menu only ever appends: the staged guess keeps the seat it was
  // staged in, and the TV joins the plan's tail as a copy.
  await expect(deviceRowShell(page, 'Speakers')).toContainText('Main');
  await expect(deviceRowShell(page, 'TV')).toContainText('Copy');

  // Re-reading the programme's own route back into the table is the whole of
  // "undo my picks": selecting a programme prefills the plan from reality, so
  // nothing has been applied and there is nothing to reverse.
  await appRow(page, 'music.exe').click();
  await expect(hub(page)).toHaveAttribute('aria-label', /Speakers/);

  expect(await callsFor(page, 'apply_route')).toHaveLength(0);
});

test('a route may never be left with nowhere to play', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  // Only the copies carry a way out. The seat is the seat: a programme whose
  // sound goes nowhere is not a state this app offers, and there is no way back
  // from it that does not involve the system default anyway.
  const removeButtons = page
    .locator('main [data-device-row]')
    .getByRole('button', { name: /from the plan$/ });
  await expect(removeButtons).toHaveCount(0);
  await expect(hub(page)).toHaveAttribute('aria-label', /Speakers/);

  // And that zero is a guard rather than an empty selector: the copy added below
  // is found by this very locator, so pressing it is what shows the seat has no
  // such button — the row going away is the only evidence that the plan still
  // holds one device.
  await addDevice(page, 'TV');
  await expect(removeButtons).toHaveCount(1);
  await removeButtons.click();
  await expect(deviceRowShell(page, 'TV')).toHaveCount(0);
  await expect(deviceRowShell(page, 'Speakers')).toBeVisible();
  await expect(removeButtons).toHaveCount(0);
  await expect(hub(page)).toHaveAttribute('aria-label', /Speakers/);
  expect(await callsFor(page, 'apply_route')).toHaveLength(0);
});

test('the activity tab shows what the app did', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();
  await changePrimary(page, 'Speakers', 'TV');
  await applyPlan(page);

  await page.locator('[data-view="activity"]').click();
  await expect(page.getByText('Routed music.exe to TV')).toBeVisible();

  await page.locator('[data-view="router"]').click();
  await expect(deviceRowShell(page, 'TV')).toBeVisible();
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
