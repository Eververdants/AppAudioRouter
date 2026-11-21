//! The render loop: feeding the device from the schedule, paced to a fixed
//! padding target.
//!
//! [`pump`] is the only place a click's frames reach an endpoint, and the only
//! place the two `calibration-tone` markers are emitted — `start` on the first
//! write of a click, `end` on its last one, so the pair brackets exactly the
//! click the frontend times. The start marker carries the click's write time
//! and the device it belongs to: both are facts only this function has, and a
//! marker that waited in the webview's queue would otherwise be placed by its
//! arrival — on the wrong beat and, across a device change, on the wrong
//! device. Its pacing is the engine's own shape (event-driven shared client,
//! topped up towards [`PADDING_TARGET_MS`]) so a click experiences the same
//! write-ahead depth a real copy would.
//!
//! The train's first beat replays the accent waveform; every later beat
//! replays the ordinary click. Same length, different pitch — the ear's
//! marker for "this train just started".
//!
//! Every wait here is woken by the device's render event or bounded by
//! [`WAIT_BACKSTOP_MS`], which exists so a cancelled run cannot linger between
//! writes; the cancel epoch [`super::state`] moves is checked on both exits —
//! the run plays only while the epoch it was admitted under still stands — and
//! a wait that fails outright ends the run rather than spinning it.

use std::sync::atomic::{AtomicU64, Ordering};

use log::warn;
use serde_json::json;
use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::{GetLastError, HANDLE, WAIT_FAILED};
use windows::Win32::Media::Audio::{IAudioClient, IAudioRenderClient, AUDCLNT_BUFFERFLAGS_SILENT};
use windows::Win32::System::Threading::WaitForSingleObject;

use crate::audio::AudioError;

use super::schedule::{segment_len, Segment, PADDING_TARGET_MS};

/// Backstop for the wait on the render event: the event fires once per device
/// period while the stream is running; the timeout only bounds how long a
/// cancelled run can linger between writes.
const WAIT_BACKSTOP_MS: u32 = 250;

