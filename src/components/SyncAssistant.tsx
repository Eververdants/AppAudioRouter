import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { ListenScreen } from '@/components/calibration/ListenScreen';
import { MeasureScreen } from '@/components/calibration/MeasureScreen';
import { PlanScreen } from '@/components/calibration/PlanScreen';
import { SelectDevices } from '@/components/calibration/SelectDevices';
import { useCalibrationRun } from '@/components/calibration/hooks/useCalibrationRun';
import { useAudition } from '@/components/calibration/hooks/useAudition';
import { useDialogKeys } from '@/components/calibration/hooks/useDialogKeys';
import { median } from '@/components/calibration/measure';
import { MAIN_THREAD_TRANSFORM, SPRING_GLIDE } from '@/lib/motion';
import { formatDelaySigned } from '@/lib/delay';
import type { AudioDevice } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The sync assistant: what the delay controls become once a person is not
 * expected to know the numbers.
 *
 * Four screens, one story. Pick the outputs; tap the beat while each plays its
 * own train; read the proposal the measurement produces; then listen to a pulse
 * on every output at once and move the values until the ticks land together.
 * The first two screens are a measurement, the last two are the two ways of
 * finishing it — by arithmetic and by ear — and the write happens once, at the
 * end, so a trim is never half-applied to a live route.
 *
 * What the assistant deliberately is **not**: a second settings surface. The
 * per-device numbers still have their list on the settings page, and the route
 * rows still carry their steppers; this is the guided path for the person who
 * wants "make these outputs line up" and does not want to meet the parameters
 * first. There is no microphone measurement here — the beat is tapped, which
 * needs no room treatment and no permission — and there is no automatic
 * adjustment: the assistant proposes, the ear decides.
 *
 * The measurement itself (the trains, the grid, the taps, the medians) is
 * `hooks/useCalibrationRun`; the preview is `hooks/useAudition`; the screens are
 * `SelectDevices`, `MeasureScreen`, `PlanScreen` and `ListenScreen`.
 */
