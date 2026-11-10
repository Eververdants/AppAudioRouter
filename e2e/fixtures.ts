import { expect, type Page } from '@playwright/test';
import {
  DEFAULT_STATE,
  installBridge,
  type BridgeCalibrationRun,
  type BridgeDevice,
  type BridgeSession,
  type BridgeState,
  type BridgeToneMarker,
} from './tauri/bridge';

/**
 * The handful of things a spec needs around the app: load it against a scripted
 * backend, wait for the first real frame, then read what the UI asked the
 * backend for or push an event the way Rust would.
 *
 * Everything between those calls is the app doing its own thing — enumerating,
 * rendering, reacting to clicks — with no test-owned state in between.
 */
export async function openApp(page: Page, overrides: Partial<BridgeState> = {}): Promise<void> {
  await installBridge(page, { ...DEFAULT_STATE, ...overrides });
  await page.goto('/');
  // The window opens on Home. Every spec below is about the board, so walk in
  // through the one door that leads to it.
  await page.locator('[data-view="router"]').click();
  // The list is the first thing that carries real data; waiting for it means
  // the boot round-trips have come back and the UI has rendered them.
  await expect(page.getByRole('heading', { name: 'Apps' })).toBeVisible();
  await expect(page.getByText('music.exe').first()).toBeVisible();
}

/** Recorded calls for one command, read out of the page. */
export async function callsFor(page: Page, cmd: string) {
  return page.evaluate((name) => window.__AAR__?.callsFor(name) ?? [], cmd);
}

/** Push a backend event into the running app. */
export async function emit(page: Page, event: string, payload: unknown): Promise<void> {
  await page.evaluate(([name, data]) => window.__AAR__?.emit(name, data), [event, payload] as [
    string,
    unknown,
  ]);
}

export async function setSessions(page: Page, sessions: BridgeSession[]): Promise<void> {
  await page.evaluate((next) => window.__AAR__?.setSessions(next), sessions);
}

export async function setDevices(page: Page, devices: BridgeDevice[]): Promise<void> {
  await page.evaluate((next) => window.__AAR__?.setDevices(next), devices);
}

export async function setFailing(page: Page, commands: string[]): Promise<void> {
  await page.evaluate((next) => window.__AAR__?.setFailing(next), commands);
}

/**
 * Take the window out of the OS focus — or hand it back — the way the shell
 * would, event included.
 *
 * The sound-flow gate is the app's only reason to stop painting, and it reads
 * the focus from the document, which the bridge holds open for parallel
 * workers. This is the one door through which a spec can close it.
 */
export async function setWindowFocused(page: Page, focused: boolean): Promise<void> {
  await page.evaluate((next) => window.__AAR__?.setFocused(next), focused);
}

export async function resetCalls(page: Page): Promise<void> {
  await page.evaluate(() => window.__AAR__?.resetCalls());
}

/**
 * The tone player's admitted runs, read out of the page.
 *
 * The wizard's whole contract with the backend is a sequence — one burst per
 * call, the devices rotating, a marker pair bracketing each burst — and none of
 * it leaves a mark on the screen. Reading the fake's books is what lets a spec
 * hold the sequence to the real shape instead of to whatever the dialog says.
 */
export async function calibrationRuns(page: Page): Promise<BridgeCalibrationRun[]> {
  return page.evaluate(() => window.__AAR__?.calibrationRuns() ?? []);
}

/** Every `calibration-tone` marker the fake played, with its page-clock instant. */
export async function calibrationTones(page: Page): Promise<BridgeToneMarker[]> {
  return page.evaluate(() => window.__AAR__?.calibrationTones() ?? []);
}

/**
 * One assigned output row, by the device it names.
 *
 * A device the plan does not reach is not a row here — it is an *available*
 * row, drawn as a button, so "is it on the plan" is answered by which
 * collection a device is in rather than by anything it says.
 */
export function deviceRowShell(page: Page, name: string) {
  return page.locator('main [data-device-row]').filter({ hasText: name });
}

