//! Per-device delay compensation, in two layers: what the **device** is
//! measured with, and — over it — what one **route** asks for instead.
//!
//! The device layer is the file's original shape: device id -> signed
//! milliseconds, a property of the hardware, edited from the settings page and
//! the calibration wizard. The route layer sits above it: "`exe`␟`device`" ->
//! milliseconds, a copy of that device as *this route* uses it, edited from the
//! board's tuning strip. The effective value is the override when one stands
//! and the device value when not; an override that repeats the device value is
//! dropped, because a second copy of the same number with a different name is
//! not a fact, it is a drift waiting to happen. Files written by older builds
//! carry only the device layer and load as such.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::file_io::{persist_json, read_or_default};
use super::DELAY_MAX_MS;

/// The separator between an override key's two halves. A device id is braces,
/// dots and hex; an executable name is a file name — neither can carry a
/// control character, so the pair stays decodable in both directions.
const OVERRIDE_SEP: char = '\u{1f}';

fn override_key(exe: &str, device_id: &str) -> String {
    format!("{exe}{OVERRIDE_SEP}{device_id}")
}

/// Per-device delay compensation store, in the two layers above.
///
/// Used to align a fast device (e.g. wired speakers) with a slow one (e.g. a
/// Bluetooth headset whose codec adds inherent hardware latency). Only mirrors
/// (duplicated devices) can be compensated — the primary device is played by
/// the OS directly.
///
/// A positive value holds that mirror back; a negative value marks it as the
/// earliest device of the group, which lifts every *other* mirror by the same
/// amount instead (software delay can only add latency, never remove it).
#[derive(Debug, Default, Serialize, Deserialize)]
pub struct DelayMap {
    #[serde(default)]
    pub(super) delays: HashMap<String, i32>,
    /// Route overrides: "`exe`␟`device`" -> milliseconds. Absent unless a route
    /// asked this device for a different compensation than the device's own.
    #[serde(default)]
    pub(super) overrides: HashMap<String, i32>,
}

/// Manages the delay config file (interior mutability for Tauri State).
pub struct DelayConfig {
    inner: Mutex<DelayConfigInner>,
}

struct DelayConfigInner {
    path: PathBuf,
    map: DelayMap,
}

impl DelayMap {
    /// Pull every stored value into the supported bounds: ones past the hard
    /// ceiling are clamped to it, and device entries clamped to 0 are dropped.
    /// The route layer keeps the delete-on-equal rule [`DelayMap::store_override`]
    /// writes with: an override that repeats the device's own value is a second
    /// copy of the same number, not a fact — but a 0 standing over a non-zero
    /// device is a real ask ("this copy plays with no added delay") and survives
    /// the load, exactly as the write path and the engine honor it.
    ///
    /// The file is user-editable and was written by older versions, and neither
    /// is bound by what this build supports: a delay past the engine's ring
    /// capacity would load here as-is and leave the mirrors truncating audio.
    fn sanitize(&mut self) {
        for delay in self.delays.values_mut() {
            *delay = (*delay).clamp(-DELAY_MAX_MS, DELAY_MAX_MS);
        }
        self.delays.retain(|_, delay| *delay != 0);
        for delay in self.overrides.values_mut() {
            *delay = (*delay).clamp(-DELAY_MAX_MS, DELAY_MAX_MS);
        }
        // Collect then remove: the judgement reads the device layer, so it
        // cannot run inside a `retain` that borrows the overrides mutably.
        let repeats: Vec<String> = self
            .overrides
            .iter()
            .filter(|(key, delay)| {
                let device = key.split_once(OVERRIDE_SEP).map(|(_, d)| d).unwrap_or("");
                **delay == self.default_of(device)
            })
            .map(|(key, _)| key.clone())
            .collect();
        for key in repeats {
            self.overrides.remove(&key);
        }
    }

    /// The device's own delay — the layer the settings page and the calibration
    /// wizard write (0 when unset).
    fn default_of(&self, device_id: &str) -> i32 {
        self.delays.get(device_id).copied().unwrap_or(0)
    }

