//! The chains: an empty chain is the identity, the two trims apply the gains
//! they own, and a stage's latency is booked into the ledger.

use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

use super::builders::{channel, engine, engine_with_volumes, tap_engine, CHANNELS};
use crate::audio::duplication::chain::{
    capture_context, render_context, Chain, ChainContext, Stage,
};
use crate::audio::duplication::mirror::MirrorChannel;
use crate::audio::duplication::mix::target_frames;

/// A stage that changes nothing and holds a fixed amount of audio — the shape
/// of a real processor with group delay, and the only way a test can put a
/// latency into a chain.
struct FixedLatency(usize);

impl Stage for FixedLatency {
    fn process(&mut self, _samples: &mut [f32], _frames: usize, _ctx: &ChainContext<'_>) {}
    fn latency_frames(&self) -> usize {
        self.0
    }
}

/// A mirror whose branch chain holds `frames` frames, with the ledger field
/// set to the same number — the pairing `start` maintains between a chain and
/// the depth it reports.
fn staged_mirror(frames: usize) -> Arc<MirrorChannel> {
    Arc::new(MirrorChannel {
        chain_latency_frames: frames,
        branch_chain: Mutex::new(Chain::new(vec![Box::new(FixedLatency(frames))])),
        ..channel(1_000_000)
    })
}

#[test]
fn an_empty_chain_is_the_identity() {
    let mut chain = Chain::default();
    let mut chunk: Vec<f32> = vec![0.25, -0.5, 0.0, 1.0];
    let before = chunk.clone();
    chain.process(&mut chunk, 2, &capture_context(&engine(&[], 0, true)));
    assert_eq!(chunk, before);
    assert_eq!(chain.latency_frames(), 0);
}

#[test]
fn the_source_trim_applies_the_program_level_and_the_session_compensation() {
    // Session volume 50% means the tap sits behind a half and the copies
    // divide it back out: the trim is 1.0 × 100/50.
    let shared = engine_with_volumes(&[100], 50);
    shared.source_volume_percent.store(200, Ordering::Relaxed);
    let mut chunk: Vec<f32> = vec![0.25, -0.5];
    let mut chain = shared
        .capture_chain
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    chain.process(&mut chunk, 1, &capture_context(&shared));
    assert_eq!(chunk, vec![1.0, -2.0]);
}

#[test]
fn the_source_trim_leaves_unity_alone() {
    // An untouched route at full session volume is the common case: the
    // shortcut must skip the walk, which reads as the samples coming back
    // exactly as they went in.
    let shared = engine(&[], 0, true);
    let mut chunk: Vec<f32> = vec![0.375, -0.125];
    let mut chain = shared
        .capture_chain
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    chain.process(&mut chunk, 1, &capture_context(&shared));
    assert_eq!(chunk, vec![0.375, -0.125]);
}

#[test]
fn the_branch_trim_scales_by_the_share_of_the_loudest_copy() {
    let shared = engine_with_volumes(&[50, 100], 100);
    let quiet = &shared.mirrors[0];
    let loud = &shared.mirrors[1];
    let mut chunk: Vec<f32> = vec![0.5, -0.5];
    let mut chain = quiet.branch_chain.lock().unwrap_or_else(|e| e.into_inner());
    chain.process(&mut chunk, 1, &render_context(&shared, quiet));
    assert_eq!(chunk, vec![0.25, -0.25]);
    // The loudest device of the group is the reference and is left as the
    // app produced it.
    let mut chunk: Vec<f32> = vec![0.5, -0.5];
    let mut chain = loud.branch_chain.lock().unwrap_or_else(|e| e.into_inner());
    chain.process(&mut chunk, 1, &render_context(&shared, loud));
    assert_eq!(chunk, vec![0.5, -0.5]);
}

#[test]
fn a_tap_runs_no_branch_chain() {
    let shared = tap_engine();
    let tap = &shared.mirrors[0];
    assert_eq!(tap.branch_chain.lock().unwrap().latency_frames(), 0);
    // And it applies nothing: a wire into another programme carries the audio
    // as the source chain left it.
    let mut chunk: Vec<f32> = vec![0.5, -0.5];
    let mut chain = tap.branch_chain.lock().unwrap_or_else(|e| e.into_inner());
    chain.process(&mut chunk, 1, &render_context(&shared, tap));
    assert_eq!(chunk, vec![0.5, -0.5]);
}

#[test]
fn a_chain_reports_the_sum_of_its_stages_latencies() {
    let chain = Chain::new(vec![Box::new(FixedLatency(3)), Box::new(FixedLatency(5))]);
    assert_eq!(chain.latency_frames(), 8);
}

#[test]
fn a_staged_branch_is_buffered_up_to_the_deepest_chain_of_the_group() {
    // One mirror carries a chain that holds 240 frames (5 ms at 48 kHz); the
    // other runs empty. The deep branch's own chain is its extra pipeline, so
    // its ring keeps the base depth; the empty branch buffers the difference,
    // and both play the same capture position at the same moment.
    let mut shared = engine(&[0], 0, true);
    shared.mirrors.push(staged_mirror(240));
    let plain = target_frames(&shared, &shared.mirrors[0]);
    let deep = target_frames(&shared, &shared.mirrors[1]);
    assert_eq!(deep, shared.latency_frames);
    assert_eq!(plain, shared.latency_frames + 240);
}

#[test]
fn the_source_chain_latency_moves_every_branch_including_taps() {
    // The source chain runs before the rings, so its latency is part of the
    // pipeline every branch holds — the feed tap included, which is part of no
    // device group and otherwise only the base pipeline.
    let mut shared = tap_engine();
    shared.capture_chain_latency_frames = 120;
    let tap = &shared.mirrors[0];
    assert_eq!(target_frames(&shared, tap), shared.latency_frames + 120);
}

#[test]
fn the_engine_fixture_speaks_the_stereo_the_format_names() {
    // The builders promise a 48 kHz stereo engine; the ring arithmetic in the
    // tests below is written against CHANNELS, and this pins the constant to
    // what the fixture actually builds.
    let shared = engine(&[], 0, true);
    assert_eq!(shared.channels, CHANNELS);
    assert_eq!(shared.sample_rate, 48_000);
}
