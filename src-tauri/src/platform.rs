//! What Windows this is.
//!
//! Process loopback — the thing multi-device output and feeds are built on —
//! needs Windows 11's build 20348 or newer, and a Windows 10 machine cannot be
//! told apart from a Windows 11 one by the features it offers: the API is
//! simply absent. Reading the build is how the interface says so *before* the
//! user builds a route that cannot work, instead of in the error card after.
//!
//! The number comes from the registry rather than `GetVersionExW`: the API lies
//! (6.2) to any process whose manifest does not declare Windows 10, and a
//! compatibility section that drifts would make the check lie with it. The
//! registry value is what `winver` shows, and it does not move.

use std::sync::OnceLock;

use log::debug;
use windows::core::PCWSTR;
use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};

/// The build the loopback features are documented from.
pub const LOOPBACK_BUILD: u32 = 20348;

static BUILD: OnceLock<Option<u32>> = OnceLock::new();

/// The OS build number, read once and remembered. `None` when the registry
/// would not say, which is its own kind of answer: the interface then says
/// "unreadable" rather than guessing.
pub fn os_build() -> Option<u32> {
    *BUILD.get_or_init(read_build)
}

/// Whether a build can carry process loopback.
///
/// Not knowing is not refusing: the enumeration will answer soon enough, and a
/// gate built on a failed read would lock out machines it works on.
pub fn build_supports_loopback(build: Option<u32>) -> bool {
    match build {
        Some(build) => build >= LOOPBACK_BUILD,
        None => true,
    }
}

/// Whether the running Windows can carry process loopback.
pub fn supports_process_loopback() -> bool {
    build_supports_loopback(os_build())
}

/// The build the per-app routing channel is attested from: Windows 10 1809,
/// the oldest one whose `IAudioPolicyConfigFactory` (IID `2a59116d-…`) is known
/// to carry the persisted-endpoint slots at 25/26 with the documented
/// signatures. Below it the class may exist in a layout nobody has read, and
/// the slots are addressed by position — so the valve refuses rather than call.
pub const ROUTING_BUILD: u32 = 17763;

/// Whether a build can carry the per-app routing channel.
///
/// Same philosophy as [`build_supports_loopback`]: an unreadable build is not a
/// refusal — the factory activation will answer for itself soon enough.
pub fn build_supports_routing(build: Option<u32>) -> bool {
    match build {
        Some(build) => build >= ROUTING_BUILD,
        None => true,
    }
}

fn read_build() -> Option<u32> {
    let value = reg_string(
        r"SOFTWARE\Microsoft\Windows NT\CurrentVersion",
        "CurrentBuildNumber",
    )?;
    parse_build(&value)
}

/// Parse the build out of the registry's own spelling — digits, maybe padded
/// with whitespace. Anything else is unreadable, not zero.
fn parse_build(value: &str) -> Option<u32> {
    let trimmed = value.trim();
    if trimmed.is_empty() || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    trimmed.parse().ok()
}

fn reg_string(subkey: &str, value: &str) -> Option<String> {
    let subkey_wide: Vec<u16> = subkey.encode_utf16().chain([0]).collect();
    let value_wide: Vec<u16> = value.encode_utf16().chain([0]).collect();

    // First call sizes the value, second call reads it. A build number fits in
    // a dozen bytes, but a `DisplayVersion` ("24H2") shares the same helper, so
    // the buffer grows rather than being fixed.
    let mut size: u32 = 0;
    // SAFETY: null data pointer with a size of zero is the documented way to ask
    // for the value's length; the flags restrict the type to REG_SZ.
    let sized = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            PCWSTR(subkey_wide.as_ptr()),
            PCWSTR(value_wide.as_ptr()),
            RRF_RT_REG_SZ,
            None,
            None,
            Some(&mut size),
        )
    };
    if sized != ERROR_SUCCESS {
        debug!("RegGetValueW(size) for {value} failed: {sized:?}");
        return None;
    }

    let mut buffer: Vec<u16> = vec![0; (size as usize).max(2) / 2];
    let mut read = (buffer.len() as u32) * 2;
    // SAFETY: the buffer is at least `read` bytes and `read` is its exact size.
    let read_result = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            PCWSTR(subkey_wide.as_ptr()),
            PCWSTR(value_wide.as_ptr()),
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut read),
        )
    };
    if read_result != ERROR_SUCCESS {
        debug!("RegGetValueW for {value} failed: {read_result:?}");
        return None;
    }

    let len = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
    Some(String::from_utf16_lossy(&buffer[..len]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_build_number_is_the_digits_it_was_given() {
        assert_eq!(parse_build("26100"), Some(26100));
        assert_eq!(parse_build(" 20348 "), Some(20348));
        assert_eq!(parse_build(""), None);
        assert_eq!(parse_build("24H2"), None);
        assert_eq!(
            parse_build("2610\n"),
            Some(2610),
            "trailing whitespace is padding, not a broken read"
        );
        assert_eq!(parse_build("26x10"), None, "a broken read is not a build");
    }

    #[test]
    fn the_loopback_line_is_drawn_at_the_documented_build() {
        // 20348 is a Windows Server 2022 / Windows 11 build, and the oldest one
        // with the process-loopback activation this app is built on.
        assert!(build_supports_loopback(Some(20348)));
        assert!(build_supports_loopback(Some(26100)));
        assert!(
            !build_supports_loopback(Some(19045)),
            "Windows 10 22H2 has no loopback"
        );
        // A machine that would not say is not a machine that is refused.
        assert!(build_supports_loopback(None));
    }

    #[test]
    fn the_routing_line_is_drawn_at_the_attested_factory() {
        // 1809 is the oldest build whose downlevel factory (IID `2a59116d-…`)
        // is attested to carry the persisted-endpoint slots at 25/26.
        assert!(build_supports_routing(Some(17763)));
        assert!(build_supports_routing(Some(19045)));
        assert!(build_supports_routing(Some(26100)));
        assert!(
            !build_supports_routing(Some(17134)),
            "Windows 10 1803 predates the attested factory"
        );
        // A machine that would not say is not a machine that is refused.
        assert!(build_supports_routing(None));
    }
}
