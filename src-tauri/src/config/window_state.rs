//! The main window's remembered geometry (`window-state.json`).
//!
//! The shipped window config is a fixed size and no position: without this
//! store every launch opens at 1280×820 wherever Windows puts it, which on a
//! small screen is a window taller than the work area. This file remembers the
//! geometry the user actually left the window at — position, size and whether
//! it was maximized — and `setup` applies it while the window is still hidden,
//! so the restore is never seen as a jump.
//!
//! Three rules shape it:
//!
//! - **The maximize waits for the reveal.** Tauri maximizes through
//!   `ShowWindow(SW_MAXIMIZE)`, which *displays* a still-hidden window —
//!   calling it during setup would reveal the unstyled shell before the
//!   webview has painted. The flag is applied after the reveal instead, on
//!   the first focus (`revealMainWindow` sets focus as its last step; the
//!   pending flag is taken once, on `WindowEvent::Focused(true)`).
//! - **A restore that cannot be seen is not applied.** The saved rectangle is
//!   checked against the monitors that exist *now*: a monitor that was
//!   unplugged or a resolution that went down pulls the geometry back onto the
//!   monitor it overlaps most, and a rectangle overlapping none is dropped in
//!   favour of the shipped default. The arithmetic is [`clamp_to_monitors`],
//!   pure and unit-tested without a machine.
//! - **Saving is event-driven, never on a timer.** `Moved`/`Resized` update an
//!   in-memory record and schedule one debounced flush (a tokio task, like the
//!   reveal watchdog); close and the exit paths flush synchronously, so a
//!   logoff — which never reaches `CloseRequested` — still lands the last
//!   state. A minimized window is skipped: its reported geometry is the
//!   iconified `-32000` corner, not where the user left it.
//!
//! This is deliberately not [`super::profile`]'s business — the geometry is of
//! this machine, not of the tunings a profile carries — and there is no TS
//! half: nothing on the webview side reads or writes it.

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use log::warn;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, Window};

use super::file_io::{persist_json, read_or_default};

/// How long a burst of `Moved`/`Resized` events waits before the changed
/// geometry reaches the disk. One drag produces hundreds of events; the write
/// itself is a flush-to-disk ([`persist_json`]) and must not run per event,
/// while the trailing edge has to land before the user could plausibly have
/// quit.
const FLUSH_DEBOUNCE: Duration = Duration::from_millis(400);

/// One window rectangle, in **physical** pixels: what the window APIs report
/// and what the monitors are measured in, so the restore is exact on the setup
/// it was saved on and merely logical-size-shifted across a DPI change.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WindowState {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    /// Whether the window was maximized when last observed. The bounds above
    /// stay the *normal* geometry the user would return to — the maximized
    /// arrangement is Windows', not a size the user chose.
    maximized: bool,
}

/// A monitor's rectangle, in physical pixels — what [`clamp_to_monitors`]
/// checks the saved geometry against.
#[derive(Debug, Clone, Copy)]
struct MonitorRect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

/// Overlap of `monitor` and `state`, in px². i64: two i32 extents multiply
/// past i32 near the coordinate ceiling.
fn intersection_area(monitor: &MonitorRect, state: &WindowState) -> i64 {
    let left = monitor.x.max(state.x) as i64;
    let top = monitor.y.max(state.y) as i64;
    let right = (monitor.x as i64 + monitor.width as i64).min(state.x as i64 + state.width as i64);
    let bottom =
        (monitor.y as i64 + monitor.height as i64).min(state.y as i64 + state.height as i64);
    (right - left).max(0) * (bottom - top).max(0)
}

