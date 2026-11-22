/** Tauri invoke wrapper with typed commands. */

import { invoke } from '@tauri-apps/api/core';
import type {
  ActiveRoute,
  AlignOutcome,
  AudioDevice,
  AudioSession,
  DeviceDelay,
  FeedCarrier,
  FeedOutcome,
  OsSupport,
  PathStage,
  ProcessIcon,
  RememberedFeed,
  RememberedRoute,
  ResetOutcome,
  RouteRule,
  SourceVolume,
  StartupNotice,
  StopOutcome,
} from './types';

export async function listDevices(): Promise<AudioDevice[]> {
  return invoke<AudioDevice[]>('list_devices');
}

/** The signal path, explained: one snapshot, never polled. */
export async function diagnosePath(pid?: number): Promise<PathStage[]> {
  return invoke<PathStage[]>('diagnose_path', pid === undefined ? undefined : { pid });
}

/** Keep one diagnosis report under `app_data_dir/diagnostics/`; answers with
 * the file it wrote, ready for `revealInExplorer`. */
export async function exportDiagnosis(text: string): Promise<string> {
  return invoke<string>('export_diagnosis', { text });
}

/** Open the file manager with a file this app wrote selected. The backend
 * only locates paths inside its own data directory. */
export async function revealInExplorer(path: string): Promise<void> {
  await invoke('reveal_in_explorer', { path });
}

/** What an import reports: what it wrote, what it left, where the backup went. */
export interface ImportReport {
  imported: string[];
  untouched: string[];
  backup_dir: string;
  restart_required: boolean;
}

/** Pack the remembered files into exports/ and return the path. */
export async function exportProfile(): Promise<string> {
  return invoke<string>('export_profile');
}

/** The newest profile exports/ holds, if any. */
export async function latestProfile(): Promise<string | null> {
  return invoke<string | null>('latest_profile');
}

/** Restore a profile over the remembered files, backing up first. */
export async function importProfile(path: string): Promise<ImportReport> {
  return invoke<ImportReport>('import_profile', { path });
}

/** Recording (capture) endpoints — the microphones and virtual cable outputs
 * a program can take sound *in* through. */
export async function listCaptureDevices(): Promise<AudioDevice[]> {
  return invoke<AudioDevice[]>('list_capture_devices');
}

export async function listSessions(): Promise<AudioSession[]> {
  return invoke<AudioSession[]>('list_sessions');
}

/** Every running app a person could name (a visible window, one entry per
 * executable) — feed-target candidates beyond the audio-session list. */
export async function listWindowApps(): Promise<AudioSession[]> {
  return invoke<AudioSession[]>('list_window_apps');
}

/** One process's executable icon as raw RGBA, or null when the process is
 * gone or its file carries no icon (the backend caches per executable). */
export async function getProcessIcon(pid: number): Promise<ProcessIcon | null> {
  return invoke<ProcessIcon | null>('get_process_icon', { pid });
}

export async function getDefaultDevice(): Promise<AudioDevice> {
  return invoke<AudioDevice>('get_default_device');
}

/** What this Windows can carry: the build number and whether process loopback —
 * multi-device output and feeds — is available, plus whether the build is new
 * enough for the per-app routing channel to be attested. Read once at boot; the
 * entry points read the answer instead of every user discovering it in an error. */
export async function getOsSupport(): Promise<OsSupport> {
  return invoke<OsSupport>('os_support');
}

/** Route a process to an ordered device list; first id is the primary. */
export async function applyRoute(
  pid: number,
  exeName: string,
  deviceIds: string[],
  remember: boolean,
): Promise<number> {
  return invoke<number>('apply_route', { pid, exeName, deviceIds, remember });
}

/** Stop routing a process: halt duplication and hand it back to the system
 * default device. The outcome says whether the program's fixed output device
 * could be released, because one left in place would keep the program on the
 * old device no matter what the user picks afterwards. */
