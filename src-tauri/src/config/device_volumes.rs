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

use super::file_io::{persist_change, read_or_default};

/// The separator between an override key's two halves: a control character,
/// which neither a device id nor an executable name can carry, so the pair
/// stays decodable in both directions.
const OVERRIDE_SEP: char = '\u{1f}';

fn override_key(exe: &str, device_id: &str) -> String {
    // The executable's spelling depends on the launch (and on whichever path
    // Windows reports); the same program routed twice must hit the same
    // override, so the executable half is canonical here. The device id is left
    // exactly as the audio service gave it.
    format!("{}{OVERRIDE_SEP}{device_id}", exe.to_ascii_lowercase())
}

/// Per-device volume store: device_id -> percent (0–100), with a route layer
/// over it.
///
/// The value is a device's share of the group's loudest device: a mirror is
/// scaled by `own / max`, so 100 means "play at the level the app asked for"
/// and is not persisted. Software gain can only attenuate, which is why the
/// loudest device is the reference the rest are measured against — the same
/// shape as delays, where the earliest device is the reference.
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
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
        // The route layer's keys are rebuilt through `override_key`, so a file
        // written before the executable half was lower-cased — or by a launch
        // that spelled its name differently — converges on the same key the
        // writer and reader use. Two spellings of one (exe, device) pair are
        // one override; the map survives the collision as whichever wins, which
        // is the same value for both, so the choice does not matter.
        let stored = std::mem::take(&mut self.overrides);
        self.overrides = stored
            .into_iter()
            .map(|(key, share)| {
                let canonical = match key.split_once(OVERRIDE_SEP) {
                    Some((exe, device)) => override_key(exe, device),
                    None => key,
                };
                (canonical, share.min(100))
            })
            .filter(|(_, share)| *share != 100)
            .collect();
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
    /// number back removes the override. This is the only route layer left:
    /// delay belongs to the device and has none (see `config::delays`).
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
        let VolumeConfigInner { path, map } = &mut *inner;
        persist_change(map, path, |next| {
            if percent >= 100 {
                // The default (100 %) is not stored, so a reset round-trips back
                // to the same neutral value the frontend assumes. Clamping here
                // would make 100 collapse to 99 and the two sides would disagree
                // forever.
                next.volumes.remove(device_id);
            } else {
                next.volumes.insert(device_id.to_string(), percent);
            }
            Ok(())
        })
    }

    /// Set one route's override for a device and persist. Writing the device's
    /// own share (or the 100 % neutral) removes the override — inheriting is
    /// the absence.
    pub fn set_route(&self, exe: &str, device_id: &str, percent: u32) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        let VolumeConfigInner { path, map } = &mut *inner;
        persist_change(map, path, |next| {
            next.store_override(exe, device_id, percent);
            Ok(())
        })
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
        let VolumeConfigInner { path, map } = &mut *inner;
        persist_change(map, path, |next| {
            next.volumes.clear();
            next.overrides.clear();
            Ok(())
        })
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
    /// stay out of another route's way.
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
    /// override is removed, not stored as a second copy of the number. A share
    /// that differs from the device's own is a fact of this route and stays.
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

    /// The executable's spelling varies with the launch; one program must find
    /// one override whichever case its session reported, and a file written
    /// under a mixed-case key must load back onto the canonical one.
    #[test]
    fn an_override_written_in_one_case_is_read_in_any_case() {
        let mut map = VolumeMap::default();
        map.volumes.insert("dev".to_string(), 60);
        map.store_override("Chrome.exe", "dev", 30);
        assert_eq!(map.effective("chrome.exe", "dev"), 30);
        assert_eq!(map.effective("CHROME.EXE", "dev"), 30);
        assert_eq!(map.effective("Chrome.exe", "dev"), 30);
        assert!(map
            .overrides
            .contains_key(&override_key("chrome.exe", "dev")));

        // An older file with a mixed-case key converges on load. The separator
        // is a control character, so the fixture spells it as the JSON escape
        // (`\u001f`) rather than embedding it raw — serde_json refuses raw
        // control characters in a string.
        let mut loaded: VolumeMap = serde_json::from_str(
            r#"{"volumes": {"dev": 60}, "overrides": {"Chrome.exe\u001fdev": 25}}"#,
        )
        .unwrap();
        loaded.clamp_to_range();
        assert_eq!(loaded.effective("chrome.exe", "dev"), 25);
        assert_eq!(loaded.effective("CHROME.EXE", "dev"), 25);
        assert_eq!(loaded.overrides.len(), 1);
    }

    /// Both layers have to survive a refused write together: the device share
    /// is the reference the engine scales every copy against, and the route
    /// override is the number one route asked for. A memory that moved while
    /// the file stayed would make the copies play a share the next launch
    /// forgets — and the peel below would wipe both over the same refusal.
    #[test]
    fn a_failed_write_leaves_both_volume_layers_and_the_wipe_alone() {
        let dir = std::env::temp_dir().join(format!("aar-volume-write-{}", std::process::id()));
        let path = dir.join("device-volumes.json");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&path).unwrap();
        let map = VolumeMap {
            volumes: HashMap::from([("dev".to_string(), 60)]),
            overrides: HashMap::from([(override_key("a.exe", "dev"), 30)]),
        };
        let config = VolumeConfig {
            inner: Mutex::new(VolumeConfigInner { path, map }),
        };

        assert!(config.set("dev", 40).is_err());
        assert_eq!(config.all(), vec![("dev".to_string(), 60)]);
        assert!(config.set_route("a.exe", "dev", 20).is_err());
        assert_eq!(config.get_for_route("a.exe", "dev"), 30);
        assert!(config.clear().is_err());
        assert_eq!(config.all(), vec![("dev".to_string(), 60)]);
        assert_eq!(config.get_for_route("a.exe", "dev"), 30);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
