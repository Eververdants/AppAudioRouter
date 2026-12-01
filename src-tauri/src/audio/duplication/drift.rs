//! Drift correction: the per-mirror rate that keeps a backlog on its target.
//!
//! Two clocks never agree. The capture tap is paced by the programme's own
//! engine; each mirror's render client is paced by that device's clock, and
//! crystals differ by tens of ppm — more, transiently, on a Bluetooth link.
//! The backlog each mirror keeps between the tap and its device (see
//! `target_frames`) is the running integral of that difference: when the
//! device consumes slower than the tap produces, the backlog grows; when it
//! consumes faster, it drains. Which makes the backlog itself the observation
//! — every fact an `IAudioClock::GetPosition` or a QPC pairing would supply,
//! the water level already holds, including the position jumps a Bluetooth
//! stack's own buffering inserts. Nothing else is measured.
//!
//! What to *do* with the observation changed. The engine used to let a
//! backlog wander up to twenty milliseconds past its target and then drop the
//! excess in one step — audibly a jump, and between drops the devices played
//! up to twenty milliseconds apart. Now the render thread holds the backlog
//! inside a narrow band by **rate**: each output frame consumes
//! `1 + rate` input frames, the fraction applied by linear interpolation
//! between neighbouring samples, so a slow device is very slightly
//! time-compressed (a 1000 ppm correction is a 0.1 % pitch shift — under a
//! sixth of a semitone, far below what an ear compares across devices) and a
//! fast device very slightly stretched. The rate follows the backlog error
//! through a PI controller, so a sustained crystal offset is learned by the
//! integral term and the error it leaves at the surface tends to zero.
//!
//! Discrete corrections remain, demoted to a safety net for the things a rate
//! cannot be: a delay compensation the user just moved (the backlog must
//! follow *now*, not over seconds), a render thread that stalled long enough
//! to eat its cushion, a device drifting past the rate authority itself. When
//! the error leaves the band, one step settles the backlog exactly on its
//! target as before — but only once a second consecutive cycle confirms it,
//! because a capture packet's phase crossing the render event boundary can
//! read as one wildly-off cycle; a target that moved is not that artefact and
//! settles on the spot. Only the band is now two milliseconds, not twenty.
//!
//! One [`DriftCorrector`] lives per render thread — it is that thread's own
//! state, never shared, never locked — and [`settle`] plus [`read`] are the
//! two calls the render cycle makes, in that order, once per device period.
//! The tests in `duplication/tests/drift` run the pair against simulated
//! clocks, including the thirty-minute soak the model is accepted by.

use std::time::Instant;
// The fixed-period feed is the soak simulation's; the render thread never
// names a `Duration`.
#[cfg(test)]
use std::time::Duration;

use super::mirror::MirrorChannel;
use super::shared::EngineShared;

/// The rate authority, in parts per million. A sustained offset beyond this
/// exceeds what the rate can absorb and falls to the band's discrete settle.
/// 1000 ppm is a 0.1 % pitch shift — two orders below a semitone, inaudible as
/// a shift — and it buys recovery from a two-millisecond excursion in about
/// two seconds; the controller's ordinary working range stays within a few
/// dozen ppm of unity.
const RATE_MAX_PPM: f64 = 1_000.0;
/// Proportional gain: ppm of rate correction per millisecond of backlog
/// error. One millisecond off its target puts a device at 100 ppm.
const GAIN_PROPORTIONAL_PPM_PER_MS: f64 = 100.0;
/// Integral gain: ppm per millisecond of error, per second it is held. A
/// crystal offset the proportional term merely chases is learned by this term
/// in seconds, which is what drives the standing error to zero instead of
/// parking it at the offset divided by the proportional gain.
const GAIN_INTEGRAL_PPM_PER_MS_S: f64 = 40.0;

