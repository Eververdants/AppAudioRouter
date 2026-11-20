import { expect, test } from '@playwright/test';
import {
  appRow,
  emit,
  landRoute,
  openApp,
  programCard,
  railRow,
  setWindowFocused,
} from './fixtures';

/**
 * The rings report one fact — this programme is rendering audio right now — and
 * a window nobody is looking at stops painting them.
 *
 * This is the loop that survived the board and the capsule both: the ring is
 * worn in two places now (the list, and the card of the programme the plug
 * buttons are aimed at), and both are gated on the same hook. Nothing here
 * polls — every transition is an event the fake emits the way the backend's
 * notification thread would.
 *
 * The audio backend behind them is the fake runtime in `e2e/tauri/bridge.ts`.
 */

test('a resting window unmounts the pulsing ring rather than pausing it', async ({ page }) => {
  await openApp(page);

  // A route first, so the programme is one the rack is naming — the card's
  // lamp and the list's ring are the two places the fact is worn.
  await landRoute(page, 'music.exe', ['TV']);

  // The row's ring reports the fact plainly: this programme is rendering audio
  // right now. The loop is a CSS animation on a `con-ring-live` class, so
  // reading the class is reading the loop — a paused one would leave it on.
  await emit(page, 'session-activity', { pid: 1001, active: true });
  const railRing = railRow(page, 1001).locator('.con-ring');
  const cardLamp = programCard(page, 'music.exe').locator('[data-sounding-lamp]');
  await expect(railRing).toHaveClass(/con-ring-live/);

  // The window loses the OS focus, so nobody can see it. Counted across the
  // page rather than row by row: a gate left behind at any one of these mounts
  // would go on repainting a window nobody is looking at.
  await setWindowFocused(page, false);
  await expect(page.locator('.con-ring-live')).toHaveCount(0);
  // The rings themselves are still drawn: what left is the loop, not the report.
  await expect(railRing).toHaveCount(1);

  // And the gate is a gate, not a one-way switch — back in view, back pulsing.
  await setWindowFocused(page, true);
  await expect(railRing).toHaveClass(/con-ring-live/);

  // A programme that stops rendering takes the loop with it.
  await emit(page, 'session-activity', { pid: 1001, active: false });
  await expect(railRing).not.toHaveClass(/con-ring-live/);

  // The card's lamp reports the same fact without looping: it lights on the
  // activity event and darkens when it ends, with no repaint of its own to gate.
  await emit(page, 'session-activity', { pid: 1001, active: true });
  await expect(cardLamp).toHaveClass(/led-accent/);
  await emit(page, 'session-activity', { pid: 1001, active: false });
  await expect(cardLamp).not.toHaveClass(/led-accent/);

  // The selection is what the lamp reads — a programme without a route wears it
  // on its preview band, and it follows the programme, not the route.
  await appRow(page, 'game.exe').click();
  await expect(
    page.locator('main [data-program-preview="game.exe"] [data-sounding-lamp]'),
  ).not.toHaveClass(/led-accent/);
});
