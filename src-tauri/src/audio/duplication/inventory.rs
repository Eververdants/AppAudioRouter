//! What the seated engines are serving right now — read-only.
//!
//! The queries the commands and the sweep ask: which programs are routed
//! ([`DuplicationManager::routed_exe_names`]), what one pid is playing to
//! ([`DuplicationManager::device_targets_of`], [`DuplicationManager::feed_tap_of`]),
//! whether an exe is duplicated by another engine
//! ([`DuplicationManager::exe_duplicated_elsewhere`]), and the report the frontend
//! renders ([`DuplicationManager::active_routes`], with the latency readings from
//! [`super::mix::total_latency_ms`] in the same order as the device list).
//!
//! Both lists keep the same two rules: a feed tap is not a device of the route, and
//! an engine that carries only a tap is not a route at all.

use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Arc;

use super::mirror::MirrorChannel;
use super::mix::{pipeline_latency_ms, total_latency_ms};
use super::shared::{ActiveRoute, EngineShared};
use super::DuplicationManager;

impl DuplicationManager {
    /// The executables a live engine is playing to at least one *device* right
    /// now, each named once and sorted.
    ///
    /// One program can hold several engines (a browser holds one per window's
    /// session), and a level belongs to the program, so the caller gets programs
    /// rather than PIDs.
    ///
    /// An engine that only carries a feed tap is not routing anything: no device
    /// of the board is fed by it, its programme keeps playing wherever Windows
    /// had it, and it holds no per-app output assignment of ours. Counting it as
    /// routed would make the settings reset skip a programme whose endpoints are
    /// exactly what that reset is for, and would pull a programme the user never
    /// routed into the level alignment.
    pub fn routed_exe_names(&self) -> Vec<String> {
        let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
        let names: Vec<String> = engines
            .values()
            .filter(|engine| engine.mirrors.iter().any(|m| !m.feed_tap))
            .map(|engine| engine.exe_name.clone())
            .collect();
        // One program, one name. The same executable can arrive under two
        // spellings — a launch reports the case it was started with, not the
        // case on disk — and an exact dedup would list it twice to every
        // caller that treats the answer as the set of routed programs.
        one_name_per_program(names)
    }

