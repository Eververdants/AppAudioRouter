// Prevents an extra console window on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod autostart;
mod commands;
mod config;
mod install;
mod logging;
mod platform;
mod single_instance;
mod tray;
mod update;

use std::time::Duration;

use tauri::{AppHandle, Manager, WindowEvent};

/// How long to wait for the frontend to reveal the window before forcing it.
const REVEAL_FALLBACK: Duration = Duration::from_secs(5);

/// How long a shutdown waits for the audio service to hand the endpoint
/// assignments this run wrote back to the system default.
///
/// One window covers both halves of that: the clear, and the fallback write for
/// whatever refused it. A refused clear is not rare enough to leave out — a
/// Bluetooth endpoint tearing down while AudioSrv is busy is exactly the moment
/// it happens — and the state it leaves is the one a user reads as this app
/// having taken their program's output away. Bounded all the same: a shutdown
/// must never hang on the audio service.
const RELEASE_ON_EXIT_TIMEOUT: Duration = Duration::from_millis(2500);

fn main() {
    // Logging first: the banner names the version and the build, and every
    // later line — including a setup failure — lands in the file it opens.
    // The filter is `warn` in release so per-session/device enumeration (which
    // dumps window titles and endpoint ids) never lands in a shipped log file;
    // debug builds stay at `info`. Override with RUST_LOG=app_audio_router=debug.
    // The file, the rotation bound and the always-on startup trace are
    // `logging.rs`'s to explain.
    let context = tauri::generate_context!();
    let version = context.package_info().version.to_string();
    logging::init(
        &version,
        platform::os_build(),
        autostart::is_silent_launch(),
        context.config().identifier.as_str(),
    );
    let startup_notice = install::StartupNoticeState::for_launch(
        context.config().identifier.as_str(),
        version.as_str(),
    );

    match tauri::Builder::default()
        // The updater plugin only for what cannot be hand-written (a signed
        // package's verification, and the installer hand-off that carries this
        // app's launch arguments back into the next version). Its config lives
        // under `plugins.updater` in `tauri.conf.json`; the commands that drive
        // it — and the cleanup an update owes before the installer closes this
        // process — are in `update.rs`. It is never called from the webview,
        // so it adds no capability entry.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            // Before anything else: two instances would race on the config files
            // and the audio devices, and every later step assumes it owns both.
            // A second launch lands in `acquire`'s `None` branch — it has already
            // asked the running instance to show its window — and exits quietly.
            let Some(guard) = single_instance::acquire(app.handle().clone()) else {
                // The one breadcrumb this arm gets: a log that ends here says
                // the launch lost the mutex race and left, before anything was
                // touched.
                logging::breadcrumb(
                    "another instance holds the single-instance mutex; this launch exits",
                );
                // `exit` lives on the handle, not on `App` itself.
                app.handle().exit(0);
                return Ok(());
            };
            app.manage(guard);

            let route_config = config::RouteConfig::load(app.handle())
                .map_err(|e| setup_failed("the route memory", e))?;
            app.manage(route_config);
            let delays = config::DelayConfig::load(app.handle())
                .map_err(|e| setup_failed("the device delays", e))?;
            let delays = std::sync::Arc::new(delays);
            app.manage(delays.clone());
            let volumes = config::VolumeConfig::load(app.handle())
                .map_err(|e| setup_failed("the device volumes", e))?;
            let volumes = std::sync::Arc::new(volumes);
            app.manage(volumes.clone());
            let sources = config::SourceVolumeConfig::load(app.handle())
                .map_err(|e| setup_failed("the source levels", e))?;
            let sources = std::sync::Arc::new(sources);
            app.manage(sources.clone());
            let primary_volumes = config::PrimaryVolumeConfig::load(app.handle())
                .map_err(|e| setup_failed("the primary volumes", e))?;
            let primary_volumes = std::sync::Arc::new(primary_volumes);
            app.manage(primary_volumes.clone());
            // The "send into" rules and the loopback pair that carries them.
            let feeds = config::FeedConfig::load(app.handle())
                .map_err(|e| setup_failed("the feed rules", e))?;
            app.manage(feeds);
            let feed_carrier = config::FeedCarrierConfig::load(app.handle())
                .map_err(|e| setup_failed("the feed carrier", e))?;
            app.manage(feed_carrier);
            // The path-pattern routing rules: matched against every enumerated
            // executable's image path (which stays inside Rust), resolved into
            // routes by the frontend's restore pass.
            let route_rules = config::RouteRulesConfig::load(app.handle())
                .map_err(|e| setup_failed("the route rules", e))?;
            app.manage(route_rules);
            let settings = config::AppSettings::load(app.handle())
                .map_err(|e| setup_failed("the app settings", e))?;
            app.manage(settings);
            // The window's remembered geometry. The restore runs before the
            // store is managed, so the events its own writes fire find no
            // state to update — a restore is not a change worth recording.
            // It is applied while the window is still hidden (`"visible":
            // false` in the shipped config; the reveal waits for the
            // webview's first frame), so the restore is never seen as a
            // jump. The maximize, if the window was maximized when last
            // seen, waits for the first focus after the reveal — see the
            // `Focused` arm.
            let window_state = config::WindowStateConfig::load(app.handle());
            if let Some(window) = app.get_webview_window("main") {
                window_state.restore_into(&window);
            }
            app.manage(window_state);
            // What each program's audio is measuring at. Every engine writes its
            // own program's level here and reads the others' from it, which is
            // what makes one program's level comparable with another's.
            let levels = std::sync::Arc::new(audio::levels::SourceLevels::new());
            app.manage(levels.clone());
            app.manage(audio::duplication::DuplicationManager::new(
                delays,
                volumes,
                sources,
                primary_volumes,
                levels,
            ));
            // Every per-app endpoint assignment this app writes is written down
            // here, so it can be taken back on stop and on quit: Windows keeps
            // the assignment after this process is gone, and a program left
            // pinned ignores the device the user picks afterwards.
            app.manage(audio::routing::PinnedRoutes::new());
            // The sync assistant's players (beat train + audition): one run at a time,
            // cancellable, and shared so the two can never sound at once.
            app.manage(audio::calibration::CalibrationState::default());
            // The sync assistant's audition table: which device is held back by
            // how much while the pulse train plays. The run gate above covers
            // the sound itself, so a train and an audition can never overlap.
            app.manage(audio::calibration::audition::AuditionState::default());
            // Whether this is a first run or an update, and therefore whether the
            // window should say something about assignments an older version may
            // have left behind.
            app.manage(startup_notice);

            // The window is a control panel; the tray is what keeps the app
            // reachable while it steers audio in the background. Losing it is
            // fatal on purpose: without the tray a hidden app has no way back
            // in and no way out, and an app that cannot be quit keeps its
            // assignments pinned until the process is killed.
            tray::build(app.handle()).map_err(|e| setup_failed("the tray", e))?;
            autostart::repair_if_drifted();
            audio::notifications::start(app.handle().clone());

            let silent = autostart::is_silent_launch();
            spawn_reveal_watchdog(app.handle().clone(), silent);
            // The last startup breadcrumb carries the one figure the webview
            // side cannot report for itself: the runtime the page is about to
            // load on. A log that ends here says setup finished and the page
            // never came up — the white screen's own signature.
            let webview = tauri::webview_version().unwrap_or_else(|_| "unreadable".to_string());
            logging::breadcrumb(&format!("setup complete · webview {webview}"));
            Ok(())
        })
        .on_window_event(|window, event| {
            // Three things happen here, and all are things the page cannot be
            // trusted with: the close button's meaning, a burst that must not
            // outlive the window it was measured in, and the window's own
            // geometry — recorded as it happens and restored while nobody is
            // looking (see `config/window_state.rs`).
            //
            // This cannot swallow a real quit: the tray's Quit goes through
            // `RunEvent::ExitRequested` and never closes a window, so the only
            // `CloseRequested` here is the user's ✕.
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    // Whatever the ✕ means for the window, the assistant must
                    // not go on sounding into a window that is gone or hidden.
                    // `Destroyed` covers the real close a moment later and the
                    // hide arm below used to cover the tray case, but neither is
                    // guaranteed: a hide can fail, and a destroy event can be
                    // lost with the run still playing. One call here covers both
                    // and is harmless twice — a second cancel finds nothing.
                    end_any_calibration(window.app_handle());
                    // The close button is the one gesture that could take the
                    // running duplications down with it, so honour the preference
                    // before quitting.
                    if window.label() == "main" {
                        // `try_state` rather than `state`: the window is created
                        // before `setup` has managed the settings, and a missing
                        // state would panic inside the close handler. With no
                        // setting to read the preference keeps its default, which is
                        // a close that really closes.
                        let hide = window
                            .app_handle()
                            .try_state::<config::AppSettings>()
                            .is_some_and(|settings| settings.close_to_tray());
                        // The last geometry before the window goes away or
                        // hides: the debounced flush may still be sleeping,
                        // and a hide-to-tray window is not closed enough for
                        // the exit path to be the next writer.
                        if let Some(store) =
                            window.app_handle().try_state::<config::WindowStateConfig>()
                        {
                            store.observe(window);
                            store.flush_now();
                        }
                        if hide {
                            api.prevent_close();
                            if let Err(e) = window.hide() {
                                log::warn!("could not hide the window to the tray: {e}");
                            }
                        }
                    }
                }
                // The geometry the window is at, as it gets there. The
                // startup restore runs before this store is managed, so its
                // own writes find nothing to update; the store's dedup keeps
                // the identical-value storms (a DPI change, a maximize
                // cycle) from being writes at all.
                WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                    if window.label() == "main" {
                        if let Some(store) =
                            window.app_handle().try_state::<config::WindowStateConfig>()
                        {
                            store.observe(window);
                            store.schedule_flush(window.app_handle());
                        }
                    }
                }
                // The remembered maximize lands here, not in `setup`: Tauri
                // maximizes through `ShowWindow(SW_MAXIMIZE)`, which displays
                // a still-hidden window — applying it during setup would
                // reveal the unstyled shell before the webview has painted.
                // The reveal sets focus as its last step, so the first focus
                // is the moment the window is actually on screen; the flag is
                // taken once, and every focus after it is the user's.
                WindowEvent::Focused(focused) => {
                    if *focused && window.label() == "main" {
                        if let Some(store) =
                            window.app_handle().try_state::<config::WindowStateConfig>()
                        {
                            if store.take_pending_maximize() {
                                if let Err(e) = window.maximize() {
                                    log::warn!("could not restore the maximized window: {e}");
                                }
                            }
                        }
                    }
                }
                WindowEvent::Destroyed => {
                    // The other way a window stops being looked at, including a
                    // webview that went down with the run still playing.
                    end_any_calibration(window.app_handle());
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::diagnostics::diagnose_path,
            commands::diagnostics::export_diagnosis,
            commands::profile::export_profile,
            commands::profile::import_profile,
            commands::profile::latest_profile,
            commands::discovery::list_devices,
            commands::discovery::list_sessions,
            commands::discovery::list_window_apps,
            commands::discovery::get_process_icon,
            commands::discovery::get_default_device,
            commands::routes::apply_route,
            commands::routes::stop_route,
            commands::release::reset_pinned_endpoints,
            commands::memory::forget_previous_settings,
            commands::release::release_stale_routes,
            commands::discovery::get_active_duplications,
            commands::discovery::os_support,
            commands::tuning::set_device_delay,
            commands::tuning::get_device_delays,
            commands::calibration::calibration_start,
            commands::calibration::calibration_cancel,
            commands::calibration::calibration_clock,
            commands::audition::audition_start,
            commands::audition::audition_set_delay,
            commands::audition::audition_stop,
            commands::memory::get_remembered_routes,
            commands::memory::clear_route,
            commands::memory::get_route_rules,
            commands::memory::save_route_rule,
            commands::memory::delete_route_rule,
            commands::tuning::set_device_volume,
            commands::tuning::get_device_volumes,
            commands::tuning::set_route_volume,
            commands::tuning::get_route_volumes,
            commands::tuning::set_primary_volume,
            commands::tuning::get_primary_volumes,
            commands::tuning::set_source_volume,
            commands::tuning::get_source_volumes,
            commands::tuning::align_source_levels,
            commands::shell::get_close_to_tray,
            commands::shell::set_close_to_tray,
            commands::shell::get_autostart,
            commands::shell::set_autostart,
            commands::shell::is_silent_launch,
            commands::shell::set_tray_labels,
            commands::shell::get_startup_notice,
            commands::shell::ack_startup_notice,
            commands::discovery::list_capture_devices,
            commands::feeds::get_feed_carrier,
            commands::feeds::set_feed_carrier,
            commands::feeds::list_feeds,
            commands::feeds::set_feed_target,
            commands::feeds::remove_feed_target,
            commands::shell::open_carrier_download,
            commands::shell::open_help_page,
            commands::shell::reveal_in_explorer,
            update::update_check,
            update::update_install,
        ])
        .build(context)
    {
        // A release build is a `windows_subsystem` binary, so a panic here would
        // leave no trace at all and the user would only see that double clicking
        // did nothing. Say why in the log instead, and stop. Nothing is pinned
        // this early, so no release path is skipped by coming back here.
        Ok(app) => app.run(on_run_event),
        Err(e) => {
            log::error!("could not build the application: {e}");
        }
    }
}

