//! One file for everything the app remembers: export, and restore over what
//! is there. The heavy lifting is `config::profile`; this file is the seam
//! between those functions and the window — resolve the data directory, hand
//! the file walk to a blocking thread, report a path a person can click.

use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::config;

/// How long the window has to show the import's answer before the process
/// restarts to apply it.
///
/// Import replaces every remembered file at once, but the running stores still
/// hold the old maps: the very next write from the window — a delay, a share,
/// a level — would publish one of those old maps over the file just restored.
/// A note asking the user to restart is not enough, because nothing stops them
/// from changing a setting first. The restart is the only moment the two can be
/// made the same again, so the command asks for it itself. The grace exists for
/// the report: its IPC answer and its paint come first, then the restart.
const APPLY_RESTART_GRACE: Duration = Duration::from_millis(1200);

/// The data directory every remembered file lives under.
fn data_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir failed: {e}"))
}

/// Pack the remembered files and write them under `exports/`.
///
/// Returns the path, as a string: it goes straight into a log line and a toast,
/// and neither needs a PathBuf.
#[tauri::command]
pub async fn export_profile(app: AppHandle) -> Result<String, String> {
    log::info!("cmd: export_profile");
    let dir = data_dir(&app)?.join("exports");
    let data = data_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        config::profile::export_to_dir(&data, &dir).map(|p| p.display().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Restore a profile over the remembered files, backing up first.
///
/// A successful restore restarts the app once the report has been answered: the
/// running stores do not re-read, and a window left on the old memory would
/// overwrite the restored files on its next write. An import that carried no
/// file this version manages changes nothing and is not worth a restart.
#[tauri::command]
pub async fn import_profile(
    app: AppHandle,
    path: String,
) -> Result<config::profile::ImportReport, String> {
    log::info!("cmd: import_profile {path}");
    let data = data_dir(&app)?;
    let report = tokio::task::spawn_blocking(move || {
        config::profile::import_from(&data, std::path::Path::new(&path))
    })
    .await
    .map_err(|e| e.to_string())??;
    if !report.imported.is_empty() {
        // The note names the backup directory, but the restart takes the
        // window's record with it; the file log is where that path survives.
        log::info!(
            "profile restored ({} file(s)); previous state at {}; restarting in {APPLY_RESTART_GRACE:?}",
            report.imported.len(),
            report.backup_dir
        );
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(APPLY_RESTART_GRACE).await;
            app.request_restart();
        });
    }
    Ok(report)
}

/// The newest profile in `exports/`, if there is one.
///
/// Import's v0 asks for a path, and a person who just exported one has exactly
/// one place to look; the dialog that lets them reach anywhere is the part of
/// this that is still missing, and this command is what keeps the two buttons
/// honest until it lands.
#[tauri::command]
pub async fn latest_profile(app: AppHandle) -> Result<Option<String>, String> {
    log::info!("cmd: latest_profile");
    let dir = data_dir(&app)?.join("exports");
    tokio::task::spawn_blocking(move || {
        let mut entries: Vec<std::path::PathBuf> = std::fs::read_dir(&dir)
            .ok()?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| p.extension().map(|x| x == "json").unwrap_or(false))
            .collect();
        entries.sort();
        entries.pop().map(|p| p.display().to_string())
    })
    .await
    .map_err(|e| e.to_string())
}
