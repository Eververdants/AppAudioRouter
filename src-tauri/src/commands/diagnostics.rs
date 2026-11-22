//! The signal path, explained.
//!
//! One read-only command that walks the path sound takes — session, capture
//! endpoint, engine, each copy, the feeds, the output — and answers in
//! sentences, not in codes. The frontend shows it wherever a person asks "why
//! is this silent" or "what is this route actually doing"; it is a snapshot,
//! taken when asked, never polled.
//!
//! Every stage answers `ok / warn / fail / unknown`. `unknown` is not a failure:
//! it is a read that did not come back, which is a different fact and gets its
//! own word. Warnings say what Windows is doing on our behalf (a sample-rate
//! conversion, a paused programme), because those are the two things that look
//! like bugs from outside and are not.

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::audio::duplication::DuplicationManager;
use crate::audio::{self, AudioDevice, AudioSession};
use crate::config::{FeedCarrier, FeedCarrierConfig, FeedConfig, RouteRulesConfig};

/// One stage of the path, as the UI shows it.
#[derive(Debug, Clone, Serialize)]
pub struct PathStage {
    /// Stable identifier the UI keys on:
    /// `session | endpoint | engine | mirror | feed | output`. A route's copies
    /// are one stage *each*, so `mirror` can repeat.
    pub id: &'static str,
    /// `ok | warn | fail | unknown`.
    pub state: &'static str,
    /// The headline, in the UI's language — this command writes English, the
    /// layer that knows the reader translates the *stage id* and the state.
    pub title: String,
    /// The one line of evidence behind the headline.
    pub detail: String,
    /// An optional line of figures (a format, a build number) the UI prints in
    /// monospace under the detail. Absent when the stage has none; the field is
    /// skipped so the payload stays honest about that.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<String>,
}

fn stage(id: &'static str, state: &'static str, title: String, detail: String) -> PathStage {
    PathStage {
        id,
        state,
        title,
        detail,
        meta: None,
    }
}

/// Whether the program behind `exe` is writing into a carrier right now.
///
/// The tap ledger (`feed_taps_by_pid`) is keyed by the engine's pid, which is the
/// program's holder — the lowest pid of its executable, the address every feed
/// write normalizes to (see `feeds.ts`). The diagnosis is asked about whichever
/// process is sounding, which for a multi-process program is often a sibling of
/// the holder, so the ledger has to be resolved by executable: any process of
/// this program carrying a tap means the program is feeding. Keying on the
/// sounding pid alone read a healthy feed as a broken write.
fn program_has_feed_tap(
    exe: &str,
    sessions: &[AudioSession],
    taps: &std::collections::HashMap<u32, String>,
) -> bool {
    sessions
        .iter()
        .any(|s| s.exe_name.eq_ignore_ascii_case(exe) && taps.contains_key(&s.pid))
}

/// The stage for a copy whose device the walk could not name.
///
/// Two different facts wear the same "no name" shape: the device list could not
/// be read at all (`devices_read` false), or it was read and this id is not in
/// it. The first is `unknown` — a read that did not come back, the same word the
/// session and endpoint stages use — and only the second is the permanent
/// absence that warns the copy is silent. Asserting absence on a failed read
/// told the user a device was gone when the walk simply never saw the list.
fn absent_mirror_stage(id: &str, devices_read: bool) -> PathStage {
    let title = id[..id.len().min(12)].to_string();
    if devices_read {
        stage(
            "mirror",
            "warn",
            title,
            "The device is not present; its copy is silent.".to_string(),
        )
    } else {
        stage(
            "mirror",
            "unknown",
            title,
            "The device list could not be read; this copy's device is unknown.".to_string(),
        )
    }
}

