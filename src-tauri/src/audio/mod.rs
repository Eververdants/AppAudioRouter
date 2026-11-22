//! Audio core module.
//!
//! Provides Windows Core Audio API abstractions for:
//! - Device enumeration (IMMDeviceEnumerator)
//! - Session enumeration (IAudioSessionEnumerator)
//! - Per-app default device routing (IPolicyConfigVista)

pub mod calibration;
pub mod capabilities;
pub mod devices;
pub mod duplication;
pub mod levels;
pub mod notifications;
pub mod process_meta;
pub mod render_open;
pub mod routing;
pub mod sessions;

use log::warn;
use serde::Serialize;
use thiserror::Error;
use windows::core::{w, PWSTR};
use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, RPC_E_CHANGED_MODE, STILL_ACTIVE};
use windows::Win32::Media::Audio::IMMDevice;
use windows::Win32::System::Com::{
    CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_MULTITHREADED,
};
use windows::Win32::System::Threading::{
    AvRevertMmThreadCharacteristics, AvSetMmThreadCharacteristicsW, GetExitCodeProcess,
    GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
};

/// Errors that can originate from the audio module.
#[derive(Debug, Error)]
pub enum AudioError {
    /// COM initialization failed on the calling thread.
    #[error("CoInitializeEx failed: 0x{0:08X}")]
    ComInit(i32),

    /// A Windows Core Audio API call returned a failure HRESULT.
    #[error("{0}")]
    Api(String),
}

/// Initialize COM on the calling thread for the duration of a command.
///
/// Audio work runs on threads this project owns — `spawn_blocking` workers for
/// the enumeration and routing commands, the notification thread, one capture
/// and one render thread per engine — so the multithreaded apartment is usually
/// free and we get it. The request can still fail with `RPC_E_CHANGED_MODE` on
/// an apartment initialized by someone else (Tauri runs sync commands on the
/// WebView2 STA main thread); the apartment is already usable, so reuse it.
///
/// Returns `true` when the caller must balance with `CoUninitialize()`.
pub fn init_com() -> Result<bool, AudioError> {
    // SAFETY: Thread-local COM init; balanced with CoUninitialize when we own it.
    let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    if hr.is_ok() {
        // S_OK and S_FALSE both require a balancing CoUninitialize.
        Ok(true)
    } else if hr == RPC_E_CHANGED_MODE {
        // Already initialized on this thread with a different model; valid to use.
        Ok(false)
    } else {
        Err(AudioError::ComInit(hr.0))
    }
}

/// Balance a successful [`init_com`] call.
pub fn uninit_com(owned: bool) {
    if owned {
        // SAFETY: Balances a successful CoInitializeEx from init_com.
        unsafe { CoUninitialize() };
    }
}

/// Register the calling thread with MMCSS's "Pro Audio" task, and hand back a
/// guard that reverts it on drop.
///
/// The Windows audio engine itself schedules at "Pro Audio" priority; a pump
/// thread left at ordinary priority can be preempted for tens of milliseconds
/// under load, and every such stall is eaten out of the backlog the engine
/// keeps between the capture tap and playback (`LATENCY_TARGET_MS`) — which is
/// why that backlog could not safely sit below ~100 ms. Registering with the
/// same task class closes most of that gap, and is the reason the target can
/// sit at 60 ms: the thread's own cadence stops being the bottleneck. The
/// registration is best effort: a refusal leaves the thread ordinary, and this
/// answers `None` after logging the refusal — an unnamed task class or an
/// exhausted scheduler must never fail an engine that would otherwise play
/// fine. The log matters because a machine whose MMCSS tasks are gone (some
/// system "optimizers" delete them) would otherwise lose the scheduling guard
/// the 60 ms target leans on, silently and without a trace.
pub fn enter_pro_audio() -> Option<ProAudioTask> {
    let mut index = 0;
    // SAFETY: thread-local MMCSS registration with a static task name; the
    // returned handle is balanced by `AvRevertMmThreadCharacteristics` in the
    // guard's drop, which runs on this same thread — the registration is
    // thread-specific, so it must not cross threads, and the callers hold the
    // guard for the life of the thread that took it.
    let handle = unsafe { AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut index) };
    match handle {
        Ok(handle) => Some(ProAudioTask(handle)),
        Err(e) => {
            warn!("MMCSS \"Pro Audio\" registration refused: {e}; audio threads keep ordinary priority");
            None
        }
    }
}

