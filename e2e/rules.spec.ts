import { expect, test } from '@playwright/test';
import { callsFor, openApp } from './fixtures';

/**
 * The routing rules, end to end: a matched rule routes the programs the memory
 * has nothing to say about, the band carries the layer word, and the settings
 * section writes the rules it shows — including the refusal a pattern that
 * cannot compile meets.
 *
 * The backend side is the fake in `e2e/tauri/`: matching is not re-implemented
 * here — the backend does the matching and rides `matched_rule` on the session —
 * so a spec *declares* which session matched which rule, and the thing under
 * test is what the app does with that answer.
 */

const RULE = {
  id: 'rule-1',
  pattern: 'steamapps',
  is_regex: false,
  enabled: true,
  device_ids: ['tv'],
};

const GAME_MATCHED = { pid: 1002, exe_name: 'game.exe', matched_rule: 'rule-1' };

/** Make sure auto-remember is on in the routing section; the pass it queues is
 *  the moment rules already stored get their chance on running programs.
 *
 *  Read, not blind-toggled: remembering is the default now, so a click would
 *  switch the gate *off* and leave the rules idle. A test that wants the idle
 *  state says so by asking for it. */
async function turnAutoRememberOn(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('[data-settings-rail]').getByRole('button', { name: 'Routing' }).click();
  const toggle = page.getByRole('switch', { name: 'Auto-remember' });
  if ((await toggle.getAttribute('aria-checked')) !== 'true') {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
}

async function openRoutingSection(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('[data-settings-rail]').getByRole('button', { name: 'Routing' }).click();
}

test('a matched rule routes the program the memory leaves open, and the band says so', async ({
  page,
}) => {
  await openApp(page, {
    sessions: [{ pid: 1001, exe_name: 'music.exe' }, GAME_MATCHED],
    rules: [RULE],
  });
  await turnAutoRememberOn(page);
  await page.locator('header [data-view="router"]').click();

  // The rule pass applies the rule to the matched program — once, per
  // executable, `remember: false` like every automatic decision.
  await expect(async () => {
    const applied = await callsFor(page, 'apply_route');
    expect(applied).toHaveLength(1);
    expect(applied[0]?.args.pid).toBe(1002);
    expect(applied[0]?.args.deviceIds).toEqual(['tv']);
    expect(applied[0]?.args.remember).toBe(false);
  }).toPass();

  // The group carries the layer word: this route is the rule's doing.
  await expect(page.locator('[data-program-card="game.exe"]').getByText('by rule')).toBeVisible();
});

test('the memory outranks a rule: a covered program is never routed by one', async ({ page }) => {
  await openApp(page, {
    sessions: [{ pid: 1001, exe_name: 'music.exe' }, GAME_MATCHED],
    rules: [RULE],
    remembered: [['game.exe', ['speakers']]],
  });
  await turnAutoRememberOn(page);
  await page.locator('header [data-view="router"]').click();

  // The memory pass applies first and wins; the rule pass behind it finds the
  // program owned and answers nothing.
  await expect(async () => {
    const applied = await callsFor(page, 'apply_route');
    expect(applied).toHaveLength(1);
    expect(applied[0]?.args.pid).toBe(1002);
    expect(applied[0]?.args.deviceIds).toEqual(['speakers']);
  }).toPass();
  await expect(page.locator('[data-program-card="game.exe"]').getByText('by rule')).toHaveCount(0);
});

test('a rule is written where it is shown, and a pattern that cannot compile is refused', async ({
  page,
}) => {
  await openApp(page);
  await openRoutingSection(page);

  // A new rule row, saved as soon as it exists.
  await page.getByRole('button', { name: 'Add a rule' }).click();
  const row = page.locator('[data-rule-row]').first();
  await expect(row).toBeVisible();
  expect((await callsFor(page, 'save_route_rule')).length).toBeGreaterThanOrEqual(1);

  // The pattern commits on Enter, like the delay field; the save names the
  // typed pattern.
  await row.locator('[data-rule-pattern]').fill('steamapps');
  await row.locator('[data-rule-pattern]').press('Enter');
  await expect(async () => {
    const saved = await callsFor(page, 'save_route_rule');
    const last = saved[saved.length - 1];
    expect(last?.args).toMatchObject({ rule: { pattern: 'steamapps' } });
  }).toPass();

  // Switching the match mode to a regex is one press, and it saves too.
  await row.getByRole('radio', { name: 'Regex' }).click();
  await expect(async () => {
    const saved = await callsFor(page, 'save_route_rule');
    const last = saved[saved.length - 1];
    expect(last?.args).toMatchObject({ rule: { is_regex: true } });
  }).toPass();

  // A pattern that cannot compile is refused by the backend, and the refusal
  // is on screen — the error card, with the backend's own words. The save
  // itself is still recorded: the ask went out, the answer was no.
  await row.locator('[data-rule-pattern]').fill('([unclosed');
  await row.locator('[data-rule-pattern]').press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await callsFor(page, 'save_route_rule')).toHaveLength(4);

  // A lookahead is the other half of the contract: JavaScript compiles it, but
  // the Rust `regex` crate does not, so the fake must refuse it too — a save
  // that went green here would be a rule the real backend answers with a
  // compile error. The row rolls back to the last pattern it accepted.
  await row.locator('[data-rule-pattern]').fill('(?=x)');
  await row.locator('[data-rule-pattern]').press('Enter');
  // The earlier refusal's card is still standing; match this one by its words
  // rather than asking the page for "the alert" (there are two).
  await expect(page.getByRole('alert').filter({ hasText: '(?=x)' })).toBeVisible();
  expect(await callsFor(page, 'save_route_rule')).toHaveLength(5);
  await expect(row.locator('[data-rule-pattern]')).toHaveValue('steamapps');

  // The way out of one rule asks nobody: it is deleted then and there.
  await row.locator('[data-rule-delete]').click();
  expect(await callsFor(page, 'delete_route_rule')).toHaveLength(1);
  await expect(page.locator('[data-rule-row]')).toHaveCount(0);
});