/// Walk the path for one program, or for the most interesting one running.
///
/// `pid` picks the program; without it the first live route wins, then the first
/// program that is sounding, then the first session — the order a person asking
/// the question would have picked in.
#[tauri::command]
pub async fn diagnose_path(
    pid: Option<u32>,
    duplications: State<'_, DuplicationManager>,
    feeds: State<'_, FeedConfig>,
    carrier: State<'_, FeedCarrierConfig>,
    route_rules: State<'_, RouteRulesConfig>,
) -> Result<Vec<PathStage>, String> {
    log::debug!("cmd: diagnose_path pid={pid:?}");
    // The engine registry is a lock and a copy, not a walk: reading it here
    // keeps the spawn below free of a borrowed state, and a snapshot that is a
    // breath older than the sessions list is still a snapshot.
    let routes = duplications.active_routes();
    let conversions = duplications.conversions_by_pid();
    let retired_pops = duplications.retired_pop_counts_by_pid();
    let taps = duplications.feed_taps_by_pid();
    let rules = feeds.all();
    let pair = carrier.get();
    let rule_matcher = route_rules.matcher();
    tokio::task::spawn_blocking(move || {
        diagnose_path_blocking(
            pid,
            EngineSnapshot {
                routes,
                conversions,
                taps,
                retired_pops,
            },
            rules,
            pair,
            rule_matcher,
        )
    })
    .await
    .map_err(|e| e.to_string())
}

/// How much report this door will write, in bytes. The page's own reports run
/// to tens of kilobytes; the bound exists so the one write this command can be
/// asked for stays one report-sized write, not however much a caller cares to
/// hand over.
const DIAGNOSIS_TEXT_MAX_BYTES: usize = 1024 * 1024;

