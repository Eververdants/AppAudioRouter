import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BEAT_PERIOD_MS,
  CLICKS_PER_PHASE,
  MAX_EXTENSIONS,
  MIN_VALID,
  PHASE_GAP_MS,
  PHASE_LEAD_MS,
  PHASE_TAIL_MS,
  SUSPECT_MS,
  TAP_EARLY_MS,
  TAP_LATE_MS,
} from '@/components/calibration/constants';
import {
  TapScorer,
  computeHolds,
  isStaleRunMessage,
  markerDevice,
  median,
  type ScoredTap,
} from '@/components/calibration/measure';
import { mintRunToken } from '@/components/calibration/runToken';
import type { MeasureFailure, Step, ToneMarker } from '@/components/calibration/types';
import { useBackendEvent } from '@/hooks/useBackendEvent';
import { LATENCY_TARGET_MS, formatDelaySigned } from '@/lib/delay';
import { calibrationCancel, calibrationClock, calibrationStart } from '@/lib/invoke';
import type { AudioDevice } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';
import { deviceName } from '@/stores/router/pure/targets';

/**
 * The run itself: the device-by-device trains, the taps they score, the
 * medians they keep, the baseline they are read against, and the write that
 * hands the numbers to the store.
 *
 * The protocol is a rhythm game's and the loop follows it: one beat grid runs
 * across the whole measurement, each device sounds its own train on that grid,
 * and the tapper is never asked to stop. Everything the loop touches lives
 * here together — a measurement split across two files would have a `runId`
 * guard on one side of the seam and the thing it guards on the other. The
 * screens are the surface; this is the pipeline behind them, and the state it
 * holds is what they are allowed to show.
 */