export async function stopRoute(pid: number): Promise<StopOutcome> {
  return invoke<StopOutcome>('stop_route', { pid });
}

/** Release the fixed output device of every program no live route is using.
 * The way out for programs an earlier version left pinned. */
export async function resetPinnedEndpoints(): Promise<ResetOutcome> {
  return invoke<ResetOutcome>('reset_pinned_endpoints');
}

/** Release assignments whose program exited while it was routed. Returns the
 * executable names that were released. */
export async function releaseStaleRoutes(): Promise<string[]> {
  return invoke<string[]>('release_stale_routes');
}

export async function getActiveDuplications(): Promise<ActiveRoute[]> {
  return invoke<ActiveRoute[]>('get_active_duplications');
}

/** Every remembered route as `(exe_name, device_ids)`, ids in route order. */
export async function getRememberedRoutes(): Promise<RememberedRoute[]> {
  return invoke<RememberedRoute[]>('get_remembered_routes');
}

/** Forget one executable's remembered route. */
export async function clearRoute(exeName: string): Promise<void> {
  await invoke('clear_route', { exeName });
}

/** The stored routing rules, in creation order. */
export async function getRouteRules(): Promise<RouteRule[]> {
  return invoke<RouteRule[]>('get_route_rules');
}

/** Store one routing rule (upsert by id). Rejected when the id is empty or a
 * regex rule's pattern cannot compile. */
export async function saveRouteRule(rule: RouteRule): Promise<void> {
  await invoke('save_route_rule', { rule });
}

/** Remove a routing rule. Removing an unknown id is fine. */
export async function deleteRouteRule(id: string): Promise<void> {
  await invoke('delete_route_rule', { id });
}

export async function getDeviceDelays(): Promise<DeviceDelay[]> {
  return invoke<DeviceDelay[]>('get_device_delays');
}

/** Set a device's delay compensation (ms, signed); live engines pick it up
 * instantly. Rejected when the magnitude exceeds the hard bound. */
export async function setDeviceDelay(deviceId: string, delayMs: number): Promise<void> {
  await invoke('set_device_delay', { deviceId, delayMs });
}

/** Every route share override as `(exe_name, device_id, percent)` triples. */
export async function getRouteVolumes(): Promise<[string, string, number][]> {
  return invoke<[string, string, number][]>('get_route_volumes');
}

/** Set one route's share override for a device. The 100 % neutral removes the
 * override, the same rule the device layer keeps. */
export async function setRouteVolume(
  exeName: string,
  deviceId: string,
  percent: number,
): Promise<void> {
  await invoke('set_route_volume', { exeName, deviceId, percent });
}

/** The backend's calibration clock, in milliseconds since its first use. The
 *  wizard syncs to it once per run so a marker's write time — not the moment
 *  the event reached the webview — is what a tap is scored against. */
export async function calibrationClock(): Promise<number> {
  return invoke<number>('calibration_clock');
}

/** Play the delay wizard's test tone on one device: `reps` short bursts, each
 * bracketed by `calibration-tone` events. The wizard drives one beat train per
 * call — a fixed gap (`gapMs`) between clicks is the protocol, the grid the
 * tapper locks onto across devices — and re-runs a device that came up short;
 * omitted values fall back to the backend defaults. Resolves when the train is
 * done.
 *
 * `run` stamps the wizard's run identity, and it is what lets a start that
 * arrives *after* that run's `calibrationCancel` be refused instead of sounding
 * into a dialog the user already left. Omitted, the backend falls back to its
 * coarser rule (a cancel that finds no burst playing refuses whatever start
 * arrives next). Rejects with `audio/calibration/state.rs`'s own words either
 * way. */
export async function calibrationStart(
  deviceId: string,
  opts?: { reps?: number; leadMs?: number; gapMs?: number; tailMs?: number; run?: number },
): Promise<void> {
  await invoke('calibration_start', {
    deviceId,
    reps: opts?.reps,
    leadMs: opts?.leadMs,
    gapMs: opts?.gapMs,
    tailMs: opts?.tailMs,
    run: opts?.run,
  });
}

