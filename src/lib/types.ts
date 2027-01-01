/** Shared types between frontend and (conceptually) Rust backend. */

export interface AudioDevice {
  id: string;
  name: string;
  /** What the endpoint says it can do, read off its mix format: the numbers,
   *  and the one-line spelling (`48 kHz · 2 ch`) the backend computes from
   *  them — one formatter, never two. Absent when the endpoint refused to
   *  say, and absent on backends that do not read it (the e2e fake) — both
   *  read as "unlabelled", never as "broken". */
  caps?: {
    sample_rate: number;
    channels: number;
    /** The channel mask (positions the endpoint names), 0 when it names none. */
    mask: number;
    /** Bits per sample, and the sample format in one short word (f32, s24…). */
    bits: number;
    sample_format: string;
    label: string;
  };
}

/** What this Windows can carry, read once from the registry (`platform.rs`):
 *  the build number `winver` shows, whether process loopback — the mechanism
 *  multi-device output and feeds stand on — is available on it, and whether
 *  the build is new enough for the per-app routing channel to be attested
 *  (Windows 10 1809+). `build` is null when the machine would not say, which
 *  is not a refusal. `webviewVersion` is the WebView2 runtime the interface
 *  itself renders on — not a capability, but the first figure a "the window
 *  never rendered" report asks for, so it rides the same answer. */
export interface OsSupport {
  build: number | null;
  loopback: boolean;
  routing: boolean;
  webviewVersion: string | null;
}

export interface AudioSession {
  pid: number;
  exe_name: string;
  /**
   * How the process names itself to a person: its best window's title, or the
   * executable's version-resource description when it has no window, or null
   * when it carries neither (the UI then shows `exe_name` as it always has).
   * Display only — routing, the memory and the levels stay keyed by
   * `exe_name`, and the name follows the window rather than freezing at first
   * sight, so a browser switching tabs renames itself here.
   */
  display_name?: string | null;
  /** Whether the process was rendering audio when it was enumerated. Absent on
   *  backends that do not report it (the e2e fake), which reads as "not
   *  sounding". Kept current by `session-activity` events afterwards. */
  playing?: boolean;
  /**
   * The render endpoints this process holds a session on, the one it is
   * sounding through **first**. This is where the program's audio actually
   * goes, read off the sessions themselves — a program that picked its own
   * output device never writes the per-app assignment the volume mixer shows,
   * so the system default is not an answer for it.
   *
   * Absent or empty means "not known" — a program with no session (a windowed
   * app in the feed picker) or a walk that could not read the endpoints. The UI
   * says unknown there rather than naming the default, because a wrong device
   * becomes a wrong delay and a wrong volume downstream.
   */
  device_ids?: string[];
  /**
   * The routing rule whose path pattern matched this process's executable path,
   * matched inside the backend while the path (which never leaves Rust) was in
   * hand. The id resolves against the store's `routeRules`; the restore pass
   * applies it to programs the route memory does not already cover. Absent on
   * unmatched processes and on window-app entries (feed destinations, not
   * routing candidates).
   */
  matched_rule?: string;
}

/**
 * ## The paired literals
 *
 * These five numbers exist twice in this repository — once in TypeScript here,
 * once in Rust — with **nothing binding the two halves**: no import, no code
 * generation, no shared header. `tsc` and `cargo check` cannot see each other,
 * so a drift only shows up as a value the backend silently rejects, or a range
 * the UI lets a user type into that the engine is not sized for.
 *
 * They therefore live here, in the contract layer, and nowhere else in `src/`;
 * `types.test.ts` asserts each one against the Rust source text, so a drift on
 * either side fails a test rather than waits for a human to read two languages.
 * Change one, change the Rust one, and the test names the file.
 */

/** Upper bound of a program's own level (`set_source_volume`), in percent —
 * about +12 dB, past which the noise floor rises with the signal. 100 is the
 * audio as the program produced it, so this is the *top* of an axis whose
 * middle is the neutral value — not a volume the user can reach in the mixer.
 *
 * Mirrors Rust's `config::SOURCE_VOLUME_MAX`. */
export const SOURCE_LEVEL_MAX = 400;

