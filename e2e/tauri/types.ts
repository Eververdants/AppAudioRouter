/**
 * The shapes the fake runtime is made of.
 *
 * They live in their own module because the runtime is no longer one file: the
 * page-side core, the scripted graph and one command domain per kind of ask each
 * declare their half of the contract here. Only types may be shared that way —
 * every page-side function is serialized by Playwright on its own, so it can
 * close over nothing but what it declares itself and what it reads off `window`.
 */

export interface BridgeDevice {
  id: string;
  name: string;
}

export interface BridgeSession {
  pid: number;
  exe_name: string;
  /** How the process names itself to a person — its window title or version
   *  description. Absent reads as "no display name", the way a backend that
   *  found no window and no description would report it. */
  display_name?: string;
  /** Whether the session was rendering audio when enumerated; absent reads as
   *  "not sounding". */
  playing?: boolean;
  /** The endpoints the session was found on, sounding one first — the same
   *  answer `list_sessions` gives on a real machine. Absent reads as "not
   *  known", which is what a spec wants unless it is about the actual path. */
  device_ids?: string[];
  /** The routing rule whose path pattern matched this process's executable
   *  path, matched by the backend during enumeration. Absent reads as
   *  "unmatched", and no rule pass touches the session. */
  matched_rule?: string;
}

export interface BridgeState {
  devices: BridgeDevice[];
  sessions: BridgeSession[];
  defaultDeviceId: string;
  remembered: [string, string[]][];
  /** The stored routing rules, in creation order — `route-rules.json` as
   *  `get_route_rules` answers it and `save_route_rule` / `delete_route_rule`
   *  rewrite it. */
  rules: BridgeRouteRule[];
  delays: [string, number][];
  volumes: [string, number][];
  /** `(exe_name, device_id, percent)` — the route share overrides. */
  routeVolumes: [string, string, number][];
  /** `(exe_name, percent)` — the per-program levels the store reads at boot. */
  sourceVolumes: [string, number][];
  /** `(exe_name, percent)` — the per-program primary (session) volumes. */
  primaryVolumes: [string, number][];
  /** Recording endpoints, for the settings page's carrier picker. */
  captureDevices: BridgeDevice[];
  /** Commands that refuse from the very first call, so a boot-time failure is
   *  reachable without a round-trip through `setFailing` after the app loaded. */
  failing?: string[];
  /** The loopback pair feeds are carried through; null halves mean "none set". */
  feedCarrier: { render: string | null; capture: string | null };
  /** `(source_exe, target_exe)` — the remembered feed rules. */
  feeds: [string, string][];
  /** Running apps with a visible window but no audio session — the feed
   *  picker's second tier, answered by `list_window_apps`. */
  windowApps: BridgeSession[];
  /** What the fake machine reports about itself (`os_support`): the build and
   *  the two capability floors read off it. Unset means a current Windows 11;
   *  a spec staging an older machine overrides it at install time. */
  osSupport?: BridgeOsSupport;
  /** What `get_startup_notice` answers: `null` for an install that has already
   *  answered, a first-run notice, or an upgrade's questions. */
  startupNotice?: BridgeStartupNotice | null;
}

/** The startup notice shape, mirrored from `install.rs` and `StartupNotice`. */
export interface BridgeStartupNotice {
  kind: 'first-run' | 'upgrade';
  previous_version: string | null;
  leftover_endpoints: boolean;
}

/** The `os_support` answer, mirrored from `commands/discovery.rs` — the build
 *  `winver` shows, the floors the per-app routing channel and process loopback
 *  sit on, and the WebView2 runtime the interface renders on. */
export interface BridgeOsSupport {
  build: number | null;
  loopback: boolean;
  routing: boolean;
  webviewVersion: string | null;
}

/** One routing rule, mirrored from `config/route_rules.rs` — the wire shape
 *  `get_route_rules` answers and `save_route_rule` upserts by. */
export interface BridgeRouteRule {
  id: string;
  pattern: string;
  is_regex: boolean;
  enabled: boolean;
  device_ids: string[];
}

