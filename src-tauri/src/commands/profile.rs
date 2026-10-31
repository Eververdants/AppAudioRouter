//! One file for everything the app remembers: export, and restore over what
//! is there. The heavy lifting is `config::profile`; this file is the seam
//! between those functions and the window — resolve the data directory, hand
//! the file walk to a blocking thread, report a path a person can click.

use tauri::{AppHandle, Manager};

use crate::config;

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
/// The running stores do not re-read — the report says so, and the interface
/// asks for a restart rather than pretending the window caught up.
#[tauri::command]
pub async fn import_profile(
    app: AppHandle,
    path: String,
) -> Result<config::profile::ImportReport, String> {
    log::info!("cmd: import_profile {path}");
    let data = data_dir(&app)?;
    tokio::task::spawn_blocking(move || {
        config::profile::import_from(&data, std::path::Path::new(&path))
    })
    .await
    .map_err(|e| e.to_string())?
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
