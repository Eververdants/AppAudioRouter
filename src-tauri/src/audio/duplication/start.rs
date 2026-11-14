//! The landing path: build one engine and seat it.
//!
//! [`DuplicationManager::start`] is the only place an [`super::shared::EngineShared`]
//! is constructed, and it is deliberately ordered: declare the start in flight and
//! evict the incumbent in one lock step, do the slow COM work (mix format, session
//! volume), settle the seat against a newer start or a stop that stopped waiting,
//! claim the program's loudness only once the seat is settled, then spawn the
//! capture thread ([`super::capture::capture_main`]).
//!
//! Every return path before the engine lands must leave the registry clean, which
//! is [`super::registry::StartGuard`]'s job; every early exit after the claim has to
//! hand the loudness back, which is [`super::shared::EngineShared::restore_session_volume`]'s.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use log::warn;
use tauri::AppHandle;

use crate::audio::sessions;
use crate::audio::AudioError;
use crate::config::DELAY_MAX_MS;

use super::capture::capture_main;
use super::chain;
use super::format::{
    canonical_float_format, default_mix_format, device_mix_format, validate_mix_format,
    SampleFormat,
};
use super::manager::UnregisterOutcome;
use super::mirror::MirrorChannel;
use super::shared::{retire_engine, EngineShared};
use super::DuplicationManager;
use super::{LATENCY_TARGET_MS, RING_HEADROOM_MS, TRIM_SLACK_MS};
use crate::audio::process_creation_time;

/// Generations handed out to engines so a stale thread can never unregister a
/// newer engine that replaced it for the same PID.
static NEXT_GENERATION: AtomicU64 = AtomicU64::new(1);

/// The engine door's valve: why a start that needs process loopback cannot be
/// carried on this Windows, or `None` when it can.
///
/// Every copy and every tap is built on the process-loopback activation, which
/// an operating system below the documented build simply does not have — and
/// the activation runs on the engine thread, so without this gate the start
/// would report success, seat a route on the board, and die seconds later with
/// a raw HRESULT. Refusing here lands on every path that starts an engine
/// (`apply_route`'s copies, a feed's tap, a restored rule's re-sync) in one
/// place, where the callers' existing rollback undoes whatever a route had
/// already written. Pure, so the refusal can be rehearsed without a machine.
fn loopback_gate_error(
    mirror_count: usize,
    tap_count: usize,
    build: Option<u32>,
) -> Option<AudioError> {
    if crate::platform::build_supports_loopback(build) || mirror_count + tap_count == 0 {
        return None;
    }
    let reported = build
        .map(|b| b.to_string())
        .unwrap_or_else(|| "an unreadable build".to_string());
    // With copies in the start the multi-device need is the one to name, even
    // when a tap rides along; a tap-only start is a feed and says so.
    let need = if mirror_count > 0 {
        format!(
            "multi-device output needs process loopback \
             (Windows 11, build {} or newer); this machine reports {}",
            crate::platform::LOOPBACK_BUILD,
            reported
        )
    } else {
        format!(
            "feeding a program's input needs process loopback \
             (Windows 11, build {} or newer); this machine reports {}",
            crate::platform::LOOPBACK_BUILD,
            reported
        )
    };
    Some(AudioError::Api(need))
}

