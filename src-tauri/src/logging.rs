//! The shipped log: one file beside the config, and stderr when there is one.
//!
//! A release build is a `windows_subsystem` binary, so stderr goes nowhere and
//! every `warn!`/`error!` the app raised used to be lost with it. When a user
//! reports a launch that never became a window ("白屏"), the questions are all
//! the same — which version, which WebView2, did setup finish, did the reveal
//! watchdog fire — and none of them were answerable. Two things fix that:
//!
//! - Every record now lands in a file under `app_data_dir/logs`, bounded to a
//!   megabyte and one `.old.log` generation, so it can be attached to a ticket
//!   without growing forever.
//! - The startup milestones are written through [`breadcrumb`], which bypasses
//!   the level filter on purpose: the trace of *how far this launch got* is the
//!   evidence, not noise, and it must survive the `warn` default that keeps
//!   per-session/device enumeration (which would dump what the user is
//!   playing) out of a shipped log. The banner names the version, the Windows
//!   build, and whether the launch is a silent one.
//!
//! The filter semantics are the module's own, small on purpose:
//!
//! - No `RUST_LOG`: `warn` in release builds, `info` in debug ones — for every
//!   target, exactly what the `env_logger` line this module replaced did.
//! - `RUST_LOG=<level>`: that level for every target.
//! - `RUST_LOG=app_audio_router=<level>`: that level for this crate, `warn`
//!   for the rest. Anything else in the spec is ignored rather than
//!   half-understood.
//!
//! Hand-rolled rather than `env_logger` because the file target and the
//! always-on startup trace need a writer with its own filter anyway, and the
//! spec this module honours is a fraction of the one `env_logger` parses.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

use log::LevelFilter;

/// The crate's own target prefix, which the logger levels separately: the
/// privacy line in `main.rs` is about what *this* crate logs at `info`.
const OWN_TARGET: &str = "app_audio_router";

/// One log file's ceiling. A file at or above it is renamed to `.old.log`
/// (replacing the previous one) and logging starts fresh, so the directory
/// holds at most two files and neither outgrows this bound by more than one
/// launch's worth of records.
const MAX_LOG_BYTES: u64 = 1024 * 1024;

/// The log file, inside `app_data_dir/logs`.
const LOG_FILE: &str = "app-audio-router.log";

/// The directory under `app_data_dir` that holds the log file. [`init`] creates
/// it on every launch — the very first one included — so its presence is not
/// evidence that an earlier version ran here. `install.rs` reads this name to
/// exclude a directory whose only content is this folder when it tells a first
/// run from an upgrade; the two share the constant so the exclusion cannot drift
/// from the directory actually created.
pub(crate) const LOGS_DIR: &str = "logs";

/// The open log file. A separate static so both record paths and breadcrumbs
/// reach it — and so one dead handle is dropped once for everyone.
static FILE_HANDLE: OnceLock<Mutex<Option<File>>> = OnceLock::new();

/// The installed logger, which points into [`FILE_HANDLE`].
static LOGGER: OnceLock<Logger> = OnceLock::new();

/// The logger: a level per bucket, and the shared file handle.
struct Logger {
    file: &'static Mutex<Option<File>>,
    /// The level for [`OWN_TARGET`] records.
    own: LevelFilter,
    /// The level for everything else.
    other: LevelFilter,
}

impl log::Log for Logger {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        let level = if metadata.target().starts_with(OWN_TARGET) {
            self.own
        } else {
            self.other
        };
        metadata.level() <= level
    }

    fn log(&self, record: &log::Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let line = format!(
            "[{} {:<5} {}] {}",
            timestamp(),
            record.level(),
            record.target(),
            record.args()
        );
        write_stderr(&line);
        append(self.file, &line);
    }

    fn flush(&self) {}
}

/// One line into the open log file, if there still is one.
fn append(handle: &Mutex<Option<File>>, line: &str) {
    let mut guard = handle.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(file) = guard.as_mut() {
        if writeln!(file, "{line}").is_err() {
            // The disk went away or filled up: drop the handle rather than
            // retry a dead file on every record after this one.
            *guard = None;
        }
    }
}

