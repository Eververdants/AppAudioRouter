//! The one way every render client in this app is opened.
//!
//! A mirror's client (`duplication`), the sync assistant's beat train and its
//! audition (`calibration`) all play into the same kind of stream: shared mode,
//! event-driven, a caller-supplied `WAVEFORMATEX` the endpoint converts to its
//! own engine format when it does not speak it. Until now each caller kept its
//! own copy of the opening sequence, and the copies had drifted: the engine
//! probed the endpoint first and picked which flag pair to try first from the
//! answer, while the players always tried the conversion flags and retried
//! plain only in one special case. A device that behaves differently under the
//! two sequences would measure differently than it plays. This module is the
//! sequence, once: probe, then the two attempts in the order the probe picks,
//! then the event handle and the service.
//!
//! What it deliberately does **not** decide is *which format* a caller asks
//! for — that is the caller's fact (an engine speaks its route's canonical
//! capture format; a player speaks the format its synthesized frames are in) —
//! nor who owns the event handle afterwards: on success the raw `HANDLE` is
//! handed out and the caller closes it, exactly as the two call sites already
//! did, each through its own guard for the life of its stream.

use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Media::Audio::{
    IAudioClient, IAudioRenderClient, IMMDeviceEnumerator, MMDeviceEnumerator,
    AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
    AUDCLNT_STREAMFLAGS_EVENTCALLBACK, AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, WAVEFORMATEX,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::System::Threading::CreateEventW;

use crate::audio::AudioError;

/// Shared-mode stream buffer, in hundreds of nanoseconds (200 ms). The request
/// is an upper bound — in shared mode the endpoint answers with its own engine
/// period, typically a few milliseconds — and every opener in the app asks for
/// the same bound so no path lands in a differently sized buffer by accident.
pub(crate) const STREAM_BUFFER_DURATION: i64 = 2_000_000;

/// A render client that is initialized but not yet started, with the facts the
/// pump paces itself by.
///
/// The `HANDLE` is the caller's from here on: it must stay valid for the life
/// of the client (it is what paces an event-driven stream) and be closed when
/// the client is gone. Both call sites already hold it in a guard that closes
/// it on drop — `RenderSession` in `duplication`, `EventHandle` in
/// `calibration` — and `open_render_client` closed it itself on every failure
/// path before handing it over.
pub(crate) struct OpenRender {
    pub(crate) client: IAudioClient,
    pub(crate) render: IAudioRenderClient,
    pub(crate) event: HANDLE,
    /// Frames the endpoint's buffer holds, in units of the *requested* format —
    /// the same units the caller's ring arithmetic counts in.
    pub(crate) buffer_frames: usize,
    /// Whether the endpoint took `format` without the conversion flags, i.e.
    /// Windows does no sample translation on this stream. Diagnostic: this is
    /// the one thing happening behind the user's back that looks like a bug
    /// from outside and is not, and the diagnosis says so.
    pub(crate) native: bool,
}

/// Activate `device_id` and initialize one shared event-driven render client
/// for `format` (a complete `WAVEFORMATEX`, possibly extensible, as raw
/// bytes). The COM apartment must already be initialized on the calling
/// thread; nothing plays until the caller starts the client.
pub(crate) fn open_render_client(device_id: &str, format: &[u8]) -> Result<OpenRender, AudioError> {
    let com_err =
        |what: &str, e: windows::core::Error| AudioError::Api(format!("{what} failed: {e}"));
    let enumerator: IMMDeviceEnumerator = unsafe {
        // SAFETY: MMDeviceEnumerator is the registered coclass.
        CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|e| com_err("CoCreateInstance", e))?
    };
    let wide: Vec<u16> = device_id.encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY: wide is NUL-terminated and outlives the call.
    let device = unsafe {
        enumerator
            .GetDevice(PCWSTR(wide.as_ptr()))
            .map_err(|e| com_err("GetDevice", e))?
    };
    // SAFETY: activating IAudioClient on an active render device.
    let client: IAudioClient = unsafe {
        device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| com_err("Activate(IAudioClient)", e))?
    };
    let event = unsafe {
        // SAFETY: unnamed auto-reset event; owned by the caller's guard on
        // success, by `EventGuard` below on any failure before that.
        CreateEventW(None, false, false, None).map_err(|e| com_err("CreateEventW", e))?
    };
    let guard = EventGuard(event);
    // SAFETY: format is a complete WAVEFORMATEX(EXTENSIBLE) the caller owns;
    // auto-convert adapts it to this device when the device does not speak it.
    let wfx = unsafe { &*(format.as_ptr() as *const WAVEFORMATEX) };
    // Ask the endpoint first: a device that accepts the format natively is
    // opened without the conversion flags, so Windows does no sample
    // translation behind the user's back — and the diagnosis has nothing to
    // apologize for. Whether the translation ended up running is decided by
    // the path that actually opened, not by the probe alone: a device that
    // lied to the probe is still heard, through the other path.
    let probe_native = crate::audio::capabilities::accepts_shared_format(&client, device_id, wfx);
    let (first, fallback) = init_attempts(probe_native);
    // SAFETY: shared-mode event-driven render; periodicity must be 0. A client
    // whose Initialize failed is still uninitialized, so the fallback attempt
    // is allowed on the same client — which is how every opener in this app
    // has always done it.
    let initialized = unsafe {
        client
            .Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                first,
                STREAM_BUFFER_DURATION,
                0,
                wfx,
                None,
            )
            // The bool says whether the second attempt opened the stream. The
            // probe only picks an order; which pair actually succeeded is what
            // determines whether Windows is translating samples behind us.
            .map(|()| false)
            .or_else(|first_error| {
                client
                    .Initialize(
                        AUDCLNT_SHAREMODE_SHARED,
                        fallback,
                        STREAM_BUFFER_DURATION,
                        0,
                        wfx,
                        None,
                    )
                    .map(|()| true)
                    .map_err(|retry_error| {
                        log::warn!("render retry with the other flag pair failed: {retry_error}");
                        first_error
                    })
            })
    };
    let used_fallback = initialized.map_err(|e| com_err("Initialize(render)", e))?;
    let native = opened_natively(probe_native, used_fallback);
    // SAFETY: valid handle; the client is event-driven, so the handle must
    // stay valid for the lifetime of the stream. Must come after Initialize.
    unsafe {
        client
            .SetEventHandle(event)
            .map_err(|e| com_err("SetEventHandle(render)", e))?;
    }
    let render: IAudioRenderClient = unsafe {
        client
            .GetService()
            .map_err(|e| com_err("GetService(IAudioRenderClient)", e))?
    };
    // SAFETY: GetBufferSize on an initialized client; frames are in units of
    // the requested format, matching the caller's ring arithmetic.
    let buffer_frames = unsafe {
        client
            .GetBufferSize()
            .map_err(|e| com_err("GetBufferSize", e))?
    } as usize;
    // A device that answers "no frames" cannot be paced at all: every pump
    // that targets it would compute a zero budget, write nothing, wait, and
    // repeat — holding a player's run slot (or a mirror's thread) for the rest
    // of the session with audio that never advances. The caller needs its
    // failure, not a busy stream, so say so here.
    if buffer_frames == 0 {
        return Err(AudioError::Api(
            "the device reported an empty render buffer".to_string(),
        ));
    }
    // The caller takes the handle with it; disarming the guard here is what
    // keeps the close to exactly once.
    std::mem::forget(guard);
    Ok(OpenRender {
        client,
        render,
        event,
        buffer_frames,
        native,
    })
}