/// Turns a startup failure into a logged one before handing it to Tauri.
///
/// Tauri panics when `setup` returns `Err`, and a release build has no console
/// to panic into: without this the app simply refuses to start and nothing ever
/// says why. Every failure reported here happens before any endpoint has been
/// written, so the missing `RunEvent::ExitRequested` costs nothing.
fn setup_failed(stage: &str, e: impl std::fmt::Display) -> Box<dyn std::error::Error> {
    log::error!("startup failed at {stage}: {e}");
    Box::new(std::io::Error::other(format!("{stage}: {e}")))
}

/// The cleanup every way out of this app has to pass through.
///
/// Both halves of the debt are handed back here — the per-app endpoint
/// assignments this run wrote, and the session volumes its engines claimed —
/// because both outlive the process if they are not.
///
/// `ExitRequested` covers the tray's Quit and the destruction of the last
/// window. `Exit` is matched as well, and that is not a duplicate: a Windows
/// logoff or shutdown never reaches `ExitRequested` at all (the event loop is
/// destroyed straight away), so an app started at logon and killed by signing
/// out would leave every routed program pinned to the device this app chose.
/// The two registers are *taken*, not read, so whichever event arrives second
/// finds nothing left to do and returns without touching the audio service.
fn on_run_event(app: &AppHandle, event: tauri::RunEvent) {
    match event {
        tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => {
            // The tone player first, because it is one atomic store and the burst
            // would otherwise keep the last fraction of a second of a measurement
            // nobody is taking any more. It is never joined: the pump ends itself
            // within one backstop interval, and the process out-ranking it is the
            // same rule that keeps the audio service from holding the exit open.
            end_any_calibration(app);
            flush_window_state(app);
            release_pinned_routes(app);
        }
        _ => {}
    }
}

