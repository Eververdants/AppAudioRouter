//! What a playback endpoint can do, read once and remembered.
//!
//! A picker that says "Headphones" says nothing about whether the route behind
//! it will sound right: a 96 kHz endpoint fed a 48 kHz stream is being converted
//! by Windows on the way out, and a 6-channel one is folding the programme's
//! stereo into six speakers. Both facts change what a route means, so both are
//! read off the endpoint's own mix format and handed to the UI as one line —
//! `48 kHz · 2 ch` — rather than guessed from the name.
//!
//! The read activates a throwaway `IAudioClient` per endpoint, which is not
//! free, so the answer is cached per endpoint id. The cache is cleared whenever
//! a device notification asks for a refresh: a plug event is the only thing that
//! realistically moves a format, and the next enumeration after one re-reads
//! every endpoint it still sees.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use log::debug;
use windows::core::GUID;
use windows::Win32::Media::Audio::{
    IAudioClient, IMMDevice, AUDCLNT_SHAREMODE_SHARED, WAVEFORMATEX, WAVEFORMATEXTENSIBLE,
};
use windows::Win32::Media::Multimedia::KSDATAFORMAT_SUBTYPE_IEEE_FLOAT;
use windows::Win32::System::Com::{CoTaskMemFree, CLSCTX_ALL};

/// The tags and subtypes the sample-format word names, as the ABI fixes them.
const WAVE_FORMAT_PCM_TAG: u16 = 1;
const WAVE_FORMAT_IEEE_FLOAT_TAG: u16 = 3;
const EXTENSIBLE_TAG: u16 = 0xFFFE;

/// The `cbSize` a full `WAVEFORMATEXTENSIBLE` carries: the 4 bytes of
/// `dwChannelMask` plus the 16 of `SubFormat`. Below it the tag names an
/// extensible format the buffer cannot back.
const EXTENSIBLE_CB_SIZE: u16 = 22;

/// `IsFormatSupported`'s S_OK, by value: the HRESULT comes back raw, and 0 is
/// the only answer that means "this exact shape, no substitution".
const S_OK: i32 = 0;

/// The mix-format facts a route cares about, as the UI prints them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeviceCaps {
    /// The endpoint's shared-mode sample rate, in Hz.
    pub sample_rate: u32,
    /// Channels in the endpoint's mix format.
    pub channels: u16,
    /// The endpoint's channel mask (`WAVEFORMATEXTENSIBLE::dwChannelMask`),
    /// or 0 when the endpoint speaks a plain `WAVEFORMATEX` that names no
    /// positions. The speaker-layout work reads it; nothing displays it yet.
    pub mask: u32,
    /// Bits per sample as the endpoint's mix format stores them.
    pub bits: u16,
    /// The sample format in one short word — `f32` / `s24` / … — or `?` when
    /// the endpoint speaks a tag this module does not name.
    pub sample_format: String,
}

impl serde::Serialize for DeviceCaps {
    /// Hand-rolled so the one-line spelling travels with the numbers: `label`
    /// is computed, not stored, so it cannot drift from what `label()` prints.
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut st = serializer.serialize_struct("DeviceCaps", 6)?;
        st.serialize_field("sample_rate", &self.sample_rate)?;
        st.serialize_field("channels", &self.channels)?;
        st.serialize_field("mask", &self.mask)?;
        st.serialize_field("bits", &self.bits)?;
        st.serialize_field("sample_format", &self.sample_format)?;
        st.serialize_field("label", &self.label())?;
        st.end()
    }
}

impl DeviceCaps {
    /// The one line the interface shows. Kept here, next to the numbers, so the
    /// spelling cannot drift between the pickers and the diagnostics.
    pub fn label(&self) -> String {
        let khz = self.sample_rate as f64 / 1000.0;
        let rate = if khz.fract() == 0.0 {
            format!("{}", khz)
        } else {
            format!("{:.1}", khz)
        };
        format!("{} kHz · {} ch", rate, self.channels)
    }
}

