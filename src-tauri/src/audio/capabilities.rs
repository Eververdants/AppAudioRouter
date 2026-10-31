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
use windows::Win32::Media::Audio::{IAudioClient, IMMDevice, WAVEFORMATEX};
use windows::Win32::System::Com::{CoTaskMemFree, CLSCTX_ALL};

/// The mix-format facts a route cares about, as the UI prints them.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct DeviceCaps {
    /// The endpoint's shared-mode sample rate, in Hz.
    pub sample_rate: u32,
    /// Channels in the endpoint's mix format.
    pub channels: u16,
}

impl DeviceCaps {
    /// The one line the interface shows. Kept here, next to the numbers, so the
    /// spelling cannot drift between the settings page and the diagnostics.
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

/// Forget every cached answer. Called when a device notification says the graph
/// moved, before the next enumeration reads it again.
pub fn clear_cache() {
    if let Ok(mut map) = cache().lock() {
        map.clear();
    }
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
        DeviceCaps {
            sample_rate: fmt.nSamplesPerSec,
            channels: fmt.nChannels,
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
        assert_eq!(
            DeviceCaps {
                sample_rate: 48000,
                channels: 2
            }
            .label(),
            "48 kHz · 2 ch"
        );
        assert_eq!(
            DeviceCaps {
                sample_rate: 44100,
                channels: 6
            }
            .label(),
            "44.1 kHz · 6 ch"
        );
        assert_eq!(
            DeviceCaps {
                sample_rate: 96000,
                channels: 2
            }
            .label(),
            "96 kHz · 2 ch"
        );
    }
}