/// Whether the stream that opened is the bare, no-translation path.
///
/// The two attempts are always the opposite of each other, so the fallback
/// flag flips the probe's answer. The probe itself only decides which pair is
/// tried first; a device that lies to it still gets a stream, and that stream
/// must be described by the path that actually opened it.
fn opened_natively(probe_native: bool, used_fallback: bool) -> bool {
    probe_native != used_fallback
}

/// The stream flag pairs to try, in order, for one endpoint.
///
/// The probe decides: an endpoint that accepted the format as-is gets the bare
/// event flag first — the path Windows does no translation on — and falls back
/// to the conversion pair only if it lied; an endpoint that declined gets the
/// conversion pair first, and the bare pair behind it is a rescue for a probe
/// that lied the other way. The bare rescue is sound for any caller: in shared
/// mode an `Initialize` without `AUTOCONVERTPCM` succeeds only when the
/// requested format *is* the endpoint's engine format, so a bare success can
/// never mean bytes written under a different shape than named — the strict
/// comparison is what keeps, say, synthesized float32 frames out of an
/// integer-PCM stream.
fn init_attempts(probe_native: bool) -> (u32, u32) {
    let convert = AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
    let bare = AUDCLNT_STREAMFLAGS_EVENTCALLBACK;
    let with_convert = AUDCLNT_STREAMFLAGS_EVENTCALLBACK | convert;
    if probe_native {
        (bare, with_convert)
    } else {
        (with_convert, bare)
    }
}

