//! The drift model's soak: simulated clocks driven through the *real* per-cycle
//! rule (`drift::settle`) and the *real* read, at frame granularity.
//!
//! The pump loop the simulation walks is `pump_render`'s own shape, minus the
//! FFI at its end: the device consumes one period's worth of its buffer each
//! cycle at its own (drifted) rate, the capture delivers one period's worth at
//! the reference rate, the cycle settles or feeds the controller, reads at the
//! commanded rate, and restores what it did not consume. What the assertions
//! buy is the model's acceptance: a 100 ppm clock held for half an hour never
//! once leaves the band after the start transient — no discrete correction, no
//! step wider than the rate — and the integral ends up having learned the
//! offset, which is the difference between a controller that parks at the
//! offset divided by its gain and one that erases it.

use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

use super::builders::{engine, CHANNELS};
use crate::audio::duplication::drift::{self, DriftCorrector};
use crate::audio::duplication::mix::target_frames;

/// One cycle of the simulation: one 10 ms device period at 48 kHz.
const CYCLE: Duration = Duration::from_millis(10);
/// Frames the capture delivers per cycle (the reference clock, at 48 kHz).
const PERIOD_FRAMES: usize = 480;
/// Frames the endpoint's own buffer holds — the shared-mode answer to a
/// 200 ms request is the engine period, and the pump refills it every cycle.
const DEVICE_BUFFER_FRAMES: usize = 480;
/// The drift under test: the simulated device consumes 100 ppm slower than
/// the capture produces, so the backlog would grow ~0.05 frames per cycle
/// uncorrected — over a minute, about 2.9 milliseconds of skew.
const DRIFT_PPM: f64 = 100.0;
/// Thirty simulated minutes, in cycles.
const SOAK_CYCLES: usize = 30 * 60 * 1000;
/// Cycles before the soak's assertions look at settles: the synchronized
/// start lands one discrete settle by design (the capture kept pushing while
/// the pre-roll window closed, and the first cycle settles that overshoot the
/// way the engine's first cycle always has), and the assertions below are
/// about the run, not the start.
const WARM_UP_CYCLES: usize = 600;
/// The band, in frames: the fixture engine's settle band at 48 kHz (2 ms).
const BAND_FRAMES: i64 = 96;

/// One soak run: walks `drift::settle` and `DriftCorrector::read` per cycle and
/// hands back the error (total − target, in frames) observed at every cycle
/// and the cycles at which the error left the band.
fn soak(drift_ppm: f64, cycles: usize, bump_delay_at: Option<usize>) -> (Vec<i64>, Vec<usize>) {
    let shared = engine(&[0], 0, true);
    let mirror = &shared.mirrors[0];
    let band = shared.settle_band_frames as i64;
    let mut corrector = DriftCorrector::with_fixed_period(CYCLE);

    // The synchronized start: the ring holds one base pipeline of pre-roll and
    // the device buffer is empty, which is where a real engine lands.
    let pre_roll = target_frames(&shared, mirror);
    let mut written = 0usize;
    for _ in 0..pre_roll {
        written += 1;
        let frame = vec![written as f32; CHANNELS];
        mirror.push(&frame, CHANNELS);
    }
    let mut padding = 0usize;
    let mut chunk: Vec<f32> = Vec::new();
    let mut out: Vec<f32> = Vec::new();
    // One produced buffer reused across cycles: the content only has to be
    // whole frames, and a fresh allocation per cycle would buy the simulation
    // nothing but time.
    let mut produced = vec![0f32; PERIOD_FRAMES * CHANNELS];

    let mut errors = Vec::with_capacity(cycles);
    let mut settles = Vec::new();
    // The device's consumption is built fractionally: a truncated per-cycle
    // count would turn the commanded 100 ppm into a few thousand and leave
    // the corrector's authority behind — the exact mistake the old
    // per-cycle `as usize` made.
    let mut consumed_acc = 0f64;
    for cycle in 0..cycles {
        if Some(cycle) == bump_delay_at {
            // The user just moved this device's compensation by 200 ms; the
            // target moves with it the moment the push lands.
            mirror.delay_ms.store(200, Ordering::Relaxed);
        }
        // The device played one period's worth at its own clock.
        consumed_acc += PERIOD_FRAMES as f64 * (1.0 - drift_ppm / 1_000_000.0);
        let consumed = consumed_acc as usize;
        consumed_acc -= consumed as f64;
        padding = padding.saturating_sub(consumed);
        // The capture delivered one period's worth at the reference clock.
        for slot in produced.chunks_mut(CHANNELS) {
            written += 1;
            slot.fill(written as f32);
        }
        mirror.push(&produced, CHANNELS);

        // The target is read live, the way the render cycle reads it — a delay
        // the user moved must move it the moment the push lands.
        let target = target_frames(&shared, mirror);
        let total = padding + mirror.buffered_frames(CHANNELS);
        let error = total as i64 - target as i64;
        if error > band || error < -band {
            settles.push(cycle);
        }
        let rate = drift::settle(
            &mut corrector,
            &shared,
            mirror,
            error,
            target,
            Instant::now(),
        );

        let allowed = target
            .saturating_sub(padding)
            .min(DEVICE_BUFFER_FRAMES - padding);
        if allowed > 0 {
            let need = (((allowed as f64) * (1.0 + rate / 1_000_000.0)).ceil() as usize + 2)
                .min(mirror.buffered_frames(CHANNELS));
            mirror.pop(need, CHANNELS, &mut chunk);
            let leftover = corrector.read(&chunk, allowed, rate, CHANNELS, &mut out);
            mirror.restore_front(&chunk[chunk.len() - leftover * CHANNELS..], CHANNELS);
            padding += allowed;
        }
        errors.push(error);
    }
    (errors, settles)
}