/// One mirror's drift corrector: the learned rate, and the fractional read
/// position carried between render cycles.
///
/// The interpolation needs a neighbor across each cycle boundary, so the
/// corrector holds the frame the read position currently sits inside — at
/// most one frame of samples, in the engine's canonical shape — plus the
/// fraction of it already consumed. An empty carry means the position has run
/// past everything read so far and the next cycle starts cleanly at frame
/// zero of whatever arrives next.
pub(super) struct DriftCorrector {
    /// Current rate correction, in ppm of consumed-per-output. Zero is the
    /// uncorrected rate; positive consumes a little extra per output frame
    /// (for a device whose clock runs slow and lets the backlog grow).
    rate_ppm: f64,
    /// The learned part of that correction — the error integral, clamped to
    /// the authority so a windup can never exceed what the rate can spend.
    integral_ppm: f64,
    /// Where the controller's intervals come from: the render thread stamps
    /// each cycle with a real instant (so a parked or preempted thread never
    /// reads as a run of short periods), and the soak simulation feeds one
    /// fixed period per cycle, because a simulated clock cannot fabricate
    /// `Instant`s in the past.
    clock: Clock,
    /// How far into the carried frame the read position sits, `0.0 ≤ frac < 1`.
    frac: f64,
    /// The frame the read position sits inside: the interpolation's left
    /// neighbor for the next cycle's first output frame.
    carry: Vec<f32>,
    /// The backlog target the previous cycle was measured against. A moved
    /// delay (or any other change of the target) must land immediately, so a
    /// change is told apart from an out-of-band error by comparison with this.
    last_target: Option<usize>,
    /// Consecutive cycles whose error left the band without the target moving.
    /// Packetisation puts the capture chunk's phase across the render event
    /// boundary, which can read as one wildly-off cycle; the discrete settle
    /// is deferred until the second such cycle proves the error is not that
    /// artefact.
    out_of_band: u8,
}

/// The interval source of one corrector, as [`DriftCorrector`]'s docs say.
enum Clock {
    Real(Option<Instant>),
    /// The soak simulation's feed (see `duplication/tests/drift`): every cycle
    /// spans one fixed period of simulated time, since a simulated clock
    /// cannot fabricate `Instant`s in the past.
    #[cfg(test)]
    Fixed(Duration),
}

impl DriftCorrector {
    pub(super) fn new() -> Self {
        Self {
            rate_ppm: 0.0,
            integral_ppm: 0.0,
            clock: Clock::Real(None),
            frac: 0.0,
            carry: Vec::new(),
            last_target: None,
            out_of_band: 0,
        }
    }

    /// A corrector whose every cycle spans `period` of simulated time — the
    /// soak simulation's feed (see `duplication/tests/drift`), which drives
    /// the same `settle` the render thread does.
    #[cfg(test)]
    pub(super) fn with_fixed_period(period: Duration) -> Self {
        Self {
            clock: Clock::Fixed(period),
            ..Self::new()
        }
    }

    /// Forget the interval the controller has been integrating over, and any
    /// half-seen out-of-band streak.
    ///
    /// Called after a park, whose wait can be minutes long: the `Real` clock's
    /// last stamp would otherwise put that whole idle stretch into the next
    /// `update`'s seconds and wind the integral by a parked duration's worth of
    /// error. The fixed test clock is left alone — it has no wall time to skip,
    /// and the soak walks cycles back to back. The target memory is kept: a
    /// park does not move the target, so the first cycle after the restart is
    /// still measured the same way.
    pub(super) fn reset_clock(&mut self) {
        // A match rather than `if let`: in a non-test build `Clock` has only the
        // `Real` variant, and the irrefutable pattern is a clippy error.
        match &mut self.clock {
            Clock::Real(last) => *last = None,
            #[cfg(test)]
            Clock::Fixed(_) => {}
        }
        self.out_of_band = 0;
    }

    /// Whether the corrector holds no frame — the render cycle's test for the
    /// silence fast path, which must not sit on a carried frame it would
    /// otherwise consume.
    pub(super) fn idle(&self) -> bool {
        self.carry.is_empty()
    }

