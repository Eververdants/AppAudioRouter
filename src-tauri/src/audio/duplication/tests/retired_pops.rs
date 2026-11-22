//! The retire-vs-render crossing counter: a pop that runs after `shutdown` was
//! set is the one that could have served torn data, and it is counted rather
//! than passed over silently.
//!
//! The rule under test is `pump::pop_counted` — the render thread's real read.
//! The top-of-loop guard sees `shutdown` unset, the retirement lands, and the
//! pop still runs: that crossing is what a stop, an eviction or a replacement
//! start can produce, and the count is what the diagnostics snapshot quotes
//! when a route change came with a click.

use std::sync::atomic::Ordering;

use super::builders::{engine, CHANNELS};
use crate::audio::duplication::pump::pop_counted;

/// A pop served before the shutdown lands is the steady state and counts
/// nothing: the counter is a crossing meter, not a traffic meter — an engine
/// that runs for hours pops thousands of times and must stay at zero.
#[test]
fn a_pop_before_shutdown_counts_nothing() {
    let shared = engine(&[0], 0, true);
    let mirror = &shared.mirrors[0];
    let frame = vec![0f32; CHANNELS];
    mirror.push(&frame, CHANNELS);

    let mut chunk = Vec::new();
    pop_counted(&shared, mirror, 1, &mut chunk);
    pop_counted(&shared, mirror, 1, &mut chunk);

    assert_eq!(shared.pops_after_shutdown.load(Ordering::Relaxed), 0);
}

/// The crossing the counter exists for: the retire lands between the
/// top-of-loop guard and the pop, and every pop that still runs afterwards is
/// counted — one each, exactly.
#[test]
fn a_pop_after_shutdown_was_set_counts_once_per_pop() {
    let shared = engine(&[0], 0, true);
    let mirror = &shared.mirrors[0];
    let frame = vec![0f32; CHANNELS];
    mirror.push(&frame, CHANNELS);

    // The top-of-loop guard already passed; the retirement lands now.
    shared.shutdown.store(true, Ordering::Relaxed);
    let mut chunk = Vec::new();
    pop_counted(&shared, mirror, 1, &mut chunk);
    pop_counted(&shared, mirror, 1, &mut chunk);

    assert_eq!(shared.pops_after_shutdown.load(Ordering::Relaxed), 2);
}