impl DuplicationManager {
    /// Start duplicating `pid`'s audio to `mirror_device_ids`, replacing any
    /// engine already running for the process.
    ///
    /// `primary_device_id` is the endpoint the OS plays natively; every delay is
    /// measured against it, so it has to be known by the engine (see
    /// `group_min_delay_ms`).
    ///
    /// `feed_tap_device_id` adds one more destination that is deliberately not
    /// a device of this route: the programme's audio is written into the feed
    /// carrier so another programme can record it (see `MirrorChannel::feed_tap`).
    /// A start may consist of the tap alone — that is how a programme with no
    /// device route is fed — in which case `primary_device_id` only has to be a
    /// sensible value for the delay baseline, and no session volume is claimed.
    ///
    /// The capture format is probed synchronously (a fast call); the
    /// process-loopback activation runs on the engine thread and reports
    /// failures through the `duplication-stopped` event with reason `error`.
    ///
    /// A stop that arrives while this is in flight is honored either way: the
    /// eviction below and the registration in `starting` happen in one step
    /// under the `engines` lock, and [`stop`](Self::stop) waits that registration
    /// out before it removes — or, once [`START_SETTLE_TIMEOUT`] runs out,
    /// tickets this start so the insertion below refuses the seat instead.
    pub fn start(
        &self,
        pid: u32,
        exe_name: &str,
        primary_device_id: &str,
        mirror_device_ids: Vec<String>,
        feed_tap_device_id: Option<String>,
        app: &AppHandle,
    ) -> Result<u64, AudioError> {
        // Evict any incumbent and declare this start in flight, under one
        // acquisition of `engines`. From here to the guard's drop at the end
        // of this function, a `stop` for this pid waits rather than removing
        // nothing and letting the insertion below resurrect what it stopped.
        let start_guard = self.begin_start(pid);
        if pid == 0 {
            return Err(AudioError::Api("invalid pid".to_string()));
        }
        // A tap that names the same endpoint as a device copy is dropped: the
        // device copy already plays there, and two streams into one endpoint
        // would be the programme heard twice.
        let taps: Vec<String> = feed_tap_device_id
            .filter(|id| !id.trim().is_empty() && !mirror_device_ids.contains(id))
            .into_iter()
            .collect();
        if mirror_device_ids.is_empty() && taps.is_empty() {
            return Ok(0);
        }
        // The valve stands after the empty start's early exit: an engine with
        // nothing to carry needs no loopback, and a single-device route —
        // Windows' own endpoint write, no engine at all — never reaches here.
        if let Some(refusal) = loopback_gate_error(
            mirror_device_ids.len(),
            taps.len(),
            crate::platform::os_build(),
        ) {
            return Err(refusal);
        }

        // The engine speaks the format of the endpoint the programme is routed
        // to. With device copies that is the primary: Windows converts the
        // programme's output to *its* mix format for the per-app assignment,
        // and the loopback tap delivers what that engine produced — asking for
        // the system default's format instead would have Windows convert again
        // at the tap, folding a 96 kHz / multi-channel route down before any
        // copy could see it. A tap-only engine's programme is routed nowhere in
        // particular, so the system default is what it is actually playing at.
        // A primary that refuses its own format read (a device gone in the
        // moments between the endpoint write and this read) still starts the
        // route on the system default's format: copies that play beat copies
        // that do not, and the failure is in the log.
        let (format, block_align, sample_rate) = if mirror_device_ids.is_empty() {
            default_mix_format()?
        } else {
            match device_mix_format(primary_device_id) {
                Ok(read) => read,
                Err(e) => {
                    warn!(
                        "reading the primary device's mix format failed ({e}); \
                         the engine falls back to the system default's"
                    );
                    default_mix_format()?
                }
            }
        };
        validate_mix_format(block_align, sample_rate)?;
        // The chain stages walk f32 samples, so a format that stores its
        // samples some other way is rewritten into the canonical float shape at
        // the same rate and channel count: WASAPI converts once, at the tap,
        // and every copy and the level walk read the same canonical bytes. A
        // format the rewrite declines is refused outright — a capture the
        // engine cannot read as audio could still play, but its copies would
        // run with no level, no share and no chain, which is a route that says
        // more than it does.
        let (format, block_align) = match canonical_float_format(&format, sample_rate) {
            Some(canonical) => canonical,
            None => {
                return Err(AudioError::Api(
                    "the capture format does not name a channel count; \
                     the engine refuses a format it cannot read"
                        .to_string(),
                ));
            }
        };
        let sample = SampleFormat::parse(&format);
        // The canonical format is float32, so one sample is four bytes and a
        // frame is this many samples — the number every ring arithmetic below
        // counts in.
        let channels = block_align / 4;
        // The chains are built before the engine exists — they are plain values
        // at this point (their stages read their live numbers per block, see
        // `chain`) — and their depths go into the ledger the same construction
        // reads, so the accounting and the chains cannot disagree.
        let source_chain = chain::source_chain();
        let capture_chain_latency = source_chain.latency_frames();
        // Ring must hold the worst case pipeline a configuration can ask for:
        // the base latency plus the largest spread between the earliest and the
        // latest device, which two opposite extremes of the hard bound can
        // produce, plus the depth the chains add on top.
        let ring_capacity = sample_rate as usize
            * (LATENCY_TARGET_MS + 2 * DELAY_MAX_MS as usize + TRIM_SLACK_MS + RING_HEADROOM_MS)
            / 1000;
        // A feed tap rides the same ring, wake and park machinery as a device
        // copy, because it is one: the programme's audio written into another
        // endpoint. What it is *not* is a device of this route — it has no
        // share of the group's loudness and no delay to compensate, so it is
        // built with the neutral values and skipped by every group question
        // below (`group_min_delay_ms`, `group_max_volume`, `active_routes`).
        let mirrors = mirror_device_ids
            .into_iter()
            .map(|device_id| (device_id, false))
            .chain(taps.into_iter().map(|device_id| (device_id, true)))
            .map(|(device_id, feed_tap)| {
                let branch_chain = chain::branch_chain(feed_tap);
                let chain_latency = branch_chain.latency_frames();
                // The ring is sized once, here, from the same worst case the
                // capacity field books: the queue's first growth must not wait
                // for the first packet — a reallocation inside the capture
                // path is exactly the allocation the real-time rules forbid.
                let ring_samples =
                    (ring_capacity + capture_chain_latency + chain_latency) * channels;
                Arc::new(MirrorChannel {
                    delay_ms: AtomicI32::new(if feed_tap {
                        0
                    } else {
                        // The copy's own numbers: the route's override for this
                        // device when one stands, the device's own value when
                        // not (see `config::delays` — the two layers).
                        self.delays.get_for_route(exe_name, &device_id)
                    }),
                    volume_percent: AtomicU32::new(if feed_tap {
                        100
                    } else {
                        self.volumes.get_for_route(exe_name, &device_id)
                    }),
                    feed_tap,
                    chain_latency_frames: chain_latency,
                    branch_chain: Mutex::new(branch_chain),
                    device_id,
                    ring: Mutex::new(VecDeque::with_capacity(ring_samples)),
                    capacity: ring_samples,
                    enabled: AtomicBool::new(true),
                    wakeups: AtomicU64::new(0),
                    stream_latency_ms: AtomicU32::new(0),
                    converted: AtomicBool::new(false),
                    worker: Mutex::new(None),
                })
            })
            .collect::<Vec<_>>();
        // The route's own devices, which is what the session-volume claim below
        // is about. A tap-only engine exists to feed another programme and must
        // not move this one's loudness.
        let device_copies = mirrors.iter().filter(|m| !m.feed_tap).count();

        let creation_time = process_creation_time(pid).unwrap_or(0);
        let shared = Arc::new(EngineShared {
            pid,
            exe_name: exe_name.to_string(),
            generation: NEXT_GENERATION.fetch_add(1, Ordering::Relaxed),
            creation_time,
            shutdown: AtomicBool::new(false),
            mirrors,
            capture_worker: Mutex::new(None),
            primary_device_id: primary_device_id.to_string(),
            primary_delay_ms: AtomicI32::new(self.delays.get(primary_device_id)),
            session_volume_percent: AtomicU32::new(self.primary_volumes.get(exe_name)),
            restore_volume_percent: AtomicU32::new(100),
            restore_volume: AtomicBool::new(false),
            volume_claim: Mutex::new(()),
            source_volume_percent: AtomicU32::new(self.sources.get(exe_name)),
            levels: self.levels.clone(),
            format,
            sample,
            channels,
            sample_rate,
            latency_frames: sample_rate as usize * LATENCY_TARGET_MS / 1000,
            capture_chain_latency_frames: capture_chain_latency,
            capture_chain: Mutex::new(source_chain),
            trim_slack_frames: sample_rate as usize * TRIM_SLACK_MS / 1000,
            sync_delays: AtomicBool::new(self.delay_sync.load(Ordering::Relaxed)),
            go: AtomicBool::new(false),
            ready_count: AtomicUsize::new(0),
            capture_wakeups: AtomicU64::new(0),
            started: Instant::now(),
            last_audio_ms: AtomicU64::new(0),
        });

        // Registering the engine is the moment two concurrent starts for the
        // same PID are reconciled, and the moment a stop that stopped waiting
        // refuses this one the seat. `stop()` ran at the top of this method, but
        // the COM work between there and here is slow enough that another
        // `start` can have slipped its own engine in: without this check the
        // loser is never told to shut down, its capture thread keeps writing
        // the program's audio to its mirrors, and the user hears the route
        // twice while its threads run until the process exits.
        let losing = {
            let mut engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
            if start_guard.stop_arrived() {
                // A `stop` gave up waiting for this start (see
                // `START_SETTLE_TIMEOUT`), so its answer already stands and this
                // one must not seat the route the user just stopped. Checked
                // under this lock, which is what makes the pair exhaustive: a
                // start that got here before the ticket was written is removed
                // by the eviction that follows the ticket. Nothing has been
                // claimed and no thread has run yet, so withdrawing is clean —
                // and the answer is the same one an empty mirror list gives:
                // `0`, no engine.
                warn!(
                "the duplication start for PID {pid} withdrew: a stop arrived while it was working"
            );
                return Ok(0);
            }
            if engines.get(&pid).map(|e| e.generation).unwrap_or(0) > shared.generation {
                // A newer engine took the seat while this start did its COM work.
                // This one never spawned a thread, so withdrawing it is clean —
                // and the caller is handed the generation of the engine that is
                // actually serving the program.
                return Ok(engines.get(&pid).map(|e| e.generation).unwrap_or(0));
            }
            // `insert` hands back whatever sat in the seat, so the eviction and
            // the registration are one atomic step. The guard ends with this
            // block: the loser is shut down outside the lock, the way `stop`
            // does it, because handing its session volume back is a round of
            // device and session enumeration and AudioSrv gets slow on a
            // Bluetooth reconnect — seconds in which every command that wants
            // `engines` would be queued behind us.
            engines.insert(pid, Arc::clone(&shared))
        };
        if let Some(losing) = losing {
            // Losing the seat is a stop like any other: shutdown, the wakes
            // that end any park, and the program's session volume back to what
            // the loser read before it claimed it.
            retire_engine(&losing);
        }

        // Claim the program's session volume for this route — only now that the
        // seat is settled, and only after the engine that held it has handed its
        // own value back. Reading the pre-route value any earlier lets a losing
        // concurrent start leave *its* write standing (it returns above without
        // a thread to restore it) and lets the winner read that write as the
        // user's own setting: the original loudness would be lost for good, and
        // `session_compensation` would divide by a percent the session is not
        // actually at, which is how a copy ends up loud by twenty times.
        //
        // What the program played at before is remembered so the route can give
        // it back on stop — a session volume that outlived the route would keep
        // the program quiet everywhere, and the volume mixer remembers the value
        // for its next launch.
        // The claim races `stop` on the other side of the same lock. Without
        // it, a stop deciding "nothing was claimed yet" could restore before
        // the promise is set, and the write below would land after it: the
        // program left at the route's loudness, with no engine and no promise,
        // and the pre-route value gone for good. Under the lock, a stop either
        // finds the promise and restores it, or this claim finds the shutdown
        // flag and never writes.
        let claim = shared
            .volume_claim
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if !shared.shutdown.load(Ordering::Relaxed) {
            if device_copies == 0 {
                // A tap-only engine has no device of ours to be the primary, so
                // the programme's loudness is none of its business: nothing is
                // claimed and nothing is written. The tap still has to carry the
                // level the programme actually produces, so the live session
                // value is read into the same field `session_compensation`
                // divides by — the feed then hears the programme as it plays,
                // untouched by a lever this engine does not own.
                match sessions::get_session_volume(pid) {
                    Ok(Some(current)) => {
                        shared.session_volume_percent.store(
                            (current * 100.0).round().clamp(1.0, 100.0) as u32,
                            Ordering::Relaxed,
                        );
                    }
                    // No live session: the stored level stands, as before.
                    Ok(None) => {}
                    // A failed read is not "no session": keep the stored level
                    // rather than guess, and say so — the feed then carries the
                    // stored compensation instead of the live one.
                    Err(e) => {
                        warn!(
                            "reading the session volume for tap-only PID {pid} failed ({e}); \
                             the feed carries the stored level"
                        );
                    }
                }
            } else {
                // A failed read is not "no live session": the pre-route value is
                // unknown, and writing the route's loudness over it would leave
                // the program at the route's level with no promise to hand the
                // user's value back — the mixer then remembers our value for the
                // next launch. Skip the claim whole on a failed read: the session
                // keeps what the mixer has, and the copies still play.
                match sessions::get_session_volume(pid) {
                    Ok(pre_route) => {
                        if let Some(pre_route) = pre_route {
                            shared.restore_volume_percent.store(
                                (pre_route * 100.0).round().clamp(0.0, 100.0) as u32,
                                Ordering::Relaxed,
                            );
                            shared.restore_volume.store(true, Ordering::Relaxed);
                        }
                        let session_percent = shared.session_volume_percent.load(Ordering::Relaxed);
                        let touched =
                            sessions::set_session_volume(pid, session_percent as f32 / 100.0)
                                .unwrap_or(0);
                        if touched == 0 {
                            warn!("no live session for PID {pid} — primary volume applies when it next sounds");
                        }
                    }
                    Err(e) => {
                        warn!(
                            "reading the pre-route session volume for PID {pid} failed ({e}); \
                             the route leaves the program's loudness as the mixer has it"
                        );
                    }
                }
            }
        }
        drop(claim);

        // The claim's own check is not the last word: a stop that stopped
        // waiting for this start (`START_SETTLE_TIMEOUT`), a newer start that
        // took the seat, or the exit sweep can retire the engine between the
        // insert and this line. Spawning now would send a capture thread into a
        // full asynchronous activation for an engine that is already out of
        // service — it would notice the flag only once the activation answers
        // (up to `ACTIVATION_TIMEOUT` later) and leave as a stop nobody asked
        // about. Withdraw the way the pre-insert check does: whoever holds the
        // seat now answers with its generation, and nobody does with `0`.
        // Nothing here owes a teardown: `retire_engine` runs only on an engine
        // already out of the map, it takes the volume promise this claim may
        // have written, and a predecessor's level entry is its own exit's to
        // forget.
        if shared.shutdown.load(Ordering::Relaxed) {
            warn!("the duplication start for PID {pid} withdrew: the engine was retired mid-start");
            let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
            return Ok(engines.get(&pid).map(|e| e.generation).unwrap_or(0));
        }

        let generation = shared.generation;
        let app = app.clone();
        let thread_shared = Arc::clone(&shared);
        if let Err(e) = std::thread::Builder::new()
            .name(format!("aar-dup-{pid}"))
            .spawn(move || capture_main(thread_shared, app))
        {
            // The engine never started, so no thread will unregister it; drop
            // the entry here or `active_routes` would report it forever.
            let outcome = self.unregister(pid, generation);
            // The predecessor this start evicted skipped its own level cleanup
            // on the promise that this engine publishes under the same key — a
            // promise the thread that never ran cannot keep. Unless a successor
            // already holds the seat: it publishes under that same key, and
            // forgetting here would drop the reading it just wrote.
            if !matches!(outcome, UnregisterOutcome::Replaced) {
                shared.levels.forget(&shared.exe_name, pid);
            }
            // And give the loudness back: the thread that owns an engine's
            // teardown is the only thing that would have, and it never ran, so
            // the program would stay quiet on every path — with the volume
            // mixer remembering our value for its next launch.
            shared.restore_session_volume();
            return Err(AudioError::Api(format!("spawn capture thread failed: {e}")));
        }
        Ok(generation)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_engine_door_refuses_a_machine_without_process_loopback() {
        // A multi-device start on Windows 10 22H2.
        assert!(loopback_gate_error(2, 0, Some(19045)).is_some());
        // A tap-only start — a feed whose program is routed nowhere.
        assert!(loopback_gate_error(0, 1, Some(19045)).is_some());
        // A start that carries both names the multi-device need.
        assert!(loopback_gate_error(1, 1, Some(19045)).is_some());
        // A current Windows carries everything.
        assert!(loopback_gate_error(2, 1, Some(26200)).is_none());
        // An empty start is not an engine and needs no loopback.
        assert!(loopback_gate_error(0, 0, Some(19045)).is_none());
        // An unreadable build is not a refusal: the activation answers for itself.
        assert!(loopback_gate_error(2, 0, None).is_none());
    }
}
