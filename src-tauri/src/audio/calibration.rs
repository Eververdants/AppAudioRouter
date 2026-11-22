//!
//! The sync assistant's audio: the measurement side — a steady beat train on
//! one device, tapped along with — and the listening side, which sounds the
//! same pulse on every output with a compensation per device.
//!
//! The measurement's job is only to make the beat predictable and to mark it. Each
//! click is bracketed by two `calibration-tone` events — `start` when the
//! click's first frame is written into the endpoint, `end` when the last one
//! is — and both carry the backend's own write time (`at`). The frontend syncs
//! its clock to this process clock once per run (`calibration_clock`) and
//! scores the user's taps against the write, not against when the event
//! happened to reach the webview: an event queue that holds the first train's
//! markers can put a fast device's taps "before" the beat and outside the early
//! window, while a Bluetooth device's own latency hides the same delay.
//! A tap's *offset* is its distance from the beat it answers; everything the
//! measurements share — the personal tap bias, the write-ahead padding this
//! player keeps — is common to every device and cancels when one device's
//! median offset is subtracted from another's. That difference is the whole
//! product: the wizard writes compensation values, never absolutes.
//!
//! The train is a **metronome**, and the steadiness is the protocol, not a
//! simplification. The old scheme drew a random gap before every burst so the
//! tapper could not anticipate it; this one draws a fixed beat (the caller's
//! gap plus the click length) so the tapper *can* — anticipating the grid is
//! how a person keeps tapping across the silence between two devices' trains.
//! Each train opens on a higher accent click, which is how the ear hears the
//! device change without a word printed about it. The frontend keeps the beat
//! numbering running across trains, so a tap is scored against the beat it
//! continues — a long-latency device cannot slide its tapper onto the wrong
//! beat, and the half-period headroom a 700 ms beat leaves covers every
//! consumer codec's latency plus the bias.
//!
//! Playback is the same shape as a mirror's render loop (event-driven shared
//! client, buffer topped up towards a fixed padding target) so the conversion
//! path and the pacing jitter a click experiences match what a real copy would.
//!
//! The run is parameterized (`reps`, `lead_ms`, `gap_ms`, `tail_ms`): the
//! wizard drives one train per call — a handful of beats on one device, then
//! the next device's train — and re-runs a device that came up short of taps.
//! The tail lets the last click finish audibly before the schedule ends; the
//! short tail is safe because the pump paces its writes at the fixed padding
//! target — by the time a schedule ends, the click is already audible and only
//! padding-depth silence remains in the buffer.
//!
//! This file is the module root; the code lives in the submodules below, one
//! per seam the descriptions above already draw:
//!
//! - [`state`] — the one run at a time and the bookkeeping it leaves behind:
//!   who may begin, what a cancel marks, and the guards that hand the busy flag
//!   and the render event back. Both players below play under it: a train and
//!   the audition must never sound at once, and one cancel stops either.
//! - [`schedule`] — what gets played when: the segment list, the fixed beat
//!   the caller's gap draws, the two click waveforms (ordinary + accent), and
//!   the bounds a caller's lead, gap and tail are clamped through.
//! - [`endpoint`] — the device I/O both players share: the apartment's
//!   endpoint, the mix format read for its channel count and encoding, and one
//!   initialized-but-not-started stream.
//! - [`player`] — one beat train on one device, written through that stream.
//! - [`pump`] — the render loop that feeds that stream and brackets each click
//!   with the `calibration-tone` `start`/`end` pair the frontend times.
//! - [`audition`] — the assistant's other half: every output sounding the same
//!   pulse on one grid, each held back by a compensation the listening screen
//!   can move while it plays.
//!
//! The constants below are the contract with the frontend — how long a burst
//! sounds, how many a round asks for, the lead and tail it draws, and the token
//! a caller that names no run uses — so they stay here, together with the paths
//! the rest of the crate names; tests stay with the code they cover, in these
//! same files.

pub mod audition;
mod endpoint;
mod player;
mod pump;
mod schedule;
mod state;

use std::sync::OnceLock;
use std::time::Instant;

