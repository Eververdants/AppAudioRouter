//! The render period's allocation guard.
//!
//! The real-time rule the chain model rests on: once an engine is running, a
//! render period allocates nothing. The ring was preallocated at start, the
//! scratch buffer is the render thread's own and warm, and the chain's stages
//! transform in place — so the four steps of a period the engine owns (target,
//! settle, pop, chain) run over already-owned memory, and this file holds them
//! to it with a counting allocator. The WASAPI `GetBuffer`/`ReleaseBuffer`
//! segment is FFI with no allocations of ours in it; what is guarded here is
//! everything around it.
//!
//! The allocator counts per thread, because the test binary runs its topics in
//! parallel and another test's allocations must not read as this period's.

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::hint::black_box;

use super::builders::{engine, CHANNELS};
use crate::audio::duplication::chain::render_context;
use crate::audio::duplication::mix::target_frames;

thread_local! {
    static ALLOCATIONS: Cell<usize> = const { Cell::new(0) };
}

struct Counting;

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        // `try_with`, not `with`: an allocation can land during another
        // thread's teardown, when its thread locals are already gone — the
        // count on that thread stops there, which is fine; a panic is not.
        let _ = ALLOCATIONS.try_with(|count| count.set(count.get() + 1));
        // SAFETY: forwards to the system allocator with the caller's layout.
        unsafe { System.alloc(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        // SAFETY: the pointer came from this allocator with this layout.
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static GLOBAL: Counting = Counting;

fn allocations() -> usize {
    ALLOCATIONS.with(Cell::get)
}

#[test]
fn the_guard_sees_an_allocation_when_one_happens() {
    // A guard that cannot fire is decoration: probe it with an allocation the
    // optimizer is not allowed to elide.
    let before = allocations();
    drop(black_box(Vec::<u8>::with_capacity(256)));
    assert!(allocations() > before);
}

#[test]
fn a_render_period_allocates_nothing_once_the_pipeline_is_warm() {
    // One mirror whose delay sits on the group minimum: its target is the bare
    // base pipeline, and the period is capture hand-off, settle, pop, chain —
    // the exact shape of `pump_render`'s loop minus the FFI at its end.
    let shared = engine(&[0], 0, true);
    let mirror = &shared.mirrors[0];
    let period = vec![0.25f32; 960 * CHANNELS];

    // The first periods grow the ring and the scratch buffer to their steady
    // size — `pump_render`'s own first filled period does the same — so the
    // measured stretch starts with every buffer already owned.
    let mut chunk: Vec<f32> = Vec::new();
    for _ in 0..8 {
        mirror.push(&period, CHANNELS);
        let total = mirror.buffered_frames(CHANNELS);
        let target = target_frames(&shared, mirror);
        if total > target + shared.trim_slack_frames {
            mirror.drop_oldest(total - target, CHANNELS);
        } else if total < target {
            mirror.prepend_silence(target - total, CHANNELS);
        }
        mirror.pop(target, CHANNELS, &mut chunk);
        let frames = chunk.len() / CHANNELS;
        let mut chain = mirror
            .branch_chain
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        chain.process(&mut chunk, frames, &render_context(&shared, mirror));
    }

    let before = allocations();
    let target = target_frames(&shared, mirror);
    for _ in 0..64 {
        mirror.push(&period, CHANNELS);
        let total = mirror.buffered_frames(CHANNELS);
        let target = target_frames(&shared, mirror);
        if total > target + shared.trim_slack_frames {
            mirror.drop_oldest(total - target, CHANNELS);
        } else if total < target {
            mirror.prepend_silence(target - total, CHANNELS);
        }
        mirror.pop(target, CHANNELS, &mut chunk);
        let frames = chunk.len() / CHANNELS;
        let mut chain = mirror
            .branch_chain
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        chain.process(&mut chunk, frames, &render_context(&shared, mirror));
    }
    assert_eq!(allocations(), before);
    // The period did real work: the scratch buffer held the target's worth,
    // settled from the pipeline the way `pump_render` hands frames over.
    assert_eq!(chunk.len(), target * CHANNELS);
}