/// Feed the device from the segment list, paced to a fixed padding target.
///
/// Every wait in this loop is woken by the device's render event (once per
/// period) or bounded by the backstop timeout, which exists so a cancelled run
/// cannot linger between writes; the cancel epoch is checked on both exits —
/// the run stops the moment it no longer matches the epoch it was admitted
/// under — and a wait that fails outright ends the run rather than spinning it
/// (see below).
// Tauri commands carry their State params in the signature, so the argument
// count is fixed by the framework — same allowance the route command carries.
#[allow(clippy::too_many_arguments)]
pub(super) fn pump(
    client: &IAudioClient,
    render: &IAudioRenderClient,
    schedule: &[Segment],
    accent: &[f32],
    burst: &[f32],
    channels: usize,
    sample_rate: u32,
    buffer_frames: usize,
    event: HANDLE,
    cancel_epoch: &AtomicU64,
    admitted_epoch: u64,
    device_id: &str,
    app: &AppHandle,
) -> Result<(), AudioError> {
    let com_err =
        |what: &str, e: windows::core::Error| AudioError::Api(format!("{what} failed: {e}"));
    // The buffer level the pump keeps: the write-ahead every burst sits behind,
    // common to every device this player runs against.
    let target =
        (PADDING_TARGET_MS * sample_rate as usize / 1000).min(buffer_frames.saturating_sub(1));

    let mut seg_idx = 0usize;
    let mut seg_frame = 0usize;
    let mut rep = 0usize;
    let mut start_marked = false;
    let mut end_marked = false;

    while seg_idx < schedule.len() {
        if cancel_epoch.load(Ordering::SeqCst) != admitted_epoch {
            return Err(AudioError::Api("calibration cancelled".to_string()));
        }
        // SAFETY: valid event handle; signalled once per device period while
        // the stream runs, and a timeout is the expected answer between periods.
        let waited = unsafe { WaitForSingleObject(event, WAIT_BACKSTOP_MS) };
        if waited == WAIT_FAILED {
            // The handle is not waitable any more, so the wait returns at once
            // instead of pacing the loop: carrying on would spin this thread at
            // full tilt while writing the burst as fast as the buffer allows,
            // which is the opposite of a predictable measurement.
            // SAFETY: GetLastError only reads this thread's last-error slot.
            let code = unsafe { GetLastError() };
            return Err(AudioError::Api(format!(
                "WaitForSingleObject(calibration) failed: 0x{:08X}",
                code.0
            )));
        }
        if cancel_epoch.load(Ordering::SeqCst) != admitted_epoch {
            return Err(AudioError::Api("calibration cancelled".to_string()));
        }
        // SAFETY: padding query on a started render client.
        let padding = unsafe {
            client
                .GetCurrentPadding()
                .map_err(|e| com_err("GetCurrentPadding", e))?
        } as usize;
        let free = buffer_frames.saturating_sub(padding);
        let mut budget = target.saturating_sub(padding).min(free);

        while budget > 0 && seg_idx < schedule.len() {
            let remaining = segment_len(&schedule[seg_idx]) - seg_frame;
            if remaining == 0 {
                seg_idx += 1;
                seg_frame = 0;
                continue;
            }
            let take = remaining.min(budget);
            match &schedule[seg_idx] {
                Segment::Silence(_) => {
                    // SAFETY: silent frames need no data access; the buffer is
                    // valid until ReleaseBuffer.
                    unsafe {
                        render
                            .GetBuffer(take as u32)
                            .map_err(|e| com_err("GetBuffer(silence)", e))?;
                        render
                            .ReleaseBuffer(take as u32, AUDCLNT_BUFFERFLAGS_SILENT.0 as u32)
                            .map_err(|e| com_err("ReleaseBuffer(silence)", e))?;
                    }
                }
                Segment::Tone(_) => {
                    // The train's first beat is the accent; every later beat is
                    // the ordinary click.
                    let click = if rep == 0 { accent } else { burst };
                    if !start_marked {
                        start_marked = true;
                        // The start marker rides on the first write of the
                        // click: from here the beat is on its way to the DAC.
                        // It is the measurement, not a courtesy: a marker the
                        // window never got leaves the wizard scoring the next
                        // tap against the previous beat, so the failure is
                        // logged rather than swallowed.
                        // `at` is the backend's write time, not a courtesy:
                        // the frontend converts it into its own clock, so the
                        // beat does not move under the tap while the event waits
                        // in the webview's queue.
                        // `device` is the train this click belongs to, carried
                        // on the marker: a marker can wait in the queue past the
                        // moment the wizard moved on, and "whichever device is
                        // current now" would hand the previous train's last
                        // beats to the next device's tally.
                        let at = super::clock_ms();
                        if let Err(e) = app.emit(
                            "calibration-tone",
                            json!({
                                "index": rep,
                                "phase": "start",
                                "at": at,
                                "device": device_id,
                            }),
                        ) {
                            warn!("could not deliver the tone start marker: {e}");
                        }
                    }
                    // SAFETY: copy of exactly `take` frames into the buffer
                    // returned by GetBuffer; valid until ReleaseBuffer.
                    unsafe {
                        let dst = render
                            .GetBuffer(take as u32)
                            .map_err(|e| com_err("GetBuffer(tone)", e))?;
                        let dst =
                            core::slice::from_raw_parts_mut(dst.cast::<f32>(), take * channels);
                        dst.copy_from_slice(
                            &click[seg_frame * channels..(seg_frame + take) * channels],
                        );
                        render
                            .ReleaseBuffer(take as u32, 0)
                            .map_err(|e| com_err("ReleaseBuffer(tone)", e))?;
                    }
                    if seg_frame + take >= segment_len(&schedule[seg_idx]) && !end_marked {
                        end_marked = true;
                        // The end marker rides on the click's last write, so
                        // the two markers bracket exactly the click.
                        if let Err(e) = app.emit(
                            "calibration-tone",
                            json!({ "index": rep, "phase": "end", "at": super::clock_ms() }),
                        ) {
                            warn!("could not deliver the tone end marker: {e}");
                        }
                    }
                }
            }
            seg_frame += take;
            budget -= take;
            if seg_frame >= segment_len(&schedule[seg_idx]) {
                if matches!(schedule[seg_idx], Segment::Tone(_)) {
                    rep += 1;
                    start_marked = false;
                    end_marked = false;
                }
                seg_idx += 1;
                seg_frame = 0;
            }
        }
    }
    Ok(())
}