/// End the delay wizard's burst if one is sounding, and say so if it was.
///
/// Kept off any lock and any wait: `calibration_cancel` is a store on an atomic,
/// so calling it from the event loop — or from a window event the loop is inside —
/// cannot deadlock against the player thread, which only ever reads the flag. The
/// pump then ends itself within one backstop interval.
///
/// Also the first step of the update path (`update.rs`), which is the one exit
/// that never reaches `on_run_event`.
pub(crate) fn end_any_calibration(app: &AppHandle) {
    // The audition's table goes first: the sound is stopped by the same epoch
    // below, and a set nobody can hear must not take a value from a late press.
    audio::calibration::audition::forget(app);
    if audio::calibration::cancel_live_run(app) {
        log::info!("the window cannot report it: ended the calibration burst in flight");
    }
}

/// Land the window's remembered geometry one last time.
///
/// The debounced flush covers the ordinary paths, but a logoff or shutdown
/// never reaches `CloseRequested` (the event loop is destroyed straight away),
/// and the window may already be gone by the time this runs. The store holds
/// the last observed geometry in memory — no window is needed to write it.
pub(crate) fn flush_window_state(app: &AppHandle) {
    if let Some(store) = app.try_state::<config::WindowStateConfig>() {
        store.flush_now();
    }
}

