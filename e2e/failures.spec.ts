import { expect, test } from '@playwright/test';
import { DEFAULT_STATE, installBridge } from './tauri/bridge';
import { appRow, callsFor, deviceCard, emit, landRoute, openApp, setFailing } from './fixtures';

/**
 * What the app says when the backend refuses. A press that did nothing must not
 * read as a press that worked; a state an engine is in must not expire like a
 * toast; a read that failed is not an empty list. Undo travels with them,
 * because it is the one control offered for a route that does exist.
 *
 * The audio backend behind them is the fake runtime in `e2e/tauri/bridge.ts`,
 * whose injected refusals are what makes each of these reachable at all.
 */

test('a plugged route can be sent back to the system default from the toast', async ({ page }) => {
  await openApp(page);
  await landRoute(page, 'music.exe', ['TV']);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();

  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
  expect(await callsFor(page, 'stop_route')).toHaveLength(1);
});

test('a plug the backend rejects leaves the app where it was', async ({ page }) => {
  await openApp(page);
  await setFailing(page, ['apply_route']);

  await appRow(page, 'music.exe').click();
  await plugWaitForRefusal(page, 'TV');

  // The attempt was made, nothing was routed, and no undo is offered for a
  // route that never happened. The rack is honest about it too: no pair row
  // appeared, because there is nothing to show.
  expect(await callsFor(page, 'apply_route')).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
  await expect(appRow(page, 'music.exe')).toBeVisible();

  // And the refusal is on the screen, not only in the log: a press that did
  // nothing reads as a press that worked when the sole record sits in a tab
  // nobody opens.
  await expect(page.getByRole('alert')).toContainText('Routing failed');
  // The reason travels with the sentence, small and second — the backend's own
  // words are evidence for a report, not the first thing to read — and the card
  // says where the whole record lives instead of being the only place it exists.
  await expect(page.getByRole('alert')).toContainText('apply_route failed (injected)');
  // Tauri hands the command's Err string over verbatim. A JavaScript Error's
  // "Error: " prefix here would mean the fake bridge, not the backend, wrote
  // the sentence the user is being asked to report.
  await expect(page.getByRole('alert')).not.toContainText('Error:');
  await page.getByRole('button', { name: 'See the record' }).click();
  await expect(page.locator('[data-view="activity"]')).toHaveAttribute('aria-current', 'page');
  // Scoped to the record: the card that offered the door is on its way out, and
  // the sentence it carries belongs to the tab now.
  await expect(page.locator('main').getByText('Routing failed')).toBeVisible();
});

test('a failure the user has to act on does not take itself away', async ({ page }) => {
  await openApp(page);
  // Two devices, because the engine that can die is the one a copy starts.
  await landRoute(page, 'music.exe', ['TV', 'Speakers']);

  // An engine that died is a state, not a moment: a countdown would leave the
  // user with a silent device and no explanation eight seconds later.
  await emit(page, 'duplication-stopped', {
    pid: 1001,
    generation: 1,
    reason: 'error',
    error: 'mirror would not open',
  });
  const card = page.getByRole('alert');
  await expect(card).toContainText('mirror would not open');
  // Still standing long after a transient card would have gone, and dismissable
  // by hand — nothing else is going to take it away.
  await page.waitForTimeout(8500);
  await expect(card).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(card).toHaveCount(0);
});

test('the record wears a lamp for the errors nobody has read', async ({ page }) => {
  await openApp(page);
  await setFailing(page, ['apply_route']);
  await appRow(page, 'music.exe').click();
  await plugWaitForRefusal(page, 'TV');

  // The failure was written while the record was closed, so the tab says so.
  await expect(page.locator('[data-view="activity"]').locator('.led-error')).toHaveCount(1);
  // Opening it reads the line, and the lamp goes dark with it.
  await page.locator('[data-view="activity"]').click();
  await expect(page.locator('[data-view="activity"]').locator('.led-error')).toHaveCount(0);
});

test('a read that refused is not an empty list', async ({ page }) => {
  // The very first enumeration answers nothing: nobody has asked for a list yet,
  // so nothing on screen is wrong — but "no apps are playing audio" is a claim
  // about the machine, and this moment has simply failed to ask it.
  await installBridge(page, { ...DEFAULT_STATE, failing: ['list_sessions'] });
  await page.goto('/');
  await page.locator('[data-view="router"]').click();
  await expect(page.getByRole('heading', { name: 'Apps' })).toBeVisible();

  await expect(page.getByText('Could not read apps')).toBeVisible();
  // The reason travels with it, and so does the one action that answers it.
  await expect(page.getByText('list_sessions failed (injected)')).toBeVisible();

  await setFailing(page, []);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('music.exe').first()).toBeVisible();
});

/** A plug whose refusal is waited for, so the assertions below race nothing. */
async function plugWaitForRefusal(page: import('@playwright/test').Page, deviceName: string) {
  await deviceCard(page, deviceName).locator('[data-plug]').click();
  await page.getByRole('alert').waitFor();
}
