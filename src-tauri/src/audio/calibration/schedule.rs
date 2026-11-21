//! What the pump writes next, and in what order.
//!
//! The run is one segment list in frames — the first click's silence, then per
//! further beat a gap and a click ([`build_schedule`]), and one tail after the
//! last click. The beat period is `gap + TONE_BURST_MS`: the caller draws a
//! steady metronome by the gap it sends, and every click replays one of two
//! rendered waveforms — the train's ordinary click, or the higher accent that
//! marks a train's first beat ([`render_tone_frames`]). Nothing here touches a
//! device: these are the numbers that decide what the measurement sounds like,
//! which is why the bounds that only shape a sequence (lead, tail, gap, pitch,
//! amplitude, fade, write-ahead padding) live in this file and not with the I/O.
//!
//! The gap is **fixed, not drawn**: a steady beat is the point of this
//! measurement. The tapper locks onto the grid and stays on it across device
//! changes, so an anticipated click is not a bias — it is the protocol.

use super::TONE_BURST_MS;

/// Hard bounds for caller-supplied lead, gap and tail: short enough to keep
/// the pace moving, long enough that a click is never clipped and a beat
/// period stays one a person can tap along with.
pub(super) const LEAD_MS_MIN: usize = 100;
pub(super) const LEAD_MS_MAX: usize = 2_000;
/// Bounds on the caller-supplied gap between one click's start and the next
/// burst of silence. The audible beat period is `gap + TONE_BURST_MS`, so a
/// gap of 610 ms draws a 700 ms beat — roughly 86 BPM, comfortably inside the
/// half-period headroom a long-latency device (a Bluetooth codec above all)
/// needs before a tap lands nearer the *next* beat than the one it answers.
pub(super) const GAP_MS_MIN: usize = 350;
pub(super) const GAP_MS_MAX: usize = 1_500;
pub(super) const TAIL_MS_MIN: usize = 100;
pub(super) const TAIL_MS_MAX: usize = 2_000;
/// Pitch of the train's ordinary click: comfortably audible on every consumer
/// device.
pub(super) const TONE_HZ: f32 = 880.0;
/// Pitch of a train's first beat. The accent is how the ear hears a device
/// change without the wizard printing a word about it: every train opens on
/// it, the rest of the train stays at [`TONE_HZ`].
pub(super) const TONE_ACCENT_HZ: f32 = 1_320.0;
/// Peak amplitude of a click: clearly audible without startle, and quiet
/// enough that it rides on top of whatever a routed program is playing.
const TONE_AMPLITUDE: f32 = 0.3;
/// Cosine ramp at each end of the click, so it never clicks in the wrong
/// sense. A 90 ms click keeps 60 ms of full tone after the fades — short
/// enough that the ear hears one attack to tap against.
const TONE_FADE_MS: usize = 15;
/// Buffer level the pump keeps. The marker-to-audible offset includes whatever
/// silence sat ahead of the click when it was written; keeping that level fixed
/// makes the offset a per-device constant, which is all the arithmetic needs.
pub(super) const PADDING_TARGET_MS: usize = 50;

/// What the pump writes next, in frames.
pub(super) enum Segment {
    Silence(usize),
    Tone(usize),
}

/// The whole run as one segment list, in frames: the first click's silence,
/// that click, then per further beat a gap and a click, then one tail that lets
/// the last click finish audibly.
///
/// The lead **is** the first click's silence rather than a preamble to a gap.
/// A train whose first click waits `lead + gap` while every later one waits
/// `gap` has one beat too much before it, and a caller that plays trains back
/// to back — the wizard, one per device — then breaks the beat grid at every
/// handover. That silence is not harmless: the tapper is told not to stop for
/// the switch, and every tap in a gap that is not a beat has no beat to answer.
/// With `lead + tail == gap` the handover is exactly one beat.
pub(super) fn build_schedule(
    sample_rate: u32,
    reps: usize,
    lead_ms: usize,
    gap_ms: usize,
    tail_ms: usize,
) -> Vec<Segment> {
    let frames = |ms: usize| ms * sample_rate as usize / 1000;
    let mut segments = Vec::with_capacity(2 + reps * 2);
    segments.push(Segment::Silence(frames(lead_ms)));
    for rep in 0..reps {
        if rep > 0 {
            segments.push(Segment::Silence(frames(gap_ms)));
        }
        segments.push(Segment::Tone(frames(TONE_BURST_MS)));
    }
    segments.push(Segment::Silence(frames(tail_ms)));
    segments
}

pub(super) fn segment_len(segment: &Segment) -> usize {
    match segment {
        Segment::Silence(total) | Segment::Tone(total) => *total,
    }
}

/// The length of the first click, which is what `render_tone_frames` filled.
/// Every click in the schedule is the same length.
pub(super) fn burst_frames(schedule: &[Segment]) -> usize {
    for segment in schedule {
        if let Segment::Tone(total) = segment {
            return *total;
        }
    }
    0
}