    /// The executable name of the engine running for `pid`, if one is.
    pub fn exe_name_of(&self, pid: u32) -> Option<String> {
        self.engines
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&pid)
            .map(|e| e.exe_name.clone())
    }

    /// Whether an engine other than `pid`'s is duplicating the same
    /// executable right now.
    ///
    /// The per-app endpoint assignment Windows persists is stored per
    /// executable (see the module docs of `routing.rs`), so anything that
    /// releases it through one PID takes it away from every other PID of the
    /// same program — including one whose route is still live.
    ///
    /// A tap-only engine is not a route and is not counted: a feed is an
    /// additional path, not a device of the board (see [`Self::device_targets_of`]),
    /// so it holds no assignment of ours for the release to take away.
    pub fn exe_duplicated_elsewhere(&self, pid: u32) -> bool {
        let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
        exe_duplicated_elsewhere_in(&engines, pid)
    }

    /// The ordered devices `pid`'s engine is serving right now, if one runs:
    /// the primary the OS plays itself, then the copies. The feed tap is not
    /// part of the answer — it is not a device of the route.
    ///
    /// Used when an engine has to be restarted with the same route (a feed tap
    /// added or taken off): the mirror list is fixed for the life of an engine,
    /// and reading it back is what keeps the restart from inventing a route.
    pub fn device_targets_of(&self, pid: u32) -> Option<(String, Vec<String>)> {
        let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
        let engine = engines.get(&pid)?;
        Some((
            engine.primary_device_id.clone(),
            engine
                .mirrors
                .iter()
                .filter(|m| !m.feed_tap)
                .map(|m| m.device_id.clone())
                .collect(),
        ))
    }

    /// The endpoint `pid`'s feed tap writes into, when its engine carries one.
    ///
    /// Asked before a feed change restarts an engine: the mirror list is fixed
    /// for its lifetime, so a tap that is already the right one must not cost the
    /// route a gap just because a second feed was added.
    pub fn feed_tap_of(&self, pid: u32) -> Option<String> {
        let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
        engines
            .get(&pid)?
            .mirrors
            .iter()
            .find(|m| m.feed_tap)
            .map(|m| m.device_id.clone())
    }

    /// Live engines with the exact ordered device list they are serving.
    ///
    /// An engine that owns only a feed tap is not a route and is left out: no
    /// device of the board is being played by it, and reporting it would put a
    /// badge on a programme the user never routed — or, worse, would make the
    /// board believe a single-device route is engine-backed and retire its badge
    /// the moment the feed comes off.
    ///
    /// An engine whose every *copy* has failed is still a route, on the primary
    /// device alone: it holds precisely so that a stopped-looking route does not
    /// take the still-playing primary off the board (see the module docs of
    /// [`super`]), the per-app assignment is still ours to stop, and a
    /// reconciliation that found nothing here would take the badge away and
    /// leave that assignment unreachable — the dead end the whole release
    /// lifecycle exists to close. The failed copies themselves are not named:
    /// reporting one puts its badge, its success dot and its pulse ring back on
    /// the stage for a device that is producing nothing, and hides the one
    /// report the user got about it.
    pub fn active_routes(&self) -> Vec<ActiveRoute> {
        let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
        let mut routes: Vec<ActiveRoute> = engines
            .values()
            .filter_map(|engine| route_of(engine))
            .collect();
        routes.sort_by_key(|route| route.pid);
        routes
    }

    /// Which of every engine's destinations Windows is translating for, per
    /// pid, per device id: `true` where the endpoint declined the engine's
    /// format and the render client was opened through the conversion path
    /// (see `render.rs`'s negotiation). The diagnosis reads it to say what
    /// Windows is doing on the user's behalf — the one thing that looks like a
    /// bug from outside and is not; nothing else asks.
    pub fn conversions_by_pid(&self) -> HashMap<u32, HashMap<String, bool>> {
        let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
        engines
            .iter()
            .map(|(pid, engine)| {
                (
                    *pid,
                    engine
                        .mirrors
                        .iter()
                        .map(|m| (m.device_id.clone(), m.converted.load(Ordering::Relaxed)))
                        .collect(),
                )
            })
            .collect()
    }

    /// How many render cycles each engine served after its shutdown was set,
    /// per pid: the count of retire-vs-render crossings (see `EngineShared`'s
    /// `pops_after_shutdown`). The diagnosis reads it to name a torn read the
    /// user may have heard at the moment a route was replaced; nothing else
    /// asks. Engines already removed from the registry report nothing — the
    /// exit log carries their final figure.
    pub fn retired_pop_counts_by_pid(&self) -> HashMap<u32, u64> {
        let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
        engines
            .iter()
            .map(|(pid, engine)| (*pid, engine.pops_after_shutdown.load(Ordering::Relaxed)))
            .collect()
    }

    /// The endpoint each engine's feed tap writes into, per pid — one entry per
    /// engine that carries a tap. The diagnosis reads it to say whether the
    /// carrier is actually being written; nothing else asks.
    pub fn feed_taps_by_pid(&self) -> HashMap<u32, String> {
        let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
        engines
            .iter()
            .filter_map(|(pid, engine)| {
                engine
                    .mirrors
                    .iter()
                    .find(|m| m.feed_tap)
                    .map(|m| (*pid, m.device_id.clone()))
            })
            .collect()
    }

    /// The programs whose live engines use `device_id` — as a mirror or as the
    /// primary — named by executable, once each. The tuning commands read this
    /// to push a device-layer change to every route that does not override it;
    /// a route that does override keeps its own number.
    pub fn exe_names_using_device(&self, device_id: &str) -> Vec<String> {
        let engines = self.engines.lock().unwrap_or_else(|e| e.into_inner());
        let names: Vec<String> = engines
            .values()
            .filter(|engine| {
                engine.primary_device_id == device_id
                    || engine.mirrors.iter().any(|m| m.device_id == device_id)
            })
            .map(|engine| engine.exe_name.clone())
            .collect();
        // One program, one name, folded the same way the routed list is: the
        // caller pushes the device number once per program, not once per
        // spelling.
        one_name_per_program(names)
    }
}