/** Commands the fake backend should reject, by name. */
export type FailingCommands = string[];

/** One admitted run of the delay wizard's tone player, as
 *  `commands::calibration::calibration_start` admits it: the parameters after
 *  `audio::calibration`'s own clamps, and how the run ended. */
export interface BridgeCalibrationRun {
  /** The endpoint the train was written to — the command's own argument. */
  device: string;
  /** The `run` token it was admitted under; `NO_RUN_TOKEN` when the caller
   *  named none. */
  token: number;
  reps: number;
  leadMs: number;
  /** The silence before every click; the audible beat period is
   *  `gapMs + TONE_BURST_MS`. */
  gapMs: number;
  tailMs: number;
  /** Page-clock instant the run was admitted. */
  startedAt: number;
  /** Null while it is still playing. */
  endedAt: number | null;
  /** Ended because `calibration_cancel` was asked to. */
  cancelled: boolean;
}

/** One start the tone player refused, with the words it answered by — the log
 *  line `commands::calibration::calibration_start` writes for a run the user had
 *  already called off, which is the only place a spec can see the crossing. */
export interface BridgeCalibrationRefusal {
  token: number;
  message: string;
  at: number;
}

/** One `calibration-tone` marker the player emitted, with the run it belongs
 *  to. The event's own payload stays `{ index, phase }`: only one run is ever
 *  alive, so the real backend never names a device in it. */
export interface BridgeToneMarker {
  run: number;
  device: string;
  index: number;
  phase: 'start' | 'end';
  at: number;
}

/** One admitted run of the sync assistant's audition, as
 *  `commands::audition::audition_start` admits it. The fake has no speakers, so
 *  what it keeps is the table the values were asked for — the same table the
 *  real player's atomics hold. */
export interface BridgeAuditionRun {
  /** The `run` token it was admitted under. */
  token: number;
  /** Page-clock instant the command was answered. */
  startedAt: number;
  /** Null while it is still playing. */
  endedAt: number | null;
  /** Ended because `audition_stop` (or a cancel) was asked to. */
  cancelled: boolean;
  /** `(device_id, delay_ms, base_ms)` — the compensation each target was
   *  admitted with, and the route's own base depth for that output (0 for the
   *  native head, the engine's pipeline for a copy). */
  delays: [string, number, number][];
}

/** The audition's books: the run that is sounding (if any), every run there
 *  ever was, and every value pressed while one was. */
export interface BridgeAuditionBooks {
  run: BridgeAuditionRun | null;
  runs: BridgeAuditionRun[];
  /** Every accepted `audition_set_delay`, in order. A value for a device that
   *  is not in the run is not recorded: the real table ignores it. */
  sets: { id: string; delayMs: number; at: number }[];
}

/** The tone player's books, as one piece of the fake's state: `CalibrationState`'s
 *  busy flag and its two staleness marks, the runs it admitted, and every marker
 *  it played. */
export interface BridgeCalibrationBooks {
  runs: BridgeCalibrationRun[];
  tones: BridgeToneMarker[];
  refusals: BridgeCalibrationRefusal[];
  busy: boolean;
  active: { cancelRequested: boolean } | null;
  /** `CalibrationState::cancelled_run`: the run the last named cancel aimed at,
   *  which is the only start that mark may refuse. */
  cancelledRun: number;
  /** `CalibrationState::stale_generation`: non-zero while an *unnamed* cancel
   *  that found no burst playing waits for the start it can only have been
   *  answering. */
  staleGeneration: number;
  /** How late the fake delivers a marker after writing it, in ms — the webview
   *  queue's delay, which the backend's own timestamp must survive. */
  deliveryDelayMs: number;
  /** `CalibrationState::generation`: how many cancels the player has taken. */
  cancelGeneration: number;
  /** Starts the worker has not polled yet — see `holdCalibrationStarts`. */
  held: boolean;
  queue: (() => void)[];
}