/// Installs the global logger and writes the startup banner.
///
/// Everything is best-effort: a log file that cannot be opened (no `%APPDATA%`,
/// a blocked directory) degrades to stderr-only logging, which is what release
/// builds effectively were before this module existed — never a failed launch.
pub fn init(version: &str, os_build: Option<u32>, silent: bool, identifier: &str) {
    let default = if cfg!(debug_assertions) {
        (LevelFilter::Info, LevelFilter::Info)
    } else {
        (LevelFilter::Warn, LevelFilter::Warn)
    };
    let (own, other) = std::env::var("RUST_LOG")
        .ok()
        .and_then(|spec| levels_from_spec(&spec))
        .unwrap_or(default);

    let opened = log_file_path(identifier).and_then(|path| open_log_file(&path).ok());
    let logger = LOGGER.get_or_init(|| Logger {
        file: FILE_HANDLE.get_or_init(|| Mutex::new(opened)),
        own,
        other,
    });
    let _ = log::set_logger(logger);
    log::set_max_level(own.max(other));

    let build = os_build
        .map(|b| b.to_string())
        .unwrap_or_else(|| "unreadable".to_string());
    let profile = if cfg!(debug_assertions) {
        "debug"
    } else {
        "release"
    };
    let mode = if silent { "silent" } else { "foreground" };
    breadcrumb(&format!(
        "app start: version {version} · windows build {build} · {profile} · pid {} · {mode} · times are UTC",
        std::process::id(),
    ));
    let file_open = FILE_HANDLE
        .get()
        .is_some_and(|handle| handle.lock().unwrap_or_else(|e| e.into_inner()).is_some());
    if !file_open {
        breadcrumb("no log file: logging to stderr only");
    }
}

/// A startup milestone, written regardless of the level filter.
///
/// The filter's `warn` default exists to keep enumeration noise out of a
/// shipped log, and it would keep these lines out too — but the trace of how
/// far a launch got is exactly what a "the window never appeared" report
/// needs, so this one path bypasses it. Callers live in `main.rs` and are the
/// banner, the single-instance verdict, the end of `setup` (with the WebView2
/// version), and the reveal watchdog's verdict. Anything past startup is a
/// regular `log!` record.
pub fn breadcrumb(stage: &str) {
    let line = format!("[{} START app] {stage}", timestamp());
    write_stderr(&line);
    if let Some(logger) = LOGGER.get() {
        append(logger.file, &line);
    }
}

/// Writes one line to stderr, ignoring a failure — a release build may not
/// have one at all, and `eprintln!` panics where this logs on.
fn write_stderr(line: &str) {
    let stderr = std::io::stderr();
    let _ = writeln!(stderr.lock(), "{line}");
}

/// The log file beside the config files.
///
/// Resolved from the environment for the same reason `install.rs` resolves its
/// directories there: this runs before the app exists to ask.
fn log_file_path(identifier: &str) -> Option<PathBuf> {
    let base = std::env::var_os("APPDATA")?;
    Some(
        Path::new(&base)
            .join(identifier)
            .join(LOGS_DIR)
            .join(LOG_FILE),
    )
}

