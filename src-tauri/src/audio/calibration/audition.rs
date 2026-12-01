//! The sync assistant's audition: a broadband pulse on every output at once,
//! with each output's extra wait adjustable while it plays.
//!
//! This is the ear's half of the assistant. The beat measurement says how much
//! later each device is; the plan turns that into one number per device; only
//! the user can say whether the result actually sounds aligned, and that needs
//! the sound in the room. So this player writes the same short pulse into every
//! endpoint on one grid, offset per device by its compensation **plus the
//! route's base depth for that output** — 60 ms for a copy, none for the output
//! Windows plays natively — so the preview's grid is the route's grid, and it
//! keeps writing while the sliders move — no restart, no re-open, and therefore
//! no click from an endpoint coming back up.
//!
//! One thread owns all the streams and one loop services them. That is what
//! makes the grid common: every stream is started from the same loop in the
//! same iteration, so the pulses leave together within a fraction of a
//! millisecond, and the only difference the ear hears is the one being
//! measured. The delay itself is a phase offset in a periodic pulse train
//! ([`phase_at`]), read from an atomic every block — a change lands within one
//! padding target, and no stream is disturbed.
//!
//! The period is one second and the writable delay tops out below it, so every
//! compensation the assistant can show is representable without the pulse
//! wrapping onto its own next beat. A pulse every second is calm on purpose:
//! the ear compares two arrivals, and a frantic train smears the comparison.
//!
//! Cancellation is the same epoch the beat train plays under
//! ([`super::CalibrationState`]): one run at a time across both players, and a
//! window that goes away stops whichever is sounding through
//! [`super::cancel_live_run`].

use std::collections::HashMap;
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use windows::Win32::Foundation::WAIT_FAILED;
use windows::Win32::System::Threading::WaitForSingleObject;

use crate::audio::AudioError;

use super::endpoint::{open_render_stream, RenderStream};

/// The grid the pulses land on, in milliseconds. One second is slow enough to
/// hear one arrival after the other rather than a rhythm.
pub const PERIOD_MS: u64 = 1_000;
/// The largest compensation the audition can represent: below the period, so a
/// delayed pulse never wraps onto the next beat and reads as no delay at all.
pub const MAX_DELAY_MS: i64 = 900;
/// The pulse's length. Short enough to be a tick, long enough to carry a
/// little low end on a small speaker.
const PULSE_MS: usize = 25;
/// The write-ahead the audition keeps in the endpoint buffer. This is all a
/// device buffer can hold in shared mode (the request is clamped to the engine
/// period); the copy's ring depth is not reproduced here, it is added to every
/// copy's pulse analytically (see [`phase_frames`]) so the preview's *timing*
/// is the route's even though the buffer is not.
const PADDING_TARGET_MS: usize = 50;
/// Backstop on the wait for a device's render event: the event is the pacing,
/// this only bounds how long a stop can go unnoticed.
const WAIT_MS: u32 = 10;
/// Peak amplitude: clearly audible over a playing programme without startle.
const AMPLITUDE: f32 = 0.35;

/// The delay table the running audition reads, one atomic per device.
///
/// It exists between commands, not in the player: `audition_set_delay` is a
/// separate IPC call from `audition_start`, and the player holds only an
/// [`Arc`] to each device's number. Install replaces the whole table, so a
/// device from the previous set can never take a newcomer's value.
#[derive(Default)]
pub struct AuditionState {
    slots: RwLock<HashMap<String, Arc<AtomicI64>>>,
}

impl AuditionState {
    /// Replace the table with `targets`, returning the player's ordered view of
    /// it — one atomic per device, in the order the devices were given. Each
    /// target is `(device, compensation, base depth, capture format)` — the
    /// first three in milliseconds, the last being the route format the
    /// device's stream is opened with (the command resolves it; a device no
    /// route serves carries `None` and speaks the default mix format).
    pub fn install(&self, targets: &[(String, i64, i64, Option<Vec<u8>>)]) -> Vec<Target> {
        let mut slots = self.write_slots();
        slots.clear();
        let mut ordered = Vec::with_capacity(targets.len());
        for (id, delay, base_ms, format) in targets {
            let slot = Arc::new(AtomicI64::new(clamp_delay(*delay)));
            slots.insert(id.clone(), slot.clone());
            ordered.push(Target {
                id: id.clone(),
                delay: slot,
                base_ms: *base_ms,
                format: format.clone(),
            });
        }
        ordered
    }