/// One click as interleaved float32 frames: a sine with cosine ramps at both
/// ends, identical on every channel. `hz` picks the ordinary click or the
/// accent that opens a train.
pub(super) fn render_tone_frames(
    total_frames: usize,
    sample_rate: u32,
    channels: usize,
    hz: f32,
) -> Vec<f32> {
    let fade_frames = (TONE_FADE_MS * sample_rate as usize / 1000).max(1);
    let mut samples = Vec::with_capacity(total_frames * channels);
    let mut phase = 0.0f32;
    let step = core::f32::consts::TAU * hz / sample_rate as f32;
    for frame in 0..total_frames {
        let env_in = if frame < fade_frames {
            0.5 - 0.5 * (core::f32::consts::PI * frame as f32 / fade_frames as f32).cos()
        } else {
            1.0
        };
        let to_end = total_frames - frame;
        let env_out = if to_end <= fade_frames {
            0.5 - 0.5 * (core::f32::consts::PI * to_end as f32 / fade_frames as f32).cos()
        } else {
            1.0
        };
        let value = TONE_AMPLITUDE * env_in * env_out * phase.sin();
        phase += step;
        for _ in 0..channels {
            samples.push(value);
        }
    }
    samples
}

#[cfg(test)]
mod tests {
    use super::super::{GAP_MS_DEFAULT, LEAD_MS_DEFAULT, TAIL_MS_DEFAULT};
    use super::*;

    /// The schedule's shape: the first click's silence, then per further beat a
    /// gap and a click, then one tail. The beat period is the caller's gap plus
    /// the click — that sum is the grid the tapper locks onto, so the segments
    /// have to reproduce it exactly, with no randomness to smooth over.
    #[test]
    fn the_schedule_is_a_lead_then_a_click_then_a_gap_per_further_beat_then_one_tail() {
        const RATE: u32 = 48_000;
        let schedule = build_schedule(RATE, 3, 500, 610, 110);
        let frames = |ms: usize| ms * RATE as usize / 1000;

        // A lead, the clicks, a gap between each pair of them, and a tail.
        assert_eq!(schedule.len(), 2 * 3 + 1);
        assert!(matches!(schedule[0], Segment::Silence(total) if total == frames(500)));
        // The first click follows the lead directly: no extra gap in front of it.
        assert!(matches!(schedule[1], Segment::Tone(total) if total == frames(TONE_BURST_MS)));
        for beat in 1..3 {
            let gap = &schedule[beat * 2];
            let tone = &schedule[beat * 2 + 1];
            assert!(matches!(gap, Segment::Silence(total) if *total == frames(610)));
            assert!(matches!(tone, Segment::Tone(total) if *total == frames(TONE_BURST_MS)));
        }
        let tail = &schedule[schedule.len() - 1];
        assert!(matches!(tail, Segment::Silence(total) if *total == frames(110)));
        // The beat period: gap + click, identically on every beat.
        for beat in 1..3 {
            let period = segment_len(&schedule[beat * 2]) + segment_len(&schedule[beat * 2 + 1]);
            assert_eq!(period, frames(610 + TONE_BURST_MS));
        }
    }

    /// Trains laid end to end: the last click of one and the first click of the
    /// next are one beat apart, so the grid a person taps on runs straight
    /// through a device change. The handover is the click's own length, the
    /// tail, and the next train's lead — the defaults have to add up to a gap.
    #[test]
    fn the_defaults_keep_the_grid_unbroken_across_trains() {
        assert_eq!(
            TONE_BURST_MS + TAIL_MS_DEFAULT + LEAD_MS_DEFAULT,
            GAP_MS_DEFAULT + TONE_BURST_MS
        );
    }

    /// The first click of a train is the accent: higher pitch, same length —
    /// the length is what `burst_frames` reads and what both waveforms render.
    #[test]
    fn the_accent_and_the_ordinary_click_share_the_burst_length() {
        const RATE: u32 = 48_000;
        const CHANNELS: usize = 2;
        let schedule = build_schedule(RATE, 2, 500, 610, 110);
        let total = burst_frames(&schedule);
        assert_eq!(total, RATE as usize * TONE_BURST_MS / 1000);

        let accent = render_tone_frames(total, RATE, CHANNELS, TONE_ACCENT_HZ);
        let click = render_tone_frames(total, RATE, CHANNELS, TONE_HZ);
        assert_eq!(accent.len(), total * CHANNELS);
        assert_eq!(click.len(), total * CHANNELS);
        // Same envelope, different pitch: mid-click the two waveforms disagree.
        assert_ne!(
            &accent[total * CHANNELS / 2..total * CHANNELS / 2 + CHANNELS],
            &click[total * CHANNELS / 2..total * CHANNELS / 2 + CHANNELS]
        );
    }
}