/// A kernel event handle that closes itself unless somebody takes ownership.
///
/// It exists for the window between `CreateEventW` and the success return:
/// `Initialize`, `SetEventHandle` and `GetService` all sit in that window and
/// all can fail, and each failure would leave the handle open for the life of
/// the app — one per mirror, per retry, on a tray-resident process whose
/// devices come and go. On the success path `std::mem::forget` disarms it and
/// the caller's own guard closes the handle exactly once.
struct EventGuard(HANDLE);

impl Drop for EventGuard {
    fn drop(&mut self) {
        // SAFETY: this guard is the only owner, and the handle it holds came
        // from CreateEventW. A caller that received the handle forgot this
        // guard, so no path closes the same handle twice.
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The probe decides which pair goes first, and both pairs carry the event
    /// flag — an opener that lost the event flag would pace by nothing.
    #[test]
    fn the_probe_decides_which_flag_pair_goes_first() {
        let (bare_first, bare_fallback) = init_attempts(true);
        assert_eq!(bare_first, AUDCLNT_STREAMFLAGS_EVENTCALLBACK);
        assert!(bare_fallback & AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM != 0);
        assert!(bare_fallback & AUDCLNT_STREAMFLAGS_EVENTCALLBACK != 0);

        let (convert_first, convert_fallback) = init_attempts(false);
        assert!(convert_first & AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM != 0);
        assert!(convert_first & AUDCLNT_STREAMFLAGS_EVENTCALLBACK != 0);
        assert_eq!(convert_fallback, AUDCLNT_STREAMFLAGS_EVENTCALLBACK);
    }

    /// The fallback is always the *other* pair, never a copy of the first: a
    /// device that took the first attempt is never retried with the same
    /// flags, and a device that refused them always sees the opposite pair.
    #[test]
    fn the_fallback_is_always_the_other_pair() {
        for probe in [true, false] {
            let (first, fallback) = init_attempts(probe);
            assert_ne!(first, fallback);
            assert!(first & AUDCLNT_STREAMFLAGS_EVENTCALLBACK != 0);
            assert!(fallback & AUDCLNT_STREAMFLAGS_EVENTCALLBACK != 0);
        }
    }

    /// A lying endpoint changes the diagnosis: the stream still plays, but the
    /// answer to "is Windows translating samples?" is the path that opened it,
    /// not the answer the probe gave before either attempt.
    #[test]
    fn the_path_that_opened_decides_the_native_report() {
        assert!(opened_natively(true, false));
        assert!(!opened_natively(true, true));
        assert!(!opened_natively(false, false));
        assert!(opened_natively(false, true));
    }
}
