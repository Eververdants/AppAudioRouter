//! One file for everything the app remembers.
//!
//! The app's memory is eight small JSON files under `app_data_dir`. Useful on
//! their own, hostile to a machine move: eight files to find, and no answer to
//! "did I get them all". A profile is the answer — one JSON carrying every file
//! (or the explicit fact that a file was absent), with a schema version so a
//! profile from a future layout is refused instead of half-applied.
//!
//! Import is a *restore*, not a merge: the current files are copied into a
//! timestamped backup directory first, then the profile's files replace them
//! wholesale. The running stores keep what they loaded, and one more write from
//! the window would publish one of those old maps over the file just restored —
//! so the command that imports asks the app to restart once its report has been
//! answered. There is deliberately no "apply live": eight stores re-reading
//! under a running engine is the kind of half-state this module exists to
//! prevent.

use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::config::file_io::persist_json;

/// The layout this module reads and writes. A profile with any other version
/// is refused whole — a partial import of an unknown layout is the one failure
/// that loses data.
pub const SCHEMA_VERSION: u32 = 1;

/// Every file the app remembers, by the name it uses on disk.
pub const PROFILE_FILES: [&str; 9] = [
    "route-memory.json",
    "route-rules.json",
    "device-delays.json",
    "device-volumes.json",
    "source-volumes.json",
    "primary-volumes.json",
    "feed-memory.json",
    "feed-carrier.json",
    "app-settings.json",
];

/// What an export writes.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Profile {
    pub schema_version: u32,
    pub app: String,
    /// The remembered files, keyed by file name. A file the machine did not
    /// have is *absent from the map* — which is different from carrying `null`,
    /// and the distinction is what makes import idempotent: absent means "the
    /// exporting machine had nothing there", so importing it must not delete.
    pub files: BTreeMap<String, serde_json::Value>,
}

/// What an import reports.
#[derive(Debug, Clone, Serialize)]
pub struct ImportReport {
    /// Files written from the profile.
    pub imported: Vec<String>,
    /// Files the profile did not carry (left exactly as they were).
    pub untouched: Vec<String>,
    /// Where the pre-import state was copied, so the restore is itself
    /// reversible with a file manager.
    pub backup_dir: String,
    /// True: the running stores do not re-read. The command that imports asks
    /// the app to restart once this report has been answered.
    pub restart_required: bool,
}

/// Pack the eight files into one profile value. A file that is absent or does
/// not parse stays out of the map; both facts are the exporting machine's
/// truth, and neither is an error. A file that cannot be read for any other
/// reason also stays out — import treats absent as "do not touch", so a failed
/// read never deletes anything — but is logged, so a transient failure is not
/// silently mistaken for absence.
pub fn pack(app_data: &Path) -> Profile {
    let mut files = BTreeMap::new();
    for name in PROFILE_FILES {
        let path = app_data.join(name);
        match std::fs::read_to_string(&path) {
            Ok(text) => match serde_json::from_str::<serde_json::Value>(&text) {
                Ok(value) => {
                    files.insert(name.to_string(), value);
                }
                Err(e) => log::warn!("profile export: {name} does not parse; skipped: {e}"),
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                // Absent: the machine had nothing there. Recorded as a fact,
                // not an error, by leaving it out of the map.
            }
            Err(e) => {
                // A read that failed for any other reason — a permission denial,
                // a transient lock — is not the same fact as absence. It is still
                // left out (import never deletes on a failed read), but said out
                // loud: a silent skip would export a profile that looks like the
                // machine had nothing there.
                log::warn!("profile export: {name} could not be read; skipped: {e}");
            }
        }
    }
    Profile {
        schema_version: SCHEMA_VERSION,
        app: "app-audio-router".to_string(),
        files,
    }
}

/// Write the profile to `exports/` and return the path it landed at.
pub fn export_to_dir(app_data: &Path, dir: &Path) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("could not create {dir:?}: {e}"))?;
    let stamp = timestamp();
    let path = dir.join(format!("aar-profile-{stamp}.json"));
    persist_json(&path, &pack(app_data))?;
    Ok(path)
}