/// The acceptance run: a 100 ppm device, half an hour, the real rule.
///
/// After the start transient the backlog never leaves the band — zero discrete
/// corrections across the whole soak, where the old twenty-millisecond trim
/// would have crossed its threshold and jumped roughly twice a minute — and
/// after the integral has learned the offset the standing error sits near
/// zero rather than at the offset-over-gain a proportional-only controller
/// parks at.
#[test]
fn thirty_minutes_of_100ppm_drift_stay_inside_the_band() {
    let (errors, settles) = soak(DRIFT_PPM, SOAK_CYCLES, None);
    let run_settles: Vec<usize> = settles
        .iter()
        .copied()
        .filter(|cycle| *cycle >= WARM_UP_CYCLES)
        .collect();
    assert!(
        run_settles.is_empty(),
        "the run needed discrete corrections at cycles {run_settles:?}"
    );
    for (cycle, &error) in errors.iter().enumerate().skip(WARM_UP_CYCLES) {
        assert!(
            error.abs() <= BAND_FRAMES,
            "cycle {cycle}: the backlog sat {error} frames off its target"
        );
    }
    // The learned rate: the integral ends up carrying the drift, which leaves
    // the standing error two orders below the band — a proportional-only
    // controller would have parked it at drift / gain = 1 ms.
    let tail = &errors[errors.len() - 60_000..];
    let worst = tail.iter().map(|e| e.abs()).max().unwrap();
    assert!(
        worst <= 14,
        "the integral never learned the drift: last minute sits {worst} frames off"
    );
}

/// The demoted-but-alive path: a delay the user moved takes effect in one
/// cycle, exactly, and the rate already learned survives it.
#[test]
fn a_moved_delay_still_lands_in_one_cycle() {
    // Converge first, so the run is in its steady state when the push lands.
    let (errors, settles) = soak(DRIFT_PPM, 2_000, Some(1_000));
    assert_eq!(settles, vec![0, 1_000], "start transient, then the move");
    // After the move everything is back on the (new) target.
    for (cycle, &error) in errors.iter().enumerate().skip(1_001) {
        assert!(
            error.abs() <= BAND_FRAMES,
            "cycle {cycle} after the move: {error} frames off"
        );
    }
}

/// One out-of-band cycle is a measurement artefact, not a backlog: the capture
/// delivers whole packets, and one packet's phase can cross the render event
/// boundary. Neither a drop nor a prepend may happen on that cycle, and it must
/// not feed the controller either — only a second consecutive excursion proves
/// the backlog really moved.
#[test]
fn one_out_of_band_cycle_neither_drops_nor_prepends() {
    let shared = engine(&[0], 0, true);
    let mirror = &shared.mirrors[0];
    let target = target_frames(&shared, mirror);
    let band = shared.settle_band_frames as i64;
    let frames = vec![0.0f32; (target + 2 * PERIOD_FRAMES) * CHANNELS];
    mirror.push(&frames, CHANNELS);
    let mut corrector = DriftCorrector::with_fixed_period(CYCLE);

    // The first cycle establishes the target and sits in band.
    drift::settle(&mut corrector, &shared, mirror, 0, target, Instant::now());
    let before = mirror.buffered_frames(CHANNELS);
    let spike = band + PERIOD_FRAMES as i64;
    drift::settle(
        &mut corrector,
        &shared,
        mirror,
        spike,
        target,
        Instant::now(),
    );
    assert_eq!(
        mirror.buffered_frames(CHANNELS),
        before,
        "one packet-phase spike is not a backlog and is not settled"
    );
    assert_eq!(corrector.rate(), 0.0, "and it does not feed the controller");

    // A second consecutive cycle out of band confirms it, and the settle drops
    // exactly the excess.
    drift::settle(
        &mut corrector,
        &shared,
        mirror,
        spike,
        target,
        Instant::now(),
    );
    assert_eq!(
        mirror.buffered_frames(CHANNELS),
        before - spike as usize,
        "the confirmed cycle drops the excess in one step"
    );
}

/// The user moving a delay is not an artefact: a target that differs from the
/// previous cycle settles immediately — here a raised target is filled with
/// silence on that very cycle, not two cycles later.
#[test]
fn a_moved_target_settles_on_its_first_cycle() {
    let shared = engine(&[0], 0, true);
    let mirror = &shared.mirrors[0];
    let target = target_frames(&shared, mirror);
    let band = shared.settle_band_frames as i64;
    let mut corrector = DriftCorrector::with_fixed_period(CYCLE);

    // Establish the old target; the ring is deliberately empty.
    drift::settle(&mut corrector, &shared, mirror, 0, target, Instant::now());
    let new_target = target + PERIOD_FRAMES;
    let shortfall = band + PERIOD_FRAMES as i64;
    drift::settle(
        &mut corrector,
        &shared,
        mirror,
        -shortfall,
        new_target,
        Instant::now(),
    );
    assert_eq!(
        mirror.buffered_frames(CHANNELS),
        shortfall as usize,
        "the moved target is reached on the cycle it moved"
    );
}
