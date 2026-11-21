import { expect, test } from '@playwright/test';
import {
  appRow,
  callsFor,
  delayField,
  delayStep,
  landRoute,
  openApp,
  pairRow,
  rowValue,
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

test("stepping a copy's delay writes the device's own number", async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  const field = delayField(page, 'Speakers', 'music.exe');
  await expect(field).toHaveValue('0');

  // The delay belongs to the device: the row's stepper writes the same store
  // value the settings page edits, not an override that only this route sees.
  await delayStep(page, 'Speakers', 'music.exe', 'up').click();
  await expect(field).toHaveValue('+10');
  await expect.poll(async () => (await callsFor(page, 'set_device_delay')).length).toBe(1);
  expect((await callsFor(page, 'set_device_delay'))[0]?.args).toMatchObject({
    deviceId: 'speakers',
    delayMs: 10,
  });

  // Typing an exact figure goes through the same write, and the field shows it
  // signed: positive holds this device back, negative lets the others wait.
  await field.fill('150');
  await field.press('Enter');
  await expect(field).toHaveValue('+150');
  await expect
    .poll(async () => (await callsFor(page, 'set_device_delay')).at(-1)?.args)
    .toMatchObject({ deviceId: 'speakers', delayMs: 150 });
});

test('a press that drifts off the minus still steps the delay, once', async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  const step = delayStep(page, 'Speakers', 'music.exe', 'down');
  const box = await step.boundingBox();
  if (box === null) throw new Error('the minus has no box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Press on the minus and release a few pixels to the right, inside the value
  // field: a real hand does this all the time with a trackpad. Only the press
  // used to count as an activation, so the click was lost with the release.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 20, cy, { steps: 2 });
  await page.mouse.up();

  await expect(
    pairRow(page, 'Speakers', 'music.exe').locator('[data-row-value="delay"]'),
  ).toHaveAttribute('data-delay-ms', '-10');
  // The press stepped; the click that never landed on the button cannot add a
  // second write.
  await expect.poll(async () => (await callsFor(page, 'set_device_delay')).length).toBe(1);
});

test("the copy row's delay and the settings page are the same number", async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  // Set it on the routing page…
  await delayStep(page, 'Speakers', 'music.exe', 'up').click();
  await delayStep(page, 'Speakers', 'music.exe', 'up').click();
  await expect(delayField(page, 'Speakers', 'music.exe')).toHaveValue('+20');

  // …and the settings page's own row reads it back.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Delay compensation', exact: true }).click();
  const settings = page.getByLabel('Delay compensation of Speakers in milliseconds');
  await expect(settings).toHaveValue('+20');

  // Editing there comes back to the stage, because there is one value and two
  // doors to it — never two copies of the number to keep in step.
  await settings.fill('150');
  await settings.press('Enter');
  await expect
    .poll(async () => (await callsFor(page, 'set_device_delay')).at(-1)?.args)
    .toMatchObject({ deviceId: 'speakers', delayMs: 150 });
  await page.locator('[data-view="router"]').click();
  await expect(delayField(page, 'Speakers', 'music.exe')).toHaveValue('+150');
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
  const cell = pairRow(page, 'Speakers', 'music.exe').locator('[data-row-value="delay"]');
  await delayStep(page, 'Speakers', 'music.exe', 'down').click();
  // The machine-readable value, not the printed text: the label uses a
  // typographic minus, and a test that matched that character would be testing
  // the font, not the number.
  await expect(cell).toHaveAttribute('data-delay-ms', '-10');
  await expect(pairRow(page, 'TV', 'music.exe').locator('[data-make-main]')).toHaveCount(0);
  await expect(pairRow(page, 'Speakers', 'music.exe').locator('[data-make-main]')).toBeVisible();
});

test('the stage preview carries the one per-programme lever: the source gain', async ({ page }) => {
  await openApp(page, { sourceVolumes: [['music.exe', 80]] });
  await appRow(page, 'music.exe').click();

  const gain = page.locator('main [data-program-preview="music.exe"]').locator('[role="slider"]');
  await expect(gain).toHaveAttribute('aria-valuenow', '80');

  await gain.focus();
  await page.keyboard.press('ArrowRight');
  await expect(gain).toHaveAttribute('aria-valuenow', '85');
  await expect
    .poll(async () => (await callsFor(page, 'set_source_volume')).at(-1)?.args)
    .toMatchObject({ exeName: 'music.exe', percent: 85 });
});