/// One thread's MMCSS registration; dropping it reverts the priority.
pub struct ProAudioTask(HANDLE);

impl Drop for ProAudioTask {
    fn drop(&mut self) {
        // SAFETY: balances the registration in `enter_pro_audio`; each guard
        // owns exactly one handle, and drops on the thread that registered it.
        unsafe {
            let _ = AvRevertMmThreadCharacteristics(self.0);
        }
    }
}

/// The creation time of `pid`'s process, as a FILETIME, or `None` when the
/// process cannot be opened or queried. A process that has already died also
/// answers `None` here eventually, so a caller that records this as a witness
/// must pair it with [`process_is_running`] rather than compare it later.
pub(crate) fn process_creation_time(pid: u32) -> Option<u64> {
    // SAFETY: OpenProcess with QUERY_LIMITED_INFORMATION; the handle is closed
    // on both exits below, so a failed query does not leak it.
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()? };
    let creation = creation_time_of(handle);
    // SAFETY: balances OpenProcess.
    unsafe {
        let _ = CloseHandle(handle);
    }
    creation
}

/// The creation time read from an already-open process handle, or `None` when
/// the query fails. The caller owns the handle.
fn creation_time_of(handle: HANDLE) -> Option<u64> {
    let mut creation = FILETIME::default();
    let mut _exit = FILETIME::default();
    let mut _kernel = FILETIME::default();
    let mut _user = FILETIME::default();
    // SAFETY: valid handle and out params.
    let read =
        unsafe { GetProcessTimes(handle, &mut creation, &mut _exit, &mut _kernel, &mut _user) }
            .is_ok();
    if !read {
        return None;
    }
    Some(((creation.dwHighDateTime as u64) << 32) | creation.dwLowDateTime as u64)
}

/// Whether `pid` still names a live process — and, when `recorded` carries a
/// creation time, the very same one that was running when the record was
/// written.
///
/// A process that has exited still opens while any handle to it survives, so
/// the exit has to be read from the exit code rather than assumed from the
/// open failing; a pid the kernel has since handed to a different process is
/// caught by the creation time. `recorded` of zero means no witness was
/// captured, and only the exit code is judged.
pub(crate) fn process_is_running(pid: u32, recorded: u64) -> bool {
    // SAFETY: OpenProcess with QUERY_LIMITED_INFORMATION; handle closed below.
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) };
    let Ok(handle) = handle else {
        // The process was openable when the record was written, so a failed
        // open now means it is gone.
        return false;
    };
    let mut exit_code = 0u32;
    // SAFETY: h is a valid handle, exit_code is a live out parameter.
    let exited = unsafe { GetExitCodeProcess(handle, &mut exit_code) }.is_ok()
        && exit_code != STILL_ACTIVE.0 as u32;
    let same_process =
        creation_time_of(handle).is_none_or(|current| recorded == 0 || current == recorded);
    // SAFETY: balances OpenProcess.
    unsafe {
        let _ = CloseHandle(handle);
    }
    !exited && same_process
}

/// Copy a COM-allocated `PWSTR` into an owned `String`.
///
/// The caller still owns the allocation and must free it with `CoTaskMemFree`.
pub fn pwstr_to_string(pwstr: &PWSTR) -> String {
    if pwstr.is_null() {
        return String::new();
    }
    // SAFETY: a PWSTR from COM is a valid NUL-terminated wide string.
    unsafe {
        let mut len = 0;
        let mut ptr = pwstr.0;
        while *ptr != 0 {
            len += 1;
            ptr = ptr.add(1);
        }
        String::from_utf16_lossy(std::slice::from_raw_parts(pwstr.0, len))
    }
}

