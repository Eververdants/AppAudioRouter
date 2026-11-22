//! The sync assistant's audition commands.
//!
//! Three calls, one run: `audition_start` hands the pulse players a set of
//! devices and their compensations and returns as soon as the streams are
//! opened; `audition_set_delay` moves one number while that run plays; and
//! `audition_stop` ends it. The run is admitted by the *beat player's* gate —
//! `CalibrationState` — on purpose: a train and an audition must never sound at
//! once, and one cancellation already covers both (a window that goes away, an
//! Escape, a new measurement).
//!
//! The start resolves before the sound does, so its failures arrive on
//! `audition-ended` — a device that would not open, or one that failed under
//! the loop. The payload's `error` is the same sentence the command would have
//! returned, and `null` means the run ended because it was asked to.

use log::{info, warn};
use serde::Deserialize;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::audio;
use crate::audio::calibration::audition;
use crate::audio::duplication::DuplicationManager;

/// One output in the audition, with the compensation to give it and the base
/// depth the real route adds before that compensation.
///
/// `base_ms` is 0 for the output Windows plays natively and the engine's base
/// pipeline for a copy. It is part of the preview's grid, not a value the
/// listening screen edits: without it the preview would be one pipeline short
/// of the route and the ear would hear a sync the route never reaches.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditionTarget {
    pub id: String,
    pub delay_ms: i64,
    #[serde(default)]
    pub base_ms: i64,
}

/// Start the pulse train on every target and return once it is playing.
///
/// `run` names the assistant's run, exactly as `calibration_start` does: a
/// start that lands after the user's cancel is refused instead of sounding into
/// a dialog that is gone. The values are clamped inside the player.
#[tauri::command]
pub async fn audition_start(
    devices: Vec<AuditionTarget>,
    run: Option<u64>,
    app: AppHandle,
    state: State<'_, audio::calibration::CalibrationState>,
    slots: State<'_, audition::AuditionState>,
) -> Result<(), String> {
    info!("cmd: audition_start devices={} run={run:?}", devices.len());
    if devices.is_empty() {
        return Err("the audition needs at least one device".to_string());
    }
    for target in &devices {
        audio::routing::validate_device_id(&target.id).map_err(|e| e.to_string())?;
    }
    let token = run.unwrap_or(audio::calibration::NO_RUN_TOKEN);
    let admitted = state
        .begin(token)
        .map_err(|refusal| refusal.message().to_string())?;
    let (guard, cancel_epoch) = state.worker_tokens();
    // The route's own capture format, per device, resolved before the player
    // thread starts: a pulse then takes the same conversion path the route's
    // copies take, and a set that spans two routes speaks each route's format.
    // A device in no route carries None and speaks the default mix format.
    let duplications = app.state::<DuplicationManager>();
    let targets = slots.install(
        &devices
            .into_iter()
            .map(|target| {
                let format = duplications.engine_format_for_device(&target.id);
                (target.id, target.delay_ms, target.base_ms, format)
            })
            .collect::<Vec<_>>(),
    );
    std::thread::spawn(move || {
        // The guard hands the busy flag back when the pulse train ends, however
        // it ends.
        let _guard = guard;
        let result = audition::play(targets, &cancel_epoch, admitted);
        let payload = match &result {
            Ok(()) => json!({ "error": serde_json::Value::Null }),
            Err(error) => {
                warn!("the audition stopped on its own: {error}");
                json!({ "error": error.to_string() })
            }
        };
        if let Err(e) = app.emit("audition-ended", payload) {
            warn!("could not deliver the audition's ending: {e}");
        }
    });
    Ok(())
}

/// Move one device's compensation while the audition plays.
///
/// A device that is not in the current set is ignored, so a press that lands
/// after the assistant moved on cannot reach the next run's table.
#[tauri::command]
pub fn audition_set_delay(
    device_id: String,
    delay_ms: i64,
    slots: State<'_, audition::AuditionState>,
) {
    slots.set(&device_id, delay_ms);
}

/// Stop the audition, whichever run the caller names, and forget its table.
///
/// The run token has the same meaning as `calibration_cancel`'s: the burst that
/// is sounding always stops, and the token only decides which start that has
/// not landed yet must be refused.
#[tauri::command]
pub fn audition_stop(
    run: Option<u64>,
    state: State<'_, audio::calibration::CalibrationState>,
    slots: State<'_, audition::AuditionState>,
) {
    state.cancel(run.unwrap_or(audio::calibration::NO_RUN_TOKEN));
    slots.clear();
}
