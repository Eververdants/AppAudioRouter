//! The device side of a run: open one endpoint, hand it to the pump, close it.
//!
//! [`play_test_tone`] is the entry the `calibration_start` command calls on a
//! blocking thread; it owns the COM apartment for that thread and nothing else.
//! [`play_test_tone_inner`] asks [`open_render_stream`] for an endpoint in the
//! default device's mix format — the same open path the audition takes, so a
//! click experiences the write-ahead depth a real copy would — and lets
//! [`super::pump`] feed it: one train at a time, because [`super::state`]
//! admitted only one run.

use std::sync::atomic::AtomicU64;

use tauri::AppHandle;

use crate::audio::AudioError;

use super::endpoint::open_render_stream;
use super::pump::pump;
use super::schedule::{
    build_schedule, burst_frames, render_tone_frames, GAP_MS_MAX, GAP_MS_MIN, LEAD_MS_MAX,
    LEAD_MS_MIN, TAIL_MS_MAX, TAIL_MS_MIN, TONE_ACCENT_HZ, TONE_HZ,
};
use super::TONE_REPS_MAX;

/// Play one beat train on `device_id`, bracketing each click with events.
///
/// `group_format` is the capture format of the route that serves the device,
/// when one does: the stream is then initialized with exactly the bytes a real
/// copy of that route is initialized with, so the click takes the conversion
/// path the route plays through. `None` falls back to the default endpoint's
/// mix format — the shape a not-yet-routed copy would speak.
///
/// `lead_ms` is the silence before the first click, `gap_ms` the silence
/// before every click — the beat period is `gap_ms + TONE_BURST_MS`, the grid
/// the tapper locks onto — and `tail_ms` the silence after the last one.
/// Caller-supplied values are clamped to sane bounds. The run plays only while
/// `cancel_epoch` still holds the `admitted_epoch` it was admitted under.
/// Returns when the sequence is done, or an error when the device could not be
/// opened, fails mid-stream, or the run was cancelled.
// The signature is the run's contract — the schedule numbers, the epoch pair,
// the app the markers ride on — one parameter each, none removable.
#[allow(clippy::too_many_arguments)]
pub fn play_test_tone(
    device_id: &str,
    group_format: Option<Vec<u8>>,
    reps: usize,
    lead_ms: usize,
    gap_ms: usize,
    tail_ms: usize,
    app: &AppHandle,
    cancel_epoch: &AtomicU64,
    admitted_epoch: u64,
) -> Result<(), AudioError> {
    let reps = reps.clamp(1, TONE_REPS_MAX);
    let lead_ms = lead_ms.clamp(LEAD_MS_MIN, LEAD_MS_MAX);
    let gap_ms = gap_ms.clamp(GAP_MS_MIN, GAP_MS_MAX);
    let tail_ms = tail_ms.clamp(TAIL_MS_MIN, TAIL_MS_MAX);
    let com_owned = crate::audio::init_com()?;
    let result = play_test_tone_inner(
        device_id,
        group_format,
        reps,
        lead_ms,
        gap_ms,
        tail_ms,
        app,
        cancel_epoch,
        admitted_epoch,
    );
    crate::audio::uninit_com(com_owned);
    result
}

// The clamped arguments and the epoch pair come through as separate values,
// the way the outer entry hands them over — none belongs in a struct of its
// own at this size.
#[allow(clippy::too_many_arguments)]
fn play_test_tone_inner(
    device_id: &str,
    group_format: Option<Vec<u8>>,
    reps: usize,
    lead_ms: usize,
    gap_ms: usize,
    tail_ms: usize,
    app: &AppHandle,
    cancel_epoch: &AtomicU64,
    admitted_epoch: u64,
) -> Result<(), AudioError> {
    let com_err =
        |what: &str, e: windows::core::Error| AudioError::Api(format!("{what} failed: {e}"));
    let stream = open_render_stream(device_id, group_format.as_deref())?;
    let schedule = build_schedule(stream.sample_rate, reps, lead_ms, gap_ms, tail_ms);
    // Two waveforms, one length: the accent that opens the train and the
    // ordinary click every later beat replays.
    let total = burst_frames(&schedule);
    let accent = render_tone_frames(total, stream.sample_rate, stream.channels, TONE_ACCENT_HZ);
    let burst = render_tone_frames(total, stream.sample_rate, stream.channels, TONE_HZ);

    // SAFETY: Start on a fully initialized client.
    unsafe {
        stream
            .client
            .Start()
            .map_err(|e| com_err("Start(calibration)", e))?;
    }
    let result = pump(
        &stream.client,
        &stream.render,
        &schedule,
        &accent,
        &burst,
        stream.channels,
        stream.sample_rate,
        stream.buffer_frames,
        stream.event.0,
        cancel_epoch,
        admitted_epoch,
        device_id,
        app,
    );
    // SAFETY: Stop on a started client; errors during teardown are ignored —
    // the stream dies with the client either way.
    unsafe {
        let _ = stream.client.Stop();
    }
    result
}
