/**
 * The numbers and the words the fake copies out of Rust, in one file, with the
 * citation each one carries.
 *
 * They are here rather than beside the command that uses them because nothing
 * but a type is shared across the page-side modules — Playwright serializes each
 * of them on its own, so a constant imported from another file would be a
 * `ReferenceError` in the browser. This script runs first and hangs the bundle on
 * `window`; the core and the command domains take from it what their own bodies
 * name.
 *
 * Keeping them together is also what makes the mirror auditable: a reader who
 * wants to check the fake against the real backend reads this file and nothing
 * else. They belong on this side rather than in the specs because the fake is
 * what has to keep the schedule honest — a spec that invented its own timings
 * would be testing a player that does not exist.
 */

/**
 * Runs **inside the page**, before the core that reads it, and before any app
 * code. Serialized by Playwright, so, like every other page-side script here, it
 * closes over nothing from its module.
 */
export function bridgeConstants(): void {
  // The tone player's numbers, copied from `src-tauri/src/audio/calibration/`
  // with the same names: `TONE_BURST_MS`, `TONE_REPS_*` and the two `*_DEFAULT`
  // bounds on the module's own root file, `LEAD_MS_*`/`TAIL_MS_*`'s min/max and the gap
  // drawn before every burst
  // in `schedule.rs`, and the pump's backstop in `pump.rs`.
  /** `TONE_BURST_MS`: how long one click sounds. */
  const TONE_BURST_MS = 90;
  /** `TONE_REPS_DEFAULT` / `TONE_REPS_MAX`. */
  const TONE_REPS_DEFAULT = 8;
  const TONE_REPS_MAX = 12;
  /** `LEAD_MS_DEFAULT` / `GAP_MS_DEFAULT` / `TAIL_MS_DEFAULT`, and the clamp
   *  bounds for caller-supplied lead, gap and tail. */
  const LEAD_MS_DEFAULT = 360;
  const GAP_MS_DEFAULT = 610;
  const TAIL_MS_DEFAULT = 250;
  const LEAD_MS_MIN = 100;
  const LEAD_MS_MAX = 2000;
  /** `GAP_MS_MIN` / `GAP_MS_MAX`: the bounds on the caller-supplied gap. The
   *  beat the train draws is `gap + TONE_BURST_MS`; the wizard sends the gap
   *  that draws a 700 ms beat, and the grid it holds across devices is the
   *  whole protocol. */
  const GAP_MS_MIN = 350;
  const GAP_MS_MAX = 1500;
  const TAIL_MS_MIN = 100;
  const TAIL_MS_MAX = 2000;
  /** `WAIT_BACKSTOP_MS`: how long a cancelled run may linger. The real pump
   *  wakes on the device's render event and at worst on this backstop, checking
   *  the cancel flag on both exits; the fake has no render event, so this is the
   *  ceiling on its own wake-ups too. */
  const WAIT_BACKSTOP_MS = 250;
  /** `NO_RUN_TOKEN`: what a caller that names no run sends — and, unlike a real
   *  token, a number that may repeat, because it names nothing to match. */
  const NO_RUN_TOKEN = 0;
  /** `Refusal::Cancelled::message()` and `Refusal::Busy::message()` —
   *  `src-tauri/src/audio/calibration/state.rs` — word for word:
   *  `isStaleRunMessage` in `src/components/calibration/measure.ts` sorts
   *  one from the other by these strings, so a paraphrase here would test a
   *  wizard that never fires. */
  const SUPERSEDED_MESSAGE = 'calibration superseded (this run was cancelled before it started)';
  const BUSY_MESSAGE = 'a calibration run is already in progress';
  /** `commands::calibration::calibration_start` validates the id before it admits
   *  anything, through `audio::routing::validate_device_id`
   *  (`src-tauri/src/audio/routing/endpoints.rs`), which owns this bound. */
  const MAX_DEVICE_ID_LEN = 1024;
  /** `config::DELAY_MAX_MS`: a magnitude beyond it is refused, not clamped. */
  const DELAY_MAX_MS = 10000;
  /** `config::PRIMARY_VOLUME_MIN_PERCENT` / `config::SOURCE_VOLUME_NEUTRAL`:
   *  the primary volume's allowed span — the capture stream is made of the
   *  session volume, so a stored 0 would be true silence no copy-side gain
   *  could undo. 100 (the neutral) is stored by removal. */
  const PRIMARY_VOLUME_MIN_PERCENT = 5;
  const SOURCE_VOLUME_NEUTRAL = 100;
  /** `config::SOURCE_VOLUME_MAX`: a program's own level may amplify up to this,
   *  and `SourceVolumeMap::store` refuses anything past it rather than clamping. */
  const SOURCE_VOLUME_MAX = 400;
  /** `audition::PERIOD_MS` / `audition::MAX_DELAY_MS`: the audition's grid and
   *  the largest compensation it can represent. The second sits below the first
   *  on purpose — a delay that reached the period would sound like none. */
  const AUDITION_PERIOD_MS = 1000;
  const AUDITION_MAX_DELAY_MS = 900;

  window.__AAR_CONSTANTS__ = {
    TONE_BURST_MS,
    TONE_REPS_DEFAULT,
    TONE_REPS_MAX,
    LEAD_MS_DEFAULT,
    GAP_MS_DEFAULT,
    TAIL_MS_DEFAULT,
    LEAD_MS_MIN,
    LEAD_MS_MAX,
    GAP_MS_MIN,
    GAP_MS_MAX,
    TAIL_MS_MIN,
    TAIL_MS_MAX,
    WAIT_BACKSTOP_MS,
    NO_RUN_TOKEN,
    SUPERSEDED_MESSAGE,
    BUSY_MESSAGE,
    MAX_DEVICE_ID_LEN,
    DELAY_MAX_MS,
    PRIMARY_VOLUME_MIN_PERCENT,
    SOURCE_VOLUME_NEUTRAL,
    SOURCE_VOLUME_MAX,
    AUDITION_PERIOD_MS,
    AUDITION_MAX_DELAY_MS,
  };
}
