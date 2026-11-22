//! One shared-mode render stream, opened the way both players open it.
//!
//! The beat train and the audition differ in what they write, not in how they
//! get a stream: the same default-device mix format (the conversion flags adapt
//! it to whatever endpoint is asked), the same buffer duration and padding
//! target the engine's mirror clients keep, and the same rule about the event
//! handle — it is created before the client that is handed it, and lives in a
//! field declared after the client so it closes last.
//!
//! The format decision is the delicate part. Both players synthesize float32,
//! so [`mix_layout`] reads the real channel count and encoding out of the mix
//! format's bytes — `nBlockAlign / 4` would call 16-bit stereo mono, and float32
//! written into a PCM buffer is noise, not a tone — and [`init_attempts`] only
//! offers the plain retry when the frames already are the device's own,
//! mirroring what `duplication`'s render clients do.

use windows::core::PCWSTR;
use windows::Win32::Media::Audio::{
    IAudioClient, IAudioRenderClient, IMMDeviceEnumerator, MMDeviceEnumerator,
    AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
    AUDCLNT_STREAMFLAGS_EVENTCALLBACK, AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, WAVEFORMATEX,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::System::Threading::CreateEventW;

use crate::audio::duplication::default_mix_format;
use crate::audio::AudioError;

use super::state::EventHandle;

/// Shared-mode stream buffer, in hundreds of nanoseconds (200 ms) — the same
/// request the engine's render clients make.
pub(super) const STREAM_BUFFER_DURATION: i64 = 2_000_000;
/// The stream flags a tone is written with: the device event, plus the
/// conversion pair that lets a format taken from the **default** endpoint be
/// opened on any other one. Same request the engine's mirror clients make.
const FLAGS_WITH_CONVERSION: u32 = AUDCLNT_STREAMFLAGS_EVENTCALLBACK
    | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
    | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
/// `WAVEFORMATEX.wFormatTag` values the synthesized format is read against.
const WAVE_FORMAT_IEEE_FLOAT: u16 = 0x0003;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;

/// One endpoint with an initialized-but-not-started stream, and the facts both
/// players pace themselves by.
///
/// The field order is the drop order, and it has to be: the render client is
/// drawn from the audio client and must go first, and the kernel event the
/// audio client names closes last. Callers stop the stream themselves; this
/// only owns the objects.
pub(super) struct RenderStream {
    pub(super) render: IAudioRenderClient,
    pub(super) client: IAudioClient,
    pub(super) event: EventHandle,
    pub(super) channels: usize,
    pub(super) sample_rate: u32,
    pub(super) buffer_frames: usize,
}

/// Open `device_id` and describe it in the default endpoint's mix format,
/// letting the engine convert. Nothing plays until the caller starts it.
pub(super) fn open_render_stream(device_id: &str) -> Result<RenderStream, AudioError> {
    let com_err =
        |what: &str, e: windows::core::Error| AudioError::Api(format!("{what} failed: {e}"));
    let (mix_format, _, sample_rate) = default_mix_format()?;
    let (channels, native_float) = mix_layout(&mix_format);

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
    // The render event is created *before* the client that will be handed it,
    // and owns it in a guard declared ahead of the client, so that the order
    // holds on every early return as well as on the planned one. See
    // `RenderStream`'s field order for the rest.
    let event = unsafe {
        // SAFETY: unnamed auto-reset event; owned by EventHandle.
        CreateEventW(None, false, false, None).map_err(|e| com_err("CreateEventW", e))?
    };
    let event_guard = EventHandle(event);
    // SAFETY: activating IAudioClient on an active render device.
    let client: IAudioClient = unsafe {
        device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| com_err("Activate(IAudioClient)", e))?
    };
    // The stream is described by the default device's own mix format whenever
    // that format can carry the tone; auto-convert adapts it to this device,
    // the same path a mirror's render client takes. A device that mixes in
    // integer PCM gets an equivalent float32 stream instead, which the
    // auto-convert flag already asks the engine to adapt — the tone is
    // generated as float32 and cannot be written into a PCM buffer as it is.
    let float32_format = WAVEFORMATEX {
        wFormatTag: WAVE_FORMAT_IEEE_FLOAT,
        nChannels: channels as u16,
        nSamplesPerSec: sample_rate,
        nAvgBytesPerSec: sample_rate * channels as u32 * 4,
        nBlockAlign: (channels * 4) as u16,
        wBitsPerSample: 32,
        cbSize: 0,
    };
    // SAFETY: mix_format is a complete WAVEFORMATEX(EXTENSIBLE) copied from the
    // default device's mix format; the 18-byte prefix is valid for either shape.
    let mix = unsafe { &*(mix_format.as_ptr() as *const WAVEFORMATEX) };
    let format = if native_float { mix } else { &float32_format };
    let (flags, fallback_flags) = init_attempts(native_float);
    // SAFETY: shared-mode event-driven render; periodicity must be 0, and
    // `format` outlives both calls. A client whose Initialize failed is still
    // uninitialized, so the fallback attempt is allowed on the same client —
    // which is how the engine's own render clients do it.
    let initialized = unsafe {
        client
            .Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                flags,
                STREAM_BUFFER_DURATION,
                0,
                format,
                None,
            )
            .or_else(|first_error| match fallback_flags {
                None => Err(first_error),
                Some(plain) => client
                    .Initialize(
                        AUDCLNT_SHAREMODE_SHARED,
                        plain,
                        STREAM_BUFFER_DURATION,
                        0,
                        format,
                        None,
                    )
                    .map_err(|retry_error| {
                        log::warn!("calibration retry without auto-convert failed: {retry_error}");
                        first_error
                    }),
            })
    };
    initialized.map_err(|e| com_err("Initialize(calibration)", e))?;
    // SAFETY: valid handle; the client is event-driven, so the handle must stay
    // valid for the lifetime of the stream. Must come after Initialize.
    unsafe {
        client
            .SetEventHandle(event)
            .map_err(|e| com_err("SetEventHandle(calibration)", e))?;
    }
    let render: IAudioRenderClient = unsafe {
        client
            .GetService()
            .map_err(|e| com_err("GetService(IAudioRenderClient)", e))?
    };
    // SAFETY: GetBufferSize on an initialized client.
    let buffer_frames = unsafe {
        client
            .GetBufferSize()
            .map_err(|e| com_err("GetBufferSize", e))?
    } as usize;
    // A device that answers "no frames" cannot be paced at all: the padding
    // target clamps to 0, so a pump would write nothing, wait, and repeat —
    // holding the single run slot for the rest of the session with a tone that
    // never advances and never ends. The caller needs its failure, not a busy
    // player, so say so here.
    if buffer_frames == 0 {
        return Err(AudioError::Api(
            "the device reported an empty render buffer".to_string(),
        ));
    }

    Ok(RenderStream {
        render,
        client,
        event: event_guard,
        channels,
        sample_rate,
        buffer_frames,
    })
}