/// Restore `path` over `app_data`, backing up what is there first.
pub fn import_from(app_data: &Path, path: &Path) -> Result<ImportReport, String> {
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("could not read {}: {e}", path.display()))?;
    let profile: Profile = serde_json::from_str(&text).map_err(|e| {
        format!(
            "{} is not a profile this version reads: {e}",
            path.display()
        )
    })?;
    if profile.schema_version != SCHEMA_VERSION {
        return Err(format!(
            "profile schema {} is not this version's ({SCHEMA_VERSION}); nothing was changed",
            profile.schema_version
        ));
    }
    if profile.app != "app-audio-router" {
        return Err(format!(
            "profile was written by {:?}; nothing was changed",
            profile.app
        ));
    }

    // The backup first, and before anything is touched: an import that fails
    // halfway has to be undoable with a file manager, not with a prayer.
    let backup_dir = app_data.join(format!("backups/{}", timestamp()));
    std::fs::create_dir_all(&backup_dir)
        .map_err(|e| format!("could not create the backup directory: {e}"))?;
    for name in PROFILE_FILES {
        let from = app_data.join(name);
        if from.exists() {
            std::fs::copy(&from, backup_dir.join(name))
                .map_err(|e| format!("could not back up {name}: {e}"))?;
        }
    }

    let mut imported = Vec::new();
    let mut untouched: Vec<String> = PROFILE_FILES.iter().map(|n| n.to_string()).collect();
    for (name, value) in &profile.files {
        if !PROFILE_FILES.contains(&name.as_str()) {
            // A name this version does not know is not an error: the profile
            // came from a newer layout, and the rest is still restorable.
            log::warn!("profile carries {name}, which this version does not manage; skipped");
            continue;
        }
        if let Err(e) = persist_json(&app_data.join(name), value) {
            // A restore that fails midway has already replaced some files; the
            // backup taken above is the only way back. Say where it is, both in
            // the log and in the error the user sees, instead of letting `?`
            // turn a half-restored state into a bare I/O message.
            let backup = backup_dir.display();
            log::warn!("could not restore {name}: {e}; the previous state is in {backup}");
            return Err(format!(
                "could not restore {name}: {e}; the previous state is in {backup}"
            ));
        }
        imported.push(name.clone());
        untouched.retain(|n| n != name);
    }

    Ok(ImportReport {
        imported,
        untouched,
        backup_dir: backup_dir.display().to_string(),
        restart_required: true,
    })
}