    /// Fold one cycle's backlog error into the rate.
    ///
    /// Called only inside the band — outside it the discrete settle owns the
    /// correction, and the controller keeps what it has learned (a crystal
    /// offset survives the user moving a delay; the integral does not have to
    /// be re-earned). The first call only starts the clock: there is no
    /// interval to integrate over yet.
    fn update(&mut self, error_frames: i64, sample_rate: u32, now: Instant) {
        let interval = match self.clock {
            // The first real stamp only starts the clock.
            Clock::Real(ref mut last) => match *last {
                None => {
                    *last = Some(now);
                    return;
                }
                Some(previous) => {
                    let interval = now.duration_since(previous);
                    *last = Some(now);
                    interval
                }
            },
            #[cfg(test)]
            Clock::Fixed(period) => period,
        };
        let error_ms = error_frames as f64 * 1_000.0 / sample_rate.max(1) as f64;
        let seconds = interval.as_secs_f64();
        // The integral is clamped to the authority itself, so a persistent
        // error can wind the learned rate exactly as far as the output clamp
        // allows and no further — the P term can then never be pushed out of
        // range by a backlog the I term is already spending its whole budget
        // on.
        self.integral_ppm = (self.integral_ppm + GAIN_INTEGRAL_PPM_PER_MS_S * error_ms * seconds)
            .clamp(-RATE_MAX_PPM, RATE_MAX_PPM);
        self.rate_ppm = (GAIN_PROPORTIONAL_PPM_PER_MS * error_ms + self.integral_ppm)
            .clamp(-RATE_MAX_PPM, RATE_MAX_PPM);
    }

    /// The current rate correction, in ppm.
    pub(super) fn rate(&self) -> f64 {
        self.rate_ppm
    }

    /// Produce `out_frames` output frames from the carried frame plus `chunk`,
    /// consuming `1 + rate` input frames per output through linear
    /// interpolation, and return how many frames of `chunk` were looked at
    /// but not consumed — the caller puts them back (see
    /// `MirrorChannel::restore_front`).
    ///
    /// Input that is not there is silence: a pipeline that ran dry mid-cycle
    /// produces what it can and silence for the rest, which is the same
    /// behaviour the render cycle had before the rate existed. Whatever input
    /// the position had not fully crossed when the outputs ran out is carried,
    /// with the fraction inside it, so interpolation continues across the
    /// cycle boundary without a seam.
    pub(super) fn read(
        &mut self,
        chunk: &[f32],
        out_frames: usize,
        rate_ppm: f64,
        channels: usize,
        out: &mut Vec<f32>,
    ) -> usize {
        out.clear();
        if out_frames == 0 || channels == 0 {
            return 0;
        }
        // The sequence this cycle reads is the carried frame followed by the
        // freshly popped chunk. Held separately rather than concatenated: the
        // carry is one frame, the chunk can be thousands, and a copy per
        // cycle on the render thread is one the real-time rules forbid. The
        // carry is only ever read inside the loop — the writes to it come
        // after, so the borrow of it can end there.
        let carry_frames = self.carry.len() / channels;
        let chunk_frames = chunk.len() / channels;
        let total_frames = carry_frames + chunk_frames;
        let step = 1.0 + rate_ppm / 1_000_000.0;
        let end = total_frames as f64;
        let mut pos = self.frac;
        out.reserve(out_frames * channels);
        for _ in 0..out_frames {
            let k = pos as usize;
            let f = (pos - k as f64) as f32;
            // The common case — both neighbours inside the freshly popped
            // chunk, no carry straddled — reads straight out of the chunk with
            // plain indexing. The slow path answers to the carried frame and
            // to silence past the end; a division and a bounds-checked get per
            // sample in the hot loop is CPU the render thread spends on
            // nothing, and the soak makes the difference visible in seconds.
            if k >= carry_frames && k + 1 < total_frames {
                let base = (k - carry_frames) * channels;
                for channel in 0..channels {
                    let a = chunk[base + channel];
                    let b = chunk[base + channels + channel];
                    out.push(a + (b - a) * f);
                }
            } else {
                for channel in 0..channels {
                    let a = seq_sample(&self.carry, chunk, k, channel, channels);
                    let b = seq_sample(&self.carry, chunk, k + 1, channel, channels);
                    out.push(a + (b - a) * f);
                }
            }
            pos += step;
            // The position cannot advance past the data it reads: output past
            // the end is silence, and silence is time passing without input —
            // the read stays pinned at the last real frame until data returns,
            // so a dry cycle consumes nothing it did not see. Discarding the
            // overshoot instead would quietly delete the fraction of a frame
            // the rate commanded, every dry cycle, exactly when a correction
            // is running. (A wet pipeline never gets here: the render cycle
            // pops two frames beyond what the rate can traverse.)
            if pos > end {
                pos = end;
            }
        }
        // The position now sits inside frame `k` (or exactly on its edge), and
        // that frame — carried or freshly popped — is what the next cycle
        // continues from. Everything after it went unread and goes back. The
        // carry's own allocation is reused (clear + refill into the same
        // buffer): a fresh allocation per cycle on the render thread is
        // exactly what the period guard forbids.
        let k = pos as usize;
        if k < total_frames {
            self.frac = pos - k as f64;
            if k >= carry_frames {
                // The carried frame is behind the position; the new carry is
                // chunk frame `k - carry_frames`. `chunk` comes from the ring
                // whole-frame, so the slice is a complete frame.
                let src = (k - carry_frames) * channels;
                let stop = (src + channels).min(chunk.len());
                self.carry.clear();
                self.carry.extend_from_slice(&chunk[src..stop]);
            }
            // `k < carry_frames` can only mean `k == 0` with a carried frame
            // still under the position: it stays, and only the fraction moves.
            total_frames - k - 1
        } else {
            // The position was pinned at the end (or ran exactly to it):
            // nothing to continue from, and the next cycle starts at frame
            // zero of whatever arrives.
            self.frac = 0.0;
            self.carry.clear();
            0
        }
    }
}