/** One available output — the whole row is the button that adds it. */
export function availableRow(page: Page, name: string) {
  return page.locator('main [data-available-row]').filter({ hasText: name });
}

/** The routing table itself. */
export function outputTable(page: Page) {
  return page.locator('main [data-output-table]');
}

/**
 * The programme being routed: its heading, its count, and the apply button.
 *
 * This is where the old hub went. The heading carries the same accessible
 * sentence the hub did — every device the plan reaches, joined in order — so a
 * spec that read the hub's aria-label reads this one unchanged.
 */
export function hub(page: Page) {
  return page.locator('main [data-output-table] header');
}

/** The apply button. It exists only while the plan is still a proposal. */
export function applyButton(page: Page) {
  return page.locator('main [data-apply-route]');
}

/** Land the plan — the press that used to be the hub's. */
export async function applyPlan(page: Page): Promise<void> {
  await applyButton(page).click();
}

/** One figure inside an assigned row, as the slider it is. */
export function rowValue(page: Page, name: string, kind: 'delay' | 'share' | 'primary') {
  return deviceRowShell(page, name).locator(`[data-row-value="${kind}"] [role="slider"]`);
}

/**
 * One row of the app list, by the executable it routes by.
 *
 * Addressed through the row's own hook rather than by its words: a program whose
 * window name is its file name prints the name once, not twice, so the text a
 * row carries is no longer a reliable address for it.
 */
export function appRow(page: Page, exeName: string) {
  return page.locator(`aside [data-exe="${exeName}"] button`).first();
}

/**
 * One whole row of the app list, by process.
 *
 * `appRow` is the name button a click needs; the ring the row wears sits
 * beside it, and two processes of one executable share a name — so anything
 * reading a row's own state addresses it by pid.
 */
export function railRow(page: Page, pid: number) {
  return page.locator(`aside [data-rail-row="${pid}"]`);
}

/**
 * The app list header's way back to the system default.
 *
 * A confirm-once button: the first press arms it and changes its accessible
 * name, so the same locator has to match both states.
 */
export function stopAllRail(page: Page) {
  return page.getByRole('button', {
    name: /^All back to system default$|^Click again to stop everything$/,
  });
}

/**
 * The floating capsule that counts the routed programmes and opens their list:
 * the one place to see every live route and stop one, wherever it sits on the
 * table. Matched by its own hook.
 */
export function routedCapsule(page: Page) {
  return page.locator('main [data-routed-capsule]');
}

/** The expanded list of routed programmes, floating above the capsule. */
export function routedPanel(page: Page) {
  return page.locator('main [data-routed-panel]');
}

/** One programme's row in the expanded list. */
export function routedRow(page: Page, pid: number) {
  return page.locator(`main [data-routed-row="${pid}"]`);
}

/** One feed row on the table: the programme this one's sound goes into. */
export function feedRow(page: Page, pid: number) {
  return page.locator(`main [data-feed-row="${pid}"]`);
}

/**
 * Add one destination through the table's add menu — as a *copy*, which is the
 * section that appends.
 *
 * The same menu asks the other question ("play through this one instead"), so
 * a row is addressed by its section: the device names alone appear in both.
 */
export async function addDevice(page: Page, name: string): Promise<void> {
  await page.locator('main [data-add-output]').click();
  await page
    .getByRole('menu')
    .locator('[data-picker-section="copy"]')
    .getByRole('menuitem', { name, exact: true })
    .click();
}

/**
 * Hand the seat to another device.
 *
 * The table has two doors for this and both matter: a device already on the
 * plan swaps seats by its own order number, and a device outside it takes the
 * seat through the same menu the old primary row opened. This helper walks the
 * second door, because that is the one that also works from a plan with a
 * single, staged guess in it.
 */
export async function changePrimary(page: Page, from: string, to: string): Promise<void> {
  void from;
  await page.locator('main [data-add-output]').click();
  await page
    .getByRole('menu')
    .locator('[data-picker-section="switch"]')
    .getByRole('menuitem', { name: to, exact: true })
    .click();
  await expect(hub(page)).toHaveAttribute('aria-label', new RegExp(to));
}