/// Release every endpoint assignment this run wrote, and give back every
/// session volume it claimed, before the app goes away.
///
/// Both are best effort with one bounded wait, on a thread of their own. The
/// endpoint release has always been guarded this way — a shutdown must never
/// hang on the audio service — and handing the loudness back is the same kind of
/// work: one device and session enumeration per engine, across the same service.
/// Left on this thread it could keep the window from closing, which is exactly
/// what the bound below exists to prevent.
///
/// The volumes go first: the endpoint release is the slower of the two, and a
/// program that keeps the device this app chose matters more than a program that
/// keeps the volume it chose.
pub(crate) fn release_pinned_routes(app: &AppHandle) {
    let Some(pins) = app.try_state::<audio::routing::PinnedRoutes>() else {
        return;
    };
    // Taken, not copied: nothing will retry once the process is gone.
    let pids = pins.take_all();
    // The loudness each engine promised to hand back, collected here so the
    // worker needs no reference to the manager — and taken once, so an engine's
    // own teardown cannot write the same value a second time.
    let restores = app
        .try_state::<audio::duplication::DuplicationManager>()
        .map(|manager| manager.take_pending_session_volume_restores())
        .unwrap_or_default();
    if pids.is_empty() && restores.is_empty() {
        return;
    }
    let outcomes = audio::routing::exit_cleanup(pids, RELEASE_ON_EXIT_TIMEOUT, move || {
        for (pid, percent) in restores {
            audio::duplication::restore_session_volume_now(pid, percent);
        }
    });
    let handed_back = outcomes
        .iter()
        .filter(|(_, outcome)| *outcome == audio::routing::ReleaseOutcome::Released)
        .count();
    // `Superseded` is neither: a newer write claimed that program's slot while
    // the release was setting itself up, so the assignment stays with it and
    // nothing here may write over it.
    let stuck: Vec<String> = outcomes
        .iter()
        .filter(|(_, outcome)| {
            matches!(
                outcome,
                audio::routing::ReleaseOutcome::StillPinned(_)
                    | audio::routing::ReleaseOutcome::Unknown
            )
        })
        .map(|(pid, _)| pid.to_string())
        .collect();
    if handed_back > 0 {
        log::info!("handed {handed_back} program(s) back to the system default on the way out");
    }
    if !stuck.is_empty() {
        log::warn!(
            "these processes still carry an endpoint assignment: {}",
            stuck.join(", ")
        );
    }
}