/// Pull `state` back onto the monitor it overlaps most, or `None` when it
/// overlaps none — a restore that cannot be seen is not applied, and the
/// shipped default (wherever Windows puts a fresh window) is the honest
/// answer instead. A size the monitor cannot hold is pulled down to it; a
/// position is clamped fully inside when the (possibly shrunk) window fits,
/// and pinned to the monitor's near corner when it does not.
fn clamp_to_monitors(state: WindowState, monitors: &[MonitorRect]) -> Option<WindowState> {
    if monitors.is_empty() || state.width == 0 || state.height == 0 {
        return None;
    }
    let best = monitors
        .iter()
        .copied()
        .max_by_key(|m| intersection_area(m, &state))?;
    if intersection_area(&best, &state) == 0 {
        return None;
    }
    // Size first: the window's own minimum may push the result back up — the
    // OS enforces that minimum at the window, not here — but what this
    // function produces never *adds* overflow of its own.
    let width = state.width.min(best.width).max(1);
    let height = state.height.min(best.height).max(1);
    Some(WindowState {
        x: clamp_axis(
            state.x as i64,
            best.x as i64,
            width as i64,
            best.width as i64,
        ) as i32,
        y: clamp_axis(
            state.y as i64,
            best.y as i64,
            height as i64,
            best.height as i64,
        ) as i32,
        width,
        height,
        maximized: state.maximized,
    })
}

/// One axis of the position clamp, in i64: inside the monitor when the window
/// fits it, pinned to the monitor's near edge when it does not — pinned so the
/// range arithmetic never inverts and the visible remainder is the useful
/// (title-bar) corner.
fn clamp_axis(value: i64, monitor_at: i64, size: i64, monitor_size: i64) -> i64 {
    if size >= monitor_size {
        return monitor_at;
    }
    value.clamp(monitor_at, monitor_at + monitor_size - size)
}

/// Manages the window-state file (interior mutability for Tauri State).
pub struct WindowStateConfig {
    inner: Mutex<WindowStateInner>,
}

struct WindowStateInner {
    /// Where the file lives. `None` when `app_data_dir` could not be resolved
    /// — the session then runs without persistence rather than without a
    /// window, the same trade [`super::file_io`] makes for every other store.
    path: Option<PathBuf>,
    /// The last geometry observed, seeded from the file at load. `None` until
    /// the user has actually moved or resized the window once.
    saved: Option<WindowState>,
    /// Whether `saved` has changed since the last write.
    dirty: bool,
    /// Set when a restore found the window was maximized; taken by the first
    /// focus after startup (see the module docs — the maximize itself waits
    /// for the reveal).
    pending_maximize: bool,
}

impl WindowStateConfig {
    /// Load the remembered geometry. Never fails the app: a file that cannot
    /// be read or parsed is one warning and no state, exactly like every other
    /// config store.
    pub fn load(app_handle: &AppHandle) -> Self {
        let path = app_handle
            .path()
            .app_data_dir()
            .map(|dir| dir.join("window-state.json"))
            .map_err(|e| format!("app_data_dir failed: {e}"));
        let saved = path
            .as_ref()
            .ok()
            .map(|path| read_or_default::<Option<WindowState>>(path))
            .unwrap_or_else(|| {
                warn!("no app data dir for the window state; this session runs without it");
                None
            });
        Self {
            inner: Mutex::new(WindowStateInner {
                path: path.ok(),
                saved,
                dirty: false,
                pending_maximize: false,
            }),
        }
    }

    /// Records the window's current geometry. Called from `Moved`/`Resized` —
    /// cheap per event, with the flush to disk scheduled separately.
    pub fn observe(&self, window: &Window) {
        let mut inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        // A minimized window reports the iconified geometry (the -32000
        // corner), which is not where the user left it — keep the last real
        // observation instead.
        if window.is_minimized().unwrap_or(true) {
            return;
        }
        let Ok(position) = window.outer_position() else {
            return;
        };
        let Ok(size) = window.outer_size() else {
            return;
        };
        let maximized = window.is_maximized().unwrap_or(false);
        if maximized {
            // The maximized arrangement is not a geometry worth remembering;
            // the flag alone moves, and only once.
            match &mut inner.saved {
                Some(state) if !state.maximized => {
                    state.maximized = true;
                    inner.dirty = true;
                }
                _ => {}
            }
        } else {
            let next = WindowState {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
                maximized: false,
            };
            if inner.saved != Some(next) {
                inner.saved = Some(next);
                inner.dirty = true;
            }
        }
    }

