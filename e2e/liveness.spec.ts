import { expect, test } from '@playwright/test';
import {
  appRow,
  applyPlan,
  changePrimary,
  emit,
  openApp,
  railRow,
  routedCapsule,
  routedRow,
  setWindowFocused,
} from './fixtures';

/**
 * The rings report one fact — this programme is rendering audio right now — and
 * a window nobody is looking at stops painting them.
 *
 * This is the loop that survived the board. The board's wires were the other
 * one, and they left with the board: a table has no line to animate, and the
 * number beside a row is a reading, not a moving thing. What remains is the
 * concentric mark in four places (the list, the capsule, its list and the
 * status page), all of them gated on the same hook. Nothing here polls — every
 * transition is an event the fake emits the way the backend's notification
 * thread would.
 *
 * The audio backend behind them is the fake runtime in `e2e/tauri/bridge.ts`.
 */

test('a resting window unmounts the pulsing ring rather than pausing it', async ({ page }) => {
  await openApp(page);

  // A route first, because two of the four places a ring is worn only exist once
  // the programme has one: the capsule counts routed programmes, and the status
  // page lists them.
  await appRow(page, 'music.exe').click();
  await changePrimary(page, 'Speakers', 'TV');
  await applyPlan(page);

  // The row's ring reports the fact plainly: this programme is rendering audio
  // right now. The loop is a CSS animation on a `con-ring-live` class, so
  // reading the class is reading the loop — a paused one would leave it on.
  await emit(page, 'session-activity', { pid: 1001, active: true });
  const railRing = railRow(page, 1001).locator('.con-ring');
  const pillRing = routedCapsule(page).locator('.con-ring');
  await expect(railRing).toHaveClass(/con-ring-live/);
  await expect(pillRing).toHaveClass(/con-ring-live/);

  // The capsule's own list row wears one too, on the far side of a click —
  // a mount the table never passes a gate to.
  await routedCapsule(page).click();
  const panelRing = routedRow(page, 1001).locator('.con-ring');
  await expect(panelRing).toHaveClass(/con-ring-live/);

  // The window loses the OS focus, so nobody can see it. Counted across the
  // page rather than row by row: a gate left behind at any one of these mounts
  // would go on repainting a window nobody is looking at.
  await setWindowFocused(page, false);
  await expect(page.locator('.con-ring-live')).toHaveCount(0);
  // The rings themselves are still drawn: what left is the loop, not the report.
  await expect(railRing).toHaveCount(1);
  await expect(pillRing).toHaveCount(1);
  await expect(panelRing).toHaveCount(1);

  // And the gate is a gate, not a one-way switch — back in view, back pulsing.
  await setWindowFocused(page, true);
  await expect(railRing).toHaveClass(/con-ring-live/);
  await expect(pillRing).toHaveClass(/con-ring-live/);
  await expect(panelRing).toHaveClass(/con-ring-live/);

  await routedCapsule(page).click();

  // The status page is the fourth mount, and the one that can be forgotten: it
  // is a separate component, reading the same fact through its own selector.
  await page.locator('[data-view="status"]').click();
  const cardRing = page.locator('[data-briefing-card="music.exe"] .con-ring');
  await expect(cardRing).toHaveClass(/con-ring-live/);
  await setWindowFocused(page, false);
  await expect(page.locator('.con-ring-live')).toHaveCount(0);
  await expect(cardRing).toHaveCount(1);
  await setWindowFocused(page, true);
  await expect(cardRing).toHaveClass(/con-ring-live/);

  // A programme that stops rendering takes the loop with it. The rail lives on
  // the routing surface, so walk back before reading it.
  await page.locator('[data-view="router"]').click();
  await emit(page, 'session-activity', { pid: 1001, active: false });
  await expect(railRing).not.toHaveClass(/con-ring-live/);
});