/// Guarantees the window eventually becomes visible.
///
/// The main window is created hidden (`"visible": false`) so the user never
/// sees the unstyled shell while the webview boots; the frontend shows it once
/// its first frame has painted. If that call never arrives — a broken bundle, a
/// missing permission — this watchdog reveals the window anyway rather than
/// leaving the app running with no visible UI.
///
/// A logon launch (`silent`) is the one case where staying invisible is the
/// point, so the watchdog stands down and the tray becomes the only way in.
///
/// Spawned on the async runtime rather than a bare thread so the task is
/// cancelled on shutdown: holding an `AppHandle` in a sleeping thread would
/// otherwise keep the process alive after the user closes the window.
fn spawn_reveal_watchdog(app: AppHandle, silent: bool) {
    tauri::async_runtime::spawn(async move {
        if silent {
            logging::breadcrumb("silent launch: the reveal watchdog stands down");
            return;
        }
        tokio::time::sleep(REVEAL_FALLBACK).await;
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        match window.is_visible() {
            Ok(false) => {
                log::warn!("frontend did not reveal the window in time; showing it now");
                let _ = window.show();
            }
            Ok(true) => {
                logging::breadcrumb("the frontend revealed the window before the watchdog fired");
            }
            // A visibility the window would not say is no verdict to record.
            Err(_) => {}
        }
    });
}