/// One sample of the virtual sequence the read walks: the carried frame first,
/// then the freshly popped chunk, then silence for anything past both.
fn seq_sample(
    carry: &[f32],
    chunk: &[f32],
    seq_index: usize,
    channel: usize,
    channels: usize,
) -> f32 {
    let carry_frames = carry.len() / channels;
    if seq_index < carry_frames {
        carry[seq_index * channels + channel]
    } else {
        chunk
            .get((seq_index - carry_frames) * channels + channel)
            .copied()
            .unwrap_or(0.0)
    }
}

/// One render cycle's drift handling: settle the backlog when it sits beyond
/// the band, feed the controller when it does not, and answer with the rate
/// the cycle's read should consume at.
///
/// The discrete settle is exactly the arithmetic the render cycle always did —
/// drop the excess above the target, or place silence ahead of a shortfall —
/// narrowed to the band (`SETTLE_BAND_MS`), so a delay the user just moved or
/// a stall that ate the cushion still takes effect in one step, and ordinary
/// crystal drift never gets near it.
///
/// `target_frames` is the target `error_frames` was measured against. When it
/// differs from the previous cycle's, the user moved something and the settle
/// runs immediately, exactly as before. When it does not, a single out-of-band
/// cycle is not acted on: the capture delivers whole packets, so one packet's
/// phase can cross the render event boundary and read as a spurious excursion.
/// Only a second consecutive cycle out of band proves the backlog really moved;
/// the first is neither dropped nor prepended, and it does not feed the
/// controller either — its error is the artefact, not the clock.
pub(super) fn settle(
    corrector: &mut DriftCorrector,
    shared: &EngineShared,
    mirror: &MirrorChannel,
    error_frames: i64,
    target_frames: usize,
    now: Instant,
) -> f64 {
    let band = shared.settle_band_frames as i64;
    let target_moved = corrector.last_target != Some(target_frames);
    corrector.last_target = Some(target_frames);
    if error_frames > band {
        // The first cycle of an unchanged-target excursion is the packet
        // artefact until a second one confirms it.
        let confirmed = target_moved || bump_out_of_band(corrector) >= 2;
        if confirmed {
            mirror.drop_oldest(error_frames as usize, shared.channels);
            corrector.out_of_band = 0;
        }
    } else if error_frames < -band {
        let confirmed = target_moved || bump_out_of_band(corrector) >= 2;
        if confirmed {
            mirror.prepend_silence((-error_frames) as usize, shared.channels);
            corrector.out_of_band = 0;
        }
    } else {
        corrector.out_of_band = 0;
        corrector.update(error_frames, shared.sample_rate, now);
    }
    corrector.rate()
}

/// Count one cycle out of band without the target having moved, saturating so
/// a long excursion cannot wrap the streak back to "unconfirmed".
fn bump_out_of_band(corrector: &mut DriftCorrector) -> u8 {
    corrector.out_of_band = corrector.out_of_band.saturating_add(1);
    corrector.out_of_band
}