    /// Move one device's compensation while the audition plays. A device that
    /// is not in the current set is ignored: a late command from a screen that
    /// has already moved on must not reach the next set.
    pub fn set(&self, device_id: &str, delay_ms: i64) {
        let slots = self.read_slots();
        if let Some(slot) = slots.get(device_id) {
            slot.store(clamp_delay(delay_ms), Ordering::SeqCst);
        }
    }

    /// Forget the set. Called when the audition is asked to stop.
    pub fn clear(&self) {
        self.write_slots().clear();
    }

    fn read_slots(&self) -> std::sync::RwLockReadGuard<'_, HashMap<String, Arc<AtomicI64>>> {
        self.slots.read().unwrap_or_else(|e| e.into_inner())
    }

    fn write_slots(&self) -> std::sync::RwLockWriteGuard<'_, HashMap<String, Arc<AtomicI64>>> {
        self.slots.write().unwrap_or_else(|e| e.into_inner())
    }
}

fn clamp_delay(ms: i64) -> i64 {
    ms.clamp(0, MAX_DELAY_MS)
}

/// One output in the running audition: the device, the compensation the
/// listening screen moves while it plays, and the route's base depth for that
/// device. The base is what makes the preview the route: a copy carries the
/// engine's pipeline before its delay value, the output Windows plays natively
/// carries none of it, and the pulse grid has to reproduce that difference or
/// the ear certifies a sync the route never reaches.
///
/// `format` is the capture format of the route that serves the device, when
/// one does: the stream is then initialized with exactly the bytes a real copy
/// is initialized with, so the pulse takes the route's conversion path. `None`
/// speaks the default mix format — the shape a future copy would take.
pub(crate) struct Target {
    pub(crate) id: String,
    pub(crate) delay: Arc<AtomicI64>,
    pub(crate) base_ms: i64,
    pub(crate) format: Option<Vec<u8>>,
}

/// Where in the period a device's pulse sits, in frames: its compensation plus
/// the route's base depth for that output. Each contribution is clamped on its
/// own — `base_ms` to a sane, non-negative depth, so a caller that hands over
/// nonsense gets the native treatment rather than a phase that runs backwards,
/// and `delay_ms` to what the audition can represent — and the **sum** is
/// clamped just below one period, [`PERIOD_MS`] − 1, so a pulse can never wrap
/// onto its own next beat and read as no delay at all. Only the preview clamps:
/// the value the plan computes and the route plays is never touched by this.
fn phase_frames(delay_ms: i64, base_ms: i64, sample_rate: u32) -> usize {
    let delay_ms = clamp_delay(delay_ms);
    let base_ms = base_ms.clamp(0, MAX_DELAY_MS);
    let total_ms = (delay_ms + base_ms).min(PERIOD_MS as i64 - 1);
    total_ms as usize * sample_rate as usize / 1000
}

/// Why one stream stopped before the run was cancelled.
struct DeviceStream {
    id: String,
    stream: RenderStream,
    delay: Arc<AtomicI64>,
    /// The route's base depth for this output, in milliseconds.
    base_ms: i64,
    /// The pulse this stream replays, rendered at the stream's own rate and
    /// channel count. One per stream rather than one for the set: the devices
    /// of a set may speak different route formats, and a pulse rendered at one
    /// rate played into a stream of another would be the wrong length.
    pulse: Vec<f32>,
    /// Frames written since this stream started — its own phase clock.
    written: u64,
}

/// Play the pulse train on every device until the run's epoch moves.
///
/// Opens and starts every endpoint first: a device that cannot be opened ends
/// the whole audition before anything is heard, rather than leaving the ear to
/// compare a partial set. Returns `Ok(())` when the run was cancelled, and the
/// device's own complaint when a stream fails under it.
pub fn play(
    targets: Vec<Target>,
    cancel_epoch: &AtomicU64,
    admitted_epoch: u64,
) -> Result<(), AudioError> {
    if targets.is_empty() {
        return Ok(());
    }
    // The loop's own cadence is audible: a thread preempted for tens of
    // milliseconds writes a ragged grid. Same registration the engine's render
    // threads take.
    let _pro_audio = crate::audio::enter_pro_audio();
    let com_owned = crate::audio::init_com()?;
    let result = play_inner(targets, cancel_epoch, admitted_epoch);
    crate::audio::uninit_com(com_owned);
    result
}