static CACHE: OnceLock<Mutex<HashMap<String, DeviceCaps>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<String, DeviceCaps>> {
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Whether an endpoint accepts the engine's format as-is, per endpoint and
/// format header — the probe is not free and a device does not change its mind.
static SUPPORT: OnceLock<Mutex<HashMap<String, bool>>> = OnceLock::new();

fn support_cache() -> &'static Mutex<HashMap<String, bool>> {
    SUPPORT.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Forget every cached answer. Called when a device notification says the graph
/// moved, before the next enumeration reads it again.
pub fn clear_cache() {
    if let Ok(mut map) = cache().lock() {
        map.clear();
    }
    if let Ok(mut map) = support_cache().lock() {
        map.clear();
    }
}

/// Whether the endpoint accepts `format` in shared mode as-is —
/// `IsFormatSupported` answering S_OK for this exact shape, with no
/// closest-match substitution. The mix-format read above answers "what the
/// endpoint speaks"; this answers "does it speak ours", and it is what decides
/// whether a copy's render client is opened with the conversion flags or
/// without them.
///
/// Cached per endpoint and format header, on the same grounds as the
/// mix-format read: a device does not change its mind between two mirrors of
/// the same engine, and the probe is a COM round trip. A refusal of the *cache*
/// is not a refusal of the probe — the next mirror asks again.
pub fn accepts_shared_format(client: &IAudioClient, id: &str, format: &WAVEFORMATEX) -> bool {
    // The header struct is packed, so its fields are copied out by value before
    // anything takes their address (a `format!` argument would).
    let (tag, rate, channels, bits, align) = (
        format.wFormatTag,
        format.nSamplesPerSec,
        format.nChannels,
        format.wBitsPerSample,
        format.nBlockAlign,
    );
    let key = format!("{id}|{tag}|{rate}|{channels}|{bits}|{align}");
    if let Ok(map) = support_cache().lock() {
        if let Some(answer) = map.get(&key) {
            return *answer;
        }
    }
    let answer = probe_shared_format(client, format);
    if let Ok(mut map) = support_cache().lock() {
        map.insert(key, answer);
    }
    answer
}

/// The probe itself, on a client the caller already activated.
fn probe_shared_format(client: &IAudioClient, format: &WAVEFORMATEX) -> bool {
    let mut closest: *mut WAVEFORMATEX = std::ptr::null_mut();
    // SAFETY: client is an activated IAudioClient, format is the engine's own
    // canonical format and valid for the call, and the out pointer is ours.
    let hr =
        unsafe { client.IsFormatSupported(AUDCLNT_SHAREMODE_SHARED, format, Some(&mut closest)) };
    if !closest.is_null() {
        // SAFETY: balances the allocation IsFormatSupported made for the
        // closest match this probe is discarding.
        unsafe {
            CoTaskMemFree(Some(closest.cast::<core::ffi::c_void>()));
        }
    }
    debug!("IsFormatSupported(shared) answered {hr:?}");
    // S_OK is the exact match. S_FALSE ("here is a close one") and every
    // failure are the same answer for the caller: convert.
    hr.0 == S_OK
}

/// The cached capabilities of one endpoint, reading them the first time.
///
/// `None` means the endpoint refused to say — an endpoint that will not
/// activate is still routable, so the caller lists it without the line rather
/// than dropping it. A refusal is not cached: the next enumeration tries again,
/// the way a device that failed to open once is tried again on the next route.
pub fn for_endpoint(device: &IMMDevice, id: &str) -> Option<DeviceCaps> {
    if let Ok(map) = cache().lock() {
        if let Some(caps) = map.get(id) {
            return Some(caps.clone());
        }
    }
    let caps = read_caps(device)?;
    if let Ok(mut map) = cache().lock() {
        map.insert(id.to_string(), caps.clone());
    }
    debug!(
        "caps of {id}: {} Hz · {} ch",
        caps.sample_rate, caps.channels
    );
    Some(caps)
}

/// Activate a client for the format read and throw it away.
fn read_caps(device: &IMMDevice) -> Option<DeviceCaps> {
    let com_owned = crate::audio::init_com().ok()?;
    let result = read_caps_inner(device);
    crate::audio::uninit_com(com_owned);
    result
}

/// The sample-format word for an extensible format: the subtype GUID says
/// float or integer, the stored bits say the width.
fn sample_format_of(sub: &GUID, bits: u16) -> String {
    if *sub == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT {
        format!("f{bits}")
    } else {
        // PCM is the only other subtype a shared-mode mix format speaks in
        // practice; anything rarer is named, not guessed at.
        format!("s{bits}")
    }
}

/// The same word for a plain (non-extensible) format, from the tag alone.
fn sample_format_of_tag(tag: u16, bits: u16) -> String {
    match tag {
        WAVE_FORMAT_IEEE_FLOAT_TAG => format!("f{bits}"),
        WAVE_FORMAT_PCM_TAG => format!("s{bits}"),
        _ => "?".to_string(),
    }
}

fn read_caps_inner(device: &IMMDevice) -> Option<DeviceCaps> {
    let client: IAudioClient = match unsafe { device.Activate(CLSCTX_ALL, None) } {
        Ok(client) => client,
        Err(e) => {
            debug!("Activate(IAudioClient) for caps failed: {e}");
            return None;
        }
    };
    let wfx = match unsafe { client.GetMixFormat() } {
        Ok(wfx) => wfx,
        Err(e) => {
            debug!("GetMixFormat for caps failed: {e}");
            return None;
        }
    };
    let caps = unsafe {
        // SAFETY: wfx is a valid WAVEFORMATEX owned by this read.
        let fmt: &WAVEFORMATEX = &*wfx;
        // A mix format is almost always WAVEFORMATEXTENSIBLE — the tag that
        // carries the channel mask and the true subtype — but a plain
        // WAVEFORMATEX is legal, and one that names no positions gets a mask
        // of zero rather than a guess.
        //
        // The extension is only read when the buffer can hold it: the format
        // is `size_of::<WAVEFORMATEX>() + cbSize` bytes, and a full extensible
        // appends 22 (`dwChannelMask` + `SubFormat`). The tag alone is not the
        // guarantee — a malformed driver answer naming EXTENSIBLE with a short
        // `cbSize` would put both reads past the allocation — so the same
        // length gate `SampleFormat::parse` keeps (`duplication/format.rs`)
        // keeps this one; a short buffer degrades to the plain branch, mask 0
        // and a format word of `?`.
        let (mask, sample_format) =
            if fmt.wFormatTag == EXTENSIBLE_TAG && fmt.cbSize >= EXTENSIBLE_CB_SIZE {
                // The GUID's natural alignment can exceed the buffer's, so the
                // extensible fields are read by value rather than through a
                // reference to the wider struct — and the reads are by-value
                // and unaligned.
                let ext = (fmt as *const WAVEFORMATEX).cast::<WAVEFORMATEXTENSIBLE>();
                let mask = core::ptr::addr_of!((*ext).dwChannelMask).read_unaligned();
                let sub = core::ptr::addr_of!((*ext).SubFormat).read_unaligned();
                (mask, sample_format_of(&sub, fmt.wBitsPerSample))
            } else {
                (0, sample_format_of_tag(fmt.wFormatTag, fmt.wBitsPerSample))
            };
        DeviceCaps {
            sample_rate: fmt.nSamplesPerSec,
            channels: fmt.nChannels,
            mask,
            bits: fmt.wBitsPerSample,
            sample_format,
        }
    };
    // SAFETY: balances GetMixFormat's allocation.
    unsafe {
        CoTaskMemFree(Some(wfx.cast::<core::ffi::c_void>()));
    }
    Some(caps)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The one line the interface shows, and the two shapes a rate can take:
    /// 48000 Hz is "48", 44100 Hz is "44.1" — never "48.0" for a round number,
    /// and never a decimal the endpoint did not say.
    #[test]
    fn the_label_says_what_the_endpoint_said() {
        let caps = |rate: u32, ch: u16| DeviceCaps {
            sample_rate: rate,
            channels: ch,
            mask: 0,
            bits: 32,
            sample_format: "f32".to_string(),
        };
        assert_eq!(caps(48000, 2).label(), "48 kHz · 2 ch");
        assert_eq!(caps(44100, 6).label(), "44.1 kHz · 6 ch");
        assert_eq!(caps(96000, 2).label(), "96 kHz · 2 ch");
    }

    /// The serialized shape the pickers read: the computed label travels with
    /// the numbers, so the frontend never grows its own formatting.
    #[test]
    fn the_payload_carries_the_label_it_prints() {
        let caps = DeviceCaps {
            sample_rate: 48000,
            channels: 2,
            mask: 3,
            bits: 32,
            sample_format: "f32".to_string(),
        };
        let json = serde_json::to_value(&caps).unwrap();
        assert_eq!(json["label"], "48 kHz · 2 ch");
        assert_eq!(json["sample_rate"], 48000);
        assert_eq!(json["channels"], 2);
        assert_eq!(json["mask"], 3);
        assert_eq!(json["bits"], 32);
        assert_eq!(json["sample_format"], "f32");
    }
}
