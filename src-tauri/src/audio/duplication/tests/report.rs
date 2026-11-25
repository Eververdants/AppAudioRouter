//! What the engine report says: the devices a route is serving, the held
//! engine that lost every copy, and the tap-only engine that is no route at
//! all. This is the picture the frontend's reconciliation rebuilds the board
//! from, so its shape is the difference between a stoppable route and a pin
//! nothing on screen can reach.

use std::sync::atomic::Ordering;

use crate::audio::duplication::inventory::route_of;

use super::builders::{engine, tap_engine};

#[test]
fn a_route_lists_the_primary_then_the_copies_in_order() {
    let mut shared = engine(&[0, 40], 0, true);
    shared.generation = 3;
    // One endpoint has reported its own latency, the other has not: the
    // unmeasured one answers `None`, never zero.
    shared.mirrors[0]
        .stream_latency_ms
        .store(150, Ordering::Relaxed);

    let route = route_of(&shared).expect("an engine with copies is a route");

    assert_eq!(route.pid, 1);
    assert_eq!(route.generation, 3);
    assert_eq!(route.device_ids, vec!["primary", "device-0", "device-40"]);
    assert_eq!(route.latency_ms.len(), route.device_ids.len());
    // The primary heads both lists and is the one entry this engine cannot
    // answer for: Windows plays it, so there is no stream of ours to ask.
    assert_eq!(route.latency_ms[0], None);
    assert_eq!(route.latency_ms[1], Some(250));
    assert_eq!(route.latency_ms[2], None);
    // The third list walks in step with the other two: the same `None` where
    // the endpoint never measured, and the pipeline depth without the delay
    // where it did. This copy's delay sits on the group minimum, so nothing of
    // its lateness is removable and the two readings agree.
    assert_eq!(route.pipeline_ms.len(), route.device_ids.len());
    assert_eq!(route.pipeline_ms[0], None);
    assert_eq!(route.pipeline_ms[1], Some(250));
    assert_eq!(route.pipeline_ms[2], None);
}

#[test]
fn the_pipeline_list_excludes_what_the_delay_feature_adds() {
    // The calibration wizard deducts the pipeline from what it measured, so
    // the delay a route already carries must not be inside the number it
    // deducts: two copies differing only in delay report the same pipeline
    // depth, and only the total report splits them.
    let shared = engine(&[0, 250], 0, true);
    for mirror in &shared.mirrors {
        mirror.stream_latency_ms.store(10, Ordering::Relaxed);
    }

    let route = route_of(&shared).expect("an engine with copies is a route");

    assert_eq!(route.pipeline_ms, vec![None, Some(110), Some(110)]);
    assert_eq!(route.latency_ms, vec![None, Some(110), Some(360)]);
}

#[test]
fn an_engine_that_lost_every_copy_is_reported_on_the_primary_alone() {
    // The hold exists so that a stopped-looking route does not take the
    // still-playing primary off the board — and the report is what the board
    // is rebuilt from. An engine that vanished from this list would take its
    // badge with it and leave the per-app assignment unreachable, which is
    // the dead end the release lifecycle exists to close. The failed copies
    // are not named: a device producing nothing has no dot and no pulse.
    let shared = engine(&[0, 40], 0, true);
    for mirror in &shared.mirrors {
        mirror.enabled.store(false, Ordering::Relaxed);
    }

    let route = route_of(&shared).expect("a held engine is still a route");

    assert_eq!(route.device_ids, vec!["primary"]);
    assert_eq!(route.latency_ms, vec![None]);
}

#[test]
fn a_still_served_copy_keeps_its_place_after_a_sibling_failed() {
    // One copy errored, the other is fine: the route is primary + the living
    // copy, and the failed one is gone from the middle of the list rather
    // than reported as a device that produces nothing.
    let shared = engine(&[0, 40], 0, true);
    shared.mirrors[0].enabled.store(false, Ordering::Relaxed);

    let route = route_of(&shared).expect("one copy left standing is a route");

    assert_eq!(route.device_ids, vec!["primary", "device-40"]);
    assert_eq!(route.latency_ms.len(), 2);
}

#[test]
fn an_engine_that_only_carries_a_tap_is_no_route() {
    let shared = tap_engine();

    assert!(route_of(&shared).is_none());
}

/// A feed tap is an additional path, not a device route: a tap-only engine of
/// the same executable must not hold the render endpoint after the route stops
/// (the program would stay pinned to the old primary device), while a second
/// real route of the same executable must.
#[test]
fn a_tap_only_sibling_does_not_hold_the_programs_assignment() {
    use std::collections::HashMap;
    use std::sync::Arc;

    use crate::audio::duplication::inventory::exe_duplicated_elsewhere_in;
    use crate::audio::duplication::shared::EngineShared;

    let mut route = engine(&[0], 0, true);
    route.pid = 10;
    route.exe_name = "browser.exe".to_string();
    let mut tap = tap_engine();
    tap.pid = 11;
    tap.exe_name = "browser.exe".to_string();

    let mut engines: HashMap<u32, Arc<EngineShared>> = HashMap::new();
    engines.insert(10, Arc::new(route));
    engines.insert(11, Arc::new(tap));

    // The tap-only sibling carries no device route, so the stop at 10 may
    // release the per-app assignment.
    assert!(!exe_duplicated_elsewhere_in(&engines, 10));

    // A second real route of the same executable does hold it.
    let mut sibling = engine(&[0], 0, true);
    sibling.pid = 12;
    sibling.exe_name = "browser.exe".to_string();
    engines.insert(12, Arc::new(sibling));
    assert!(exe_duplicated_elsewhere_in(&engines, 10));
}

/// The assignment Windows keeps is per executable, and an executable is the
/// same program whatever case its launch reported. Matched exactly, a stop
/// would release the assignment a sibling route is still playing through —
/// the sibling falls back to the default while its copies keep playing.
#[test]
fn a_sibling_spelled_with_another_case_still_holds_the_assignment() {
    use std::collections::HashMap;
    use std::sync::Arc;

    use crate::audio::duplication::inventory::exe_duplicated_elsewhere_in;
    use crate::audio::duplication::shared::EngineShared;

    let mut first = engine(&[0], 0, true);
    first.pid = 20;
    first.exe_name = "Browser.exe".to_string();
    let mut second = engine(&[0], 0, true);
    second.pid = 21;
    second.exe_name = "browser.exe".to_string();

    let mut engines: HashMap<u32, Arc<EngineShared>> = HashMap::new();
    engines.insert(20, Arc::new(first));
    engines.insert(21, Arc::new(second));

    assert!(exe_duplicated_elsewhere_in(&engines, 20));
    assert!(exe_duplicated_elsewhere_in(&engines, 21));
}