fn play_inner(
    targets: Vec<Target>,
    cancel_epoch: &AtomicU64,
    admitted_epoch: u64,
) -> Result<(), AudioError> {
    let mut streams = Vec::with_capacity(targets.len());
    for Target {
        id,
        delay,
        base_ms,
        format,
    } in targets
    {
        let stream = open_render_stream(&id, format.as_deref())?;
        let pulse = render_pulse(stream.sample_rate, stream.channels);
        streams.push(DeviceStream {
            stream,
            id,
            delay,
            base_ms,
            pulse,
            written: 0,
        });
    }

    for (index, stream) in streams.iter().enumerate() {
        // SAFETY: Start on a fully initialized client.
        if let Err(e) = unsafe { stream.stream.client.Start() } {
            // Everything before this one is already sounding. Dropping the
            // clients releases them eventually, but a pulse train that only
            // some devices heard must not keep playing while the error travels
            // back to the window — stop the ones that did start, explicitly.
            for started in &streams[..index] {
                unsafe {
                    let _ = started.stream.client.Stop();
                }
            }
            return Err(AudioError::Api(format!("Start({}) failed: {e}", stream.id)));
        }
    }
    let result = pump(&mut streams, cancel_epoch, admitted_epoch);
    for stream in &streams {
        // SAFETY: Stop on a started client; errors during teardown are ignored —
        // the stream dies with the client either way.
        unsafe {
            let _ = stream.stream.client.Stop();
        }
    }
    result
}

