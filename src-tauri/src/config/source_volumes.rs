//! Per-program levels: exe name -> percent of what that program produced.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::file_io::{persist_change, read_or_default};
use super::{SOURCE_VOLUME_MAX, SOURCE_VOLUME_NEUTRAL};

/// Per-program levels, keyed by executable name.
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct SourceVolumeMap {
    #[serde(default)]
    volumes: HashMap<String, u32>,
}

impl SourceVolumeMap {
    /// Pull every stored level into the range this build allows.
    ///
    /// Same reason the delays are clamped on the way in: the file is user-editable
    /// and was written by older versions, and neither is bound by what the engine
    /// here can do with the number. A level of a million is a gain of ten thousand
    /// on the way to every routed device — the program's noise floor and its peaks
    /// amplified together into a wall of clipping — and one the frontend has never
    /// offered would sit there quietly destroying the audio until someone looked.
    fn clamp_to_range(&mut self) {
        for level in self.volumes.values_mut() {
            *level = (*level).min(SOURCE_VOLUME_MAX);
        }
        self.volumes
            .retain(|_, level| *level != SOURCE_VOLUME_NEUTRAL);
    }

    /// The level for `exe_name`, neutral when nothing is stored.
    ///
    /// Searched without regard to case, like every other exe-keyed map: a name
    /// carries whatever case the launch used, so the engine's spelling and the
    /// one on file are not guaranteed to match. Read by exact key, a stored 40
    /// would be missed and the program would play at the neutral level while
    /// the file said otherwise — and the settings page would still show the 40.
    pub fn level(&self, exe_name: &str) -> u32 {
        self.volumes
            .iter()
            .find(|(stored, _)| stored.eq_ignore_ascii_case(exe_name))
            .map(|(_, level)| *level)
            .unwrap_or(SOURCE_VOLUME_NEUTRAL)
    }

    /// Store one program's level, or clear it when it is the neutral value.
    pub fn store(&mut self, exe_name: &str, percent: u32) -> Result<(), String> {
        if percent > SOURCE_VOLUME_MAX {
            return Err(format!(
                "source volume {percent} is out of range (0–{SOURCE_VOLUME_MAX})"
            ));
        }
        // Every spelling of this program goes before the new entry arrives, so
        // one executable holds exactly one level: two entries for one program
        // leave the other one on file, reported to the settings page and read
        // by no engine.
        self.volumes
            .retain(|stored, _| !stored.eq_ignore_ascii_case(exe_name));
        // Unlike a device volume, the neutral value is not the top of the
        // range here, it is the middle of it: only equality means "as the
        // program made it", which is why this is not the `>=` the device
        // config uses. The retain above is that removal.
        if percent != SOURCE_VOLUME_NEUTRAL {
            self.volumes.insert(exe_name.to_string(), percent);
        }
        Ok(())
    }
}

/// Manages the per-program level file (interior mutability for Tauri State).
///
/// Keyed by **executable name, not PID**, for the same reason the routing
/// assignments are: a program can hold several audio sessions under several
/// PIDs, and the level belongs to the program.
pub struct SourceVolumeConfig {
    inner: Mutex<SourceVolumeConfigInner>,
}

struct SourceVolumeConfigInner {
    path: PathBuf,
    map: SourceVolumeMap,
}

impl SourceVolumeConfig {
    /// Load config from the app data directory.
    pub fn load(app_handle: &AppHandle) -> Result<Self, String> {
        let path = app_handle
            .path()
            .app_data_dir()
            .map_err(|e| format!("app_data_dir failed: {e}"))?
            .join("source-volumes.json");

        let mut map: SourceVolumeMap = read_or_default(&path);
        map.clamp_to_range();

        Ok(Self {
            inner: Mutex::new(SourceVolumeConfigInner { path, map }),
        })
    }

    /// One program's level (neutral when unset).
    pub fn get(&self, exe_name: &str) -> u32 {
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .map
            .level(exe_name)
    }

    /// Set one program's level and persist.
    pub fn set(&self, exe_name: &str, percent: u32) -> Result<(), String> {
        let mut inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let SourceVolumeConfigInner { path, map } = &mut *inner;
        persist_change(map, path, |next| next.store(exe_name, percent))
    }

    /// Set several programs' levels as one published change.
    ///
    /// The level alignment writes a whole group at once. Per-program writes
    /// meant a refused file could leave half the group at its old level while
    /// the first half had already been pushed to the engines — a group the user
    /// asked to even out, left uneven. One map, one persist: the whole batch
    /// lands or none of it does.
    pub fn set_many(&self, levels: &[(String, u32)]) -> Result<(), String> {
        let mut inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let SourceVolumeConfigInner { path, map } = &mut *inner;
        persist_change(map, path, |next| {
            for (exe_name, percent) in levels {
                next.store(exe_name, *percent)?;
            }
            Ok(())
        })
    }

    /// All entries as `(exe_name, percent)` pairs.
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

