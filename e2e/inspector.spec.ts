import { expect, test } from '@playwright/test';
import {
  appRow,
  callsFor,
  landRoute,
  openApp,
  pairRow,
  rowValue,
  selectionStrip,
} from './fixtures';

/**
 * The numbers a plugged pair carries, on the pair's own row.
 *
 * The seat is played by Windows itself: no stream of ours runs on that path, so
 * it has no delay and no share — its one lever is the programme's own session
 * volume. A copy is the only thing a delay can hold back or a share can
 * attenuate, and the two live on the copy's row, appearing only once the
 * programme has a second output for them to act on.
 *
 * The audio backend behind them is the fake runtime in `e2e/tauri/bridge.ts`.
 */

test('a second device makes a copy, and only the copy carries the two levers', async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  // The seat keeps the session volume and nothing else…
  await expect(pairRow(page, 'TV', 'music.exe').locator('[data-row-value="primary"]')).toHaveCount(
    1,
  );
  await expect(pairRow(page, 'TV', 'music.exe').locator('[data-row-value="delay"]')).toHaveCount(0);
  // …while the copy has the two levers only a copy can have.
  await expect(
    pairRow(page, 'Speakers', 'music.exe').locator('[data-row-value="delay"]'),
  ).toHaveCount(1);
  await expect(
    pairRow(page, 'Speakers', 'music.exe').locator('[data-row-value="share"]'),
  ).toHaveCount(1);

  // And a programme with a single output shows no levers at all: there is no
  // copy for a delay to hold back.
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV']);
  await expect(pairRow(page, 'TV', 'music.exe').locator('[data-row-value="primary"]')).toHaveCount(
    1,
  );
  await expect(pairRow(page, 'TV', 'music.exe').locator('[data-row-value="delay"]')).toHaveCount(0);
});

test("stepping a copy's delay writes this route's own layer", async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  const delay = rowValue(page, 'Speakers', 'music.exe', 'delay');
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
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  const volume = rowValue(page, 'TV', 'music.exe', 'primary');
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
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  // The open socket is the door to the seat: pressing it re-orders the route so
  // Windows plays that device directly — and because routing lands as you plug,
  // the reorder is already on the backend when the click answers.
  await pairRow(page, 'Speakers', 'music.exe').locator('[data-make-main]').click();

  const applied = await callsFor(page, 'apply_route');
  expect(applied.at(-1)?.args.deviceIds).toEqual(['speakers', 'tv']);
  await expect(
    pairRow(page, 'Speakers', 'music.exe').locator('[data-row-value="primary"]'),
  ).toHaveCount(1);
  await expect(pairRow(page, 'TV', 'music.exe').locator('[data-row-value="delay"]')).toHaveCount(1);
});

test("stepping a copy's delay never moves the primary seat", async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  // The delay is the copy's compensation, not a vote on the seat: stepping it
  // earlier than the primary holds the sound back, and the seat stays where the
  // user put it.
  const delay = rowValue(page, 'Speakers', 'music.exe', 'delay');
  await delay.focus();
  await page.keyboard.press('ArrowLeft');
  // `aria-valuenow` is the figure as the control reports it: the label on screen
  // uses a typographic minus, and a test that matched that character would be
  // testing the font, not the value.
  await expect(delay).toHaveAttribute('aria-valuenow', '-10');
  await expect(pairRow(page, 'TV', 'music.exe').locator('[data-make-main]')).toHaveCount(0);
  await expect(pairRow(page, 'Speakers', 'music.exe').locator('[data-make-main]')).toBeVisible();
});

test('the selection strip carries the one per-programme lever: the source gain', async ({
  page,
}) => {
  await openApp(page, { sourceVolumes: [['music.exe', 80]] });
  await appRow(page, 'music.exe').click();

  const gain = selectionStrip(page).locator('[role="slider"]');
  await expect(gain).toHaveAttribute('aria-valuenow', '80');

  await gain.focus();
  await page.keyboard.press('ArrowRight');
  await expect(gain).toHaveAttribute('aria-valuenow', '85');
  await expect
    .poll(async () => (await callsFor(page, 'set_source_volume')).at(-1)?.args)
    .toMatchObject({ exeName: 'music.exe', percent: 85 });
});
