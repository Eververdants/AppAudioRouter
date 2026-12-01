import type { BridgeAuditionRun } from './types';

/**
 * The sync assistant's audition, as the page sees it: the pulse train the real
 * player writes into every endpoint, with one compensation per device.
 *
 * The fake has no speakers, so what it models is the part a spec can hold to:
 * the same one-run gate the beat player uses (`CalibrationState` — a train and
 * an audition must never sound at once, and one cancel covers both), the run
 * token's two marks, the clamp on a value, and a table that only answers for the
 * devices it installed. `audition_start` is answered at once, as the real
 * command is answered once the streams are playing, and `audition_stop` writes
 * the ending the real player's thread would.
 *
 * Runs **inside the page**, after the core, and closes over nothing from this
 * module: the books and the event door come off `window.__AAR_BRIDGE__`, the
 * mirrored numbers off `window.__AAR_CONSTANTS__`.
 */
export function registerAuditionCommands(): void {
  const { state, handlers, deliver } = window.__AAR_BRIDGE__;
  const {
    NO_RUN_TOKEN,
    SUPERSEDED_MESSAGE,
    BUSY_MESSAGE,
    MAX_DEVICE_ID_LEN,
    AUDITION_MAX_DELAY_MS,
  } = window.__AAR_CONSTANTS__;

  /** `commands::audition::audition_start`'s `run.unwrap_or(NO_RUN_TOKEN)`. */
  const runTokenOf = (raw: unknown): number =>
    typeof raw === 'number' && Number.isFinite(raw)
      ? Math.max(NO_RUN_TOKEN, Math.trunc(raw))
      : NO_RUN_TOKEN;

  /** `audition::clamp_delay`: whole milliseconds, never below zero, never at or
   *  past the period. */
  const clampDelay = (raw: unknown): number => {
    const value = typeof raw === 'number' && Number.isFinite(raw) ? Math.trunc(raw) : 0;
    return Math.max(0, Math.min(AUDITION_MAX_DELAY_MS, value));
  };

  handlers.set('audition_start', (payload) => {
    const raw = Array.isArray(payload.devices)
      ? (payload.devices as { id?: unknown; delayMs?: unknown; baseMs?: unknown }[])
      : [];
    if (raw.length === 0) throw new Error('the audition needs at least one device');
    // `audition_start` validates every id before it admits the run: a blank,
    // absurd or control-bearing endpoint is refused synchronously and nothing
    // is left sounding.
    for (const target of raw) {
      const id = typeof target.id === 'string' ? target.id : '';
      if (id.length === 0) throw new Error('empty device id');
      if (id.length > MAX_DEVICE_ID_LEN) throw new Error('device id too long');
      if (/\s/.test(id) || /[\u0000-\u001f\u007f-\u009f]/.test(id)) {
        throw new Error('device id contains whitespace or control characters');
      }
    }
    const books = state.calibration;
    const token = runTokenOf(payload.run);
    if (token !== NO_RUN_TOKEN && books.cancelledRun === token) {
      books.cancelledRun = NO_RUN_TOKEN;
      throw new Error(SUPERSEDED_MESSAGE);
    }
    if (books.staleGeneration !== NO_RUN_TOKEN) {
      books.staleGeneration = NO_RUN_TOKEN;
      throw new Error(SUPERSEDED_MESSAGE);
    }
    if (books.busy) throw new Error(BUSY_MESSAGE);
    books.busy = true;

    // `GetDevice` runs in the player's worker *after* `begin` admitted the
    // run, so the command resolves first and the failure arrives on
    // `audition-ended` — the sentence the command itself would have answered
    // with. The guard hands the busy flag back when the worker ends.
    const missing = raw.some((target) => {
      const id = typeof target.id === 'string' ? target.id : '';
      return !state.devices.some((device) => device.id === id);
    });
    if (missing) {
      window.setTimeout(() => {
        books.busy = false;
        deliver('audition-ended', { error: 'GetDevice failed: element not found (injected)' });
      }, 0);
      return null;
    }

    const run: BridgeAuditionRun = {
      token,
      startedAt: performance.now(),
      endedAt: null,
      cancelled: false,
      // The base depth is the route's own pipeline for that output, kept as
      // the caller sent it: the player clamps it only when it computes a
      // phase, never in the table itself.
      delays: raw.map((target) => [
        String(target.id),
        clampDelay(target.delayMs),
        typeof target.baseMs === 'number' && Number.isFinite(target.baseMs)
          ? Math.trunc(target.baseMs)
          : 0,
      ]),
    };
    state.audition.runs.push(run);
    state.audition.run = run;
    return null;
  });

  handlers.set('audition_set_delay', (payload) => {
    const run = state.audition.run;
    if (run === null) return null;
    const id = typeof payload.deviceId === 'string' ? payload.deviceId : '';
    const index = run.delays.findIndex(([device]) => device === id);
    // `AuditionState::set`: a device that is not in the current set is ignored,
    // so a press from a screen that already moved on cannot reach a new run.
    if (index < 0) return null;
    const delayMs = clampDelay(payload.delayMs);
    // `AuditionState::set` moves only the compensation atomic; the route's base
    // depth is part of the installed target and stays put.
    run.delays[index] = [id, delayMs, run.delays[index]?.[2] ?? 0];
    state.audition.sets.push({ id, delayMs, at: performance.now() });
    return null;
  });

  handlers.set('audition_stop', (payload) => {
    // `CalibrationState::cancel(run)`: the mark decides what may still *begin*,
    // the epoch (here: the run being ended) decides what stops now.
    const books = state.calibration;
    const token = runTokenOf(payload.run);
    books.cancelGeneration += 1;
    if (token === NO_RUN_TOKEN) {
      if (!books.busy) books.staleGeneration = books.cancelGeneration;
    } else {
      books.cancelledRun = token;
    }
    const run = state.audition.run;
    if (run === null) return null;
    run.endedAt = performance.now();
    run.cancelled = true;
    books.busy = false;
    state.audition.run = null;
    // The real player's thread emits this when it stops; a fake has no thread,
    // so the stop is also the ending.
    deliver('audition-ended', { error: null });
    return null;
  });
}