/// The mix format's channel count, and whether the synthesized float32 frames
/// can be written into it as they stand.
///
/// The channel count cannot be had from `nBlockAlign / 4`: that is the frame
/// size of a 32-bit format, and a device handing back 16-bit stereo would read
/// as mono. The encoding matters for the same reason — a mix format is float32
/// in practice but may come back as extensible integer PCM, and float32 bytes
/// written into a PCM buffer are noise, not a tone.
fn mix_layout(format: &[u8]) -> (usize, bool) {
    /// Offset of `SubFormat` inside a `WAVEFORMATEXTENSIBLE`, and the first four
    /// bytes of `KSDATAFORMAT_SUBTYPE_IEEE_FLOAT` as laid out in memory (the
    /// GUID's first field is little-endian).
    const SUBFORMAT_OFFSET: usize = 24;
    const FLOAT_SUBTYPE: [u8; 4] = [0x03, 0x00, 0x00, 0x00];
    /// `WAVEFORMATEX` (18 bytes) plus the 22 bytes the extensible form appends.
    const EXTENSIBLE_LEN: usize = 40;

    if format.len() < core::mem::size_of::<WAVEFORMATEX>() {
        return (0, false);
    }
    // SAFETY: the length was checked above, and WAVEFORMATEX is packed, so
    // reading it from an unaligned byte slice is sound.
    let wfx = unsafe { &*(format.as_ptr() as *const WAVEFORMATEX) };
    let float = match wfx.wFormatTag {
        WAVE_FORMAT_IEEE_FLOAT => wfx.wBitsPerSample == 32,
        WAVE_FORMAT_EXTENSIBLE if format.len() >= EXTENSIBLE_LEN => {
            format[SUBFORMAT_OFFSET..SUBFORMAT_OFFSET + 4] == FLOAT_SUBTYPE
                && wfx.wBitsPerSample == 32
        }
        _ => false,
    };
    (wfx.nChannels as usize, float)
}