export function useCalibrationRun({
  devices,
  selectedIds,
  onClose,
}: {
  /** The devices on the machine right now: the write skips the ones that left. */
  devices: AudioDevice[];
  /** The devices the selection screen has checked, read once at 开始测量. */
  selectedIds: string[];
  /** Closes the dialog once every device has taken its number. */
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const setDeviceDelayValue = useRouterStore((s) => s.setDeviceDelayValue);
  const devicePipelineMs = useRouterStore((s) => s.devicePipelineMs);
  const addLog = useRouterStore((s) => s.addLog);

  const [step, setStep] = useState<Step>('select');
  const [phaseIndex, setPhaseIndex] = useState(0);
  const [phaseTotal, setPhaseTotal] = useState(0);
  const [extending, setExtending] = useState(false);
  const [currentDevice, setCurrentDevice] = useState<string | null>(null);
  /** Valid offsets per device so far — the counts and the live medians. */
  const [offsets, setOffsets] = useState<Record<string, number[]>>({});
  /** Every tap, valid or not, for the lane. */
  const [history, setHistory] = useState<ScoredTap[]>([]);
  /** One up per click marker, driving the string's beat dot and fret flash. */
  const [pulse, setPulse] = useState(0);
  /** One up per *press*, valid or not — the immediate pluck at the fret. A tap
   *  held for a beat that has not landed yet has no tick to draw; without this
   *  the first presses of a train (and the lead before it) read as dead. */
  const [tapPulse, setTapPulse] = useState(0);
  /** Page-clock instant of the latest click marker — when the beat's dot was
   *  born, and the anchor its crossing time is computed from. */
  const [beatAt, setBeatAt] = useState<number | null>(null);
  const [medians, setMedians] = useState<Record<string, number>>({});
  const [baselineId, setBaselineId] = useState<string | null>(null);
  const [failure, setFailure] = useState<MeasureFailure | null>(null);
  const [applying, setApplying] = useState(false);
  const [applyFailed, setApplyFailed] = useState(false);

  // The measurement runs across async boundaries (events, resolving
  // commands), so the mutable side lives in refs the callbacks can trust.
  const measuring = useRef(false);
  /** One token per run; an async loop bails once its token goes stale. */
  const runId = useRef(0);
  /** The same run's identity *as the backend knows it* — the `run` every start
   *  of this run is stamped with and every cancel of it names. 0 (the
   *  backend's `NO_RUN_TOKEN`) only while no run has been started. */
  const runToken = useRef(0);
  /** The devices this calibration session covers, fixed at 开始测量. */
  const selectedRef = useRef<string[]>([]);
  /** The grid the taps are scored on: one per run, continuous across trains. */
  const scorer = useRef<TapScorer | null>(null);
  const currentDeviceRef = useRef<string | null>(null);
  /** The page clock minus the backend clock: `marker.at + clockOffset` is the
   *  instant the click was written, in `performance.now()`'s clock. */
  const clockOffset = useRef(0);
  /** Whether the offset above is real; false falls back to the arrival time. */
  const clockSynced = useRef(false);

  /**
   * Measure the offset between the backend's clock and the page's.
   *
   * A marker's `at` is when the click's first frame was written; its arrival is
   * later by however long the webview's queue was. Timing the beat by arrival
   * made the first train's markers late enough to put a fast device's taps
   * before the beat, outside the early window, while a Bluetooth device's own
   * latency hid the same delay. A round trip is enough for a local IPC clock:
   * the midpoint estimate carries half the round trip, a millisecond or two.
   *
   * Failure is not fatal: the arrival time is the old behaviour, and the taps
   * still score (with the old skew). The wizard never blocks on it for long.
   */
  const syncClock = useCallback(async () => {
    clockSynced.current = false;
    try {
      const before = performance.now();
      const backend = await calibrationClock();
      const after = performance.now();
      const offset = (before + after) / 2 - backend;
      if (Number.isFinite(offset)) {
        clockOffset.current = offset;
        clockSynced.current = true;
      }
    } catch {
      /* no clock command (an older backend): fall back to arrival times */
    }
  }, []);

  /**
   * Plays one train per device until every session device has MIN_VALID taps
   * or its extension is spent, then hands the medians to the result screen.
   *
   * Devices play one after another, in the order the user checked them, and
   * one grid runs underneath the whole session: the tapper locks on during
   * the first train and the numbering never restarts, which is why a device
   * late by more than half a beat still reads as itself and not as the next
   * beat. A train that ends short of MIN_VALID taps is played once more
   * (`MAX_EXTENSIONS`); a device with not one valid tap after that lands in
   * the failure panel instead of writing a number nothing tapped for.
   *
   * `myToken` is this run's backend identity — taken at the call, never read
   * back from the ref, because a newer run has already replaced it by the
   * time a stale loop wakes.
   */
  const runTrains = useCallback(
    async (myRun: number, myToken: number, restrict: string[] | null) => {
      const alive = () => runId.current === myRun;
      try {
        // The first train waits for the clock: its markers are the ones the
        // queue is most likely to delay, and a beat timed by arrival is not the
        // beat the user heard.
        await syncClock();
        if (!alive()) return;
        const batch = restrict ?? selectedRef.current;
        const noTaps: string[] = [];
        setPhaseTotal(batch.length);
        for (const [index, id] of batch.entries()) {
          if (!alive()) return;
          currentDeviceRef.current = id;
          setCurrentDevice(id);
          setPhaseIndex(index + 1);
          for (let attempt = 0; attempt <= MAX_EXTENSIONS; attempt += 1) {
            if (!alive()) return;
            // A re-run keeps what a device already has; the tally on screen
            // says so rather than starting the count again under the user.
            setExtending(attempt > 0);
            await calibrationStart(id, {
              reps: CLICKS_PER_PHASE,
              leadMs: PHASE_LEAD_MS,
              gapMs: PHASE_GAP_MS,
              tailMs: PHASE_TAIL_MS,
              run: myToken,
            });
            if (!alive()) {
              // The command landed *after* the wizard walked out. When the
              // cancel named this run — every one of them does — the player
              // had already refused the start that was still in flight, so
              // this branch is the rarer one: a train admitted before the
              // cancel reached the pump, which then wrote out its schedule
              // without seeing the flag. Ask once more, and name the run: an
              // *unnamed* cancel over an idle player is read as an answer to
              // the next start to arrive, and would eat the following run's
              // first train.
              void calibrationCancel(myToken).catch(() => undefined);
              return;
            }
            const count = scorer.current?.countFor(id) ?? 0;
            if (count >= MIN_VALID) break;
          }
          if (!alive()) return;
          if ((scorer.current?.countFor(id) ?? 0) === 0) noTaps.push(id);
        }
        if (!alive()) return;
        if (noTaps.length > 0) {
          // The trains played but some device heard no tap worth keeping: let
          // the user retry just those devices rather than writing a number
          // nobody tapped for.
          setFailure({ message: null, noTaps });
          return;
        }
        const scored: Record<string, number> = {};
        let best = -Infinity;
        let baseline: string | null = null;
        for (const id of selectedRef.current) {
          const value = median(scorer.current?.offsetsByDevice()[id] ?? []);
          scored[id] = value;
          if (value > best) {
            best = value;
            baseline = id;
          }
        }
        setMedians(scored);
        setBaselineId(baseline);
        // The measurement, written down. A number that looks wrong on the
        // result screen is otherwise a guess about which half of the
        // arithmetic went where — the raw medians and the engine depth each
        // one was corrected by are the two halves.
        addLog(
          t('log.calibrationMeasured', {
            list: Object.entries(scored)
              .map(([id, ms]) =>
                t('log.calibrationMeasuredItem', {
                  device: deviceName(id, devices),
                  ms: formatDelaySigned(ms),
                  pipeline: devicePipelineMs[id] ?? LATENCY_TARGET_MS,
                }),
              )
              .join(' · '),
          }),
          'info',
        );
        setStep('result');
      } catch (e: unknown) {
        if (!alive()) return;
        // A stop the loop did not order (see `isStaleRunMessage`) is not a
        // failure worth a panel — but it ends a run the user started, so it
        // leaves a log line to tell it from a deliberate cancel, which writes
        // none. Returning here with the measure screen still up would freeze
        // the dialog on a train that no longer sounds, so hand it back to the
        // selection screen, where 开始测量 is pressable again.
        const message = String(e);
        if (isStaleRunMessage(message)) {
          addLog(t('calibration.failed', { error: message }), 'error');
          setStep('select');
          return;
        }
        setFailure({ message, noTaps: [] });
      } finally {
        if (alive()) measuring.current = false;
      }
    },
    [addLog, syncClock, t],
  );

  const beginMeasure = useCallback(() => {
    if (selectedIds.length < 2) return;
    runId.current += 1;
    // A run the backend has never seen: the token it is stamped with from
    // here on is what makes its own cancel precise.
    runToken.current = mintRunToken();
    selectedRef.current = selectedIds;
    // A fresh grid per run: the taps of an abandoned run answer beats nobody
    // is going to play again.
    scorer.current = new TapScorer(BEAT_PERIOD_MS, TAP_EARLY_MS, TAP_LATE_MS);
    measuring.current = true;
    setFailure(null);
    setApplyFailed(false);
    setExtending(false);
    setOffsets({});
    setHistory([]);
    setPulse(0);
    setBeatAt(null);
    setMedians({});
    setBaselineId(null);
    setStep('measure');
    void runTrains(runId.current, runToken.current, null);
  }, [selectedIds, runTrains]);

  /** Re-runs after a no-tap failure: only the silent devices play again,
   *  everyone else's readings stay — the grid runs on, and a pause long
   *  enough to lose it re-locks by itself. */
  const retryNoTaps = useCallback(() => {
    const failed = failure?.noTaps ?? [];
    if (failed.length === 0) return;
    runId.current += 1;
    runToken.current = mintRunToken();
    measuring.current = true;
    setFailure(null);
    setExtending(false);
    void runTrains(runId.current, runToken.current, failed);
  }, [failure, runTrains]);

  // Click markers arrive while a command is in flight; the grid they feed is
  // the one the taps are scored on. Each marker names its own device — a marker
  // that waited in the queue can land after the wizard moved on, and the
  // current device would then be the wrong answer. The handler reads refs, so
  // the subscription stays stable for the wizard's whole life.
  useBackendEvent<ToneMarker>('calibration-tone', (payload) => {
    if (!measuring.current) return;
    if (payload.phase === 'start') {
      const device = markerDevice(payload, currentDeviceRef.current);
      const grid = scorer.current;
      if (device === null || grid === null) return;
      // The backend's write time, converted into the page's clock. The arrival
      // time is only the fallback for a backend that did not stamp the marker.
      const at =
        clockSynced.current && payload.at !== undefined && Number.isFinite(payload.at)
          ? payload.at + clockOffset.current
          : performance.now();
      grid.pushBeat(device, at);
      setPulse((p) => p + 1);
      setBeatAt(at);
    }
  });

  const syncFromScorer = useCallback(() => {
    const grid = scorer.current;
    if (grid === null) return;
    setOffsets(grid.offsetsByDevice());
    setHistory([...grid.history]);
  }, []);

  const tap = useCallback(() => {
    if (!measuring.current) return;
    const grid = scorer.current;
    if (grid === null) return;
    // The press is acknowledged before it is scored: a tap that lands before
    // its beat is held (and a tap outside the window is invalid), but either
    // way the hand gets an answer now.
    setTapPulse((p) => p + 1);
    grid.pushTap(performance.now());
    syncFromScorer();
  }, [syncFromScorer]);

  const cancelRun = useCallback(() => {
    // Any in-flight loop goes stale at its next checkpoint and stands down.
    runId.current += 1;
    if (measuring.current) {
      measuring.current = false;
      // Named, so the player refuses the starts of *this* run only: an unnamed
      // cancel that finds no train sounding marks the generation instead, and
      // the next run's first train would be refused for a stop it had nothing
      // to do with.
      void calibrationCancel(runToken.current).catch(() => undefined);
    }
  }, []);

  // Leaving the wizard mid-run must not leave a train playing into a dialog
  // nobody is listening to.
  useEffect(() => {
    return () => {
      runId.current += 1;
      if (measuring.current) void calibrationCancel(runToken.current).catch(() => undefined);
    };
  }, []);

  // Closing to tray does not unmount this dialog — React never tears a surface
  // down for a hidden window — so without this listener the beat train keeps
  // playing into a window nobody can see, and the wizard stays frozen on a
  // measure screen nobody can answer. Stopping it the way the on-screen 取消
  // button does (cancel the run, back to the selection screen) leaves no train
  // running and 开始测量 pressable when the window comes back. Only a live run
  // is worth stopping: the result screen and the idle selection screen hold no
  // sound. A refusal the backend raises on its own is caught in `runTrains`,
  // so the wizard is covered whether the hide is seen here or reported there.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'visible') return;
      if (!measuring.current) return;
      cancelRun();
      setStep('select');
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [cancelRun]);

  /**
   * The values the results screen shows, from the measured per-device
   * medians — see `computeHolds` for the arithmetic. The engine depth comes
   * from the live route where an engine is mirroring the device right now, and
   * from the base target where it is not: an unrouted device has no stream to
   * read, and what a future engine will target is exactly that base — the same
   * on both sides, so it cancels instead of skewing the number.
   */
  const computed = (() => {
    if (baselineId === null || !(baselineId in medians)) return null;
    return computeHolds(medians, baselineId, (id) => devicePipelineMs[id] ?? LATENCY_TARGET_MS);
  })();

  /** Devices whose median reads as a wrong-beat lock — reported, not written. */
  const suspects = Object.entries(medians)
    .filter(([, value]) => value < -SUSPECT_MS)
    .map(([id]) => id);

  const apply = useCallback(async () => {
    if (!computed) return;
    const myRun = runId.current;
    setApplying(true);
    try {
      // Write and nothing else: the calibration is the settings page touching
      // what belongs to each device, and a live route it leaves alone. The
      // baseline keeps the smallest value by construction (0, with every
      // other device clamped at 0 or above), so the delay order cannot
      // preview or land a different seat than the wizard assigned.
      for (const [deviceId, value] of Object.entries(computed.values)) {
        // Escape and unmount both bump `runId`: a write the user walked out
        // of stops here rather than landing the rest of its numbers and
        // closing a dialog that is already gone.
        if (runId.current !== myRun) return;
        // A device that left since its own train cannot take a number: the
        // backend refuses it, and the refusal would stand forever — this
        // screen would have no way through, and the devices still here would
        // never be written. Every value is a difference against the baseline,
        // so the rest stay correct even when the baseline itself has gone.
        if (!devices.some((device) => device.id === deviceId)) continue;
        // The store never rejects — a refused value rolls back and logs — so
        // the boolean is the only failure signal here. Stop on the first one
        // and keep the results screen up to say so, instead of closing as if
        // every device had taken its number.
        if (!(await setDeviceDelayValue(deviceId, value))) {
          setApplyFailed(true);
          return;
        }
      }
      if (runId.current !== myRun) return;
      onClose();
    } catch {
      setApplyFailed(true);
    } finally {
      setApplying(false);
    }
  }, [computed, devices, onClose, setDeviceDelayValue]);

  return {
    step,
    setStep,
    phaseIndex,
    phaseTotal,
    currentDevice,
    extending,
    pulse,
    tapPulse,
    beatAt,
    offsets,
    history,
    medians,
    suspects,
    failure,
    baselineId,
    setBaselineId,
    applyFailed,
    setApplyFailed,
    applying,
    computed,
    beginMeasure,
    retryNoTaps,
    tap,
    cancelRun,
    apply,
  };
}
