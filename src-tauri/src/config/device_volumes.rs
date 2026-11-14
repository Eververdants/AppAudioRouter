//! Device shares, in two layers: what the **device** is stored at, and — over
//! it — what one **route** asks for instead. The same shape the delays keep:
//! the device layer is the file's original shape and a property of the
//! hardware; the route layer is a copy of that device as *this route* uses it,
//! written from the board's tuning strip. Files written by older builds carry
//! only the device layer and load as such.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::file_io::{persist_json, read_or_default};

/// The separator between an override key's two halves — the same control
/// character the delay overrides use, so the two files cannot disagree about
/// how a pair is spelled.
const OVERRIDE_SEP: char = '\u{1f}';

fn override_key(exe: &str, device_id: &str) -> String {
    format!("{exe}{OVERRIDE_SEP}{device_id}")
}

/// Per-device volume store: device_id -> percent (0–100), with a route layer
/// over it.
///
/// The value is a device's share of the group's loudest device: a mirror is
/// scaled by `own / max`, so 100 means "play at the level the app asked for"
/// and is not persisted. Software gain can only attenuate, which is why the
/// loudest device is the reference the rest are measured against — the same
/// shape as delays, where the earliest device is the reference.
#[derive(Debug, Default, Serialize, Deserialize)]
pub struct VolumeMap {
    #[serde(default)]
    volumes: HashMap<String, u32>,
    /// Route overrides: "`exe`␟`device`" -> percent. Absent unless a route
    /// asked this device for a different share than the device's own.
    #[serde(default)]
    overrides: HashMap<String, u32>,
}

impl VolumeMap {
    /// Pull every stored share into the range this build allows.
    ///
    /// Same reason the delays, the source levels and the primary volumes are
    /// clamped on the way in: the file is user-editable and was written by
    /// older versions, and neither is bound by what the app here assumes. A
    /// share of 250 would become the group's reference — every other device
    /// scaled against a number no UI ever produced, and the one device it came
    /// from the copy that can never be attenuated. 100 is the unset neutral
    /// (`set` never stores it), so a clamped-to-neutral entry is dropped; 0 is
    /// a legitimate stored value — mute — and stays.
    fn clamp_to_range(&mut self) {
        for share in self.volumes.values_mut() {
            *share = (*share).min(100);
        }
        self.volumes.retain(|_, share| *share != 100);
        for share in self.overrides.values_mut() {
            *share = (*share).min(100);
        }
        self.overrides.retain(|_, share| *share != 100);
    }

    /// The device's own share (100 when unset).
    fn default_of(&self, device_id: &str) -> u32 {
        self.volumes.get(device_id).copied().unwrap_or(100)
    }

    /// The share one route's copy of a device plays at: the route's override
    /// when one stands, the device's own value when not.
    fn effective(&self, exe: &str, device_id: &str) -> u32 {
        self.overrides
            .get(&override_key(exe, device_id))
            .copied()
            .unwrap_or_else(|| self.default_of(device_id))
    }

    /// Store one route's override for a device. The neutral 100 % is the
    /// absence here too — it is removed rather than stored, the same rule
    /// `set` keeps for the device layer. So is the device's own share:
    /// inheriting is the absence, and a second copy of the same number under
    /// another name is a drift waiting to happen — writing the inherited
    /// number back removes the override, the same rule the delay overrides
    /// keep (see `config::delays`).
    fn store_override(&mut self, exe: &str, device_id: &str, percent: u32) {
        if percent >= 100 || percent == self.default_of(device_id) {
            self.overrides.remove(&override_key(exe, device_id));
        } else {
            self.overrides.insert(override_key(exe, device_id), percent);
        }
    }
}

/// Manages the per-device volume config file (interior mutability for Tauri State).
pub struct VolumeConfig {
    inner: Mutex<VolumeConfigInner>,
}

struct VolumeConfigInner {
    path: PathBuf,
    map: VolumeMap,
}

impl VolumeConfig {
    /// Load config from the app data directory.
    pub fn load(app_handle: &AppHandle) -> Result<Self, String> {
        let path = app_handle
            .path()
            .app_data_dir()
            .map_err(|e| format!("app_data_dir failed: {e}"))?
            .join("device-volumes.json");

        let mut map: VolumeMap = read_or_default(&path);
        map.clamp_to_range();

        Ok(Self {
            inner: Mutex::new(VolumeConfigInner { path, map }),
        })
    }

    /// The share one route's copy of a device plays at: the route's override
    /// when one stands, the device's own value when not. This is what an
    /// engine reads when it lands.
    pub fn get_for_route(&self, exe: &str, device_id: &str) -> u32 {
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .map
            .effective(exe, device_id)
    }