/**
 * Bounds of the **primary volume** axis (a program's session volume, percent),
 * the range `set_primary_volume` accepts and the primary-volume stepper clamps
 * to. Not the source-level axis (0–[`SOURCE_LEVEL_MAX`]) and not the device-share
 * axis (0–100): this one floor is 5, because a session volume of 0 is true
 * silence no mirror gain can undo.
 *
 * `PRIMARY_VOLUME_MIN` mirrors Rust's `config::PRIMARY_VOLUME_MIN_PERCENT` and
 * `PRIMARY_VOLUME_MAX` its `SOURCE_VOLUME_NEUTRAL` — the ceiling of this axis
 * is the *neutral* value of the source-level one, which is why the two pairs
 * share a Rust constant and must not be edited as one.
 */
export const PRIMARY_VOLUME_MIN = 5;
export const PRIMARY_VOLUME_MAX = 100;

/**
 * Hard ceiling for one device's delay compensation, in milliseconds, mirrored
 * from Rust's `config::DELAY_MAX_MS`. There is no user-configurable range any
 * more; this is only the rail the engine's ring buffers are sized to, so a
 * larger value here without the Rust one is a delay the engine cannot hold.
 */
export const DELAY_MAX_MS = 10_000;

/**
 * The pipeline depth every mirror holds between the capture tap and playback,
 * in milliseconds — mirrored from `audio::duplication`'s `LATENCY_TARGET_MS`.
 * The calibration wizard subtracts it: a copy's compensation is the measured
 * latency difference minus this pipeline, which the copy would carry anyway.
 */
export const LATENCY_TARGET_MS = 60;

export interface LogEntry {
  id: number;
  timestamp: string;
  message: string;
  level: 'info' | 'success' | 'error';
}

/**
 * The one card that says a thing the user just asked for did not happen.
 *
 * `message` is the sentence a person reads; `detail` is the backend's own
 * words, when there are any — evidence for a report, not the first thing on
 * screen, which is why it renders small and second.
 *
 * `sticky` marks a failure that no countdown should take away: a mirror that
 * went quiet or an engine that would not start is a state the user has to do
 * something about, and a card that vanishes eight seconds later leaves them
 * with silence and no explanation.
 */
export interface ErrorNotice {
  id: number;
  message: string;
  detail?: string;
  sticky?: boolean;
}

/** Which surface is up. The top bar owns the switch; the tray menu and the
 *  error card move the user through the same setter. Diagnostics is not on
 *  this list: it is a sheet the error card and the log page open over
 *  whatever surface is standing, not a place of its own. */
export type WorkView = 'router' | 'activity' | 'settings';

/** `(exe_name, device_ids)` — ids in route order, first is the primary. */
export type RememberedRoute = [exeName: string, deviceIds: string[]];

/** `(source_exe_name, target_exe_name)` — one remembered "send into" rule:
 * the source program's audio is fed into the target program's input. */
export type RememberedFeed = [sourceExe: string, targetExe: string];

/**
 * One routing rule: a pattern matched against the executable's **full image
 * path** -> an ordered device list applied to every program whose path hits it.
 * Where the route memory learns one entry per executable, a rule covers a whole
 * family at once ("everything under `steamapps` goes to the TV"), and it only
 * fills the gaps the memory leaves: an exe that carries a remembered route is
 * never routed by a rule.
 *
 * The default match is a **literal**, case-insensitive substring of the path —
 * the characters the user typed mean themselves, so `Program Files (x86)` is
 * those characters and not a group. `is_regex` reads the pattern as a
 * case-insensitive regular expression instead; a pattern that cannot compile is
 * refused by the backend at save time. The id is minted by the frontend so an
 * edit upserts in place, and the backend keeps the rules in creation order —
 * the first match wins.
 */
export interface RouteRule {
  id: string;
  /** What to match against the image path. Empty matches nothing. */
  pattern: string;
  is_regex: boolean;
  /** A disabled rule stays stored but matches nothing. */
  enabled: boolean;
  /** Targets in route order; the first is the primary endpoint. */
  device_ids: string[];
}

/**
 * The pair of endpoints that carries one program's audio into another's input:
 * the source is pinned to the *render* side (a virtual cable's input) and the
 * target captures from the *capture* side (its output). The pair comes from a
 * loopback driver — ours when it ships, or any the user already has — and the
 * settings page keeps it. Null on either side means "no carrier configured",
 * which is why a feed can be remembered but not delivered.
 */
export interface FeedCarrier {
  render: string | null;
  capture: string | null;
}