    /// Applies the remembered geometry to the still-hidden window.
    ///
    /// The bounds are applied here because the window is created hidden and
    /// revealed by the webview later: restoring into an invisible window is
    /// never seen as a jump. The maximize is *not* applied here — see the
    /// module docs — it parks on [`Self::take_pending_maximize`] for the first
    /// focus after the reveal.
    pub fn restore_into(&self, window: &WebviewWindow) {
        let Some(state) = self
            .inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .saved
        else {
            return;
        };
        // The maximize flag is independent of the geometry. A hand-edited or
        // older record can name a maximized window without usable bounds; the
        // shipped size is fine, but the window must still come back maximized
        // on its first focus.
        if state.width == 0 || state.height == 0 {
            self.inner
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .pending_maximize = state.maximized;
            return;
        }
        let monitors = match window.available_monitors() {
            Ok(list) => list
                .iter()
                .map(|m| MonitorRect {
                    x: m.position().x,
                    y: m.position().y,
                    width: m.size().width,
                    height: m.size().height,
                })
                .collect::<Vec<_>>(),
            Err(e) => {
                warn!("could not list the monitors to restore the window against: {e}");
                return;
            }
        };
        match clamp_to_monitors(state, &monitors) {
            Some(clamped) => {
                if let Err(e) = window.set_size(PhysicalSize::new(clamped.width, clamped.height)) {
                    warn!("could not restore the window size: {e}");
                }
                if let Err(e) = window.set_position(PhysicalPosition::new(clamped.x, clamped.y)) {
                    warn!("could not restore the window position: {e}");
                }
            }
            None => log::info!(
                "the remembered window bounds overlap no monitor; keeping the shipped default"
            ),
        }
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .pending_maximize = state.maximized;
    }

    /// Whether the restored window should maximize once revealed. Taken once:
    /// later focus events are the user's, not the restore's.
    pub fn take_pending_maximize(&self) -> bool {
        std::mem::take(
            &mut self
                .inner
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .pending_maximize,
        )
    }