/** Ask the running calibration to stop; its start command rejects shortly after.
 * `run` names the run the caller means, so only a start of *that* run is refused
 * as stale; the burst that is sounding is stopped whichever run is named. */
export async function calibrationCancel(run?: number): Promise<void> {
  await invoke('calibration_cancel', { run });
}

/** One output in the sync assistant's audition: the device, the compensation
 *  the pulse train should give it, and the base depth the real route adds
 *  before that compensation (60 ms for a copy, 0 for the output Windows plays
 *  natively). The preview has to carry the base too, or its grid would be one
 *  pipeline short of the route and the ear would certify a sync that does not
 *  exist. */
export interface AuditionTarget {
  id: string;
  delayMs: number;
  baseMs: number;
}

/**
 * Start the sync assistant's audition: one broadband pulse every second on
 * every device at once, each held back by its own compensation.
 *
 * Resolves once the streams are playing, not when they stop — the preview is
 * the assistant's for as long as the sliders are open. Failures that happen
 * after that arrive on `audition-ended` (`error` is the backend's sentence, or
 * `null` when the run ended because it was asked to).
 */
export async function auditionStart(devices: AuditionTarget[], run?: number): Promise<void> {
  await invoke('audition_start', { devices, run });
}

/** Move one device's compensation while the audition plays. A device that is
 *  no longer in the set is ignored, so a late press cannot reach the next run. */
export async function auditionSetDelay(deviceId: string, delayMs: number): Promise<void> {
  await invoke('audition_set_delay', { deviceId, delayMs });
}

/** End the audition and forget its table. The run token has the same meaning
 *  as `calibrationCancel`'s. */
export async function auditionStop(run?: number): Promise<void> {
  await invoke('audition_stop', { run });
}

/** Set a device's volume (percent, 0–100), live engines pick it up instantly. */
export async function setDeviceVolume(deviceId: string, percent: number): Promise<void> {
  await invoke('set_device_volume', { deviceId, percent });
}

/** All configured device volumes as `(device_id, percent)` pairs. */
export async function getDeviceVolumes(): Promise<[string, number][]> {
  return invoke<[string, number][]>('get_device_volumes');
}

/** All stored per-program primary volumes as `(exe_name, percent)` pairs. */
export async function getPrimaryVolumes(): Promise<[string, number][]> {
  return invoke<[string, number][]>('get_primary_volumes');
}

/** Set a routed program's primary volume — its session volume (percent,
 * floored at 5) — which is what the primary device plays at; running engines
 * compensate their mirrors, so the copies are unaffected. */
export async function setPrimaryVolume(exeName: string, percent: number): Promise<void> {
  await invoke('set_primary_volume', { exeName, percent });
}

/** All stored per-program levels as `(exe_name, percent)` pairs. */
export async function getSourceVolumes(): Promise<SourceVolume[]> {
  return invoke<SourceVolume[]>('get_source_volumes');
}

/** Set one program's own level (percent, 0–400, where 100 leaves the audio as
 * the program produced it). Rejected when the value is out of range. */
export async function setSourceVolume(exeName: string, percent: number): Promise<void> {
  await invoke('set_source_volume', { exeName, percent });
}

/** Bring every routed program that is playing up to the loudest one's level, in
 * one action, and report which programs that covered and which it left alone. */
export async function alignSourceLevels(): Promise<AlignOutcome> {
  return invoke<AlignOutcome>('align_source_levels');
}

/** Whether the close button hides the window to the tray instead of quitting. */
export async function getCloseToTray(): Promise<boolean> {
  return invoke<boolean>('get_close_to_tray');
}

export async function setCloseToTray(enabled: boolean): Promise<void> {
  await invoke('set_close_to_tray', { enabled });
}

