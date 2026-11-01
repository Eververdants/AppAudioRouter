//! One mirror's ring: frame alignment, the capacity cap, the silence a delay
//! puts in front of the audio, and what a mirror out of service does with all of
//! it.

use std::sync::atomic::Ordering;

use super::builders::{channel, CHANNELS};

#[test]
fn push_and_pop_stay_frame_aligned() {
    let ch = channel(100_000);
    let mut out = Vec::new();
    ch.push(&vec![0.0; 100 * CHANNELS], CHANNELS);
    assert_eq!(ch.buffered_frames(CHANNELS), 100);
    ch.pop(30, CHANNELS, &mut out);
    assert_eq!(out.len(), 30 * CHANNELS);
    // Asking for more than buffered returns exactly what is left.
    ch.pop(999, CHANNELS, &mut out);
    assert_eq!(out.len(), 70 * CHANNELS);
}

#[test]
fn push_caps_ring_in_whole_frames() {
    let ch = channel(1000);
    ch.push(&vec![0.0; 600 * CHANNELS], CHANNELS);
    // 1200 samples pushed, capped at 1000 — itself a multiple of the channel
    // count, so what is dropped stays whole frames.
    assert_eq!(ch.buffered_frames(CHANNELS) * CHANNELS, 1000);
}

#[test]
fn drop_oldest_keeps_newest_frames() {
    let ch = channel(100_000);
    let mut data = vec![0.0f32; 10 * CHANNELS];
    for (i, slot) in data.chunks_mut(CHANNELS).enumerate() {
        slot[0] = i as f32;
    }
    ch.push(&data, CHANNELS);
    ch.drop_oldest(4, CHANNELS);
    let mut out = Vec::new();
    ch.pop(999, CHANNELS, &mut out);
    assert_eq!(out.len(), 6 * CHANNELS);
    assert_eq!(out[0], 4.0);
    assert_eq!(out[out.len() - CHANNELS], 9.0);
}

#[test]
fn prepend_silence_inserts_zeros_at_front() {
    let ch = channel(100_000);
    let mut data = vec![0.0f32; 10 * CHANNELS];
    for (i, slot) in data.chunks_mut(CHANNELS).enumerate() {
        slot[0] = (i + 1) as f32;
    }
    ch.push(&data, CHANNELS);
    ch.prepend_silence(4, CHANNELS);
    let mut out = Vec::new();
    ch.pop(999, CHANNELS, &mut out);
    assert_eq!(out.len(), 14 * CHANNELS);
    assert!(out[..4 * CHANNELS].iter().all(|&s| s == 0.0));
    // The original data follows the silence, in order.
    assert_eq!(out[4 * CHANNELS], 1.0);
    assert_eq!(out[out.len() - CHANNELS], 10.0);
}

#[test]
fn prepend_silence_respects_capacity() {
    let ch = channel(40 * CHANNELS);
    ch.push(&vec![1.0; 30 * CHANNELS], CHANNELS);
    // Only 10 frames of headroom remain; the request is clamped to it.
    ch.prepend_silence(100, CHANNELS);
    assert_eq!(ch.buffered_frames(CHANNELS), 40);
    let mut out = Vec::new();
    ch.pop(999, CHANNELS, &mut out);
    assert!(out[..10 * CHANNELS].iter().all(|&s| s == 0.0));
    assert_eq!(out[10 * CHANNELS], 1.0);
}

#[test]
fn prepend_silence_on_disabled_mirror_is_noop() {
    let ch = channel(100_000);
    ch.enabled.store(false, Ordering::Relaxed);
    ch.prepend_silence(10, CHANNELS);
    assert_eq!(ch.buffered_frames(CHANNELS), 0);
}

#[test]
fn disabled_mirror_is_passive() {
    let ch = channel(100_000);
    ch.enabled.store(false, Ordering::Relaxed);
    ch.push(&[0.0; 80], CHANNELS);
    assert_eq!(ch.buffered_frames(CHANNELS), 0);
    let mut out = Vec::new();
    ch.pop(10, CHANNELS, &mut out);
    assert!(out.is_empty());
}
