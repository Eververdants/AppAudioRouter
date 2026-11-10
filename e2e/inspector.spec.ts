import { expect, test } from '@playwright/test';
import {
  addDevice,
  appRow,
  applyPlan,
  callsFor,
  changePrimary,
  deviceRowShell,
  hub,
  openApp,
  rowValue,
} from './fixtures';

/**
 * The numbers a row carries, now inside the row.
 *
 * The seat is played by Windows itself: no stream of ours runs on that path, so
 * it has no delay and no share — its one lever is the programme's own session
 * volume. A copy is the only thing a delay can hold back or a share can
 * attenuate, and those two live in the copy's row rather than in a strip at the
 * bottom of the screen.
 *
 * The audio backend behind them is the fake runtime in `e2e/tauri/bridge.ts`.
 */

test('a second device makes a copy, and only the copy carries the two levers', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  // Naming the TV as main replaced the guess; from here on adding another
  // device piles on. Two devices means one of them is a copy this app
  // duplicates to — and a copy is the only thing a delay or a share can act on.
  await changePrimary(page, 'Speakers', 'TV');
  await addDevice(page, 'Speakers');

  await expect(deviceRowShell(page, 'Speakers')).toContainText('Copy');
  await expect(deviceRowShell(page, 'TV')).toContainText('Main');

  await applyPlan(page);
  expect((await callsFor(page, 'apply_route'))[0]?.args.deviceIds).toEqual(['tv', 'speakers']);

  // The seat keeps the session volume and nothing else…
  await expect(deviceRowShell(page, 'TV').locator('[data-row-value="primary"]')).toHaveCount(1);
  await expect(deviceRowShell(page, 'TV').locator('[data-row-value="delay"]')).toHaveCount(0);
  // …while the copy has the two levers only a copy can have.
  await expect(deviceRowShell(page, 'Speakers').locator('[data-row-value="delay"]')).toHaveCount(1);
  await expect(deviceRowShell(page, 'Speakers').locator('[data-row-value="share"]')).toHaveCount(1);
});

test("stepping a copy's delay writes this route's own layer", async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();
  await changePrimary(page, 'Speakers', 'TV');
  await addDevice(page, 'Speakers');
  await applyPlan(page);

  const delay = rowValue(page, 'Speakers', 'delay');
  await expect(delay).toHaveAttribute('aria-valuenow', '0');

  // The figure is the shared scrub control: the arrows step it, and one gesture
  // is one write. The row tunes *this route's copy*, so the write goes to the
  // route override layer rather than to the device's own number.
  await delay.focus();
  await page.keyboard.press('ArrowRight');
  await expect(delay).toHaveAttribute('aria-valuenow', '10');
  // A run of steps commits once the keys go quiet, so the write is waited for.
  await expect.poll(async () => (await callsFor(page, 'set_route_delay')).length).toBe(1);
  const delayed = await callsFor(page, 'set_route_delay');
  expect(delayed[0]?.args).toMatchObject({
    exeName: 'music.exe',
    deviceId: 'speakers',
    delayMs: 10,
  });
});

test('the seat tunes the session volume of the programme', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();
  await changePrimary(page, 'Speakers', 'TV');
  await addDevice(page, 'Speakers');

  const volume = rowValue(page, 'TV', 'primary');
  await expect(volume).toHaveAttribute('aria-valuenow', '100');

  // Stepping it talks to the backend per *programme* — music.exe, not per
  // device — because it is the session volume that moves.
  await volume.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(volume).toHaveAttribute('aria-valuenow', '95');
  await expect.poll(async () => (await callsFor(page, 'set_primary_volume')).length).toBe(1);
  expect((await callsFor(page, 'set_primary_volume'))[0]?.args).toMatchObject({
    exeName: 'music.exe',
    percent: 95,
  });

  // The floor is 5, because a session volume of 0 is true silence and no gain
  // could give the copies their loudness back. Eighteen more presses reach it,
  // and the slider stops there rather than stepping past.
  for (let step = 0; step < 18; step += 1) {
    await page.keyboard.press('ArrowLeft');
  }
  await expect(volume).toHaveAttribute('aria-valuenow', '5');
  await expect
    .poll(async () => (await callsFor(page, 'set_primary_volume')).at(-1)?.args.percent)
    .toBe(5);
});

test('a copy can be promoted to what the system plays directly', async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();

  // The TV took the seat through the add menu's switch section, replacing the
  // guess; the second pick added Speakers as the copy. The plan's own order
  // decides who plays directly — the TV, for being there first.
  await changePrimary(page, 'Speakers', 'TV');
  await addDevice(page, 'Speakers');
  await expect(deviceRowShell(page, 'TV')).toContainText('Main');
  await expect(deviceRowShell(page, 'Speakers')).toContainText('Copy');

  // The order number is the door to the seat: a copy's number is a button that
  // swaps the two, and the accessible name says what the press does rather than
  // what the row is.
  const promote = deviceRowShell(page, 'Speakers').getByRole('button', { name: 'Make primary' });
  await promote.click();
  await expect(deviceRowShell(page, 'Speakers')).toContainText('Main');
  await expect(deviceRowShell(page, 'TV')).toContainText('Copy');
  await expect(hub(page)).toHaveAttribute('aria-label', /Speakers \+ TV/);
  expect(await callsFor(page, 'apply_route')).toHaveLength(0);

  await applyPlan(page);
  expect((await callsFor(page, 'apply_route'))[0]?.args.deviceIds).toEqual(['speakers', 'tv']);
});

test("stepping a copy's delay never moves the primary seat", async ({ page }) => {
  await openApp(page);
  await appRow(page, 'music.exe').click();
  await changePrimary(page, 'Speakers', 'TV');
  await addDevice(page, 'Speakers');
  await expect(deviceRowShell(page, 'TV')).toContainText('Main');

  // The delay is the copy's compensation, not a vote on the seat: stepping it
  // earlier than the primary holds the sound back, and the seat stays where the
  // user put it.
  const delay = rowValue(page, 'Speakers', 'delay');
  await delay.focus();
  await page.keyboard.press('ArrowLeft');
  // `aria-valuenow` is the figure as the control reports it: the label on screen
  // uses a typographic minus, and a test that matched that character would be
  // testing the font, not the value.
  await expect(delay).toHaveAttribute('aria-valuenow', '-10');
  await expect(deviceRowShell(page, 'TV')).toContainText('Main');
  await expect(deviceRowShell(page, 'Speakers')).toContainText('Copy');
});
