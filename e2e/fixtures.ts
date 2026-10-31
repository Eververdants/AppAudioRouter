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
 * One device disc on the stage.
 *
 * The disc is a circle with a ring drawn inside it and its name written under
 * it, so there is no text to match — it carries the device's name as its
 * accessible name instead, which is what a click needs and what a screen reader
 * reads. Matched by role and name, scoped to `main` because the app list lives
 * in `aside`.
 */
export function deviceRow(page: Page, name: string) {
  return page.locator('main').getByRole('button', { name, exact: true });
}

/**
 * One whole device: the disc, its name and the role word under it.
 *
 * `deviceRow` is the button a click needs; the role word the route gave the
 * device is a sibling of that button, so anything asserting on it has to read
 * the block around both. Matched by the device's own hook.
 */
export function deviceRowShell(page: Page, name: string) {
  return page.locator('main [data-device-row]').filter({ hasText: name });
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
 * The hub at the centre of the stage: the programme being routed, and the
 * button that lands the drawn plan.
 *
 * One of them, not one per routed programme — the rail is where every
 * programme's destination is read at once, and the stage is where the one you
 * are changing is. Matched by its own hook.
 */
export function hub(page: Page) {
  return page.locator('main [data-source-node]');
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
 * One destination card's number badge — the door to the tuning strip.
 *
 * The levers live in the strip at the bottom of the board rather than inside
 * the card, so reading or changing a device's delay/volume starts here.
 */
export function tuneButton(page: Page, name: string) {
  return page.locator('main').getByRole('button', { name: `Tune ${name}`, exact: true });
}

/** The tuning strip at the bottom of the routing board. */
export function tunerStrip(page: Page) {
  return page.locator('main [data-tuner-strip]');
}

/**
 * One figure inside the tuning strip, as the slider it is.
 *
 * Addressed by which lever it is rather than by its accessible name: two of the
 * three name the same device ("Speakers' delay", "Speakers' share"), and a
 * name that matches both is a locator that resolves to neither. Walked with the
 * arrows rather than clicked at a ± button — that is the control now.
 */
export function stripValue(page: Page, kind: 'primary' | 'delay' | 'share') {
  return tunerStrip(page).locator(`[data-strip-value="${kind}"] [role="slider"]`);
}

/**
 * The floating capsule that counts the routed programmes and opens their list:
 * the one place to see every live route and stop one, wherever it sits on the
 * board. Matched by its own hook.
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

/** One feed card on the board: the programme this one's sound goes into. */
export function feedRow(page: Page, pid: number) {
  return page.locator(`main [data-feed-row="${pid}"]`);
}

/**
 * Add one destination through the board's ghost card — as a *copy*, which is
 * the section that keeps the plan's membership and appends.
 *
 * The board draws the plan, not the inventory: a device becomes a card when it
 * joins the plan, which is what the dashed "add destination" card is for. Any
 * second device therefore arrives through this picker rather than by clicking a
 * disc that was always on screen. The same picker offers the other question
 * ("play through this one instead"), so a row is addressed by its section: the
 * device names alone appear in both.
 */
export async function addDevice(page: Page, name: string): Promise<void> {
  await page.locator('main').getByRole('button', { name: 'Add destination' }).click();
  // Scoped to the add menu's copy section: the change-primary menu can still be
  // mid-exit when this opens, and both list devices by their plain names.
  await page
    .getByRole('menu', { name: 'Add destination' })
    .locator('[data-picker-section="copy"]')
    .getByRole('menuitem', { name, exact: true })
    .click();
}

/**
 * Hand the primary seat to another device, through the primary row's own
 * picker.
 *
 * The primary row's name opens the change-primary picker (the row is not a
 * toggle — that gesture left with the old board), and the menu item takes the
 * seat: a device from outside the plan replaces the seat holder, so this is
 * also how "play through that one instead" is said about a staged guess.
 */
export async function changePrimary(page: Page, from: string, to: string): Promise<void> {
  await page
    .locator('main')
    .getByRole('button', { name: `Change the main device, currently ${from}` })
    .click();
  await page
    .getByRole('menu', { name: 'Change' })
    .getByRole('menuitem', { name: to, exact: true })
    .click();
  // The row's own label is the postcondition: the seat now names the device
  // that took it, so a swallowed press fails here instead of corrupting the
  // next gesture.
  await expect(
    page.locator('main').getByRole('button', { name: `Change the main device, currently ${to}` }),
  ).toBeVisible();
}
