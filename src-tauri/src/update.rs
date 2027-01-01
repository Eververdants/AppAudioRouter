//! Auto-update: the check, the download, and the debt paid before the
//! installer takes the process away.
//!
//! Driven from **Rust only**. The official plugin is registered for the two
//! things that cannot be hand-written — verifying a signed package, and handing
//! the installer to Windows with the `/ARGS` that bring a logon-start app back
//! silently — while the commands below are the same IPC surface every other
//! part of the window uses. That choice is what keeps the JS plugin (and its
//! package-lockstep with the crate) and a capability entry out of the project.
//!
//! ⚠️ **The installer ends this process with `std::process::exit(0)`**, not
//! through the event loop: `RunEvent::ExitRequested` and `RunEvent::Exit` never
//! arrive, so `main.rs`'s `on_run_event` never runs and none of its cleanup
//! happens. Everything that exit path hands back is therefore handed back
//! *here*, synchronously, once the download has landed and before `install()`:
//! the per-app endpoint assignments this run wrote, the window's geometry, and
//! the sync assistant's burst. Skip it and an update leaves every routed
//! program pinned to the device this version chose — permanently, because the
//! version that wrote the assignment is gone with the process. This is the one
//! rule to keep when touching this file.

use log::info;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

/// What a check answers when the endpoint announces something newer.
#[derive(serde::Serialize)]
pub struct UpdateInfo {
    pub version: String,
    /// The release body's notes, as written by the release workflow.
    pub notes: Option<String>,
}

/// Download progress in bytes. `total` is what the server declared; GitHub
/// always declares it, so the window can say a percentage instead of a count.
#[derive(Clone, serde::Serialize)]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
}

/// One event for the whole download; the window reads it while the bar moves.
const PROGRESS_EVENT: &str = "update-progress";

/// How much has to land between two progress events when the server declared
/// no length — a quarter of a megabyte keeps a slow link from looking frozen
/// without one event per chunk.
const UNMEASURED_STEP: u64 = 262_144;

/// Asks the configured endpoint whether there is a newer version.
///
/// A check that cannot reach the endpoint is an **error**, not "no update": the
/// two read completely differently on screen, and only the caller knows which
/// sentence the moment deserves. `Ok(None)` means the endpoint answered and
/// this is the newest version there is.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    info!("cmd: update_check");
    let updater = app
        .updater()
        .map_err(|e| format!("the updater is not usable: {e}"))?;
    let update = updater.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|update| UpdateInfo {
        version: update.version,
        notes: update.body,
    }))
}

/// Downloads the announced update, hands this run's debts back, and starts the
/// installer.
///
/// Does not return on success: the installer is spawned and the process is
/// ended (`process::exit(0)`), then the installer relaunches it with the same
/// arguments this one had — `/ARGS` carries them, so a logon-start launch comes
/// back as one. An `Err` means the installer never started: this process is
/// still alive and the window reports what the backend said.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    info!("cmd: update_install");
    let updater = app
        .updater()
        .map_err(|e| format!("the updater is not usable: {e}"))?;
    // Checked again rather than carried over from `update_check`: the two
    // commands are independent, and a package is only ever installed from the
    // URL and signature this check just read.
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Err("the endpoint announces nothing newer than this build".to_string());
    };

    let mut downloaded: u64 = 0;
    let mut reported: u64 = 0;
    let mut percent: i64 = -1;
    let progress = app.clone();
    let version = update.version.clone();
    info!("downloading update {version}");
    let bytes = update
        .download(
            move |chunk, total| {
                downloaded += chunk as u64;
                // One event per whole percent when the length is known, and
                // one per `UNMEASURED_STEP` when it is not — the callback runs
                // once per chunk, and a hundred small events a second is a
                // paint nobody reads.
                let next = match total {
                    Some(total) if total > 0 => (downloaded * 100 / total) as i64,
                    _ => -1,
                };
                let due = if next >= 0 {
                    next != percent
                } else {
                    downloaded - reported >= UNMEASURED_STEP
                };
                if due {
                    percent = next;
                    reported = downloaded;
                    let _ = progress.emit(PROGRESS_EVENT, UpdateProgress { downloaded, total });
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;

    // The installer closes this process the moment it starts, so the whole
    // exit debt is paid now — see the module comment. Order is `main.rs`'s:
    // the burst first (it is one atomic store), then the geometry, then the
    // endpoints and session volumes, which is the slow half and the one that
    // must never be skipped.
    info!(
        "update {version} downloaded; handing back endpoints and volume before the installer runs"
    );
    crate::end_any_calibration(&app);
    crate::flush_window_state(&app);
    crate::release_pinned_routes(&app);

    update.install(&bytes).map_err(|e| {
        format!("the installer did not start: {e}; this run had already handed its endpoints back")
    })
}