/** What setting one feed target actually did.
 *
 * `delivered` is false — with a `reason` — when the rule is recorded but no
 * sound can move yet: no carrier is configured. A device route on the source is
 * not such a reason: the feed is an extra tap of the same audio, so the source
 * keeps playing on its own devices either way. */
export interface FeedOutcome {
  delivered: boolean;
  reason: 'no_carrier' | null;
}

/** What the window should say about this install on launch. */
export interface StartupNotice {
  /** A fresh install, or the first launch of this version line over an older
   * one. Both walk the user in; the upgrade's tour adds the screen asking what
   * to do with the predecessor's settings. */
  kind: 'first-run' | 'upgrade';
  /** Version that ran here last, when the install recorded one. */
  previous_version: string | null;
  /** Whether that version may have left per-app endpoint assignments pinned —
   * the one thing the upgrade screen offers to clean, its own button. */
  leftover_endpoints: boolean;
}

/** A version the release endpoint announces, as the updater reports it.
 *  `notes` is that release's body, already written by the workflow. */
export interface UpdateInfo {
  version: string;
  notes: string | null;
}

/** How far the installer's download has got. `total` is what the server
 *  declared — GitHub always declares it, a bare file server may not — so a
 *  percentage exists only when it says. */
export interface UpdateProgress {
  downloaded: number;
  total: number | null;
}

/** One executable's remembered route, as the store keeps it. */
export interface RememberedRouteEntry {
  /** Executable name, exactly as the backend stored it. */
  exeName: string;
  /** Targets in route order; the first is the primary endpoint. */
  deviceIds: string[];
}

/** `(device_id, delay_ms)` — signed software delay compensation for that
 * device: positive holds it back, negative makes it the earliest of its group. */
export type DeviceDelay = [deviceId: string, delayMs: number];

/**
 * `(exe_name, percent)` — the level this app applies to one program's audio on
 * its way to the routed devices.
 *
 * 100 is the audio as the program produced it, and the middle of the range
 * rather than its top: below attenuates, above amplifies. Nothing here is the
 * program's own volume, and none of it is stored by Windows.
 */
export type SourceVolume = [exeName: string, percent: number];

/** What one run of the level alignment did. */
export interface AlignOutcome {
  /** Programs whose level was set, as `(exe_name, percent)`. */
  aligned: SourceVolume[];
  /** Routed programs that had nothing playing to measure, so they were left
   * exactly as they were: aligning against silence aligns against nothing. */
  leftAlone: string[];
  /** How many routed programs had a live reading at all. An empty `aligned` has
   * two different reasons behind it — nothing playing, or only one program
   * playing, which cannot be aligned against itself — and this says which. */
  playing: number;
}

/** An engine has finished opening its mirror devices, so their readings exist. */
export interface DuplicationReadyEvent {
  pid: number;
  generation: number;
}

/** One program's route as it stood before a route replaced it. */
export interface ReplacedRoute {
  pid: number;
  exeName: string;
  /** The devices it was routed to, in route order; null when it had no route,
   * so the way back is the system default every unrouted program plays through. */
  previous: string[] | null;
}

/** One feed gesture's wires, as they stood before the undo takes them down. */
export interface ReplacedFeed {
  /** The target every source in this gesture was fed into — one plug lands a
   * whole selection into one target, so the target is the gesture's constant. */
  targetPid: number;
  targetExe: string;
  /** Each selected source whose wire landed, with the executable the card and
   * the memory speak in. The pid is addressed back through `removeFeed`, which
   * canonicalizes to the program's holder the same way the add did. */
  sources: Array<{ pid: number; exe: string }>;
}

/**
 * What the last move replaced, so it can be put back.
 *
 * Routing lands as you plug — a plug, an unplug and a make-main each overwrite
 * whatever the touched programs were playing through, and a feed plug lands one
 * wire per selected source. This is the memory behind the toast that offers to
 * undo the move: route offers carry one entry per program the backend accepted,
 * the feed offer carries the wires that landed.
 */
export interface UndoSnapshot {
  entries: ReplacedRoute[];
  /** Whether the routes this describes were written to the memory as they
   * landed. That write is what an undo has to reverse along with the route. */
  remembered: boolean;
  /** Display name of the device the move named — the card describes what just
   * happened ("plugged into X" / "unplugged from X"), and the undo puts the
   * previous route back whatever that was. Empty for a feed offer, whose card
   * names programs instead of a device. */
  deviceName: string;
  /** What the card's sentence describes: a route that just landed (the
   * default), a device just unplugged, a program that just went back to the
   * system default because its last device left, or wires that just started
   * feeding a program's input. */
  offer: 'plug' | 'unplug' | 'stop' | 'feed';
  /** The wires a feed offer puts back on — present only when `offer` is
   * `'feed'`, whose `entries` stay empty: feeds are not routes. */
  feed?: ReplacedFeed;
}