/** One command the frontend sent, in order. */
export interface BridgeCall {
  cmd: string;
  args: Record<string, unknown>;
}

/** Everything the fake keeps: the graph a spec installed, plus what the commands
 *  wrote into it. The page-side core builds this object once and every other
 *  page-side module reaches the same instance through `window.__AAR_BRIDGE__`. */
export interface BridgeRuntimeState extends BridgeState {
  /** The machine's capability floors (`os_support`), with the core's default
   *  current-Windows-11 answer filled in when the spec installed none. */
  osSupport: BridgeOsSupport;
  /** Live routes by pid, in the plan's device order. */
  routes: Record<string, string[]>;
  /** Per-route engine generation, as `apply_route` handed it out. */
  routeGenerations: Record<string, number>;
  /** Which engine generation has reported `duplication-ready`, so its mirrors
   *  have a latency reading to hand back. */
  readyGenerations: Record<string, number>;
  /** The delay wizard's tone player, books and all. */
  calibration: BridgeCalibrationBooks;
  /** The sync assistant's audition, books and all. */
  audition: BridgeAuditionBooks;
  /** Every command the frontend sent, in order. */
  calls: BridgeCall[];
  /** The path the last `export_profile` answered with — `latest_profile` reads
   *  it back, as the real command reads the newest export it wrote. Null until
   *  an export has happened. */
  lastProfile?: string | null;
  /** The next engine generation: `apply_route` hands these out in order. */
  generation: number;
  /** The mutable copy of `BridgeState.failing`, which a spec can move. */
  failing: string[];
}

/** What one command answers, given the payload the frontend sent. */
export type CommandHandler = (payload: Record<string, unknown>) => unknown;

/** The mirrored Rust numbers and words, as the page-side modules name them. The
 *  bundle is declared here because a value cannot be imported into a Playwright
 *  init script; `constants.ts` fills it in, first, before anything reads it. */
export interface BridgeConstants {
  /** `audio::calibration`'s tone player: click length, repetitions and the
   *  clamp bounds for a caller-supplied lead, gap and tail. */
  TONE_BURST_MS: number;
  TONE_REPS_DEFAULT: number;
  TONE_REPS_MAX: number;
  LEAD_MS_DEFAULT: number;
  GAP_MS_DEFAULT: number;
  TAIL_MS_DEFAULT: number;
  LEAD_MS_MIN: number;
  LEAD_MS_MAX: number;
  TAIL_MS_MIN: number;
  TAIL_MS_MAX: number;
  /** The bounds on the caller-supplied gap — the beat the train draws is
   *  `gap + TONE_BURST_MS` — and the ceiling on a cancelled run's wake-ups. */
  GAP_MS_MIN: number;
  GAP_MS_MAX: number;
  WAIT_BACKSTOP_MS: number;
  /** `audio::calibration::NO_RUN_TOKEN`. */
  NO_RUN_TOKEN: number;
  /** `Refusal::Cancelled::message()` and `Refusal::Busy::message()`. */
  SUPERSEDED_MESSAGE: string;
  BUSY_MESSAGE: string;
  /** `audio::routing::validate_device_id`'s bound. */
  MAX_DEVICE_ID_LEN: number;
  /** `config::DELAY_MAX_MS`. */
  DELAY_MAX_MS: number;
  /** `config::PRIMARY_VOLUME_MIN_PERCENT` / `config::SOURCE_VOLUME_NEUTRAL`. */
  PRIMARY_VOLUME_MIN_PERCENT: number;
  SOURCE_VOLUME_NEUTRAL: number;
  /** `config::SOURCE_VOLUME_MAX`: the ceiling a program's own level may reach. */
  SOURCE_VOLUME_MAX: number;
  /** `audition::PERIOD_MS` / `audition::MAX_DELAY_MS`: the audition's grid, and
   *  the largest compensation it represents (deliberately below the period). */
  AUDITION_PERIOD_MS: number;
  AUDITION_MAX_DELAY_MS: number;
}

