import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { MIN_VALID, TAP_LATE_MS } from '@/components/calibration/constants';
import { type ScoredTap } from '@/components/calibration/measure';
import type { MeasureFailure, Step } from '@/components/calibration/types';
import { FADE, MAIN_THREAD_TRANSFORM } from '@/lib/motion';

/**
 * The measurement screen: one device sounding at a time, the whole panel the
 * tap zone, and the grid the tapper is riding drawn out where they can see
 * it.
 *
 * The ring pulses once per click — timed to land with the sound, not with the
 * marker that precedes it — and each tap leaves a tick on the lane at the
 * offset it scored: filled when it counted, hollow when it answered nothing.
 * The dark needle is the running median, which is the number the result
 * screen will read. Nothing here needs explaining to be used: the protocol is
 * tap along, keep tapping when the device changes, watch the ticks land.
 *
 * The tap itself is a `pointerdown` anywhere on the panel (and `Space`/`Enter`
 * through the dialog's key handler — the moment the press begins is what is
 * scored, and waiting for the release would add it to every reading). A press
 * that answers no beat is said by its hollow tick, not by a sentence.
 */
export function MeasureScreen({
  currentDevice,
  phaseIndex,
  phaseTotal,
  extending,
  pulse,
  count,
  history,
  medianMs,
  failure,
  deviceName,
  formatList,
  cancelRun,
  setStep,
  beginMeasure,
  retryNoTaps,
}: {
  currentDevice: string;
  phaseIndex: number;
  phaseTotal: number;
  extending: boolean;
  /** One up per click marker: the key that re-fires the ring's pulse. */
  pulse: number;
  /** Valid taps counted for the device sounding now. */
  count: number;
  /** Every tap so far, valid or not — the lane's ticks. */
  history: ScoredTap[];
  /** The running median for the device sounding now, or null before one. */
  medianMs: number | null;
  failure: MeasureFailure | null;
  deviceName: (id: string) => string;
  formatList: (ids: string[]) => string;
  cancelRun: () => void;
  setStep: (step: Step) => void;
  beginMeasure: () => void;
  retryNoTaps: () => void;
}) {
  const { t, i18n } = useTranslation();
  const sign = new Intl.NumberFormat(i18n.language, { signDisplay: 'always' });
  const deviceTicks = history.filter((tap_) => tap_.device === currentDevice).slice(-30);
  const at = (offset: number) =>
    `${50 + (Math.max(-TAP_LATE_MS, Math.min(TAP_LATE_MS, offset)) / TAP_LATE_MS) * 50}%`;
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={FADE}
      transformTemplate={MAIN_THREAD_TRANSFORM}
    >
      <div className="mt-2 flex items-center justify-center gap-1.5" aria-hidden>
        {Array.from({ length: phaseTotal }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 w-1.5 rounded-full ${
              i + 1 === phaseIndex ? 'bg-accent' : i + 1 < phaseIndex ? 'bg-text-muted' : 'bg-line'
            }`}
          />
        ))}
      </div>
      <p className="mt-3 text-center text-sm font-medium text-text-primary">
        {deviceName(currentDevice)}
      </p>
      {/* What a screen reader needs: which device is sounding, and how much
          has been counted. The pulse and the lane say the rest visually. */}
      <p aria-live="polite" className="sr-only">
        {extending
          ? t('calibration.extensionRound')
          : t('calibration.calibratingNow', { name: deviceName(currentDevice) })}
        {', '}
        {t('calibration.tapTally', { n: count, need: MIN_VALID })}
      </p>

      {failure === null ? (
        <>
          <div className="mt-6 flex justify-center" aria-hidden>
            <span className="relative block h-14 w-14">
              {/* The beat, as the ear will hear it: a one-shot flash keyed by
                  the marker count, fired a write-ahead after the marker so it
                  lands on the sound rather than ahead of it. */}
              <motion.span
                key={pulse}
                initial={pulse === 0 ? false : { scale: 0.66, opacity: 0.65 }}
                animate={{ scale: 1.3, opacity: 0 }}
                transition={{ duration: 0.34, ease: 'easeOut' }}
                transformTemplate={MAIN_THREAD_TRANSFORM}
                className="absolute inset-0 rounded-full border-2 border-accent"
              />
              <span className="absolute inset-3 rounded-full border border-line-strong" />
              <span className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" />
            </span>
          </div>
          <p className="mt-4 text-center text-xs text-text-secondary">{t('calibration.tap')}</p>
          <div className="well relative mt-4 h-12 rounded-ctl" aria-hidden>
            <span className="absolute inset-y-2 left-1/2 w-px -translate-x-1/2 bg-line-strong" />
            <span className="absolute left-2 top-1 font-mono text-micro tabular-nums text-text-muted">
              −{TAP_LATE_MS}
            </span>
            <span className="absolute right-2 top-1 font-mono text-micro tabular-nums text-text-muted">
              +{TAP_LATE_MS}
            </span>
            {medianMs !== null && (
              <span
                style={{ left: at(medianMs) }}
                className="absolute top-1/2 h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-text-primary"
              />
            )}
            {deviceTicks.map((tick, i) => (
              <span
                key={i}
                style={{ left: at(tick.offset) }}
                className={`absolute top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 ${
                  tick.valid ? 'bg-text-muted' : 'bg-line-strong'
                }`}
              />
            ))}
          </div>
          <p className="mt-2 text-center font-mono text-xs tabular-nums text-text-secondary">
            {t('calibration.tapTally', { n: count, need: MIN_VALID })}
            {' · '}
            {medianMs === null ? '—' : t('calibration.median', { ms: sign.format(medianMs) })}
          </p>
        </>
      ) : (
        <div className="well mt-4 rounded-ctl px-3 py-3">
          <p className="text-xs leading-relaxed text-text-secondary">
            {failure.message !== null
              ? t('calibration.failed', { error: failure.message })
              : t('calibration.noTaps', { devices: formatList(failure.noTaps) })}
          </p>
          <button
            type="button"
            onClick={failure.message !== null ? beginMeasure : retryNoTaps}
            className="pressable plate mt-2 flex items-center gap-2 rounded-ctl px-3 py-1 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {t('calibration.retry')}
          </button>
        </div>
      )}

      <div className="mt-6 flex items-center justify-end">
        <button
          type="button"
          onClick={() => {
            cancelRun();
            setStep('select');
          }}
          className="pressable plate rounded-ctl px-3 py-2 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {t('calibration.cancel')}
        </button>
      </div>
    </motion.div>
  );
}