#[cfg(test)]
mod tests {
    use super::*;

    const CHANNELS: usize = 2;

    /// A ramp, one frame at a time: frame i carries value i on every channel.
    fn ramp(frame: usize, channels: usize) -> Vec<f32> {
        vec![frame as f32; channels]
    }

    /// The rate correction saturates at the authority in both directions and
    /// the integral cannot push it past that — a backlog held far off its
    /// target for a long time winds the learned rate exactly to the clamp and
    /// no further.
    #[test]
    fn the_rate_is_clamped_to_its_authority() {
        let mut corrector = DriftCorrector::new();
        let start = Instant::now();
        // One second of a backlog 50 ms over target: the integral alone would
        // want 40 * 50 = 2000 ppm without the clamp.
        corrector.update(50 * 48, 48_000, start);
        corrector.update(50 * 48, 48_000, start + std::time::Duration::from_secs(1));
        assert_eq!(corrector.rate(), RATE_MAX_PPM);
        // And the mirror image below zero.
        let mut corrector = DriftCorrector::new();
        corrector.update(-(50 * 48), 48_000, start);
        corrector.update(
            -(50 * 48),
            48_000,
            start + std::time::Duration::from_secs(1),
        );
        assert_eq!(corrector.rate(), -RATE_MAX_PPM);
    }

    /// The first update only starts the clock — there is no interval to
    /// integrate over — so a freshly started engine reads rate zero instead of
    /// correcting from an imagined period.
    #[test]
    fn the_first_update_only_starts_the_clock() {
        let mut corrector = DriftCorrector::new();
        let start = Instant::now();
        corrector.update(480, 48_000, start);
        assert_eq!(corrector.rate(), 0.0);
        // From the second update on, the proportional term is live.
        corrector.update(480, 48_000, start + std::time::Duration::from_millis(10));
        assert!(corrector.rate() > 0.0);
    }

    /// The proportional term answers the error's sign and size: a full
    /// millisecond over target at 48 kHz is 48 frames, and one controller step
    /// later the rate sits at the gain times that error plus whatever the one
    /// integral step contributed.
    #[test]
    fn the_proportional_term_answers_the_error() {
        let mut corrector = DriftCorrector::new();
        let start = Instant::now();
        corrector.update(48, 48_000, start);
        corrector.update(48, 48_000, start + std::time::Duration::from_millis(10));
        // error 1 ms for 10 ms: integral adds 40 * 1 * 0.01 = 0.4 ppm.
        let expected = GAIN_PROPORTIONAL_PPM_PER_MS * 1.0 + GAIN_INTEGRAL_PPM_PER_MS_S * 1.0 * 0.01;
        assert!((corrector.rate() - expected).abs() < 1e-9);
    }

    /// Reading at unity consumes exactly what it produces, with no carry
    /// leftover beyond the untouched tail: a ramp read one cycle at a time
    /// comes back as itself.
    #[test]
    fn unity_rate_reproduces_the_input() {
        let mut corrector = DriftCorrector::new();
        let mut out = Vec::new();
        let mut replay: Vec<f32> = Vec::new();
        for cycle in 0..10usize {
            let chunk = ramp(cycle, CHANNELS);
            let leftover = corrector.read(&chunk, 1, 0.0, CHANNELS, &mut out);
            assert_eq!(out, chunk, "unity consumes the frame it was given");
            assert_eq!(leftover, 0);
            replay.extend_from_slice(&out);
        }
        for (i, frame) in replay.as_chunks::<CHANNELS>().0.iter().enumerate() {
            assert_eq!(frame[0], i as f32);
        }
    }