/// The stream flags to try, in order, for one tone stream.
///
/// The engine's render clients retry without `AUTOCONVERTPCM` when an endpoint
/// refuses the conversion path (`duplication/render.rs`, `open_render_session`),
/// and these players have to as well: a device that says no to the flag is a
/// wizard that reports a failure where it could have reported a measurement.
///
/// The fallback is only offered when the frames being written already are
/// float32 (`native_float`). A device that mixes in integer PCM gets the
/// synthesized float32 format instead, and that format is only meaningful
/// *with* the conversion flag — a stream opened without it takes the bytes it
/// is handed as its own format, so the tone would land as noise rather than as
/// the sound being measured. A plain retry there is a wrong answer, not a
/// fallback.
fn init_attempts(native_float: bool) -> (u32, Option<u32>) {
    (
        FLAGS_WITH_CONVERSION,
        native_float.then_some(AUDCLNT_STREAMFLAGS_EVENTCALLBACK),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A `WAVEFORMATEX` as the raw bytes `default_mix_format` hands over.
    fn wave_format(tag: u16, channels: u16, bits: u16, rate: u32) -> Vec<u8> {
        let align = channels * (bits / 8);
        let wfx = WAVEFORMATEX {
            wFormatTag: tag,
            nChannels: channels,
            nSamplesPerSec: rate,
            nAvgBytesPerSec: rate * align as u32,
            nBlockAlign: align,
            wBitsPerSample: bits,
            cbSize: 0,
        };
        // SAFETY: WAVEFORMATEX is packed and holds no padding or ownership.
        unsafe {
            core::slice::from_raw_parts(
                &wfx as *const WAVEFORMATEX as *const u8,
                core::mem::size_of::<WAVEFORMATEX>(),
            )
        }
        .to_vec()
    }

    /// The extensible form, whose `SubFormat` at offset 24 says float or PCM.
    fn extensible(subformat: u32, channels: u16, bits: u16, rate: u32) -> Vec<u8> {
        let mut bytes = wave_format(WAVE_FORMAT_EXTENSIBLE, channels, bits, rate);
        bytes.resize(40, 0);
        bytes[16..18].copy_from_slice(&22u16.to_le_bytes());
        bytes[24..28].copy_from_slice(&subformat.to_le_bytes());
        bytes
    }

    /// The tone's channel count and encoding both come out of the mix format,
    /// and a device that mixes in integer PCM is rare but real. Read off
    /// `nBlockAlign / 4`, 16-bit stereo — a four-byte frame — names one channel
    /// instead of two, and float32 bytes written into a PCM buffer are noise
    /// rather than a tone.
    #[test]
    fn the_mix_format_decides_the_channel_count_and_whether_float32_fits() {
        const PCM: u16 = 0x0001;
        const IEEE_FLOAT: u32 = 3;
        const SUBTYPE_PCM: u32 = 1;

        assert_eq!(mix_layout(&wave_format(PCM, 2, 16, 48_000)), (2, false));
        assert_eq!(mix_layout(&wave_format(PCM, 2, 32, 48_000)), (2, false));
        assert_eq!(
            mix_layout(&wave_format(WAVE_FORMAT_IEEE_FLOAT, 2, 32, 48_000)),
            (2, true),
            "the everyday mix format is written as it comes"
        );
        assert_eq!(
            mix_layout(&extensible(IEEE_FLOAT, 6, 32, 48_000)),
            (6, true)
        );
        assert_eq!(
            mix_layout(&extensible(SUBTYPE_PCM, 2, 16, 48_000)),
            (2, false)
        );
        // A format too short to read at all is not float32, whatever it claims.
        assert_eq!(mix_layout(&[0u8; 4]), (0, false));
    }

    /// An endpoint that refuses `AUTOCONVERTPCM` still takes a plain stream, and
    /// the player has to find out by trying — but only when the frames it writes
    /// are the device's own. On an integer-PCM mixer the tone is synthesized as
    /// float32, and a stream opened without conversion would read those bytes as
    /// its own format: the fallback exists to save a measurement, not to turn it
    /// into noise.
    #[test]
    fn the_plain_retry_is_only_offered_to_a_device_that_mixes_in_float32() {
        let (convert, fallback) = init_attempts(true);
        assert_eq!(convert, FLAGS_WITH_CONVERSION);
        assert_eq!(fallback, Some(AUDCLNT_STREAMFLAGS_EVENTCALLBACK));
        assert_eq!(
            init_attempts(false),
            (FLAGS_WITH_CONVERSION, None),
            "no plain attempt against a PCM mixer"
        );
        // The conversion attempt always asks for the flag it is falling back
        // from, so a device that took the first call is never retried wrong.
        assert!(convert & AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM != 0);
        assert!(convert & AUDCLNT_STREAMFLAGS_EVENTCALLBACK != 0);
    }
}