    /// Schedules one debounced flush. Every `Moved`/`Resized` event calls
    /// this; the tasks all sleep the same short debounce and the first one
    /// awake writes while the rest find nothing dirty, so a burst of events
    /// is one write.
    pub fn schedule_flush(&self, app: &AppHandle) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(FLUSH_DEBOUNCE).await;
            if let Some(store) = app.try_state::<WindowStateConfig>() {
                store.flush_now();
            }
        });
    }

    /// Writes the remembered geometry when it has changed since the last
    /// write. Safe to call any number of times, from any thread: the debounced
    /// flushes, the close handler and the exit path all funnel here, and the
    /// dirty flag makes every call after the first a no-op.
    pub fn flush_now(&self) {
        let mut inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if !inner.dirty {
            return;
        }
        let Some(path) = inner.path.as_deref() else {
            inner.dirty = false;
            return;
        };
        let Some(state) = inner.saved else {
            inner.dirty = false;
            return;
        };
        if let Err(e) = persist_json(path, &state) {
            // Keep the dirty flag so a later flush retries; the file keeps
            // the last good geometry meanwhile.
            warn!("could not persist the window state: {e}");
            return;
        }
        inner.dirty = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PRIMARY: MonitorRect = MonitorRect {
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
    };
    /// A monitor sitting to the left of the primary, the classic negative-x
    /// secondary screen.
    const LEFT_OF_PRIMARY: MonitorRect = MonitorRect {
        x: -1920,
        y: 0,
        width: 1920,
        height: 1080,
    };
    /// A monitor to the right, abutting the primary's right edge.
    const RIGHT_OF_PRIMARY: MonitorRect = MonitorRect {
        x: 1920,
        y: 0,
        width: 1920,
        height: 1080,
    };
    const SMALL: MonitorRect = MonitorRect {
        x: 0,
        y: 0,
        width: 1366,
        height: 768,
    };

    fn state(x: i32, y: i32, width: u32, height: u32) -> WindowState {
        WindowState {
            x,
            y,
            width,
            height,
            maximized: false,
        }
    }

    #[test]
    fn a_fitting_state_is_left_alone() {
        assert_eq!(
            clamp_to_monitors(state(100, 100, 800, 600), &[PRIMARY]),
            Some(state(100, 100, 800, 600))
        );
    }

    #[test]
    fn a_window_hanging_off_the_right_edge_is_pulled_back() {
        // Overlaps the primary by 120 px: the restore pulls the whole window
        // back inside instead of leaving a sliver reachable.
        assert_eq!(
            clamp_to_monitors(state(1800, 100, 800, 600), &[PRIMARY]),
            Some(state(1120, 100, 800, 600))
        );
    }

    #[test]
    fn a_window_on_a_left_hand_monitor_keeps_its_negative_coordinates() {
        assert_eq!(
            clamp_to_monitors(state(-1800, 100, 800, 600), &[LEFT_OF_PRIMARY, PRIMARY]),
            Some(state(-1800, 100, 800, 600))
        );
    }

    #[test]
    fn the_monitor_with_the_largest_overlap_wins() {
        // The window straddles the seam; the right monitor holds the larger
        // half, so it is pulled onto that one, not held half-and-half.
        assert_eq!(
            clamp_to_monitors(state(1600, 100, 800, 600), &[PRIMARY, RIGHT_OF_PRIMARY]),
            Some(state(1920, 100, 800, 600))
        );
    }

    #[test]
    fn a_window_larger_than_its_monitor_is_pulled_down_and_pinned() {
        // The resolution went down while the window was away: the size is
        // pulled down to the monitor and the position pinned to its corner —
        // the window's own minimum may push the size back up at the window,
        // but nothing here adds overflow of its own.
        assert_eq!(
            clamp_to_monitors(state(300, 200, 2560, 1440), &[SMALL]),
            Some(state(0, 0, 1366, 768))
        );
    }

    #[test]
    fn a_state_overlapping_no_monitor_is_dropped() {
        // The monitor the window lived on is unplugged: the shipped default
        // wins over a rectangle nobody can see.
        assert_eq!(
            clamp_to_monitors(state(5000, 100, 800, 600), &[PRIMARY]),
            None
        );
    }

    #[test]
    fn an_empty_monitor_list_is_not_a_restore() {
        assert_eq!(clamp_to_monitors(state(0, 0, 100, 100), &[]), None);
    }

    #[test]
    fn a_degenerate_size_is_not_a_restore() {
        assert_eq!(clamp_to_monitors(state(0, 0, 0, 600), &[PRIMARY]), None);
        assert_eq!(clamp_to_monitors(state(0, 0, 800, 0), &[PRIMARY]), None);
    }

    #[test]
    fn the_maximized_flag_survives_the_clamp() {
        let mut maximized = state(5000, 100, 800, 600);
        maximized.maximized = true;
        // No monitor overlap: dropped whole. On a fitting monitor: kept.
        assert_eq!(clamp_to_monitors(maximized, &[PRIMARY]), None);
        assert_eq!(
            clamp_to_monitors(state(100, 100, 800, 600).with_maximized(), &[PRIMARY]),
            Some(state(100, 100, 800, 600).with_maximized())
        );
    }

    impl WindowState {
        fn with_maximized(mut self) -> Self {
            self.maximized = true;
            self
        }
    }

    #[test]
    fn the_file_holds_one_nullable_record() {
        // The whole record round-trips.
        let saved: Option<WindowState> =
            serde_json::from_str(r#"{"x":100,"y":50,"width":1280,"height":820,"maximized":true}"#)
                .unwrap();
        assert_eq!(saved, Some(state(100, 50, 1280, 820).with_maximized()));
        // An absent record is a first run.
        let none: Option<WindowState> = serde_json::from_str("null").unwrap();
        assert_eq!(none, None);
        // A record of another shape is refused, not half-loaded: the file on
        // disk stays as it is and `read_or_default` says so in the log.
        assert!(serde_json::from_str::<Option<WindowState>>(r#"{"x":1}"#).is_err());
    }
}