    /// Forget every level — the "start clean" the tour's inherit screen offers
    /// a machine walking in from an older release.
    pub fn clear(&self) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        let SourceVolumeConfigInner { path, map } = &mut *inner;
        persist_change(map, path, |next| {
            next.volumes.clear();
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_source_level_roundtrips_above_neutral() {
        let mut map = SourceVolumeMap::default();
        map.store("quiet.exe", 250).unwrap();
        let json = serde_json::to_string(&map).unwrap();
        let back: SourceVolumeMap = serde_json::from_str(&json).unwrap();
        // The whole point of this file: a value above 100 has to survive the
        // round trip, because that is the only way a quiet program is brought
        // up to its neighbours.
        assert_eq!(back.level("quiet.exe"), 250);
    }

    #[test]
    fn a_source_level_falls_back_to_neutral_when_unset() {
        let map = SourceVolumeMap::default();
        assert_eq!(map.level("never-seen.exe"), SOURCE_VOLUME_NEUTRAL);
    }

    #[test]
    fn the_neutral_source_level_is_cleared_rather_than_stored() {
        let mut map = SourceVolumeMap::default();
        map.store("a.exe", 40).unwrap();
        assert_eq!(map.level("a.exe"), 40);
        map.store("a.exe", SOURCE_VOLUME_NEUTRAL).unwrap();
        // Cleared, not stored as 100: a reset has to come back to the same
        // shape as a program that was never touched.
        assert!(map.volumes.is_empty());
        // 100 is the middle of this range, so the rule is equality and not the
        // `>=` the attenuation-only device config uses.
        map.store("a.exe", 101).unwrap();
        assert_eq!(map.level("a.exe"), 101);
    }

    #[test]
    fn a_source_level_past_the_ceiling_is_refused() {
        let mut map = SourceVolumeMap::default();
        assert!(map.store("loud.exe", SOURCE_VOLUME_MAX + 1).is_err());
        assert!(map.store("loud.exe", SOURCE_VOLUME_MAX).is_ok());
        assert_eq!(map.level("loud.exe"), SOURCE_VOLUME_MAX);
    }

    #[test]
    fn a_source_level_is_read_and_stored_whatever_case_the_launch_used() {
        // The key is an image name, and the engine asks by the spelling its route
        // was made under while the file holds whatever case an earlier launch
        // used. Matched exactly, a stored 40 read as the neutral 100 and a fresh
        // write opened a second entry for one program.
        let mut map: SourceVolumeMap =
            serde_json::from_str(r#"{"volumes": {"Chrome.exe": 40}}"#).unwrap();
        assert_eq!(map.level("chrome.exe"), 40);
        map.store("chrome.exe", 250).unwrap();
        assert_eq!(map.volumes.len(), 1, "one program, one entry");
        assert_eq!(map.level("CHROME.EXE"), 250);
        // Clearing reaches the entry from any spelling too.
        map.store("Chrome.exe", SOURCE_VOLUME_NEUTRAL).unwrap();
        assert!(map.volumes.is_empty());
    }

    /// The engine applies this level to the program's audio on its way out; a
    /// refused write must leave the applied number where the file has it, or
    /// the program plays at a gain the next launch forgets.
    #[test]
    fn a_failed_write_leaves_the_settled_level_and_the_wipe_alone() {
        let dir = std::env::temp_dir().join(format!("aar-source-write-{}", std::process::id()));
        let path = dir.join("source-volumes.json");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&path).unwrap();
        let map = SourceVolumeMap {
            volumes: HashMap::from([("quiet.exe".to_string(), 250)]),
        };
        let config = SourceVolumeConfig {
            inner: Mutex::new(SourceVolumeConfigInner { path, map }),
        };

        assert!(config.set("quiet.exe", 40).is_err());
        assert_eq!(config.get("quiet.exe"), 250);
        assert!(config.clear().is_err());
        assert_eq!(config.get("quiet.exe"), 250);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The alignment writes a group as one change: every program moves
    /// together, or none of them does. A per-program write could stop at the
    /// first refusal with the earlier programs already raised on the engines.
    #[test]
    fn a_batch_of_levels_lands_as_one_change() {
        let dir = std::env::temp_dir().join(format!("aar-source-batch-{}", std::process::id()));
        let path = dir.join("source-volumes.json");
        let _ = std::fs::remove_dir_all(&dir);
        let config = SourceVolumeConfig {
            inner: Mutex::new(SourceVolumeConfigInner {
                path: path.clone(),
                map: SourceVolumeMap::default(),
            }),
        };
        let batch = vec![("a.exe".to_string(), 80), ("b.exe".to_string(), 160)];
        config.set_many(&batch).unwrap();
        assert_eq!(config.get("a.exe"), 80);
        assert_eq!(config.get("b.exe"), 160);
        let written: SourceVolumeMap =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(written.level("a.exe"), 80);
        assert_eq!(written.level("b.exe"), 160);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A batch with one bad value writes nothing — not even the entries that
    /// were valid — and a refused file leaves the memory where the old file
    /// has it.
    #[test]
    fn a_refused_or_invalid_batch_stores_nothing() {
        let dir = std::env::temp_dir().join(format!("aar-source-batch-bad-{}", std::process::id()));
        let path = dir.join("source-volumes.json");
        let _ = std::fs::remove_dir_all(&dir);
        let map = SourceVolumeMap {
            volumes: HashMap::from([("a.exe".to_string(), 40)]),
        };
        let config = SourceVolumeConfig {
            inner: Mutex::new(SourceVolumeConfigInner {
                path: path.clone(),
                map,
            }),
        };

        // One value past the ceiling: the whole batch is refused.
        assert!(config
            .set_many(&[
                ("a.exe".to_string(), 80),
                ("b.exe".to_string(), SOURCE_VOLUME_MAX + 1),
            ])
            .is_err());
        assert_eq!(config.get("a.exe"), 40);
        assert_eq!(config.get("b.exe"), SOURCE_VOLUME_NEUTRAL);
        assert!(!path.exists(), "a refused batch never reached the file");

        // A file that cannot be written refuses the whole batch too.
        std::fs::create_dir_all(&path).unwrap();
        assert!(config
            .set_many(&[("a.exe".to_string(), 80), ("b.exe".to_string(), 60),])
            .is_err());
        assert_eq!(config.get("a.exe"), 40);
        assert_eq!(config.get("b.exe"), SOURCE_VOLUME_NEUTRAL);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