    /// Set one device's volume (0–100) and persist. 100 removes the entry.
    pub fn set(&self, device_id: &str, percent: u32) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        if percent >= 100 {
            // The default (100 %) is not stored, so a reset round-trips back to
            // the same neutral value the frontend assumes. Clamping here would
            // make 100 collapse to 99 and the two sides would disagree forever.
            inner.map.volumes.remove(device_id);
        } else {
            inner.map.volumes.insert(device_id.to_string(), percent);
        }
        inner.persist()
    }

    /// Set one route's override for a device and persist. Writing the device's
    /// own share (or the 100 % neutral) removes the override — inheriting is
    /// the absence, the same rule the delay overrides keep.
    pub fn set_route(&self, exe: &str, device_id: &str, percent: u32) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        inner.map.store_override(exe, device_id, percent);
        inner.persist()
    }

    /// Every route override as `(exe, device_id, percent)` triples.
    pub fn overrides_all(&self) -> Vec<(String, String, u32)> {
        let inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        inner
            .map
            .overrides
            .iter()
            .map(|(k, v)| {
                let (exe, device) = k.split_once(OVERRIDE_SEP).unwrap_or((k.as_str(), ""));
                (exe.to_string(), device.to_string(), *v)
            })
            .collect()
    }

    /// All entries as `(device_id, percent)` pairs.
    pub fn all(&self) -> Vec<(String, u32)> {
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .map
            .volumes
            .iter()
            .map(|(k, v)| (k.clone(), *v))
            .collect()
    }

    /// Forget every share, both layers — the "start clean" the tour's inherit
    /// screen offers a machine walking in from an older release.
    pub fn clear(&self) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        inner.map.volumes.clear();
        inner.map.overrides.clear();
        inner.persist()
    }
}

impl VolumeConfigInner {
    /// Persist to disk.
    fn persist(&self) -> Result<(), String> {
        persist_json(&self.path, &self.map)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_device_volume_past_the_ceiling_does_not_reach_the_engine() {
        let mut map: VolumeMap =
            serde_json::from_str(r#"{"volumes": {"loud": 250, "muted": 0, "fine": 40}}"#).unwrap();
        map.clamp_to_range();
        // 250 clamps to the unset neutral, which is never stored: left alone it
        // would be the group's reference that no UI ever produced.
        assert!(!map.volumes.contains_key("loud"));
        // 0 is mute — a legitimate stored value.
        assert_eq!(map.volumes.get("muted"), Some(&0));
        assert_eq!(map.volumes.get("fine"), Some(&40));
    }

    /// The route layer's semantics, one walk: cover, inherit, yield back, and
    /// stay out of another route's way — mirroring the delay overrides, which
    /// is the point: one model, two axes.
    #[test]
    fn a_route_override_covers_the_device_share_and_yields_back_to_it() {
        let mut map = VolumeMap::default();
        map.volumes.insert("dev".to_string(), 60);
        assert_eq!(map.effective("a.exe", "dev"), 60);
        map.store_override("a.exe", "dev", 30);
        assert_eq!(map.effective("a.exe", "dev"), 30);
        assert_eq!(
            map.effective("b.exe", "dev"),
            60,
            "one route's override is one route's"
        );
        // 100 is the neutral: writing it yields the copy back to the device.
        map.store_override("a.exe", "dev", 100);
        assert!(!map.overrides.contains_key(&override_key("a.exe", "dev")));
        // 0 is mute — a value of its own, stored.
        map.store_override("a.exe", "dev", 0);
        assert_eq!(map.effective("a.exe", "dev"), 0);
    }

    /// Writing the device's own share back is how a copy returns to it: the
    /// override is removed, not stored as a second copy of the number — the
    /// same delete-on-equal rule the delay overrides keep. A share that differs
    /// from the device's own is a fact of this route and stays.
    #[test]
    fn writing_the_devices_own_share_back_removes_the_override() {
        let mut map = VolumeMap::default();
        map.volumes.insert("dev".to_string(), 70);
        // A different share is this route's own number: it stands.
        map.store_override("a.exe", "dev", 60);
        assert_eq!(map.overrides.get(&override_key("a.exe", "dev")), Some(&60));
        assert_eq!(map.effective("a.exe", "dev"), 60);
        // The device's own share written back is inheriting, not a second copy:
        // the override goes, and the effective value is unchanged.
        map.store_override("a.exe", "dev", 70);
        assert!(!map.overrides.contains_key(&override_key("a.exe", "dev")));
        assert_eq!(map.effective("a.exe", "dev"), 70);
        // Another route of the same device never had an override to remove.
        assert_eq!(map.effective("b.exe", "dev"), 70);
    }

    /// An older build's file loads with an empty route layer, and a clamped
    /// override is dropped the same way a clamped default is.
    #[test]
    fn the_override_layer_round_trips_and_older_files_load_without_it() {
        let mut map: VolumeMap = serde_json::from_str(r#"{"volumes": {"dev": 60}}"#).unwrap();
        assert!(map.overrides.is_empty());
        map.overrides.insert(override_key("a.exe", "dev"), 30);
        let back: VolumeMap = serde_json::from_str(&serde_json::to_string(&map).unwrap()).unwrap();
        assert_eq!(back.effective("a.exe", "dev"), 30);
        assert_eq!(back.effective("b.exe", "dev"), 60);
        let mut clamped = back;
        clamped.overrides.insert(override_key("c.exe", "dev"), 250);
        clamped.clamp_to_range();
        assert!(!clamped
            .overrides
            .contains_key(&override_key("c.exe", "dev")));
    }
}