/// The process clock every `calibration-tone` marker is stamped with, in
/// milliseconds since the first call.
///
/// The marker carries this instead of leaving the frontend to time its arrival:
/// a Tauri event waits in the webview's queue, and on the first train that wait
/// can be long enough to put a fast device's taps "before" the beat and outside
/// the early window — while a Bluetooth device's own latency hides the same
/// delay. One origin for the command the frontend syncs against and the pump
/// that stamps the write, so the two numbers are the same clock.
static CLOCK_ORIGIN: OnceLock<Instant> = OnceLock::new();

/// Milliseconds since the process clock's first use — the number the frontend
/// converts into its own clock with a round-trip offset (`calibration_clock`).
pub fn clock_ms() -> f64 {
    CLOCK_ORIGIN
        .get_or_init(Instant::now)
        .elapsed()
        .as_secs_f64()
        * 1000.0
}

// The paths the rest of the crate names, re-exported so they keep resolving as
// `audio::calibration::X`. The submodules themselves stay private: the gate and
// the stream are two halves of one promise — one burst at a time, cancellable,
// marked — and a second route into either, or a schedule pushed straight at a
// device without the pump's pacing, is exactly how that promise breaks.
pub use self::player::play_test_tone;
pub use self::state::{cancel_live_run, CalibrationState, Refusal};

// The rest of the surface, kept reachable under the same name for the same
// reason: nothing outside this module happens to spell `BusyGuard` today — it is
// only ever carried by the pair `CalibrationState::worker_tokens` hands to the
// worker — and a binary crate reports a `pub use` nothing references as
// `unused_imports`, which would turn a pure split into a broken build and a
// narrower public surface at once.
#[allow(unused_imports)]
pub use self::state::BusyGuard;

/// How long one click sounds, in milliseconds. A click, not a tone: short
/// enough that the ear hears one attack to tap against, long enough to
/// survive a Bluetooth codec's frame packing without smearing.
pub const TONE_BURST_MS: usize = 90;
/// Beats per train when the caller does not choose. Six taps are all the
/// median needs; nine beats leave room for the ones a tapper drops while
/// locking on.
pub const TONE_REPS_DEFAULT: usize = 8;
/// Upper bound on caller-supplied beats: one call is one train, and a train
/// must never turn into a marathon.
pub const TONE_REPS_MAX: usize = 12;
/// Silence before a train's first click — the whole of it, not a preamble to a
/// gap: the first click follows this directly and every later one a beat after
/// its predecessor. The wizard passes its own lead per call (see
/// `constants.ts`); the default describes a standalone train.
pub const LEAD_MS_DEFAULT: usize = 360;
/// Silence before every click **after the first**, when the caller does not
/// choose. With the 90 ms click this draws a 700 ms beat — roughly 86 BPM, the
/// train the wizard's protocol is built around.
pub const GAP_MS_DEFAULT: usize = 610;
/// Silence after a train's last click, so it finishes audibly before the
/// schedule ends — and so the last press it earns still happens while the
/// wizard's screen is up. Together with [`LEAD_MS_DEFAULT`] it adds up to
/// [`GAP_MS_DEFAULT`], which makes the handover between two trains exactly one
/// beat: the click's own length, the tail, and the next train's lead. A caller
/// that plays several trains back to back — the wizard, one per device — then
/// keeps the grid unbroken, which is what lets a person tap through a device
/// change instead of tapping into silence.
pub const TAIL_MS_DEFAULT: usize = 250;

/// The run token a caller that names no run uses.
///
/// A start carrying it is never refused for staleness, because there is nothing
/// to match: the shell's window teardown, which is the caller that names no run,
/// keeps the behaviour the player had before runs were counted, and only a
/// caller that passes a real token gets the stale-start refusal. Zero is free for
/// that purpose because a real token names one run and is never reused — not by
/// a later run of the page that minted it, and not by a page reloaded over a
/// mark the earlier one left (`DelayCalibration`'s `mintRunToken`).
pub const NO_RUN_TOKEN: u64 = 0;
