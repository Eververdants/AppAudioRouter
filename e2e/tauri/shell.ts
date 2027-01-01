/**
 * The shell around the window: the tray's words, autostart, the close-to-tray
 * setting, and the startup notice a first run is shown. Mirrors
 * `src-tauri/src/commands/shell.rs`.
 *
 * Every one of these answers the neutral value, because none of them is what a
 * spec is testing: the app's own state for them comes from `app-settings.json`
 * and localStorage, and a fake that refused would put a complaint on the screen
 * in the middle of an unrelated test.
 *
 * Runs **inside the page**, after the core, and closes over nothing from this
 * module.
 */
export function registerShellCommands(): void {
  const { handlers, state } = window.__AAR_BRIDGE__;

  handlers.set('set_tray_labels', () => null);
  handlers.set('ack_startup_notice', () => null);
  handlers.set('set_autostart', () => null);
  handlers.set('set_close_to_tray', () => null);
  handlers.set('get_close_to_tray', () => false);
  handlers.set('get_autostart', () => false);
  handlers.set('is_silent_launch', () => false);
  // The default install has already answered: no tour, straight to the board.
  // A spec staging an upgrade or a fresh install sets `startupNotice`.
  handlers.set('get_startup_notice', () => state.startupNotice ?? null);
  // The report's door: the fake answers with a path shaped like the real one
  // (`commands/diagnostics.rs` names the file it writes) and locates nothing.
  handlers.set('export_diagnosis', () => {
    const stamp = Math.floor(Date.now() / 1000);
    return `C:\\\\Users\\\\you\\\\AppData\\\\Roaming\\\\com.eververdants.aar\\\\diagnostics\\\\diagnosis-${stamp}.txt`;
  });
  handlers.set('reveal_in_explorer', () => null);
  // The release endpoint. This fake machine is always up to date and nothing
  // ever installs itself — the app's launch pass and the about row both read
  // this answer, and a refusing fake would put an update complaint in the log
  // of every unrelated spec.
  handlers.set('update_check', () => null);
  handlers.set('update_install', () => null);
}