/// Write one diagnosis report under `app_data_dir/diagnostics/` and return the
/// path, so a report can be attached to a ticket or kept beside the notes that
/// asked for it. The text is assembled by the page that shows it — this
/// command is the filesystem's door, not a second formatter.
#[tauri::command]
pub async fn export_diagnosis(app: AppHandle, text: String) -> Result<String, String> {
    log::info!("cmd: export_diagnosis");
    if text.len() > DIAGNOSIS_TEXT_MAX_BYTES {
        return Err(format!(
            "the report is larger than the {DIAGNOSIS_TEXT_MAX_BYTES} bytes this command writes"
        ));
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("app_data_dir failed: {e}"))?
        .join("diagnostics");
    tokio::task::spawn_blocking(move || {
        std::fs::create_dir_all(&dir).map_err(|e| format!("create_dir failed: {e}"))?;
        // The same naming the profile exports use: a moment to the millisecond,
        // so two reports saved in the same second never overwrite one another.
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let path = dir.join(format!("diagnosis-{stamp}.txt"));
        std::fs::write(&path, &text).map_err(|e| format!("write failed: {e}"))?;
        Ok(path.display().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The duplication registry's snapshots for one diagnosis pass: the routes,
/// which of every engine's destinations Windows is converting for, the feed
/// taps, and the retire-vs-render crossing counts. Read once on the command
/// thread (each is a lock and a copy) so the blocking walk below never touches
/// a lock — and so the walk takes a handful of arguments, not a bag of them.
struct EngineSnapshot {
    routes: Vec<crate::audio::duplication::ActiveRoute>,
    conversions: std::collections::HashMap<u32, std::collections::HashMap<String, bool>>,
    taps: std::collections::HashMap<u32, String>,
    retired_pops: std::collections::HashMap<u32, u64>,
}

fn diagnose_path_blocking(
    pid: Option<u32>,
    engine: EngineSnapshot,
    rules: Vec<(String, String)>,
    carrier: FeedCarrier,
    rule_matcher: crate::config::RuleMatcher,
) -> Vec<PathStage> {
    let EngineSnapshot {
        routes,
        conversions,
        taps,
        retired_pops,
    } = engine;
    // Everything below is a read; each one may refuse, and a refusal is that
    // stage's `unknown`, never a chain aborting.
    let devices = audio::devices::enumerate_render_devices().ok();
    let sessions = audio::sessions::enumerate_sessions(&rule_matcher).ok();
    let default = audio::devices::get_default_render_device().ok();

    // ── pick the program ────────────────────────────────────────────────────
    let chosen_pid = pid
        .or_else(|| routes.first().map(|r| r.pid))
        .or_else(|| {
            sessions
                .as_ref()
                .and_then(|list| list.iter().find(|s| s.playing && s.pid != 0).map(|s| s.pid))
        })
        .or_else(|| {
            sessions
                .as_ref()
                .and_then(|list| list.first().map(|s| s.pid))
        });

    let session = chosen_pid.and_then(|pid| {
        sessions
            .as_ref()
            .and_then(|list| list.iter().find(|s| s.pid == pid).cloned())
    });
    let route = chosen_pid.and_then(|pid| routes.iter().find(|r| r.pid == pid).cloned());
    let program = session
        .as_ref()
        .map(|s| s.display_name.clone().unwrap_or_else(|| s.exe_name.clone()))
        .or_else(|| chosen_pid.map(|p| format!("pid {p}")))
        .unwrap_or_else(|| "no program".to_string());

    // Session, capture endpoint, engine, one stage per copy, the feeds, the
    // output: the count moves with the route, so the hint is a floor.
    let mut stages =
        Vec::with_capacity(5 + routes.iter().map(|r| r.device_ids.len()).sum::<usize>());

    // ── 1 · the session ─────────────────────────────────────────────────────
    if sessions.is_none() {
        stages.push(stage(
            "session",
            "unknown",
            format!("Session · {program}"),
            "The process list could not be read.".to_string(),
        ));
    } else if let Some(session) = &session {
        let playing = session.playing;
        // Where the program's own session sits, when the walk found out: this is
        // the fact the output stage below leans on, and the one a user with
        // several sound cards is looking for.
        let endpoint = devices.as_ref().and_then(|list| {
            let id = session.device_ids.first()?;
            list.iter().find(|d| d.id == *id).map(|d| d.name.clone())
        });
        let mut detail = if playing {
            format!("pid {} · producing audio", session.pid)
        } else {
            format!("pid {} · not producing audio right now", session.pid)
        };
        if let Some(name) = endpoint {
            if playing {
                detail.push_str(&format!(" · through {name}"));
            } else {
                detail.push_str(&format!(" · session on {name}"));
            }
        }
        stages.push(stage(
            "session",
            if playing { "ok" } else { "warn" },
            format!("Session · {program}"),
            detail,
        ));
    } else {
        stages.push(stage(
            "session",
            "fail",
            "Session · none".to_string(),
            "No program is holding an audio session on this machine.".to_string(),
        ));
    }

    // ── 2 · the capture endpoint ────────────────────────────────────────────
    match &default {
        Some(device) => {
            let mut endpoint = stage(
                "endpoint",
                "ok",
                format!("Capture · {}", device.name),
                match crate::platform::os_build() {
                    Some(build) => {
                        format!("Process loopback from the system default · Windows build {build}")
                    }
                    None => "Process loopback from the system default".to_string(),
                },
            );
            // The endpoint's own figures get their own line: a format is read
            // as figures, not as prose.
            endpoint.meta = device.caps.as_ref().map(|c| c.label());
            stages.push(endpoint);
        }
        None => stages.push(stage(
            "endpoint",
            "unknown",
            "Capture · system default".to_string(),
            "The default endpoint could not be read.".to_string(),
        )),
    }

    // ── 3 · the engine ──────────────────────────────────────────────────────
    match &route {
        Some(route)
            if route.device_ids.len() > 1 && !crate::platform::supports_process_loopback() =>
        {
            // The one gate that has to speak before the user builds the route,
            // because on this Windows the route cannot work at all: the
            // process-loopback activation is not in the operating system.
            let build = crate::platform::os_build();
            stages.push(stage(
                "engine",
                "fail",
                format!("Engine · duplicating to {}", route.device_ids.len()),
                format!(
                    "Multi-device output needs Windows 11 build {} or newer; this machine reports {}. The program's own audio is untouched.",
                    crate::platform::LOOPBACK_BUILD,
                    build.map(|b| b.to_string()).unwrap_or_else(|| "an unreadable build".to_string()),
                ),
            ));
            Some(route)
        }
        Some(route) => {
            let n = route.device_ids.len();
            // The retire-vs-render crossings this engine has served (see
            // `EngineShared`'s `pops_after_shutdown`): zero is the steady state,
            // a non-zero count is the figure to quote when a route replacement
            // came with a click — the pop that crossed the retirement was the
            // one that could have played torn data.
            let pops = retired_pops.get(&route.pid).copied().unwrap_or(0);
            let pops_note = if pops > 0 {
                format!(" · {pops} pops after retire")
            } else {
                String::new()
            };
            stages.push(stage(
                "engine",
                "ok",
                format!("Engine · duplicating to {n}"),
                format!(
                    "generation {} · pid {}{}",
                    route.generation, route.pid, pops_note
                ),
            ));
            Some(route)
        }
        None => {
            stages.push(stage(
                "engine",
                "ok",
                "Engine · not running".to_string(),
                "Windows plays this program directly; there is nothing to duplicate.".to_string(),
            ));
            None
        }
    };

    // ── 4 · the copies, one stage each ──────────────────────────────────────
    // A copy is its own stage, because a copy is its own device with its own
    // clock and its own conversion: merging them into one line made the second
    // device's warning read like a footnote to the first.
    match &route {
        Some(route) if route.device_ids.len() > 1 => {
            for (i, id) in route.device_ids.iter().enumerate().skip(1) {
                let name = devices
                    .as_ref()
                    .and_then(|list| list.iter().find(|d| d.id == *id))
                    .map(|d| d.name.clone());
                // The translation Windows is doing on the user's behalf, named
                // where it happens: a copy whose device declined the engine's
                // format is being converted on the way out, which sounds like
                // a bug and is not.
                let converts = conversions
                    .get(&route.pid)
                    .and_then(|by_device| by_device.get(id))
                    .copied()
                    .unwrap_or(false);
                let conversion_note = if converts {
                    "Windows converts to this device's own format; sound is unaffected."
                } else {
                    "Plays as captured."
                };
                match name {
                    Some(name) => {
                        let latency = route
                            .latency_ms
                            .get(i)
                            .and_then(|l| *l)
                            .map(|l| format!("{l} ms"))
                            .unwrap_or_else(|| "not measured".to_string());
                        let mut mirror = stage(
                            "mirror",
                            if converts { "warn" } else { "ok" },
                            name,
                            format!("Software delay {latency} · {conversion_note}"),
                        );
                        // A copy's device keeps its own mix format; its
                        // figures go on their own line.
                        mirror.meta = devices
                            .as_ref()
                            .and_then(|list| list.iter().find(|d| d.id == *id))
                            .and_then(|d| d.caps.as_ref())
                            .map(|c| c.label());
                        stages.push(mirror);
                    }
                    None => stages.push(absent_mirror_stage(id, devices.is_some())),
                }
            }
        }
        _ => stages.push(stage(
            "mirror",
            "ok",
            "Copies".to_string(),
            "No copies on this route.".to_string(),
        )),
    }

    // ── 5 · the feeds ───────────────────────────────────────────────────────
    // One stage for the program's rules: recorded rules are the user's
    // decision and stay regardless of delivery, so the stage's job is to say
    // which of the three honest states this pair is in right now.
    {
        let exe = session.as_ref().map(|s| s.exe_name.clone());
        let targets: Vec<String> = exe
            .as_ref()
            .map(|e| {
                rules
                    .iter()
                    .filter(|(s, _)| s.eq_ignore_ascii_case(e))
                    .map(|(_, t)| t.clone())
                    .collect()
            })
            .unwrap_or_default();
        // The tap ledger is keyed by the engine's pid — the program's holder,
        // the lowest pid of its executable — while the diagnosis is asked about
        // whichever process is sounding. Resolve by executable so a multi-process
        // source that feeds without being routed is not read as a broken write.
        let feeding = exe
            .as_ref()
            .zip(sessions.as_deref())
            .is_some_and(|(e, list)| program_has_feed_tap(e, list, &taps));
        let (state, detail) = if targets.is_empty() {
            ("ok", "No feeds on this program.".to_string())
        } else if carrier.render.is_none() || carrier.capture.is_none() {
            (
                "warn",
                "Recorded but silent: no carrier pair is configured — pick one in Settings."
                    .to_string(),
            )
        } else if feeding {
            (
                "ok",
                "Writing into the carrier's playback side; each target records from the \
                 recording side, its input replaced. The program's own output is unaffected."
                    .to_string(),
            )
        } else {
            (
                "warn",
                "The write into the carrier is down; selecting the feed again restores it."
                    .to_string(),
            )
        };
        stages.push(stage("feed", state, "Feeds".to_string(), detail));
    }

    // ── 5 · the output ──────────────────────────────────────────────────────
    // A routed program plays where the route says. An unrouted one plays where
    // its **own session** was found — not necessarily the system default: a
    // program that picked its own output device never writes the per-app
    // assignment, so the default is a guess and this stage must not make it.
    // Only a program with no endpoint to name falls back to the default, which
    // is then the endpoint Windows really would use.
    let route_primary = route.as_ref().and_then(|r| r.device_ids.first().cloned());
    let session_primary = session.as_ref().and_then(|s| s.device_ids.first().cloned());
    let output: Option<&AudioDevice> = route_primary
        .as_deref()
        .or(session_primary.as_deref())
        .and_then(|id| {
            devices
                .as_ref()
                .and_then(|list| list.iter().find(|d| d.id == id))
        })
        .or(default.as_ref());
    match output {
        Some(device) => {
            // The primary is played by Windows itself, and — since the capture
            // follows this route's primary device — nothing of ours translates
            // on this leg at all. Per-copy translation is the mirrors' story,
            // told one device at a time in the stage above; comparing the
            // primary's rate against the system default's here would warn
            // about a conversion that no longer exists.
            let detail = match (&route, session_primary.as_deref(), default.as_ref()) {
                (Some(_), _, _) => {
                    "Plays as captured — the engine records in this device's own format."
                        .to_string()
                }
                (None, Some(chosen), Some(fallback)) if chosen != fallback.id => format!(
                    "Windows plays this program directly here: its own session is on this \
                     endpoint, not on the system default ({}).",
                    fallback.name
                ),
                _ => "Windows plays this program directly; there is no capture to convert."
                    .to_string(),
            };
            let mut output_stage =
                stage("output", "ok", format!("Output · {}", device.name), detail);
            output_stage.meta = device.caps.as_ref().map(|c| c.label());
            stages.push(output_stage);
        }
        None => stages.push(stage(
            "output",
            "unknown",
            "Output".to_string(),
            "The output endpoint could not be read.".to_string(),
        )),
    }

    stages
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(pid: u32, exe: &str) -> AudioSession {
        AudioSession {
            pid,
            exe_name: exe.to_string(),
            display_name: None,
            exe_path: None,
            playing: true,
            device_ids: Vec::new(),
            matched_rule: None,
        }
    }

    /// The tap ledger is keyed by the holder (lowest pid), but the diagnosis is
    /// asked about the sounding sibling. A multi-process source that feeds
    /// without being routed must still read as feeding, not as a broken write.
    #[test]
    fn a_feed_is_resolved_by_program_not_by_the_sounding_pid() {
        let sessions = vec![session(101, "chrome.exe"), session(100, "chrome.exe")];
        let mut taps = std::collections::HashMap::new();
        taps.insert(100u32, "carrier-render".to_string());
        // The holder's tap answers for the sounding sibling 101.
        assert!(program_has_feed_tap("chrome.exe", &sessions, &taps));
        // A program with no tap of its own is not feeding.
        assert!(!program_has_feed_tap("other.exe", &sessions, &taps));
    }

    #[test]
    fn a_program_with_no_tap_is_not_feeding() {
        let sessions = vec![session(100, "chrome.exe")];
        let taps = std::collections::HashMap::new();
        assert!(!program_has_feed_tap("chrome.exe", &sessions, &taps));
    }

    /// A failed device read is `unknown`, not a permanent absence: only a list
    /// that was read and does not hold the id warns that the copy is silent.
    #[test]
    fn an_unread_device_list_is_unknown_not_a_missing_device() {
        let id = "{0.0.0.00000000}.{1c1b1e0d-e0e3-41de-915c-5db74e4b693a}";
        assert_eq!(absent_mirror_stage(id, false).state, "unknown");
        assert_eq!(absent_mirror_stage(id, true).state, "warn");
    }
}