/// Service every stream until the epoch moves or a stream fails.
fn pump(
    streams: &mut [DeviceStream],
    cancel_epoch: &AtomicU64,
    admitted_epoch: u64,
) -> Result<(), AudioError> {
    loop {
        if cancel_epoch.load(Ordering::SeqCst) != admitted_epoch {
            return Ok(());
        }
        for stream in streams.iter_mut() {
            write_block(stream)?;
        }
        // The first device's render event is the loop's clock: it fires once
        // per period while a stream runs, and the timeout only keeps a stop
        // from waiting on a device that has gone quiet.
        let waited = unsafe { WaitForSingleObject(streams[0].stream.event.0, WAIT_MS) };
        if waited == WAIT_FAILED {
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

/// Top one stream up towards the padding target, with its pulse phase taken
/// from the device's current compensation.
fn write_block(stream: &mut DeviceStream) -> Result<(), AudioError> {
    let com_err = |what: &str, e: windows::core::Error| {
        AudioError::Api(format!("{what}({}) failed: {e}", stream.id))
    };
    let sample_rate = stream.stream.sample_rate;
    let channels = stream.stream.channels;
    let period = PERIOD_MS as usize * sample_rate as usize / 1000;
    let burst = PULSE_MS * sample_rate as usize / 1000;
    let client = &stream.stream.client;
    let render = &stream.stream.render;
    let buffer_frames = stream.stream.buffer_frames;
    // SAFETY: padding query on a started render client.
    let padding = unsafe {
        client
            .GetCurrentPadding()
            .map_err(|e| com_err("GetCurrentPadding", e))?
    } as usize;
    let target =
        (PADDING_TARGET_MS * sample_rate as usize / 1000).min(buffer_frames.saturating_sub(1));
    let budget = target
        .saturating_sub(padding)
        .min(buffer_frames.saturating_sub(padding));
    if budget == 0 {
        return Ok(());
    }
    let delay_frames = phase_frames(
        stream.delay.load(Ordering::SeqCst),
        stream.base_ms,
        sample_rate,
    );
    let mut phase = phase_at(stream.written as usize, delay_frames, period);
    // SAFETY: `budget` frames were just reported free; the pointer is valid
    // until ReleaseBuffer, and is `budget * channels` floats wide.
    unsafe {
        let dst = render
            .GetBuffer(budget as u32)
            .map_err(|e| com_err("GetBuffer", e))?;
        let dst = core::slice::from_raw_parts_mut(dst.cast::<f32>(), budget * channels);
        for frame in 0..budget {
            let out = &mut dst[frame * channels..(frame + 1) * channels];
            match pulse_frame(&stream.pulse, channels, phase, burst) {
                Some(sample) => out.fill(sample),
                None => out.fill(0.0),
            }
            phase += 1;
            if phase == period {
                phase = 0;
            }
        }
        render
            .ReleaseBuffer(budget as u32, 0)
            .map_err(|e| com_err("ReleaseBuffer", e))?;
    }
    stream.written += budget as u64;
    Ok(())
}

/// Where in its pulse cycle a stream stands when it is about to write frame
/// `written`: the frame's own index shifted back by the device's compensation.
///
/// `delay` is taken modulo the period first, so the subtraction cannot pass
/// below zero; [`MAX_DELAY_MS`] keeps it below one period in practice, and the
/// modulo is what makes the arithmetic true for any value.
fn phase_at(written: usize, delay_frames: usize, period: usize) -> usize {
    (written + period - delay_frames % period) % period
}

/// The pulse's sample at `phase`, or `None` for silence.
fn pulse_frame(pulse: &[f32], channels: usize, phase: usize, burst: usize) -> Option<f32> {
    if phase >= burst {
        return None;
    }
    pulse.get(phase * channels).copied()
}

/// One pulse as mono samples: broadband noise under a fast decay, so the ear
/// hears an arrival and not a pitch.
fn render_pulse(sample_rate: u32, channels: usize) -> Vec<f32> {
    let frames = (PULSE_MS * sample_rate as usize / 1000).max(1);
    let attack = (2 * sample_rate as usize / 1000).max(1);
    // A fixed seed: every run sounds the same, so a comparison across runs is
    // a comparison of timing and nothing else.
    let mut seed = 0x1234_5678u32;
    let mut samples = Vec::with_capacity(frames * channels);
    for frame in 0..frames {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        let noise = (seed as f32 / u32::MAX as f32) * 2.0 - 1.0;
        let rise = (frame as f32 / attack as f32).min(1.0);
        let fall = (-4.0 * frame as f32 / frames as f32).exp();
        let value = AMPLITUDE * rise * fall * noise;
        for _ in 0..channels {
            samples.push(value);
        }
    }
    samples
}

/// Stop a preview that is still sounding after the window went away.
///
/// The audition plays under [`super::CalibrationState`], so
/// [`super::cancel_live_run`] already stops the sound; this is the other half —
/// the delay table is emptied so a set nobody is listening to cannot take a
/// later value.
pub fn forget(app: &tauri::AppHandle) -> bool {
    use tauri::Manager;
    let Some(state) = app.try_state::<AuditionState>() else {
        return false;
    };
    state.clear();
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A compensation moves the pulse later and wraps exactly at the period:
    /// the pulse that would have been written at frame 0 with no delay is
    /// written at frame 250 with 250 ms of it, and a full period of delay is
    /// the same as none.
    #[test]
    fn a_delay_shifts_the_pulse_and_wraps_at_one_period() {
        const PERIOD: usize = 1_000;
        assert_eq!(phase_at(0, 0, PERIOD), 0);
        assert_eq!(phase_at(0, 250, PERIOD), 750);
        assert_eq!(
            phase_at(250, 250, PERIOD),
            0,
            "the delayed pulse starts here"
        );
        assert_eq!(phase_at(0, PERIOD, PERIOD), 0);
        assert_eq!(phase_at(10, 5, PERIOD), 5);
        // Below zero is never reached, whatever the delay.
        for written in [0usize, 1, 999] {
            for delay in [0usize, 1, 999, 5_000] {
                assert!(phase_at(written, delay, PERIOD) < PERIOD);
            }
        }
    }

    /// Only the first `burst` frames of the cycle carry sound, and the sample
    /// is the pulse's own (the same on every channel).
    #[test]
    fn the_pulse_occupies_the_start_of_its_cycle_only() {
        let pulse = [0.1f32, 0.1, 0.2, 0.2, 0.3, 0.3];
        assert_eq!(pulse_frame(&pulse, 2, 0, 3), Some(0.1));
        assert_eq!(pulse_frame(&pulse, 2, 2, 3), Some(0.3));
        assert_eq!(pulse_frame(&pulse, 2, 3, 3), None);
        assert_eq!(pulse_frame(&pulse, 2, 999, 3), None);
    }

    /// The pulse is short, starts at zero (no click of its own), and decays to
    /// near silence before the buffer ends.
    #[test]
    fn the_pulse_is_a_short_decaying_tick() {
        const RATE: u32 = 48_000;
        const CHANNELS: usize = 2;
        let pulse = render_pulse(RATE, CHANNELS);
        assert_eq!(pulse.len(), PULSE_MS * RATE as usize / 1000 * CHANNELS);
        assert_eq!(pulse[0], 0.0, "the attack starts from silence");
        let last = pulse[pulse.len() - 1].abs();
        assert!(last < 0.01, "the decay has faded out: {last}");
        assert!(pulse.iter().any(|s| s.abs() > 0.1), "and it is audible");
    }

    /// The table only answers for devices it installed, so a late command from
    /// the previous set cannot move the next one.
    #[test]
    fn the_delay_table_is_replaced_rather_than_patched() {
        let state = AuditionState::default();
        let first = state.install(&[
            ("speakers".to_string(), 10, 60, None),
            ("tv".to_string(), 20, 0, Some(b"fmt".to_vec())),
        ]);
        assert_eq!(first.len(), 2);
        state.set("speakers", 300);
        assert_eq!(first[0].delay.load(Ordering::SeqCst), 300);
        // Clamped to what the audition can represent.
        state.set("tv", 5_000);
        assert_eq!(first[1].delay.load(Ordering::SeqCst), MAX_DELAY_MS);
        assert_eq!(
            first[0].base_ms, 60,
            "the route's base rides with the target"
        );
        assert_eq!(first[1].base_ms, 0);
        // The route format rides with the target too: a stream is opened with
        // the route's own bytes, not the system default's.
        assert_eq!(first[0].format, None);
        assert_eq!(first[1].format.as_deref(), Some(b"fmt".as_slice()));

        let second = state.install(&[("dac".to_string(), 0, 0, None)]);
        state.set("speakers", 50);
        assert_eq!(
            first[0].delay.load(Ordering::SeqCst),
            300,
            "a device from the old set is not reachable any more"
        );
        assert_eq!(second.len(), 1);
        assert_eq!(second[0].delay.load(Ordering::SeqCst), 0);
        state.clear();
        state.set("dac", 90);
        assert_eq!(
            second[0].delay.load(Ordering::SeqCst),
            0,
            "a cleared set takes no values"
        );
    }

    /// The preview carries the route's base depth, not just the compensation:
    /// a copy's pulse sits one engine pipeline later than the native output's
    /// at the same value, which is exactly the difference the route will have.
    #[test]
    fn a_copy_pulse_carries_the_route_base_on_top_of_its_compensation() {
        const RATE: u32 = 48_000;
        let native = phase_frames(0, 0, RATE);
        let copy = phase_frames(0, 60, RATE);
        assert_eq!(native, 0);
        assert_eq!(copy, 60 * RATE as usize / 1000);
        // A live trim moves both by the same amount; the base never drifts.
        assert_eq!(
            phase_frames(250, 60, RATE) - phase_frames(250, 0, RATE),
            copy - native
        );
        // A negative base (a malformed caller) is the native treatment, not a
        // phase that runs backwards, and the sum never leaves the period.
        assert_eq!(phase_frames(0, -500, RATE), 0);
        // The sum is clamped just under the period, so MAX + the copy's base
        // (960 ms) is representable and 1000 ms never is.
        assert_eq!(
            phase_frames(MAX_DELAY_MS, 60, RATE),
            960 * RATE as usize / 1000
        );
        assert_eq!(
            phase_frames(MAX_DELAY_MS, MAX_DELAY_MS, RATE),
            (PERIOD_MS as usize - 1) * RATE as usize / 1000
        );
    }

    /// The pulse is deterministic: two renders are the same bytes, so the ear
    /// comparing two runs is comparing timing.
    #[test]
    fn the_pulse_is_the_same_every_run() {
        assert_eq!(render_pulse(44_100, 2), render_pulse(44_100, 2));
    }

    #[test]
    fn the_writable_delay_stays_below_the_period() {
        assert!(
            MAX_DELAY_MS < PERIOD_MS as i64,
            "a compensation that reaches the period would sound like none"
        );
    }
}