    /// The delay one route's copy of a device is played at: the route's
    /// override when one stands, the device's own value when not.
    fn effective(&self, exe: &str, device_id: &str) -> i32 {
        self.overrides
            .get(&override_key(exe, device_id))
            .copied()
            .unwrap_or_else(|| self.default_of(device_id))
    }

    /// Store one device's delay, or — when it is 0 — make sure it is not stored.
    ///
    /// A zero delay is an absence, not a value. It is exactly what [`DelayMap::
    /// sanitize`] drops on the way in and what `get` answers for a device with no
    /// entry, so an entry that *holds* a 0 would be listed back to the frontend as
    /// a device somebody customised — a row in the settings page and a compensation
    /// the engine cannot apply, for a number that changes nothing. Same shape as
    /// the neutral source level, which is cleared rather than written.
    ///
    /// Past the hard ceiling the value is refused, not clamped: the caller is
    /// expected to stay inside the rail, and a silent clamp would leave the two
    /// sides disagreeing about the applied value. A refusal touches nothing.
    fn store(&mut self, device_id: &str, delay_ms: i32) -> Result<(), String> {
        if delay_ms.abs() > DELAY_MAX_MS {
            return Err(format!(
                "delay {delay_ms} ms is outside the supported ±{DELAY_MAX_MS} ms bound"
            ));
        }
        if delay_ms == 0 {
            self.delays.remove(device_id);
        } else {
            self.delays.insert(device_id.to_string(), delay_ms);
        }
        Ok(())
    }

    /// Store one route's override for a device, with the same rules the device
    /// layer keeps — and one more: an override that repeats the device's own
    /// value is removed rather than stored. Inheriting is the *meaning* of the
    /// absence, so writing the inherited number back is how a copy returns to
    /// its device's value; keeping it as a second entry would make the two
    /// layers disagree the next time only one of them is edited.
    fn store_override(&mut self, exe: &str, device_id: &str, delay_ms: i32) -> Result<(), String> {
        if delay_ms.abs() > DELAY_MAX_MS {
            return Err(format!(
                "delay {delay_ms} ms is outside the supported ±{DELAY_MAX_MS} ms bound"
            ));
        }
        if delay_ms == self.default_of(device_id) {
            self.overrides.remove(&override_key(exe, device_id));
        } else {
            self.overrides
                .insert(override_key(exe, device_id), delay_ms);
        }
        Ok(())
    }
}

impl DelayConfig {
    /// Load config from the app data directory.
    pub fn load(app_handle: &AppHandle) -> Result<Self, String> {
        let path = app_handle
            .path()
            .app_data_dir()
            .map_err(|e| format!("app_data_dir failed: {e}"))?
            .join("device-delays.json");

        let mut map: DelayMap = read_or_default(&path);
        map.sanitize();

        Ok(Self {
            inner: Mutex::new(DelayConfigInner { path, map }),
        })
    }

    /// Get one device's delay in milliseconds (0 when unset) — the device's
    /// own layer, the one the settings page and the calibration wizard edit.
    pub fn get(&self, device_id: &str) -> i32 {
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .map
            .default_of(device_id)
    }

    /// The delay one route's copy of a device plays at: the route's override
    /// when one stands, the device's own value when not. This is what an
    /// engine reads when it lands.
    pub fn get_for_route(&self, exe: &str, device_id: &str) -> i32 {
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .map
            .effective(exe, device_id)
    }

    /// Set one device's delay and persist. 0 removes the entry.
    ///
    /// The rule lives in [`DelayMap::store`], so the write path and the load path
    /// cannot disagree about whether a zero delay is a stored thing at all.
    pub fn set(&self, device_id: &str, delay_ms: i32) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        inner.map.store(device_id, delay_ms)?;
        inner.persist()
    }

    /// Set one route's override for a device and persist. Writing the device's
    /// own value removes the override — inheriting is the absence, see
    /// [`DelayMap::store_override`].
    pub fn set_route(&self, exe: &str, device_id: &str, delay_ms: i32) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        inner.map.store_override(exe, device_id, delay_ms)?;
        inner.persist()
    }

    /// Every route override as `(exe, device_id, delay_ms)` triples.
    pub fn overrides_all(&self) -> Vec<(String, String, i32)> {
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

    /// All entries as `(device_id, delay_ms)` pairs.
    pub fn all(&self) -> Vec<(String, i32)> {
        let inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        inner
            .map
            .delays
            .iter()
            .map(|(k, v)| (k.clone(), *v))
            .collect()
    }

    /// Forget every delay, both layers — the "start clean" the tour's inherit
    /// screen offers a machine walking in from an older release.
    pub fn clear(&self) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        inner.map.delays.clear();
        inner.map.overrides.clear();
        inner.persist()
    }
}

