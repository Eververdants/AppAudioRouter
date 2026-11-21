import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { MeasureScreen } from '@/components/calibration/MeasureScreen';
import { ResultScreen } from '@/components/calibration/ResultScreen';
import { SelectDevices } from '@/components/calibration/SelectDevices';
import { useCalibrationRun } from '@/components/calibration/hooks/useCalibrationRun';
import { useDialogKeys } from '@/components/calibration/hooks/useDialogKeys';
import { median } from '@/components/calibration/measure';
import { MAIN_THREAD_TRANSFORM, SPRING_GLIDE } from '@/lib/motion';
import type { AudioDevice } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The delay wizard: measure each device's real, audible latency by playing a
 * steady beat train on it and letting the user tap along, then write the
 * difference between the slowest device and the rest as the copies'
 * compensation.
 *
 * The protocol is a rhythm game's, and the reasons are the rhythm games':
 * a steady grid turns a reaction test into entrainment. The user locks onto
 * the beat during the first device's train and never stops — one grid runs
 * across every train, each tap answers the beat it continues rather than the
 * beat it is nearest, so a slow device (a Bluetooth codec above all) cannot
 * slide its tapper onto the next beat and flip the sign of the difference the
 * alignment is built from. What drifts over the session sits inside every
 * tap alike, and the median of each device's taps is what the differences
 * are read from. Nothing about a device's type is guessed. The slowest
 * measured device becomes the alignment baseline (the role the engine
 * requires of the primary: the OS plays it directly, and software delay can
 * only hold the others back), and each other device receives
 * `difference − base pipeline` — the pipeline the copy would carry anyway.
 * Tapping a row re-picks the baseline: the offsets are all relative to each
 * other, so that is arithmetic, never a re-measure.
 *
 * What stays in this file is the dialog itself: the surface that says
 * `aria-modal` and really takes the keyboard — and is, during a run, the tap
 * zone, so a beat can be answered from wherever the pointer happens to be —
 * the three screens it hands to the run's current step, which devices were
 * checked before the run started, and the names every screen speaks in. The
 * measurement — the device-by-device trains, the taps they score, the
 * medians and the write — is `hooks/useCalibrationRun`; the keys the dialog
 * holds are `hooks/useDialogKeys`; the screens are `SelectDevices`,
 * `MeasureScreen` and `ResultScreen`, and the numbers the run is built from
 * are in `constants.ts` beside them.
 */
export function DelayCalibration({
  devices,
  onClose,
}: {
  devices: AudioDevice[];
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    // Devices that carry a live route are the ones that need aligning; they
    // start checked so the common case is a single press of the start button.
    const routed = new Set(Object.values(useRouterStore.getState().routedPids).flat());
    return devices.filter((d) => routed.has(d.id)).map((d) => d.id);
  });

  /** The dialog surface, so the keyboard lands inside a modal rather than
   *  behind it: the page under this is unreachable while it runs, and the walk
   *  is a timed one — every second spent hunting for a control is a beat not
   *  tapped. */
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const {
    step,
    setStep,
    phaseIndex,
    phaseTotal,
    currentDevice,
    extending,
    pulse,
    beatAt,
    beatGap,
    offsets,
    history,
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
  } = useCalibrationRun({ devices, selectedIds, onClose });
  // Every screen replaces the controls the focus was sitting on — 开始测量
  // unmounts, screens trade places — and a focused element that leaves the DOM
  // drops the caret to the document root, where the next `Tab` walks straight
  // out of a dialog that says `aria-modal`. So the key is handed back to the
  // dialog on each change of screen; while a run is being answered, the dialog
  // also holds `Space`/`Enter` as taps, which is what makes them count.
  useEffect(() => {
    dialogRef.current?.focus();
  }, [step, failure]);

  const deviceName = useCallback(
    (id: string) => devices.find((d) => d.id === id)?.name ?? t('calibration.deviceGone'),
    [devices, t],
  );

  const formatList = useCallback(
    (ids: string[]) =>
      new Intl.ListFormat(i18n.language, { type: 'unit' }).format(ids.map(deviceName)),
    [deviceName, i18n.language],
  );

  // A device unplugged while the wizard is open leaves its row, so it has to
  // leave the answer too: the two-device gate counts what is checked, and a
  // phantom in it would start a run that measures nothing and a result screen
  // that writes a number nothing can take. A run already going keeps the set it
  // started with — the baseline must not move under it.
  useEffect(() => {
    setSelectedIds((ids) => {
      const live = ids.filter((id) => devices.some((device) => device.id === id));
      return live.length === ids.length ? ids : live;
    });
  }, [devices]);

  // The dialog holds `Escape` (close, and stop the sound) and `Tab` (stay
  // inside) for as long as it is mounted; the settings page stands down for the
  // first while this is open.
  useDialogKeys({ dialogRef, cancelRun, onClose });

  const toggleDevice = (id: string) => {
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  };

  // While a run is being answered, the panel itself is the tap zone: a beat
  // answered from anywhere is the point, and hunting for a control is a beat
  // missed. Controls on the panel (the 取消 button, the retry) keep their own
  // presses — a tap that stops the run would be a strange way to stop it.
  const answerBeat = (target: EventTarget | null): boolean => {
    if (step !== 'measure' || failure !== null) return false;
    if (target instanceof HTMLElement && target.closest('button, a, input, select, textarea')) {
      return false;
    }
    return true;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6 outline-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delay-calibration-title"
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
        className="plate float w-full max-w-md rounded-panel p-6"
        aria-label={step === 'measure' && failure === null ? t('calibration.tap') : undefined}
        onPointerDown={(e) => {
          if (answerBeat(e.target)) tap();
        }}
      >
        <h2
          id="delay-calibration-title"
          className="text-lg font-semibold tracking-tight text-text-primary"
        >
          {t('calibration.title')}
        </h2>

        {step === 'select' && (
          <SelectDevices
            devices={devices}
            selectedIds={selectedIds}
            toggleDevice={toggleDevice}
            cancelRun={cancelRun}
            onClose={onClose}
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
            beatAt={beatAt}
            beatGap={beatGap}
            count={offsets[currentDevice]?.length ?? 0}
            history={history}
            medianMs={medianOf(offsets[currentDevice])}
            failure={failure}
            deviceName={deviceName}
            formatList={formatList}
            cancelRun={cancelRun}
            setStep={setStep}
            beginMeasure={beginMeasure}
            retryNoTaps={retryNoTaps}
          />
        )}

        {step === 'result' && computed !== null && baselineId !== null && (
          <ResultScreen
            computed={computed}
            baselineId={baselineId}
            suspects={suspects}
            deviceName={deviceName}
            applying={applying}
            applyFailed={applyFailed}
            setApplyFailed={setApplyFailed}
            setBaselineId={setBaselineId}
            beginMeasure={beginMeasure}
            apply={apply}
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
