//! The processing chain: the ordered stages the engine's audio passes through.
//!
//! The audio crosses exactly two chains. The **source chain** runs once per
//! captured packet, on the capture thread, before the rings: it is where a
//! change owned by the *programme* applies (today the programme's own level
//! times the session compensation — one [`SourceTrim`]). The **branch chain**
//! runs per mirror, on that mirror's render thread, after the ring: it is where
//! a change owned by the *destination* applies (today the device's share of the
//! group's loudness — one [`BranchTrim`], absent for a feed tap). Both chains
//! walk the engine's canonical `f32` samples (see `format`), in place, with no
//! allocation: a stage's `process` receives the calling cycle's own scratch
//! buffer and must not grow it.
//!
//! A stage is stateless and reads its live values through [`ChainContext`] on
//! every block — the same atomics the render cycle always read — which is what
//! lets a chain be built, measured and stored before the threads that will run
//! it exist: the group ledger (see `mix`) books [`Stage::latency_frames`] into
//! every branch's target, so a stage with group delay cannot move one branch in
//! time against the others. A chain with no stages is the identity — the same
//! samples in, the same samples out, no latency — and that is the baseline
//! every stage's correctness is measured against (see `tests/chain`).
//!
//! The chains live behind a `Mutex` each, locked once per block by their one
//! owning thread; the lock is uncontended for as long as a chain's topology is
//! fixed for the engine's life, and it is the seam a user-visible processor
//! will compile through: replacing the stages at a block boundary is what the
//! immutable-topology specification of the first such processor will guard.

use super::mirror::MirrorChannel;
use super::mix::{session_compensation, source_gain, volume_gain};
use super::shared::EngineShared;

/// What a stage may read live, per block. A source-chain stage reads the
/// engine's numbers; a branch-chain stage also reads its own mirror's.
pub(super) struct ChainContext<'a> {
    pub(super) shared: &'a EngineShared,
    pub(super) mirror: Option<&'a MirrorChannel>,
}

/// One stage of a chain.
pub(super) trait Stage: Send {
    /// Scale or transform `samples` — `frames` frames of interleaved audio at
    /// the engine's channel count — in place.
    fn process(&mut self, samples: &mut [f32], frames: usize, ctx: &ChainContext<'_>);
    /// Frames of group delay this stage holds between its input and its
    /// output, for the ledger. Zero for a stateless gain.
    fn latency_frames(&self) -> usize {
        0
    }
}

/// An ordered list of stages, applied front to back.
#[derive(Default)]
pub(super) struct Chain {
    stages: Vec<Box<dyn Stage>>,
}

impl Chain {
    /// Build a chain from its stages. An empty list is the identity chain.
    pub(super) fn new(stages: Vec<Box<dyn Stage>>) -> Self {
        Self { stages }
    }

    /// Frames of group delay the whole chain adds, for the ledger.
    pub(super) fn latency_frames(&self) -> usize {
        self.stages.iter().map(|stage| stage.latency_frames()).sum()
    }

    /// Walk every stage over one block of samples, in order.
    pub(super) fn process(&mut self, samples: &mut [f32], frames: usize, ctx: &ChainContext<'_>) {
        for stage in &mut self.stages {
            stage.process(samples, frames, ctx);
        }
    }
}

/// A source-level trim: the programme's own level times the session
/// compensation, the change owned by the programme.
///
/// This is one of the two gains the render cycle used to multiply into every
/// mirror's chunk, applied once at the capture instead — the rings then hold
/// the programme's audio at its routed level, and every branch (device copy or
/// feed tap) reads the same trimmed samples. Unity is skipped without walking
/// the buffer: a block at unity is the common case of an untouched route, and
/// the walk is the only cost a quiet engine pays.
struct SourceTrim;

impl Stage for SourceTrim {
    fn process(&mut self, samples: &mut [f32], _frames: usize, ctx: &ChainContext<'_>) {
        let gain = source_gain(ctx.shared) * session_compensation(ctx.shared);
        if gain == 1.0 {
            return;
        }
        for sample in samples.iter_mut() {
            *sample *= gain;
        }
    }
}

/// A branch-level trim: this device's share of the group's loudest copy, the
/// change owned by the destination. A feed tap carries none (see
/// `volume_gain`), which is why its branch chain is empty.
struct BranchTrim;

impl Stage for BranchTrim {
    fn process(&mut self, samples: &mut [f32], _frames: usize, ctx: &ChainContext<'_>) {
        let Some(mirror) = ctx.mirror else {
            return;
        };
        let gain = volume_gain(ctx.shared, mirror);
        if gain == 1.0 {
            return;
        }
        for sample in samples.iter_mut() {
            *sample *= gain;
        }
    }
}

/// The source chain of an engine: what every copy and every tap hear.
pub(super) fn source_chain() -> Chain {
    Chain::new(vec![Box::new(SourceTrim)])
}

/// The branch chain of one mirror: what this destination alone hears.
pub(super) fn branch_chain(feed_tap: bool) -> Chain {
    if feed_tap {
        // A tap is a wire into another programme, not somewhere a person
        // listens: no device share to honour, nothing of its own to apply.
        return Chain::default();
    }
    Chain::new(vec![Box::new(BranchTrim)])
}

/// The context a capture block hands its source chain.
pub(super) fn capture_context(shared: &EngineShared) -> ChainContext<'_> {
    ChainContext {
        shared,
        mirror: None,
    }
}

/// The context a render block hands its branch chain.
pub(super) fn render_context<'a>(
    shared: &'a EngineShared,
    mirror: &'a MirrorChannel,
) -> ChainContext<'a> {
    ChainContext {
        shared,
        mirror: Some(mirror),
    }
}