impl DelayConfigInner {
    /// Persist to disk.
    fn persist(&self) -> Result<(), String> {
        persist_json(&self.path, &self.map)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delay_config_loads_unsigned_values_written_before_signed_delays() {
        let map: DelayMap = serde_json::from_str(r#"{"delays": {"dev": 300}}"#).unwrap();
        assert_eq!(map.delays["dev"], 300);
    }

    #[test]
    fn delay_config_ignores_the_range_key_older_versions_wrote() {
        // The configurable range is gone; a file still carrying its key loads
        // the values and drops the key on the next write.
        let map: DelayMap =
            serde_json::from_str(r#"{"delays":{"early":-1000,"late":2000},"delay_range_ms":3000}"#)
                .unwrap();
        assert_eq!(map.delays["early"], -1000);
        assert_eq!(map.delays["late"], 2000);
    }

    #[test]
    fn sanitizing_clamps_delays_past_the_hard_bound_and_drops_zeros() {
        let mut map = DelayMap {
            delays: HashMap::from([
                ("big".to_string(), 60_000),
                ("negative".to_string(), -20_000),
                ("small".to_string(), -500),
                ("zero".to_string(), 0),
            ]),
            overrides: HashMap::new(),
        };
        map.sanitize();
        assert_eq!(map.delays["big"], DELAY_MAX_MS);
        assert_eq!(map.delays["negative"], -DELAY_MAX_MS);
        // Already inside the bound: untouched.
        assert_eq!(map.delays["small"], -500);
        assert!(!map.delays.contains_key("zero"));
    }

    /// The route layer's whole semantics in one walk: cover, inherit, yield
    /// back, and stay out of another route's way.
    #[test]
    fn a_route_override_covers_the_device_value_and_yields_back_to_it() {
        let mut map = DelayMap::default();
        map.store("dev", 120).unwrap();
        assert_eq!(map.effective("a.exe", "dev"), 120);
        map.store_override("a.exe", "dev", 300).unwrap();
        assert_eq!(map.effective("a.exe", "dev"), 300);
        // The override is one route's: another route of the same device still
        // inherits the device's own value.
        assert_eq!(map.effective("b.exe", "dev"), 120);
        // Writing the inherited value back is how a copy returns to it — the
        // override is removed, not stored as a second copy of the number.
        map.store_override("a.exe", "dev", 120).unwrap();
        assert!(map.overrides.is_empty());
        assert_eq!(map.effective("a.exe", "dev"), 120);
        // An override standing over an unset device keeps 0 as its base.
        map.store_override("c.exe", "bare", 40).unwrap();
        assert_eq!(map.effective("c.exe", "bare"), 40);
        // And 0 is the absence in this layer too.
        map.store_override("c.exe", "bare", 0).unwrap();
        assert!(map.overrides.is_empty());
        // Past the rail: refused, nothing stored — same rule, same words.
        assert!(map
            .store_override("a.exe", "dev", DELAY_MAX_MS + 1)
            .is_err());
    }

    /// The file round-trips with both layers, and a file an older build wrote
    /// — device layer only — loads with an empty route layer.
    #[test]
    fn the_override_layer_round_trips_and_older_files_load_without_it() {
        let mut map: DelayMap = serde_json::from_str(r#"{"delays": {"dev": 300}}"#).unwrap();
        assert!(
            map.overrides.is_empty(),
            "an old file carries no route layer"
        );
        map.store_override("a.exe", "dev", 40).unwrap();
        let back: DelayMap = serde_json::from_str(&serde_json::to_string(&map).unwrap()).unwrap();
        assert_eq!(back.effective("a.exe", "dev"), 40);
        assert_eq!(back.effective("b.exe", "dev"), 300);
        assert_eq!(back.default_of("dev"), 300);
    }

    /// The clamp on the way in covers the route layer: a hand-edited override
    /// past the bound is the same truncation hazard a hand-edited default is.
    #[test]
    fn sanitizing_clamps_the_override_layer_too() {
        let mut map = DelayMap::default();
        map.overrides.insert(override_key("a.exe", "dev"), 60_000);
        map.overrides.insert(override_key("b.exe", "dev"), 0);
        map.sanitize();
        assert_eq!(map.overrides[&override_key("a.exe", "dev")], DELAY_MAX_MS);
        assert!(!map.overrides.contains_key(&override_key("b.exe", "dev")));
    }

    /// A 0 route override over a non-zero device is a real ask — "this copy
    /// plays with no added delay" — and the load must not erase it: the write
    /// path stores it and the engine honors it, so dropping it on sanitize
    /// would silently revert the route to the device's delay after a restart.
    /// Only an override that *repeats* the device's own value is the drift the
    /// delete-on-equal rule removes (a 0 over an unset device repeats its 0).
    #[test]
    fn a_zero_override_over_a_nonzero_device_survives_the_load() {
        let mut map = DelayMap::default();
        map.store("dev", 120).unwrap();
        map.store_override("a.exe", "dev", 0).unwrap();
        assert_eq!(map.effective("a.exe", "dev"), 0);

        // The published file says the same thing, and a later load reads it
        // back with the override still standing — not reverted to the device.
        let json = serde_json::to_string(&map).unwrap();
        let mut back: DelayMap = serde_json::from_str(&json).unwrap();
        back.sanitize();
        assert_eq!(back.overrides.get(&override_key("a.exe", "dev")), Some(&0));
        assert_eq!(back.effective("a.exe", "dev"), 0);

        // A 0 over an *unset* device repeats that device's 0 and is the drift
        // the rule removes. The write path would never store it (delete-on-equal),
        // so plant it the way a hand-edited file would and let the load clean it.
        map.overrides.insert(override_key("b.exe", "bare"), 0);
        map.sanitize();
        assert!(!map.overrides.contains_key(&override_key("b.exe", "bare")));
    }

    /// The other half of the same rule, on the way *in* rather than on the way
    /// out: a zero delay is an absence, so writing one over a value the user set is
    /// how a device goes back to the number it was measured with — and it goes back
    /// by leaving the file, not by holding a 0 that `get` and `all` would have to
    /// explain. A stored 0 listed back is a settings row that reads as customised
    /// with nothing customised, the same lie the neutral source level refuses.
    #[test]
    fn a_zero_delay_is_an_absence_at_both_ends_of_the_round_trip() {
        let mut map = DelayMap::default();
        map.store("tuned", 180).unwrap();
        assert_eq!(map.delays["tuned"], 180);
        map.store("untouched", 0).unwrap();
        assert!(
            !map.delays.contains_key("untouched"),
            "writing the neutral value stores nothing"
        );
        map.store("tuned", 0).unwrap();
        assert!(
            !map.delays.contains_key("tuned"),
            "and it takes a value that was there away with it"
        );

        // Past the rail: refused, and the map is left holding what it held.
        assert!(map.store("big", DELAY_MAX_MS + 1).is_err());
        assert!(map.store("big", -DELAY_MAX_MS - 1).is_err());
        assert!(!map.delays.contains_key("big"), "a refusal stores nothing");
        // The bound itself is writable.
        map.store("edge", DELAY_MAX_MS).unwrap();

        // The published file says the same thing as the map: what a later load
        // reads back is a device with no entry, not a device with a 0.
        let json = serde_json::to_string(&map).unwrap();
        let mut back: DelayMap = serde_json::from_str(&json).unwrap();
        back.sanitize();
        assert_eq!(back.delays.get("tuned"), None);
        assert_eq!(back.delays.get("untouched"), None);
        assert_eq!(back.delays.get("big"), None);
        assert_eq!(back.delays["edge"], DELAY_MAX_MS);
    }
}
