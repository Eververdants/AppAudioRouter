import { expect, test } from '@playwright/test';
import { appRow, callsFor, emit, landRoute, openApp, pairRow, railRow } from './fixtures';

/**
 * A programme's own view of itself, as opposed to the one being edited: sibling
 * processes of one executable reporting one fact, one icon ask per executable,
 * a measured delay that only exists with the engine that measured it, and the
 * rack — the one surface that answers "where is sound going" for everything at
 * once.
 *
 * The audio backend behind them is the fake runtime in `e2e/tauri/bridge.ts`.
 */

test('a programme still sounds when a sibling process makes the sound', async ({ page }) => {
  // Every reader asks per program: the process rendering audio is often not the
  // one the list showed first, and a row saying 未在播放 while its sibling
  // pulses reads as the route having failed.
  await openApp(page, {
    sessions: [
      { pid: 1001, exe_name: 'music.exe' },
      { pid: 1003, exe_name: 'music.exe' },
    ],
  });

  await emit(page, 'session-activity', { pid: 1003, active: true });
  await expect(railRow(page, 1003).locator('.con-ring')).toHaveClass(/con-ring-live/);
  await expect(railRow(page, 1001).locator('.con-ring')).toHaveClass(/con-ring-live/);

  // The stage's preview reads the same answer for the programme it names.
  await appRow(page, 'music.exe').click();
  await expect(page.locator('main [data-program-preview="music.exe"]')).toContainText('music.exe');
});

test('an executable with two processes is asked for one icon', async ({ page }) => {
  await openApp(page, {
    sessions: [
      { pid: 1001, exe_name: 'music.exe' },
      { pid: 1003, exe_name: 'music.exe' },
    ],
  });

  // Wait for the pixels to land, not for the first ask: the ask is fire-and-forget
  // after the list, and a data URL is final — so once the tile is filled, every
  // ask this pass meant to make has been made.
  await expect(railRow(page, 1001).locator('img')).toBeVisible();
  await expect(railRow(page, 1003).locator('img')).toBeVisible();

  // One ask per executable, from the first session's pid — asking per session is
  // how a sibling dying mid-ask wrote `null` over the good answer for all of them.
  const asked = (await callsFor(page, 'get_process_icon')).map((call) => call.args.pid);
  expect(new Set(asked).size).toBe(1);
  expect(asked[0]).toBe(1001);
});

test('a copy’s measured delay arrives with its engine, not before', async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  const delayCell = pairRow(page, 'Speakers', 'music.exe').locator('[data-row-value="delay"]');
  // `apply_route` answers before the mirrors are open, so there is nothing to
  // report yet — an invented 0 would read as "this one is already aligned".
  await expect(delayCell).not.toHaveAttribute('title', /Measured/);

  // The engine's fourth event is the only moment its readings exist; nothing
  // else asks again, and nothing here polls.
  await emit(page, 'duplication-ready', { pid: 1001, generation: 1 });
  await expect(delayCell).toHaveAttribute('title', /Measured 20 ms/);

  // The seat is played by Windows itself: there is no stream of ours there to
  // measure, so its row never carries a reading — not even after the engine
  // reported one for its own devices.
  const seatCell = pairRow(page, 'TV', 'music.exe').locator('[data-row-value="primary"]');
  await expect(seatCell).toBeVisible();
  await expect(seatCell).not.toHaveAttribute('title', /Measured/);
});

test('the rack answers for every programme at once; the rail names where each plays', async ({
  page,
}) => {
  await openApp(page);

  await landRoute(page, 'music.exe', ['TV']);
  await landRoute(page, 'game.exe', ['TV']);

  // Both programmes are named where they play — on the device card that carries
  // them, and again on their own rail rows: the row's second line answers
  // "where is this one playing" without a scan across the cards.
  await expect(pairRow(page, 'TV', 'music.exe')).toBeVisible();
  await expect(pairRow(page, 'TV', 'game.exe')).toBeVisible();
  await expect(appRow(page, 'music.exe')).toContainText('TV');
  await expect(appRow(page, 'game.exe')).toContainText('TV');
});
