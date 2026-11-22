//! One shared-mode render stream, opened the way both players open it.
//!
//! The beat train and the audition differ in what they write, not in how they
//! get a stream: both synthesize float32 frames, so the stream is described in
//! a float32 format, and the actual opening is the app's one shared sequence
//! (`audio::render_open`) — the same probe, flag order, buffer request and
//! empty-buffer refusal a mirror's render client takes. The event handle is
//! created by that sequence and lands here in an [`EventHandle`], which closes
//! it when the stream dies.
//!
//! What this file still owns is the *format decision*: which bytes describe
//! the tone the players write. A caller that names a route's capture format
//! (the engine that serves the calibrated device) gets that format — a copy of
//! the route is initialized with exactly those bytes and lets the endpoint
//! convert, so the click takes the conversion path the route actually plays
//! through. Without one, the default endpoint's mix format is used as it comes
//! when it already stores float32, and an equivalent float32 stream replaces it
//! when the default endpoint mixes in integer PCM (float32 bytes written into
//! a PCM buffer are noise, not a tone) — the shape a not-yet-routed copy would
//! speak. The field order of [`RenderStream`] is the drop order, and it has to
//! be: the render client is drawn from the audio client and must go first, and
//! the kernel event the audio client names closes last.

use windows::Win32::Media::Audio::WAVEFORMATEX;

use crate::audio::duplication::default_mix_format;
use crate::audio::render_open::open_render_client;
use crate::audio::AudioError;

use super::state::EventHandle;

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
    pub(super) render: windows::Win32::Media::Audio::IAudioRenderClient,
    pub(super) client: windows::Win32::Media::Audio::IAudioClient,
    pub(super) event: EventHandle,
    pub(super) channels: usize,
    pub(super) sample_rate: u32,
    pub(super) buffer_frames: usize,
}

/// Open `device_id`, described by `group_format` when a route's engine serves
/// the device and by the default endpoint's mix format otherwise, letting the
/// engine convert. Nothing plays until the caller starts it.
pub(super) fn open_render_stream(
    device_id: &str,
    group_format: Option<&[u8]>,
) -> Result<RenderStream, AudioError> {
    let (format, channels, sample_rate) = match group_format {
        Some(bytes) => {
            // The route's own capture format: canonical float32 by
            // construction, so the synthesized frames are written as they are.
            // The geometry still gets read out of the bytes rather than
            // trusted — a format that names no channels cannot pace a tone.
            let (channels, sample_rate) = format_layout(bytes);
            if channels == 0 || sample_rate == 0 {
                return Err(AudioError::Api(
                    "the route's capture format names no usable shape".to_string(),
                ));
            }
            (bytes.to_vec(), channels, sample_rate)
        }
        None => player_format()?,
    };
    let opened = open_render_client(device_id, &format)?;
    Ok(RenderStream {
        render: opened.render,
        client: opened.client,
        event: EventHandle(opened.event),
        channels,
        sample_rate,
        buffer_frames: opened.buffer_frames,
    })
}

/// The format the players' synthesized frames are written as, with its channel
/// count and sample rate read back.
///
/// The default endpoint's mix format is the shape the system's shared engine
/// mixes at, and the conversion flags of the shared open adapt it to whatever
/// endpoint is asked — the same path a mirror's render client takes. A device
/// that mixes in integer PCM gets an equivalent float32 stream instead, which
/// the conversion flag already asks the engine to adapt — the tone is
/// generated as float32 and cannot be written into a PCM buffer as it is.
fn player_format() -> Result<(Vec<u8>, usize, u32), AudioError> {
    let (mix_format, _, sample_rate) = default_mix_format()?;
    let (channels, native_float) = mix_layout(&mix_format);
    let format = if native_float {
        mix_format
    } else {
        float32_format(channels, sample_rate)
    };
    Ok((format, channels, sample_rate))
}

/// Channel count and sample rate of a `WAVEFORMATEX` as raw bytes — the two
/// numbers the schedule and the waveforms are built at.
fn format_layout(format: &[u8]) -> (usize, u32) {
    if format.len() < core::mem::size_of::<WAVEFORMATEX>() {
        return (0, 0);
    }
    // SAFETY: the length was checked above, and WAVEFORMATEX is packed, so
    // reading it from an unaligned byte slice is sound.
    let wfx = unsafe { &*(format.as_ptr() as *const WAVEFORMATEX) };
    (wfx.nChannels as usize, wfx.nSamplesPerSec)
}

/// An interleaved float32 `WAVEFORMATEX` (plain, not extensible — nothing here
/// reads a mask from it) at the given shape.
fn float32_format(channels: usize, sample_rate: u32) -> Vec<u8> {
    let mut bytes = vec![0u8; core::mem::size_of::<WAVEFORMATEX>()];
    // SAFETY: bytes holds a complete WAVEFORMATEX and WAVEFORMATEX is packed,
    // so writing it field by field through this pointer is sound.
    let wfx = unsafe { &mut *(bytes.as_mut_ptr() as *mut WAVEFORMATEX) };
    wfx.wFormatTag = WAVE_FORMAT_IEEE_FLOAT;
    wfx.nChannels = channels as u16;
    wfx.nSamplesPerSec = sample_rate;
    wfx.nAvgBytesPerSec = sample_rate * channels as u32 * 4;
    wfx.nBlockAlign = (channels * 4) as u16;
    wfx.wBitsPerSample = 32;
    wfx.cbSize = 0;
    bytes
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

    /// The substitute format the players fall back to on an integer-PCM mixer
    /// is a complete plain float32 header at the mix format's own shape — the
    /// shape the conversion flag adapts, and the only shape the synthesized
    /// frames can be written into without turning into noise.
    #[test]
    fn the_float32_substitute_carries_the_mix_shapes_own_geometry() {
        let bytes = float32_format(2, 48_000);
        assert_eq!(bytes.len(), core::mem::size_of::<WAVEFORMATEX>());
        assert_eq!(mix_layout(&bytes), (2, true));
        let six = float32_format(6, 96_000);
        assert_eq!(mix_layout(&six), (6, true));
        // nAvgBytesPerSec keeps the header arithmetically consistent. The
        // fields are read by value: WAVEFORMATEX is packed, so references to
        // its fields would be misaligned.
        let (avg, align) = unsafe {
            let wfx = std::ptr::read(six.as_ptr() as *const WAVEFORMATEX);
            (wfx.nAvgBytesPerSec, wfx.nBlockAlign)
        };
        assert_eq!(avg, 96_000 * 6 * 4);
        assert_eq!(align, 24);
    }

    /// A route's capture format is read for what it names, not trusted: the
    /// channel count and rate come out of the header, and a buffer too short
    /// to hold one reads as unusable — the caller refuses rather than paces a
    /// tone against zeros.
    #[test]
    fn the_group_format_is_read_from_its_header() {
        let bytes = float32_format(2, 48_000);
        assert_eq!(format_layout(&bytes), (2, 48_000));
        let six = float32_format(6, 96_000);
        assert_eq!(format_layout(&six), (6, 96_000));
        assert_eq!(format_layout(&[0u8; 4]), (0, 0));
    }
}
