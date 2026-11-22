import { expect, type Page } from '@playwright/test';
import {
  DEFAULT_STATE,
  installBridge,
  type BridgeAuditionRun,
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
  // The window opens on the rack. Every spec below is about routing, so walk in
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
 * The audition runs the sync assistant started.
 *
 * The preview is the one part of the assistant that leaves no mark on the
 * screen: a spec that reads only the sliders cannot tell a train that played
 * from one that never opened, or a stop from a run left sounding.
 */
export async function auditionRuns(page: Page): Promise<BridgeAuditionRun[]> {
  return page.evaluate(() => window.__AAR__?.auditionRuns() ?? []);
}

/** Every value pressed into the audition while it played. */
export async function auditionSets(
  page: Page,
): Promise<{ id: string; delayMs: number; at: number }[]> {
  return page.evaluate(() => window.__AAR__?.auditionSets() ?? []);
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
 * `appRow` is the name button a click needs; two processes of one executable
 * share a name — so anything reading a row's own state addresses it by pid.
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

/** The selection checkbox of one app-list row — the multi-select gesture. */
export function selectionToggle(page: Page, exeName: string) {
  return page.locator(`aside [data-exe="${exeName}"] [data-select-toggle]`);
}

/** The rack itself. */
export function rack(page: Page) {
  return page.locator('main [data-rack]');
}

/** The strip that says what the plug buttons will act on. */
export function selectionStrip(page: Page) {
  return page.locator('main [data-selection-strip]');
}

/** One idle device's tray chip, by the device it names. The chip is the rack's
 *  only standing plug socket since the cards became programme cards. */
export function deviceCard(page: Page, name: string) {
  return page.locator('main [data-device-card]').filter({ hasText: name });
}

/** One routed programme's card, by its exe. */
export function programCard(page: Page, exeName: string) {
  return page.locator(`main [data-program-card="${exeName}"]`);
}

/** The plug socket on one tray chip — the verb that lands on the selection. */
export function plugButton(page: Page, deviceName: string) {
  return deviceCard(page, deviceName).locator('[data-plug]');
}

/** One (device, program) pair: a plugged row on the programme's card. The
 *  card scopes the programme; the row's own text scopes the device. */
export function pairRow(page: Page, deviceName: string, exeName: string) {
  return programCard(page, exeName).locator('[data-pair]').filter({ hasText: deviceName });
}

/**
 * Plug the current selection into a device — the gesture everything begins
 * with. Clicking is landing: there is no apply to press afterwards.
 */
export async function plug(page: Page, deviceName: string): Promise<void> {
  await plugButton(page, deviceName).click();
}

/**
 * Land a route through the real gestures: select the programme, then plug each
 * device in order. The first device becomes the main output, the rest copies.
 */
export async function landRoute(page: Page, exeName: string, devices: string[]): Promise<void> {
  await appRow(page, exeName).click();
  for (const name of devices) await plug(page, name);
}

/** One scrubbable figure inside a plugged pair's row (share / session volume). */
export function rowValue(
  page: Page,
  deviceName: string,
  exeName: string,
  kind: 'share' | 'primary',
) {
  return pairRow(page, deviceName, exeName).locator(`[data-row-value="${kind}"] [role="slider"]`);
}

/** The editable millisecond field of a copy's delay stepper. */
export function delayField(page: Page, deviceName: string, exeName: string) {
  return pairRow(page, deviceName, exeName).getByLabel(
    `Delay compensation of ${deviceName} in milliseconds`,
  );
}

/** One −/+ step of that copy's delay. */
export function delayStep(
  page: Page,
  deviceName: string,
  exeName: string,
  direction: 'down' | 'up',
) {
  return pairRow(page, deviceName, exeName).locator(`[data-delay-step="${direction}"]`);
}

/** One target-programme row of the rack's feed group. */
export function feedTargetRow(page: Page, exeName: string) {
  return page.locator(`main [data-feed-target="${exeName}"]`);
}

/** The feed search box of the rack's feed group. */
export function feedSearch(page: Page) {
  return page.getByRole('textbox', { name: 'Find an app to feed' });
}