export function SyncAssistant({
  devices,
  initialIds,
  onClose,
}: {
  devices: AudioDevice[];
  /** The outputs the caller opened it for — a route group's own, or whatever
   *  is routed. Filtered against the live list here. */
  initialIds: string[];
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const addLog = useRouterStore((s) => s.addLog);
  const setDeviceDelayValue = useRouterStore((s) => s.setDeviceDelayValue);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    // The caller's own outputs come first, so "sync this group" opens with the
    // group checked. A settings visit passes what is routed; with neither, the
    // list starts empty and the person checks two.
    const seeded = initialIds.filter((id) => devices.some((device) => device.id === id));
    if (seeded.length > 0) return seeded;
    const routed = new Set(Object.values(useRouterStore.getState().routedPids).flat());
    return devices.filter((device) => routed.has(device.id)).map((device) => device.id);
  });
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  /** The dialog surface, so the keyboard lands inside a modal rather than
   *  behind it: the page under this is unreachable while it runs, and the walk
   *  is a timed one — every second spent hunting for a control is a beat not
   *  tapped. */
  const dialogRef = useRef<HTMLDivElement | null>(null);
  /** Where the caret goes back to. A store-opened dialog has no prop for it, so
   *  it is read from the document at mount. */
  const opener = useRef<Element | null>(null);
  /** Whether the write in flight still belongs to a dialog that is open. */
  const open = useRef(true);

  const {
    step,
    setStep,
    head,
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
    computed,
    beginMeasure,
    retryNoTaps,
    tap,
    cancelRun,
  } = useCalibrationRun({ devices, selectedIds });

  // The preview lives as long as the assistant does, and the plan screen's
  // 试听 press is what starts it: a start on mount would run twice in a
  // development build, and the second start would be refused as busy.
  const audition = useAudition(devices);
  const stopAudition = audition.stop;
  useEffect(() => {
    // Leaving the listening step — back to the proposal, a re-measure, a close
    // — takes the pulse with it.
    if (step !== 'listen') stopAudition();
  }, [step, stopAudition]);

  useEffect(() => {
    // The control that opened the dialog is whatever had the focus before the
    // dialog took it. Captured here rather than taken from a prop because a
    // group's band and the settings page open the same assistant, and neither
    // hands it a ref. ⚠️ A development build runs this effect twice: the second
    // pass sees the dialog itself focused, and adopting that would leave the
    // key with nothing to return to when the dialog is removed.
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      !dialogRef.current?.contains(active)
    ) {
      opener.current = active;
    }
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  // Every screen replaces the controls the focus was sitting on — 开始测量
  // unmounts, screens trade places — and a focused element that leaves the DOM
  // drops the caret to the document root, where the next `Tab` walks straight
  // out of a dialog that says `aria-modal`. So the key is handed back to the
  // dialog on each change of screen; while a run is being answered, the dialog
  // also holds `Space`/`Enter` as taps, which is what makes them count.
  useEffect(() => {
    dialogRef.current?.focus();
  }, [step, failure]);

  const close = useCallback(() => {
    onClose();
    // The dialog is unmounted by the store change above; hand the key back on
    // the next frame, once the control that opened it is reachable again.
    requestAnimationFrame(() => {
      const target = opener.current;
      if (target instanceof HTMLElement && target.isConnected) target.focus();
    });
  }, [onClose]);

  const deviceName = useCallback(
    (id: string) => devices.find((device) => device.id === id)?.name ?? t('calibration.deviceGone'),
    [devices, t],
  );

  const formatList = useCallback(
    (ids: string[]) =>
      new Intl.ListFormat(i18n.language, { type: 'unit' }).format(ids.map(deviceName)),
    [deviceName, i18n.language],
  );

  // A device unplugged while the assistant is open leaves its row, so it has to
  // leave the answer too: the two-device gate counts what is checked, and a
  // phantom in it would start a run that measures nothing and a proposal that
  // writes a number nothing can take. A run already going keeps the set it
  // started with — the baseline must not move under it.
  useEffect(() => {
    setSelectedIds((ids) => {
      const live = ids.filter((id) => devices.some((device) => device.id === id));
      return live.length === ids.length ? ids : live;
    });
  }, [devices]);

  // The dialog holds `Escape` (close, and stop the sound) and `Tab` (stay
  // inside) for as long as it is mounted.
  useDialogKeys({ dialogRef, cancelRun, onClose: close });

  // A baseline unplugged while the ear is working leaves the listening screen
  // with nothing to hold, so the assistant falls back to the proposal — which
  // is still true, and where the write can still be reached.
  useEffect(() => {
    if (step !== 'listen') return;
    if (computed !== null && baselineId !== null && devices.some((d) => d.id === baselineId)) {
      return;
    }
    setStep('plan');
  }, [step, computed, baselineId, devices, setStep]);

  const toggleDevice = (id: string) => {
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  };

  /**
   * What the arithmetic had to assume about this group's head, said on screen
   * before a number is written.
   *
   * The compensation carries one engine term — a copy plays one base pipeline
   * (60 ms) later than the head — and that term only cancels out of a difference
   * when both sides carry it. So the assistant has to know the head; when it
   * does not, the numbers it proposes still align the copies **to each other**
   * but cannot place the head, and that is exactly the sentence a person needs
   * before pressing 保存 rather than after hearing the route play it wrong.
   */
  const headNotice = ((): string | null => {
    if (head.source === null) return t('sync.headUnknown');
    const name = head.id === null ? '—' : deviceName(head.id);
    if (!head.measured) return t('sync.headOutside', { device: name });
    if (head.source === 'remembered') {
      return t('sync.headFromMemory', { device: name, exe: head.exeName ?? '' });
    }
    if (head.source === 'rule') return t('sync.headFromRule', { device: name });
    return null;
  })();

  // While a run is being answered, `Space`/`Enter` answer a beat from anywhere
  // in the dialog except a control. The pointer's door is the one large button
  // on the measure screen: an invisible tap zone made "where do I click" a
  // guess, and a miss read as a dead control. Controls keep their own presses.
  const answerBeat = (target: EventTarget | null): boolean => {
    if (step !== 'measure' || failure !== null) return false;
    if (target instanceof HTMLElement && target.closest('button, a, input, select, textarea')) {
      return false;
    }
    return true;
  };

  /**
   * The write, moved to the end of the assistant: the trimmed values, one per
   * output that is still here.
   *
   * Every value is a difference against the baseline, so a device that left
   * keeps the rest correct. The store never rejects — a refused value rolls
   * back and logs — so the boolean is the only failure signal; the screen stays
   * up and says so rather than closing as if every output had taken its number.
   */
  const save = useCallback(
    async (values: Record<string, number>) => {
      // The ear is done: the pulses stop before the numbers land.
      stopAudition();
      setSaving(true);
      setSaveFailed(false);
      const written: [string, number][] = [];
      try {
        for (const [deviceId, value] of Object.entries(values)) {
          if (!open.current) return;
          if (!devices.some((device) => device.id === deviceId)) continue;
          if (!(await setDeviceDelayValue(deviceId, value))) {
            setSaveFailed(true);
            return;
          }
          written.push([deviceId, value]);
        }
        if (!open.current) return;
        addLog(
          t('log.syncSaved', {
            list: written
              .map(([id, ms]) =>
                t('log.syncSavedItem', {
                  device: deviceName(id),
                  ms: formatDelaySigned(ms),
                }),
              )
              .join(' · '),
          }),
          'info',
        );
        close();
      } catch {
        setSaveFailed(true);
      } finally {
        if (open.current) setSaving(false);
      }
    },
    [addLog, close, deviceName, devices, setDeviceDelayValue, stopAudition, t],
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6 outline-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-assistant-title"
      ref={dialogRef}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.repeat) return;
        if ((e.key === ' ' || e.key === 'Enter') && answerBeat(e.target)) {
          e.preventDefault();
          tap();
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_GLIDE}
        transformTemplate={MAIN_THREAD_TRANSFORM}
        className="plate float w-full max-w-lg rounded-panel p-6"
      >
        <h2
          id="sync-assistant-title"
          className="text-lg font-semibold tracking-tight text-text-primary"
        >
          {t('sync.title')}
        </h2>

        {(step === 'plan' || step === 'listen') && headNotice !== null && (
          <p
            data-sync-head-notice
            role="note"
            className="well mt-3 rounded-ctl px-3 py-2 text-xs leading-relaxed text-text-secondary"
          >
            {headNotice}
          </p>
        )}

        {step === 'select' && (
          <SelectDevices
            devices={devices}
            selectedIds={selectedIds}
            toggleDevice={toggleDevice}
            cancelRun={cancelRun}
            onClose={close}
            beginMeasure={beginMeasure}
          />
        )}

        {step === 'measure' && currentDevice !== null && (
          <MeasureScreen
            currentDevice={currentDevice}
            phaseIndex={phaseIndex}
            phaseTotal={phaseTotal}
            extending={extending}
            pulse={pulse}
            tapPulse={tapPulse}
            beatAt={beatAt}
            count={offsets[currentDevice]?.length ?? 0}
            history={history}
            medianMs={medianOf(offsets[currentDevice])}
            failure={failure}
            deviceName={deviceName}
            formatList={formatList}
            onTap={tap}
            cancelRun={cancelRun}
            setStep={setStep}
            beginMeasure={beginMeasure}
            retryNoTaps={retryNoTaps}
          />
        )}

        {step === 'plan' && computed !== null && baselineId !== null && (
          <PlanScreen
            computed={computed}
            baselineId={baselineId}
            medians={medians}
            suspects={suspects}
            deviceName={deviceName}
            setBaselineId={setBaselineId}
            beginMeasure={beginMeasure}
            startListen={() => {
              setSaveFailed(false);
              // The press is the start: the values the plan proposed are what
              // the preview plays until the ear moves them — with the route's
              // own base depth, so the preview is the route's timing.
              void audition.play(computed.values, computed.native);
              setStep('listen');
            }}
          />
        )}

        {step === 'listen' &&
          computed !== null &&
          baselineId !== null &&
          devices.some((device) => device.id === baselineId) && (
            <ListenScreen
              devices={devices}
              baselineId={baselineId}
              nativeIds={computed.native}
              recommended={computed.values}
              deviceName={deviceName}
              saving={saving}
              saveFailed={saveFailed}
              audition={audition}
              onBack={() => setStep('plan')}
              onSave={(values) => void save(values)}
            />
          )}
      </motion.div>
    </div>
  );
}

/** The median of a device's valid taps so far, or null before one exists. */
function medianOf(values: number[] | undefined): number | null {
  if (values === undefined || values.length === 0) return null;
  return median(values);
}