/// Fold a list of executable names to one entry per program.
///
/// Sorted by the lower-cased spelling, so two spellings of one executable are
/// neighbours — a byte-order sort can put `Firefox.exe` between `Chrome.exe`
/// and `chrome.exe`, and `dedup_by` only folds neighbours. The spelling that
/// survives is the first after that sort; callers compare names without regard
/// to case, so either one addresses the same program.
fn one_name_per_program(mut names: Vec<String>) -> Vec<String> {
    names.sort_by_key(|name| name.to_ascii_lowercase());
    names.dedup_by(|a, b| a.as_str().eq_ignore_ascii_case(b.as_str()));
    names
}

/// The sibling question [`DuplicationManager::exe_duplicated_elsewhere`] asks,
/// over a snapshot of the seated engines: does another engine of the same
/// executable carry a *device route*? A tap-only engine answers no — it feeds
/// another programme and holds no per-app assignment, so counting it would
/// keep the render endpoint pinned after the route stops (the program stuck on
/// the old primary device). Pure, so the judgement can be rehearsed without a
/// machine, the way [`route_of`] is.
pub(super) fn exe_duplicated_elsewhere_in(
    engines: &HashMap<u32, Arc<EngineShared>>,
    pid: u32,
) -> bool {
    let Some(engine) = engines.get(&pid) else {
        return false;
    };
    let exe = engine.exe_name.as_str();
    engines.values().any(|e| {
        e.pid != pid
            // The assignment Windows keeps is per executable, and the executable
            // is the same one whatever case the launch arrived under. An exact
            // match here would let a stop release an assignment a sibling route
            // is still playing through — the program would fall back to the
            // default while its mirrors kept playing.
            && e.exe_name.eq_ignore_ascii_case(exe)
            && e.mirrors.iter().any(|m| !m.feed_tap)
    })
}

/// The route one engine is serving right now, if it is serving one.
pub(super) fn route_of(engine: &EngineShared) -> Option<ActiveRoute> {
    // The feed tap is not a device of this route at all: it is the wire into
    // another programme (see `MirrorChannel::feed_tap`), and it never appears
    // in a device list.
    let device_mirrors: Vec<&Arc<MirrorChannel>> =
        engine.mirrors.iter().filter(|m| !m.feed_tap).collect();
    if device_mirrors.is_empty() {
        return None;
    }
    // Only the mirrors that are still in service. A mirror that failed to
    // open, or that errored later, is not a route target — but an engine with
    // none left is the held engine above, and it is reported on the primary
    // alone rather than vanishing from the list.
    let mirrors: Vec<&Arc<MirrorChannel>> = device_mirrors
        .into_iter()
        .filter(|m| m.enabled.load(Ordering::Relaxed))
        .collect();
    Some(ActiveRoute {
        pid: engine.pid,
        generation: engine.generation,
        device_ids: std::iter::once(engine.primary_device_id.clone())
            .chain(mirrors.iter().map(|m| m.device_id.clone()))
            .collect(),
        // Same order, same length: the primary heads the list and is
        // the one entry this engine cannot answer for.
        latency_ms: std::iter::once(None)
            .chain(mirrors.iter().map(|m| total_latency_ms(engine, m)))
            .collect(),
        // The third list in step: the depth each copy plays at before its own
        // delay value, which is the part of its lateness no delay setting can
        // remove — what the calibration wizard deducts and nothing else reads.
        pipeline_ms: std::iter::once(None)
            .chain(mirrors.iter().map(|m| pipeline_latency_ms(engine, m)))
            .collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::one_name_per_program;

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|name| (*name).to_string()).collect()
    }

    /// A case-insensitive dedup has to fold across the whole list, not just
    /// neighbours: `Firefox.exe` sorts between `Chrome.exe` and `chrome.exe`
    /// in byte order, so sorting before folding is what makes the two
    /// spellings adjacent.
    #[test]
    fn two_spellings_of_one_program_fold_across_another_program() {
        let folded = one_name_per_program(names(&["Chrome.exe", "Firefox.exe", "chrome.exe"]));
        assert_eq!(folded.len(), 2);
        assert!(folded
            .iter()
            .any(|name| name.eq_ignore_ascii_case("chrome.exe")));
        assert!(folded
            .iter()
            .any(|name| name.eq_ignore_ascii_case("firefox.exe")));
    }

    #[test]
    fn names_of_different_programs_are_all_kept() {
        let folded = one_name_per_program(names(&["b.exe", "A.exe", "c.exe"]));
        assert_eq!(folded.len(), 3);
        assert_eq!(folded, vec!["A.exe", "b.exe", "c.exe"]);
    }
}
