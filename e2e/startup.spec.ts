import { expect, test } from '@playwright/test';
import { DEFAULT_STATE, installBridge } from './tauri/bridge';
import { callsFor, setFailing } from './fixtures';

/**
 * The launch's own screen.
 *
 * A fresh install has nothing to answer, so it opens on the board and records
 * the notice as seen. An upgrade has one question — keep the predecessor's
 * settings — plus, when that version could have left endpoint assignments
 * pinned, one offer to hand them back. Nothing else walks the user in; the
 * board is the explanation.
 */

test('a fresh install opens on the board, with no tour to dismiss', async ({ page }) => {
  await installBridge(page, {
    ...DEFAULT_STATE,
    startupNotice: { kind: 'first-run', previous_version: null, leftover_endpoints: false },
  });
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Apps' })).toBeVisible();
  await expect(page.getByText('music.exe').first()).toBeVisible();
  // Seen once, acknowledged once: the next launch is an ordinary one.
  expect(await callsFor(page, 'ack_startup_notice')).toHaveLength(1);
});

test('an upgrade asks about the settings it finds, and only once', async ({ page }) => {
  await installBridge(page, {
    ...DEFAULT_STATE,
    startupNotice: { kind: 'upgrade', previous_version: '2.3.0', leftover_endpoints: true },
  });
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Use the settings from before?' })).toBeVisible();
  await expect(page.getByText('2.3.0 ran here last.')).toBeVisible();
  // The tour owns the work area, not the window: the caption buttons stay, and
  // the three places are out of the way while the question stands.
  await expect(page.getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Settings' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Next' }).click();
  await expect(
    page.getByRole('heading', { name: 'Clear per-app audio assignments' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { name: 'Apps' })).toBeVisible();
  expect(await callsFor(page, 'ack_startup_notice')).toHaveLength(1);
});

test('an upgrade with nothing left pinned asks the one question', async ({ page }) => {
  await installBridge(page, {
    ...DEFAULT_STATE,
    startupNotice: { kind: 'upgrade', previous_version: null, leftover_endpoints: false },
  });
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Use the settings from before?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { name: 'Apps' })).toBeVisible();
});

test('choosing start clean wipes what was learned and reaches Done', async ({ page }) => {
  await installBridge(page, {
    ...DEFAULT_STATE,
    startupNotice: { kind: 'upgrade', previous_version: '2.3.0', leftover_endpoints: false },
  });
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Use the settings from before?' })).toBeVisible();
  await page.getByRole('radio', { name: 'Start clean' }).click();
  await page.getByRole('button', { name: 'Done' }).click();

  await expect(page.getByRole('heading', { name: 'Apps' })).toBeVisible();
  expect(await callsFor(page, 'forget_previous_settings')).toHaveLength(1);
  expect(await callsFor(page, 'ack_startup_notice')).toHaveLength(1);
});

test('a wipe the backend refuses keeps the inherit screen up with its reason', async ({ page }) => {
  await installBridge(page, {
    ...DEFAULT_STATE,
    startupNotice: { kind: 'upgrade', previous_version: '2.3.0', leftover_endpoints: false },
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Use the settings from before?' })).toBeVisible();

  // The failure arrives on the press that asks for the wipe, not at boot: this
  // is the backend refusing the user's own answer, and the answer is worth more
  // than the walk behind it.
  await setFailing(page, ['forget_previous_settings']);
  await page.getByRole('radio', { name: 'Start clean' }).click();
  await page.getByRole('button', { name: 'Done' }).click();

  await expect(page.getByRole('heading', { name: 'Use the settings from before?' })).toBeVisible();
  await expect(
    page.getByText(/Nothing was cleared: forget_previous_settings failed \(injected\)/),
  ).toBeVisible();
  expect(await callsFor(page, 'forget_previous_settings')).toHaveLength(1);
  expect(await callsFor(page, 'ack_startup_notice')).toHaveLength(0);
  await expect(page.getByRole('heading', { name: 'Apps' })).toHaveCount(0);
});