    /// A rate above unity eats more input than it emits, smoothly: feeding a
    /// ramp and reading at +1000 ppm, every output value lies between its two
    /// input neighbours — no step larger than the rate anywhere, which is what
    /// "no jumps" means for a signal that rises exactly one unit per frame.
    #[test]
    fn a_rate_above_unity_interpolates_without_jumps() {
        let mut corrector = DriftCorrector::new();
        let mut out = Vec::new();
        let input: Vec<f32> = (0..2000usize)
            .flat_map(|frame| ramp(frame, CHANNELS))
            .collect();
        let rate = 1_000.0;
        let step = 1.0 + rate / 1_000_000.0;
        // Read in 480-frame cycles the way a device period paces them, popping
        // generously and restoring the unconsumed tail exactly as the render
        // cycle does — the rate needs more input than it emits. Cycles that
        // cannot be fully fed are skipped, so the run stays wet throughout and
        // the silence of a dry pipeline never mixes into what is measured.
        let mut cursor = 0usize;
        let mut produced: Vec<f32> = Vec::new();
        loop {
            let want = 480usize;
            let need = ((want as f64) * step).ceil() as usize + 2;
            if need > (input.len() - cursor) / CHANNELS {
                break;
            }
            let chunk = &input[cursor..cursor + need * CHANNELS];
            let leftover = corrector.read(chunk, want, rate, CHANNELS, &mut out);
            cursor += (need - leftover) * CHANNELS;
            produced.extend_from_slice(&out);
        }
        // Monotone, and every consecutive pair of outputs rises by exactly the
        // rate: on a unit-slope ramp that is the interpolation never skipping a
        // sample and never stepping backwards.
        let values: Vec<f32> = produced
            .as_chunks::<CHANNELS>()
            .0
            .iter()
            .map(|f| f[0])
            .collect();
        for pair in values.windows(2) {
            assert!(pair[1] >= pair[0] - 1e-4, "the ramp went backwards");
            assert!(
                (pair[1] - pair[0]) as f64 <= step + 1e-3,
                "the read stepped over a sample"
            );
        }
        // And the input was consumed at the commanded rate: `cursor` input
        // frames in, `cursor / step` outputs out, within the rounding of the
        // cycles.
        let frames = values.len();
        let expected = cursor as f64 / CHANNELS as f64 / step;
        assert!(
            (frames as f64 - expected).abs() < 4.0,
            "{frames} outputs for {expected} input frames of consumption"
        );
    }

    /// The carried frame keeps interpolation continuous across a cycle
    /// boundary: a ramp read in small cycles with a fractional rate produces
    /// the same values as one big read of the whole input would.
    #[test]
    fn the_carry_keeps_the_fraction_across_cycles() {
        const RATE: f64 = 250.0; // consumed per output: 1.00025
        let step = 1.0 + RATE / 1_000_000.0;
        let input: Vec<f32> = (0..1000usize)
            .flat_map(|frame| ramp(frame, CHANNELS))
            .collect();
        // One whole read.
        let mut whole = DriftCorrector::new();
        let mut whole_out = Vec::new();
        whole.read(&input, 900, RATE, CHANNELS, &mut whole_out);
        // The same input, read in cycles of 97 outputs (deliberately not a
        // divisor of anything), popping generously and rewinding the cursor by
        // the unconsumed tail the way `restore_front` hands frames back.
        let mut pieced = DriftCorrector::new();
        let mut pieced_out = Vec::new();
        let mut out = Vec::new();
        let mut cursor = 0usize;
        let mut produced = 0usize;
        while produced < 900 {
            let want = 97usize.min(900 - produced);
            let need =
                (((want as f64) * step).ceil() as usize + 2).min((input.len() - cursor) / CHANNELS);
            let chunk = &input[cursor..cursor + need * CHANNELS];
            let leftover = pieced.read(chunk, want, RATE, CHANNELS, &mut out);
            cursor += (need - leftover) * CHANNELS;
            produced += want;
            pieced_out.extend_from_slice(&out);
        }
        assert_eq!(whole_out, pieced_out, "cycle boundaries are invisible");
    }

    /// Reading silence produces silence and leaves the corrector idle: a
    /// pipeline that ran dry feeds the device zeros without conjuring a
    /// carried frame out of nothing.
    #[test]
    fn an_empty_read_is_silence_and_stays_idle() {
        let mut corrector = DriftCorrector::new();
        let mut out = Vec::new();
        let leftover = corrector.read(&[], 480, 0.0, CHANNELS, &mut out);
        assert_eq!(leftover, 0);
        assert!(out.iter().all(|&s| s == 0.0));
        assert!(corrector.idle());
    }
}
