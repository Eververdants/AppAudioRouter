//! What is out there: devices, sessions, the apps holding windows, the icon of a
//! process, and the duplication engines this run is running.
//!
//! Every command here is a read-only enumeration, and each one hands its walk to a
//! blocking thread: the enumeration touches Core Audio (and, for an icon, the
//! process's own executable file), none of which belongs on the WebView2 main
//! thread. Nothing here is polled — the frontend asks at boot and again when
//! `audio::notifications` says the graph or a session moved.

use log::{debug, info};
use serde::Serialize;
use tauri::State;

use crate::audio;
use crate::audio::duplication::{ActiveRoute, DuplicationManager};
use crate::config::RouteRulesConfig;

/// What this Windows can carry: the build number (`winver`'s own number), the
/// two capability floors read off it — whether process loopback (the thing
/// multi-device output and feeds are built on) is available, and whether the
/// per-app routing channel is old enough to be attested — and the WebView2
/// runtime the webview itself runs on. The interface reads it once at boot and
/// says at the entry points what this machine cannot do, instead of in an
/// error card after; the diagnostics page repeats the whole line, because the
/// "which version, which webview" questions of a window that never rendered
/// are answered by exactly these figures.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OsSupport {
    /// The OS build, or `None` when the registry would not say — which is not
    /// a refusal: an unreadable build stays eligible until it fails for real.
    pub build: Option<u32>,
    pub loopback: bool,
    pub routing: bool,
    /// The WebView2 runtime version the loader reports, or `None` when it
    /// would not say. Not a capability floor — a fact about the environment
    /// the interface itself renders in.
    pub webview_version: Option<String>,
}

/// Read the platform once. No COM, no blocking walk: the build number is
/// already in memory after the first ask, and the WebView2 read is the
/// loader's one registry-level query — neither belongs on a blocking thread.
#[tauri::command]
pub fn os_support() -> OsSupport {
    let build = crate::platform::os_build();
    OsSupport {
        build,
        loopback: crate::platform::build_supports_loopback(build),
        routing: crate::platform::build_supports_routing(build),
        webview_version: tauri::webview_version().ok(),
    }
}

/// One process's executable icon, decoded to RGBA for the frontend's canvas.
///
/// The frontend asks per process it lists; the backend caches per executable,
/// so the shell's extraction is paid once and every later ask — another
/// session of the same program, the next refresh — reads the cache. Returns
/// `None` when the process is gone or its file carries no icon: the frontend
/// keeps its letter tile and asks again — first on its own bounded retries,
/// then on the next refresh, since a miss can be the ask losing a race to a
/// dying pid rather than a file that truly has no icon.
#[tauri::command]
pub async fn get_process_icon(pid: u32) -> Result<Option<audio::process_meta::IconImage>, String> {
    debug!("cmd: get_process_icon pid={pid}");
    // pid 0 is the system-sounds session and not a process to open.
    if pid == 0 {
        return Ok(None);
    }
    tokio::task::spawn_blocking(move || audio::process_meta::icon_for_process(pid))
        .await
        .map_err(|e| e.to_string())
}

/// List all active render (playback) devices.
///
/// Async so the walk runs on a blocking thread instead of the WebView2 main
/// thread, which a sync command would hold for the whole enumeration.
#[tauri::command]
pub async fn list_devices() -> Result<Vec<audio::AudioDevice>, String> {
    info!("cmd: list_devices");
    tokio::task::spawn_blocking(audio::devices::enumerate_render_devices)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// List all active audio sessions (processes with audio).
#[tauri::command]
pub async fn list_sessions(
    rules: State<'_, RouteRulesConfig>,
) -> Result<Vec<audio::AudioSession>, String> {
    info!("cmd: list_sessions");
    // A compiled snapshot of the routing rules, taken here on the command
    // thread so the enumeration never touches the config's lock; each session
    // comes back carrying the id of the rule its image path matched.
    let rules = rules.matcher();
    tokio::task::spawn_blocking(move || audio::sessions::enumerate_sessions(&rules))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// List every running app a person could name (a visible window, one entry per
/// executable), as feed-target candidates beyond the audio-session list.
///
/// Read-only and cheap; the frontend asks at boot and whenever the
/// add-destination picker opens, never on a timer.
#[tauri::command]
pub async fn list_window_apps() -> Result<Vec<audio::AudioSession>, String> {
    info!("cmd: list_window_apps");
    tokio::task::spawn_blocking(audio::sessions::enumerate_window_apps)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// Get the current system default render device.
#[tauri::command]
pub async fn get_default_device() -> Result<audio::AudioDevice, String> {
    info!("cmd: get_default_device");
    tokio::task::spawn_blocking(audio::devices::get_default_render_device)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// Recording endpoints, for the carrier picker in settings.
#[tauri::command]
pub async fn list_capture_devices() -> Result<Vec<audio::AudioDevice>, String> {
    info!("cmd: list_capture_devices");
    tokio::task::spawn_blocking(audio::devices::enumerate_capture_devices)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// Live duplication engines and their ordered device lists.
#[tauri::command]
pub fn get_active_duplications(duplications: State<'_, DuplicationManager>) -> Vec<ActiveRoute> {
    duplications.active_routes()
}