/** A live duplication engine and its ordered route targets. */
export interface ActiveRoute {
  pid: number;
  generation: number;
  deviceIds: string[];
  /** The software-side latency each `deviceIds` entry is playing at right now,
   * in milliseconds and in the same order: the engine's pipeline depth for that
   * device plus the endpoint's own reported stream latency. `null` for the
   * primary, which Windows plays itself — there is no stream of ours there to
   * ask, and what a hardware codec or a Bluetooth link adds on top of any of
   * these is invisible from user mode. */
  latencyMs: (number | null)[];
  /** The depth each `deviceIds` entry plays at *before its own delay value*,
   * in milliseconds and in the same order: the base pipeline, the source chain,
   * the branch alignment, and the endpoint's own stream latency — everything a
   * copy arrives late by that no delay setting can remove. `null` exactly where
   * `latencyMs` is, for the same reasons. The calibration wizard deducts this
   * from what it measured; the delay it writes is only the part a delay value
   * can hold. */
  pipelineMs: (number | null)[];
}

export type DuplicationStopReason = 'stopped' | 'process-exited' | 'error';

export interface DuplicationStoppedEvent {
  pid: number;
  generation: number;
  reason: DuplicationStopReason;
  error: string | null;
}

/** What `stop_route` left behind.
 *
 * `released` is false when the program is still fixed to an endpoint: Windows
 * applies that fixed endpoint before the system default, so the program ignores
 * later device switches until the assignment is cleared. The backend says which
 * of its two reasons it had — the UI must not read `routedPids` to guess one of
 * them: a refused release still has the sibling's stale entry on the list, and
 * reporting that as "another process is routed" would swallow a real failure. */
export interface StopOutcome {
  released: boolean;
  /** Endpoint the program is still pinned to; `null` when it was unreadable. */
  pinned_device: string | null;
  /** True when the assignment stays because another process of the same
   * executable still routes the program — it goes back when that route stops,
   * so this is not a stuck endpoint. Only meaningful when `released` is false. */
  sibling_held: boolean;
}

/** Result of clearing the per-app output assignments no live route uses. */
export interface ResetOutcome {
  /** Programs whose fixed output device was released. */
  released: number;
  /** Executable names the audio service would not let go. */
  still_pinned: string[];
  /** One entry per `still_pinned`, same order and length: the endpoint Windows
   * still holds for it, or `null` when the service would not answer for that
   * program at all, so no device can be named. */
  still_pinned_devices: (string | null)[];
}

/** One mirror device of a live route could not be opened, or errored out later.
 * The engine keeps serving the other devices, so this arrives on its own channel
 * instead of with the engine-level stop. */
export interface MirrorFailedEvent {
  pid: number;
  generation: number;
  deviceId: string;
  error: string;
}

/** The engine could not keep a feed's tap open: the wire into the carrier is
 *  gone, so the target is no longer recording anything. Reported on its own
 *  channel because the route's devices are unaffected — this is not a mirror
 *  of the route, and it must not take one of them off the board. */
export interface FeedTapFailedEvent {
  pid: number;
  generation: number;
  error: string;
}

/** A Core Audio change reported by the backend's notification thread: which
 * half of the lists are now stale. */
export interface AudioChangedEvent {
  devices: boolean;
  sessions: boolean;
}

/** One process began or stopped rendering audio. Not a list change — the
 * session survives a pause — but the fact the routing board's liveness is
 * drawn from. */
export interface SessionActivityEvent {
  pid: number;
  active: boolean;
}

/** A native tray menu item that changes frontend-owned state was clicked. The
 * tray only reports which one; the store and the view are the ones that act. */
export interface TrayMenuEvent {
  action: 'open-settings' | 'toggle-autostart' | 'stop-all';
}

/** A process's executable icon, as top-down RGBA rows (4 bytes per pixel),
 * base64-packed. Turned into an `img`-wearing data URL by `lib/icons.ts`. */
export interface ProcessIcon {
  width: number;
  height: number;
  rgba: string;
}