/** The shared page-side context: the one thing the command domain modules touch,
 *  handed to them by the core through `window` because nothing else crosses the
 *  serialization boundary. */
export interface BridgeBoot {
  state: BridgeRuntimeState;
  /** The command handlers, keyed by the name the frontend invokes. The core's
   *  dispatcher looks a command up here and answers `null` for one nobody
   *  registered — the same `default` arm the switch had. */
  handlers: Map<string, CommandHandler>;
  /** Hand an event to everything subscribed to it, the way the notification
   *  thread does. */
  deliver: (event: string, payload: unknown) => void;
}

/** What the page exposes for a test to read and drive. */
export interface BridgeHandle {
  /** Every command the frontend sent, in order. */
  calls: () => { cmd: string; args: Record<string, unknown> }[];
  /** The subset for one command, e.g. `callsFor('apply_route')`. */
  callsFor: (cmd: string) => { cmd: string; args: Record<string, unknown> }[];
  /** Push a backend event the way the Rust notification thread would. */
  emit: (event: string, payload: unknown) => void;
  setSessions: (sessions: BridgeSession[]) => void;
  setDevices: (devices: BridgeDevice[]) => void;
  setFailing: (commands: FailingCommands) => void;
  /** Forget the recorded calls, so a later assertion sees only new ones. */
  resetCalls: () => void;
  /** Every calibration run the tone player admitted, in order. */
  calibrationRuns: () => BridgeCalibrationRun[];
  /** Every `calibration-tone` marker it played, with its page-clock instant. */
  calibrationTones: () => BridgeToneMarker[];
  /** Every `calibration_start` the tone player refused, in order. */
  calibrationRefusals: () => BridgeCalibrationRefusal[];
  /** Hold the tone player's admission queue open, or drain it.
   *
   *  `calibration_start` is an async command: its body — the `begin` that admits
   *  the run — is polled on a runtime worker, while the sync `calibration_cancel`
   *  is answered at once. That hand-off is the whole reason a run token exists: a
   *  cancel can be handled before the start it was pressed against has been
   *  admitted. One thread cannot cross the two on its own, so a held start sits
   *  between the wizard's `invoke` and the player's `begin` until the spec opens
   *  the gate — the state the real backend is in while the command is in flight. */
  holdCalibrationStarts: (hold: boolean) => void;
  /** Deliver tone markers this many ms after their write, to model a busy
   *  webview queue. The marker's own `at` still names the write. */
  setToneDeliveryDelay: (ms: number) => void;
  /** Every audition run the sync assistant started, in order. */
  auditionRuns: () => BridgeAuditionRun[];
  /** Every `audition_set_delay` the fake accepted, in order. */
  auditionSets: () => { id: string; delayMs: number; at: number }[];
}

/** The IPC surface `@tauri-apps/api/core` looks for on the global. The package
 *  ships no type for it — the unit tests reach it through `unknown` — so the
 *  fake declares the members it fills in, and its own assignment is checked. */
interface TauriInternals {
  metadata: {
    currentWindow: { label: string };
    currentWebview: { windowLabel: string; label: string };
  };
  invoke: (cmd: string, args: Record<string, unknown> | undefined) => unknown;
  transformCallback: (callback: (data: unknown) => void) => number;
  unregisterCallback: (id: number) => void;
  runCallback: (id: number, data: unknown) => void;
  callbacks: Map<number, (data: unknown) => void>;
  convertFileSrc: (path: string) => string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__: TauriInternals;
    __AAR__?: BridgeHandle & { state: BridgeState & Record<string, unknown> };
    /** The mirrored Rust numbers and words, installed by the constants script,
     *  which every page-side script is added after. */
    __AAR_CONSTANTS__: BridgeConstants;
    /** The shared page-side context, installed by the core's init script before
     *  any command domain reads it — every init script of one page runs in the
     *  order it was added, so this is always there by the time a domain asks. */
    __AAR_BRIDGE__: BridgeBoot;
  }
}
