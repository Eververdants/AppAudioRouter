import { expect, test } from '@playwright/test';
import { appRow, landRoute } from './fixtures';
import { installBridge, type BridgeState } from './tauri/bridge';

/**
 * The two README screenshots, captured from the app itself.
 *
 * On demand only: the images are checked in, so rewriting them belongs to the
 * change that alters the interface, not to every test run.
 *
 *   CAPTURE_SCREENSHOTS=1 pnpm exec playwright test e2e/screenshots.spec.ts
 *
 * The audio graph is the same fake runtime the specs use, so the shot does not
 * depend on what is plugged into the machine that took it — the device names in
 * it are scripted, and the routes are applied through the real UI rather than
 * poked into the store.
 */

const ENABLED = process.env.CAPTURE_SCREENSHOTS === '1';

/** The default window size (`tauri.conf.json`), at 2× for a screen that is
 *  not a retina one. */
test.use({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });

test.skip(
  !ENABLED,
  'README screenshots are captured on demand: CAPTURE_SCREENSHOTS=1 playwright test e2e/screenshots.spec.ts',
);

/** One programme routed to three devices at once — the case the rack exists
 *  for, and the only one in which a delay or a share has anything to act on:
 *  the copies carry the rows whose levers are the numbers. Chrome goes to the
 *  built-in speakers as well, so the rail shows two programmes with somewhere
 *  to be. The rest of the hardware is deliberately not part of any route, so
 *  the shot also shows where the plugged list stops and the plug sockets of the
 *  idle cards begin. Both routed programmes are marked as playing, because that
 *  is the resting truth when music is on. The list is filled out to a plausible
 *  desktop rather than trimmed to two rows: a screenshot that is nine tenths
 *  empty reads as a broken layout, not as a quiet one. Typed as `BridgeState`
 *  so a field added to the fake cannot be quietly missing here. */
const STATE: BridgeState = {
  devices: [
    { id: 'bt', name: 'WH-1000XM5' },
    { id: 'hdmi', name: 'HDMI output' },
    { id: 'usb', name: 'USB headphones' },
    { id: 'spk', name: 'Speakers (Realtek)' },
    { id: 'spdif', name: 'Digital Audio (S/PDIF)' },
    { id: 'nv', name: 'NVIDIA High Definition Audio' },
  ],
  sessions: [
    { pid: 4021, exe_name: 'Music.exe', display_name: 'Music', playing: true },
    { pid: 5233, exe_name: 'chrome.exe', display_name: 'Google Chrome', playing: true },
    { pid: 6180, exe_name: 'Game.exe', display_name: 'Game' },
    { pid: 7102, exe_name: 'Discord.exe', display_name: 'Discord' },
    { pid: 8401, exe_name: 'spotify.exe', display_name: 'Spotify' },
    { pid: 7500, exe_name: 'Code.exe', display_name: 'Visual Studio Code' },
    { pid: 9102, exe_name: 'steam.exe', display_name: 'Steam' },
    { pid: 6601, exe_name: 'vlc.exe', display_name: 'VLC media player' },
  ],
  defaultDeviceId: 'bt',
  remembered: [],
  delays: [
    ['hdmi', 180],
    ['usb', 140],
  ],
  volumes: [
    ['hdmi', 70],
    ['usb', 85],
  ],
  // The copies' numbers on the rack come from the device layer here: no route
  // override stands, so the rows' layer words read "device".
  routeDelays: [] as [string, string, number][],
  routeVolumes: [] as [string, string, number][],
  sourceVolumes: [['Music.exe', 80]],
  primaryVolumes: [],
  captureDevices: [{ id: 'cable-out', name: 'CABLE Output (VB-Audio)' }],
  feedCarrier: { render: 'spdif', capture: 'cable-out' },
  feeds: [] as [string, string][],
  windowApps: [],
};

for (const theme of ['light', 'dark'] as const) {
  test(`capture the ${theme} theme`, async ({ page }) => {
    // The boot script is dark-first: with no stored preference the window is
    // dark, whatever the OS says. A capture that wants the light palette has
    // to ask for it the way a user does — by choosing it — not by emulating a
    // media query nothing reads any more.
    await page.addInitScript((value) => localStorage.setItem('aar-theme', value), theme);
    await page.emulateMedia({ colorScheme: theme });

    await installBridge(page, STATE);
    await page.goto('/');
    await page.locator('[data-view="router"]').click();
    await expect(page.getByRole('heading', { name: 'Apps' })).toBeVisible();
    await expect(appRow(page, 'Music.exe')).toBeVisible();

    // The shot's route is the headset plus the two wired outputs it is copied
    // to — which is what puts a delay and a share under the two copies.
    await landRoute(page, 'Music.exe', ['HDMI output', 'USB headphones']);

    // A second programme, on one output of its own, so the rail shows two of
    // them with somewhere to be rather than one.
    await landRoute(page, 'chrome.exe', ['Speakers (Realtek)']);
    // The offer is up, so the wait below is a wait for it to expire rather than
    // a check of a button that was never there: `toBeHidden` is just as pleased
    // with an element that does not exist.
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();

    // Back to the three-device programme, through the same single click the
    // rack is read with.
    await appRow(page, 'Music.exe').click();

    // Let the undo offer expire: the shot is of the resting state, not of the
    // moment after the click.
    await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden({ timeout: 15_000 });

    await page.screenshot({ path: `docs/images/app-audio-router-${theme}.png` });
  });
}