/// A filename-safe local timestamp. Not a precision clock — a name that sorts.
fn timestamp() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    // Milliseconds since the epoch are sortable and fine-grained enough that two
    // exports — or two import backups — in the same second no longer collide on
    // one name and overwrite each other.
    format!("{now}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("aar-profile-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn an_export_carries_every_file_that_is_there_and_says_nothing_about_the_rest() {
        let dir = temp_dir("pack");
        std::fs::write(dir.join("route-memory.json"), r#"{"feeds":{}}"#).unwrap();
        let profile = pack(&dir);
        assert_eq!(profile.schema_version, 1);
        assert_eq!(profile.app, "app-audio-router");
        assert!(profile.files.contains_key("route-memory.json"));
        assert!(
            !profile.files.contains_key("device-delays.json"),
            "absent stays absent"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_export_that_cannot_parse_a_file_leaves_it_out_instead_of_failing() {
        let dir = temp_dir("pack-broken");
        std::fs::write(dir.join("device-delays.json"), "not json").unwrap();
        let profile = pack(&dir);
        assert!(!profile.files.contains_key("device-delays.json"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_profile_round_trips_through_a_file() {
        let dir = temp_dir("roundtrip");
        std::fs::write(
            dir.join("route-memory.json"),
            r#"{"memory":{"a.exe":["d1"]}}"#,
        )
        .unwrap();
        let out_dir = dir.join("exports");
        let path = export_to_dir(&dir, &out_dir).unwrap();
        assert!(path.exists());

        // A second machine: nothing remembered yet, import fills it.
        let target = temp_dir("roundtrip-target");
        let report = import_from(&target, &path).unwrap();
        assert_eq!(report.imported, vec!["route-memory.json".to_string()]);
        assert!(report.restart_required);
        assert!(target.join("route-memory.json").exists());
        // The restore is itself reversible: what was there before is somewhere.
        assert!(Path::new(&report.backup_dir).exists());
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&target);
    }

    #[test]
    fn an_import_of_the_wrong_schema_is_refused_whole() {
        let dir = temp_dir("schema");
        std::fs::write(
            dir.join("p.json"),
            r#"{"schema_version":99,"app":"app-audio-router","files":{}}"#,
        )
        .unwrap();
        let target = temp_dir("schema-target");
        std::fs::write(target.join("route-memory.json"), r#"{"keep":"me"}"#).unwrap();
        let err = import_from(&target, &dir.join("p.json")).unwrap_err();
        assert!(err.contains("nothing was changed"), "{err}");
        // The refusal is whole: the file on disk is exactly what it was.
        assert_eq!(
            std::fs::read_to_string(target.join("route-memory.json")).unwrap(),
            r#"{"keep":"me"}"#
        );
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&target);
    }

    #[test]
    fn an_import_backs_up_what_it_replaces() {
        let dir = temp_dir("backup");
        let src = temp_dir("backup-src");
        std::fs::write(src.join("route-memory.json"), r#"{"new":true}"#).unwrap();
        let path = export_to_dir(&src, &src.join("exports")).unwrap();

        std::fs::write(dir.join("route-memory.json"), r#"{"old":true}"#).unwrap();
        let report = import_from(&dir, &path).unwrap();
        // The comparison is on parsed values, not bytes: persist_json pretty
        // prints, and the profile's promise is about what is stored.
        let backup: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(Path::new(&report.backup_dir).join("route-memory.json"))
                .unwrap(),
        )
        .unwrap();
        assert_eq!(backup, serde_json::json!({ "old": true }));
        let restored: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(dir.join("route-memory.json")).unwrap())
                .unwrap();
        assert_eq!(restored, serde_json::json!({ "new": true }));
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::remove_dir_all(&src);
    }

    #[test]
    fn a_profile_that_names_a_file_this_version_does_not_manage_is_not_fatal() {
        let dir = temp_dir("future");
        std::fs::write(
            dir.join("p.json"),
            r#"{"schema_version":1,"app":"app-audio-router","files":{"someday.json":{"x":1},"route-memory.json":{"r":1}}}"#,
        )
        .unwrap();
        let report = import_from(&dir, &dir.join("p.json")).unwrap();
        assert_eq!(report.imported, vec!["route-memory.json".to_string()]);
        assert!(!dir.join("someday.json").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The name carries millisecond precision, not seconds: two exports (or two
    /// import backups) in the same second no longer collide on one name. A revert
    /// to `as_secs` would put the stamp three orders of magnitude below this
    /// floor and fail.
    #[test]
    fn the_timestamp_carries_millisecond_precision() {
        let secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let stamp: u128 = timestamp().parse().unwrap();
        assert!(
            stamp >= u128::from(secs) * 1000,
            "{stamp} is not milliseconds"
        );
        assert!(stamp < u128::from(secs + 2) * 1000);
    }

    /// A read that fails for a reason other than absence is still skipped — the
    /// export never fails over one unreadable file — but it is the branch that
    /// now warns instead of silently treating the failure as "nothing there".
    #[test]
    fn a_file_that_cannot_be_read_is_skipped_not_fatal() {
        let dir = temp_dir("pack-unreadable");
        // A directory where a config file would be: `read_to_string` fails with
        // something other than `NotFound`.
        std::fs::create_dir_all(dir.join("device-delays.json")).unwrap();
        let profile = pack(&dir);
        assert!(!profile.files.contains_key("device-delays.json"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