/** Whether the app is registered to start when the user signs in. */
export async function getAutostart(): Promise<boolean> {
  return invoke<boolean>('get_autostart');
}

export async function setAutostart(enabled: boolean): Promise<void> {
  await invoke('set_autostart', { enabled });
}

/** True when Windows launched this instance at sign-in, so no window should show. */
export async function isSilentLaunch(): Promise<boolean> {
  return invoke<boolean>('is_silent_launch');
}

/** What the native tray menu says, in the frontend's language — its labels and
 * the startup item's check mark, which follows the registry. A type alias so
 * the object can go to `invoke` as it is: an interface carries no implicit
 * index signature and would not be an argument bag. */
export type TrayMenuLabels = {
  show: string;
  openSettings: string;
  autostart: string;
  autostartChecked: boolean;
  stopAll: string;
  quit: string;
};

/** Localize the native tray menu, which cannot reach the frontend's i18n itself. */
export async function setTrayLabels(labels: TrayMenuLabels): Promise<void> {
  await invoke('set_tray_labels', labels);
}

/** Forget what the app remembers and how it was tuned: remembered routes and
 * feeds, device delays and shares, program levels. The "start clean" half of
 * the tour's inherit question. */
export async function forgetPreviousSettings(): Promise<void> {
  await invoke('forget_previous_settings');
}

/** What this install should be told about itself: a first run, or an update
 * whose earlier version may have left per-app endpoint assignments behind. */
export async function getStartupNotice(): Promise<StartupNotice | null> {
  return invoke<StartupNotice | null>('get_startup_notice');
}

/** Record that this version has run, so the notice is not shown again. */
export async function ackStartupNotice(): Promise<void> {
  await invoke('ack_startup_notice');
}

/** The endpoints pair that carries one program's audio into another's input. */
export async function getFeedCarrier(): Promise<FeedCarrier> {
  return invoke<FeedCarrier>('get_feed_carrier');
}

export async function setFeedCarrier(render: string | null, capture: string | null): Promise<void> {
  await invoke('set_feed_carrier', { render, capture });
}

/** Every remembered feed rule as `(source_exe, target_exe)` pairs. */
export async function listFeeds(): Promise<RememberedFeed[]> {
  return invoke<RememberedFeed[]>('list_feeds');
}

/**
 * Send one program's audio into another program's input. The source keeps
 * playing wherever it already plays — the engine gains a *tap* that writes the
 * same captured audio into the carrier's playback side — and the target's
 * capture endpoint is pinned to the carrier's recording side, which is what
 * makes it record the source. `delivered` is false — with a reason — when the
 * rule could only be recorded (no carrier pair configured yet); the feed stays
 * on the books and goes quiet until one is picked in settings.
 */
export async function setFeedTarget(
  sourcePid: number,
  sourceExe: string,
  targetPid: number,
  targetExe: string,
): Promise<FeedOutcome> {
  return invoke<FeedOutcome>('set_feed_target', {
    sourcePid,
    sourceExe,
    targetPid,
    targetExe,
  });
}

/** Take one feed rule back: the target's capture endpoint is released, and the
 * source's carrier pin goes with it when nothing else still needs it. Resolves
 * to the programs that stay fixed to the carrier because Windows refused to
 * hand their endpoint back — empty when everything came free. */
export async function removeFeedTarget(sourcePid: number, targetPid: number): Promise<string[]> {
  return invoke<string[]>('remove_feed_target', { sourcePid, targetPid });
}

/** Open a known loopback driver's download page. The key names a driver, never
 * a URL — the page mapping is an allowlist on the Rust side. */
export async function openCarrierDownload(key: 'vb-cable' | 'voicemeeter'): Promise<void> {
  await invoke('open_carrier_download', { key });
}

/** Open a reference page. Same bargain: a key, never a URL. */
export async function openHelpPage(key: 'readme' | 'readme-zh'): Promise<void> {
  await invoke('open_help_page', { key });
}