/// Opens the log file in append mode, rotating a full one out of the way.
fn open_log_file(path: &Path) -> std::io::Result<File> {
    if let Ok(meta) = std::fs::metadata(path) {
        if meta.len() >= MAX_LOG_BYTES {
            // Replacing the previous `.old.log` is the bound: two files, not a
            // history. A rename that fails (the file is held open elsewhere,
            // the disk refuses) only means this launch keeps appending to a
            // full file — never that the launch fails.
            let _ = std::fs::rename(path, path.with_extension("old.log"));
        }
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    OpenOptions::new().create(true).append(true).open(path)
}

/// The two levels a `RUST_LOG` spec describes: this crate's, and the rest.
///
/// A bare level covers both buckets; a `target=level` pair lands in one by its
/// prefix, with `app_audio_router` (the crate name `Cargo.toml` declares, in
/// either its hyphen or underscore spelling) taking `own`. A pair whose level
/// does not parse is skipped — half-understood specs must not silently lower
/// the bucket they touched.
fn levels_from_spec(spec: &str) -> Option<(LevelFilter, LevelFilter)> {
    let mut own = None;
    let mut other = None;
    for part in spec.split(',') {
        let part = part.trim();
        match part.split_once('=') {
            None => {
                if let Some(level) = parse_level(part) {
                    own = Some(level);
                    other = Some(level);
                }
            }
            Some((target, level)) => {
                let Some(level) = parse_level(level) else {
                    continue;
                };
                let target = target.trim().replace('-', "_");
                if target == OWN_TARGET || target.starts_with(&format!("{OWN_TARGET}::")) {
                    own = Some(level);
                } else {
                    other = Some(level);
                }
            }
        }
    }
    if own.is_none() && other.is_none() {
        return None;
    }
    // A spec that names one bucket leaves the other at the release default:
    // `RUST_LOG=app_audio_router=debug` turns this crate up, not the world.
    let fallback = if cfg!(debug_assertions) {
        LevelFilter::Info
    } else {
        LevelFilter::Warn
    };
    Some((own.unwrap_or(fallback), other.unwrap_or(fallback)))
}

/// The `off`/`error`/… spelling of a level, case-insensitive.
fn parse_level(text: &str) -> Option<LevelFilter> {
    match text.trim().to_ascii_lowercase().as_str() {
        "off" => Some(LevelFilter::Off),
        "error" => Some(LevelFilter::Error),
        "warn" => Some(LevelFilter::Warn),
        "info" => Some(LevelFilter::Info),
        "debug" => Some(LevelFilter::Debug),
        "trace" => Some(LevelFilter::Trace),
        _ => None,
    }
}

/// The wall-clock line every record starts with, UTC: `2026-11-14 07:31:22.123`.
fn timestamp() -> String {
    let now = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    timestamp_millis(now.as_millis())
}

/// The same line for a fixed moment, so tests can pin it.
fn timestamp_millis(millis: u128) -> String {
    let secs = (millis / 1000) as i64;
    let ms = (millis % 1000) as u32;
    let days = secs.div_euclid(86_400);
    let tod = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    format!(
        "{y:04}-{m:02}-{d:02} {:02}:{:02}:{:02}.{ms:03}",
        tod / 3600,
        (tod % 3600) / 60,
        tod % 60,
    )
}

/// Days since 1970-01-01 → (year, month, day). The classic civil-from-days
/// algorithm: no month table, no trial loop, exact across the whole range of
/// days the clock can produce.
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn levels(spec: &str) -> (LevelFilter, LevelFilter) {
        levels_from_spec(spec).expect("the spec names at least one bucket")
    }

    /// The level a spec that ignores a bucket leaves it at. Profile-dependent
    /// by design ("debug builds stay at `info`"), so the assertions below read
    /// it instead of hardcoding a release answer into a debug test run.
    fn untouched() -> LevelFilter {
        if cfg!(debug_assertions) {
            LevelFilter::Info
        } else {
            LevelFilter::Warn
        }
    }

    #[test]
    fn the_epoch_formats_exactly() {
        assert_eq!(timestamp_millis(0), "1970-01-01 00:00:00.000");
    }

    #[test]
    fn a_known_moment_formats_exactly() {
        // 2023-11-14 22:13:20 UTC, with a millisecond remainder.
        assert_eq!(
            timestamp_millis(1_700_000_000_123),
            "2023-11-14 22:13:20.123"
        );
    }

    #[test]
    fn a_leap_day_rolls_over_correctly() {
        assert_eq!(
            timestamp_millis(1_709_164_800_000),
            "2024-02-29 00:00:00.000"
        );
        // The last millisecond of the leap day: February ends, March begins.
        assert_eq!(
            timestamp_millis(1_709_251_199_999),
            "2024-02-29 23:59:59.999"
        );
    }

    #[test]
    fn a_bare_level_covers_both_buckets() {
        assert_eq!(levels("debug"), (LevelFilter::Debug, LevelFilter::Debug));
        assert_eq!(levels("WARN"), (LevelFilter::Warn, LevelFilter::Warn));
    }

    #[test]
    fn the_crate_takes_its_own_level() {
        assert_eq!(
            levels("app_audio_router=debug"),
            (LevelFilter::Debug, untouched())
        );
        // The hyphen spelling is the name `Cargo.toml` declares and must land
        // in the same bucket as the underscore one.
        assert_eq!(
            levels("app-audio-router=trace"),
            (LevelFilter::Trace, untouched())
        );
    }

    #[test]
    fn a_foreign_target_is_not_the_crate() {
        assert_eq!(levels("tokio=debug"), (untouched(), LevelFilter::Debug));
    }

    #[test]
    fn unparseable_parts_are_skipped_not_fatal() {
        // A level that does not parse leaves its bucket alone; the one that
        // does still applies.
        assert_eq!(
            levels("nonsense, app_audio_router=info"),
            (LevelFilter::Info, untouched())
        );
        assert!(levels_from_spec("nonsense").is_none());
        assert!(levels_from_spec("  ").is_none());
    }

    #[test]
    fn a_full_file_rotates_into_exactly_one_old_generation() {
        let dir = std::env::temp_dir().join("aar-logging-rotate");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(LOG_FILE);
        std::fs::write(&path, vec![b'x'; MAX_LOG_BYTES as usize + 1]).unwrap();

        open_log_file(&path).unwrap();
        let old = path.with_extension("old.log");
        assert_eq!(std::fs::metadata(&old).unwrap().len(), MAX_LOG_BYTES + 1);
        assert_eq!(std::fs::metadata(&path).unwrap().len(), 0);

        // A second rotation replaces the first generation: two files, not a
        // history.
        std::fs::write(&path, vec![b'y'; MAX_LOG_BYTES as usize + 2]).unwrap();
        open_log_file(&path).unwrap();
        assert_eq!(std::fs::metadata(&old).unwrap().len(), MAX_LOG_BYTES + 2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_small_file_is_appended_to_not_rotated() {
        let dir = std::env::temp_dir().join("aar-logging-append");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(LOG_FILE);
        std::fs::write(&path, b"earlier launch").unwrap();
        open_log_file(&path).unwrap();
        assert!(std::fs::read(&path).unwrap().starts_with(b"earlier launch"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