/// Read the id of one endpoint, freeing the string the way COM allocated it.
///
/// The endpoint id is the join key every walk shares — device enumeration,
/// session attribution, the routing commands — and `GetId` hands it back as a
/// raw `PWSTR`, so this is the one place the read and its `CoTaskMemFree`
/// live.
pub fn endpoint_id(device: &IMMDevice) -> Result<String, AudioError> {
    // SAFETY: GetId returns a PWSTR this function frees below.
    let id = unsafe {
        device
            .GetId()
            .map_err(|e| AudioError::Api(format!("GetId failed: {e}")))?
    };
    let text = pwstr_to_string(&id);
    // SAFETY: balances GetId's allocation.
    unsafe { CoTaskMemFree(Some(id.as_ptr() as *const _)) };
    Ok(text)
}

/// Render (playback) device info returned to frontend.
#[derive(Debug, Clone, Serialize)]
pub struct AudioDevice {
    /// Endpoint ID string (used for routing commands).
    pub id: String,
    /// Human-readable device name.
    pub name: String,
    /// What the endpoint says it can do, read off its mix format. Absent when
    /// the endpoint refused to say, which is a device that stays routable but
    /// unlabelled — never a device lost from the list.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub caps: Option<capabilities::DeviceCaps>,
}

/// Audio session (a process with an audio stream) returned to frontend.
#[derive(Debug, Clone, Serialize)]
pub struct AudioSession {
    /// Process ID.
    pub pid: u32,
    /// Executable name (e.g. `chrome.exe`). This literal spelling is the key
    /// every downstream comparison and persisted map uses — pass it verbatim,
    /// never a re-cased variant like the frontend's `toLowerCase()` keys.
    pub exe_name: String,
    /// How the process names itself to a person: its best window's title, or
    /// the executable's version-resource description when it has no window.
    /// Pure display — routing, the memory and the levels stay keyed by
    /// `exe_name`, which is what the audio service stores assignments under.
    pub display_name: Option<String>,
    /// Full image path of the executable, when the process could be opened.
    /// Internal plumbing: the description lookup reads it during enumeration,
    /// and the frontend identifies processes by PID and never needs the path.
    #[serde(skip_serializing)]
    pub exe_path: Option<String>,
    /// Whether the process was actually rendering audio when it was
    /// enumerated. `Inactive` sessions survive a pause, so "has a session" and
    /// "is sounding" are different facts; this is the second one, and the seed
    /// for the `session-activity` events that keep it current.
    pub playing: bool,
    /// The render endpoints this process was found holding a session on,
    /// **the one it is sounding through first** and the rest in enumeration
    /// order. This is where the program's sound actually goes — read off the
    /// sessions themselves, not off the system default and not off the per-app
    /// assignment the volume mixer persists, which a program that picks its own
    /// output device never writes.
    ///
    /// Empty means "not known": a windowed app with no session at all, or a
    /// walk that could not read a single endpoint id. The frontend keeps that
    /// apart from a device list and says "unknown" rather than guessing the
    /// default — a wrong device here becomes a wrong delay and a wrong volume
    /// downstream.
    pub device_ids: Vec<String>,
    /// The routing rule whose path pattern matched this process's image path,
    /// matched during enumeration while the path is in hand (the path itself
    /// never leaves Rust). The frontend resolves the id against its own rule
    /// list and applies it to programs the memory does not already cover.
    /// Absent on unmatched processes and on window-app entries (they are feed
    /// destinations, not routing candidates).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub matched_rule: Option<String>,
}

/// Which ERole values a per-app assignment is written under.
///
/// One variant, because there is one behaviour: every write this app makes
/// covers console, multimedia and communications together — the same set the
/// volume mixer's per-app output choice applies, and a half set is a program
/// that plays out of two devices depending on what it is playing. The per-role
/// choices were only ever reachable through the system-wide default command, and
/// that command is gone; this enum grows its arms back the day a per-role write
/// has a screen to come from.
#[derive(Debug, Clone, Copy, Default)]
pub enum Role {
    /// All roles (console + multimedia + communications).
    #[default]
    All,
}
