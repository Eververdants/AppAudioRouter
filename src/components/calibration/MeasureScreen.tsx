import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import {
  BEAT_LAND_MS,
  BEAT_PERIOD_MS,
  MIN_VALID,
  TAP_LATE_MS,
} from '@/components/calibration/constants';
import { type ScoredTap } from '@/components/calibration/measure';
import type { MeasureFailure, Step } from '@/components/calibration/types';
import { FADE, MAIN_THREAD_TRANSFORM, RIPPLE, SPRING_GLIDE, beatTravel } from '@/lib/motion';

/**
 * The measurement screen: one device sounding at a time, one large tap button
 * under the string, and the grid drawn as a single string the user plays.
 *
 * The string is the metronome. Each click marker sends a dot crossing it from
 * the right edge to the centre fret at the grid's own pace — constant
 * velocity, landing on the sound rather than ahead of it — so the beat can be
 * *seen* arriving, which is how a player locks on before the first tap. The
 * tap is the pluck: a one-shot ripple at the fret, and the tick it scored
 * hangs beneath the string at the offset it landed, filled when it counted
 * and hollow when it answered nothing. The dark needle glides to the running
 * median, which is the number the result screen will read. Nothing here needs
 * explaining to be used: beats arrive on the string, taps land under it, and
 * the tally counts.
 *
 * The tap is one large button under the string — the only place a beat is
 * answered with the pointer, because an invisible tap zone on the card made
 * "where do I click" a guess. `Space`/`Enter` through the dialog reach the same
 * tap; the moment the press begins is what is scored, and waiting for the
 * release would add it to every reading. Every press plucks the string
 * immediately, even one whose beat has not landed yet: a press that only
 * *later* earns a hollow tick still has to be seen as a press, or the silence
 * before a train's first beat reads as a dead card. A tap that answers no beat
 * is said by its hollow tick, not by a sentence.
 */
export function MeasureScreen({
  currentDevice,
  phaseIndex,
  phaseTotal,
  extending,
  pulse,
  tapPulse,
  beatAt,
  count,
  history,
  medianMs,
  failure,
  deviceName,
  formatList,
  onTap,
  cancelRun,
  setStep,
  beginMeasure,
  retryNoTaps,
}: {
  currentDevice: string;
  phaseIndex: number;
  phaseTotal: number;
  extending: boolean;
  /** One up per click marker: the key each beat's dot and flash re-fires on. */
  pulse: number;
  /** One up per press, valid or not: the immediate pluck at the fret. */
  tapPulse: number;
  /** Page-clock instant of the latest marker — the dot's birth moment. */
  beatAt: number | null;
  /** Valid taps counted for the device sounding now. */
  count: number;
  /** Every tap so far, valid or not — the ticks hanging under the string. */
  history: ScoredTap[];
  /** The running median for the device sounding now, or null before one. */
  medianMs: number | null;
  failure: MeasureFailure | null;
  deviceName: (id: string) => string;
  formatList: (ids: string[]) => string;
  /** One beat answered: the button's press, or the dialog's keys. */
  onTap: () => void;
  cancelRun: () => void;
  setStep: (step: Step) => void;
  beginMeasure: () => void;
  retryNoTaps: () => void;
}) {
  const { t, i18n } = useTranslation();
  const stringRef = useRef<HTMLDivElement | null>(null);
  const [halfWidth, setHalfWidth] = useState(0);
  useLayoutEffect(() => {
    const width = stringRef.current?.getBoundingClientRect().width ?? 0;
    setHalfWidth(width / 2);
  }, []);
  // One dot per marker, representing the beat after it: born at the marker
  // (the write moment), crossing for one beat plus the write-ahead, so it
  // reaches the fret as the click becomes audible — across a device change too,
  // because the next train's accent is one beat after the last click.
  const [dot, setDot] = useState<{ id: number; duration: number } | null>(null);
  useEffect(() => {
    if (pulse === 0 || beatAt === null) {
      setDot(null);
      return;
    }
    // One beat, always — including the one that crosses the device change,
    // where the next train's accent is exactly a period after the last click.
    const duration = Math.max(
      0.05,
      (beatAt + BEAT_PERIOD_MS + BEAT_LAND_MS - performance.now()) / 1000,
    );
    setDot({ id: pulse, duration });
  }, [pulse, beatAt]);

  const sign = new Intl.NumberFormat(i18n.language, { signDisplay: 'always' });
  // The tally is a promise of "enough", not a running total: a train has nine
  // beats and the median keeps them all, so a literal count keeps climbing to
  // 9/6 after the sixth valid tap and reads as an overflow. The screen says
  // "six, enough" while the arithmetic underneath keeps every tap.
  const shownCount = Math.min(count, MIN_VALID);
  const deviceTicks = history.filter((tap) => tap.device === currentDevice).slice(-30);
  const at = (offset: number) =>
    `${50 + (Math.max(-TAP_LATE_MS, Math.min(TAP_LATE_MS, offset)) / TAP_LATE_MS) * 50}%`;
  const needleX = medianMs === null ? 0 : (medianMs / TAP_LATE_MS) * halfWidth;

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
      <motion.p
        key={currentDevice}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={FADE}
        transformTemplate={MAIN_THREAD_TRANSFORM}
        className="mt-3 text-center text-sm font-medium text-text-primary"
      >
        {deviceName(currentDevice)}
      </motion.p>
      {/* What a screen reader needs: which device is sounding, and how much
          has been counted. The string says the rest visually. */}
      <p aria-live="polite" className="sr-only">
        {extending
          ? t('calibration.extensionRound')
          : t('calibration.calibratingNow', { name: deviceName(currentDevice) })}
        {', '}
        {t('calibration.tapTally', { n: shownCount, need: MIN_VALID })}
      </p>

      {failure === null ? (
        <>
          <div ref={stringRef} className="relative mt-8 h-16" aria-hidden>
            {/* The string: one hairline, the grid's whole stage. */}
            <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line" />
            {/* The fret the beats land on, a pluck-point wide. */}
            <span className="absolute left-1/2 top-1/2 h-4 w-2 -translate-x-1/2 -translate-y-1/2 border-x border-line-strong" />
            {/* The beat arriving: born at the right edge on each marker,
                crossing at the grid's own pace, landing on the sound. */}
            {dot !== null && (
              <motion.span
                key={`dot-${dot.id}`}
                initial={{ x: halfWidth, y: '-50%' }}
                animate={{ x: 0, y: '-50%' }}
                transition={beatTravel(dot.duration)}
                transformTemplate={MAIN_THREAD_TRANSFORM}
                className="absolute left-1/2 top-1/2 h-1.5 w-1.5 rounded-full bg-text-muted"
              />
            )}
            {/* The beat landing: a flicker on the fret, once per click. */}
            {pulse > 0 && (
              <motion.span
                key={`fret-${pulse}`}
                initial={{ scale: 0.4, opacity: 0.9, x: '-50%', y: '-50%' }}
                animate={{ scale: 1.5, opacity: 0, x: '-50%', y: '-50%' }}
                transition={RIPPLE}
                transformTemplate={MAIN_THREAD_TRANSFORM}
                className="absolute left-1/2 top-1/2 h-6 w-6 rounded-full border border-accent"
              />
            )}
            {/* The press, acknowledged before it is scored: a tap held for a
                beat that has not landed yet has no tick to draw, and the lead
                before a train's first beat would otherwise read as a dead
                card. One-shot, keyed by the press count. */}
            {tapPulse > 0 && (
              <motion.span
                key={`pluck-${tapPulse}`}
                data-tap-pluck
                aria-hidden="true"
                initial={{ opacity: 0.85, scaleY: 0.5, x: '-50%', y: '-50%' }}
                animate={{ opacity: 0, scaleY: 1.5, x: '-50%', y: '-50%' }}
                transition={FADE}
                transformTemplate={MAIN_THREAD_TRANSFORM}
                className="absolute left-1/2 top-1/2 h-5 w-0.5 bg-text-primary"
              />
            )}
            {/* The pluck: where the user's press met the beat. */}
            {deviceTicks.map((tick, i) => (
              <span
                key={i}
                data-tap-tick={tick.valid ? 'valid' : 'invalid'}
                style={{ left: at(tick.offset), top: '50%' }}
                className={`absolute h-3 w-0.5 -translate-x-1/2 ${
                  tick.valid ? 'bg-text-muted' : 'bg-line-strong'
                }`}
              />
            ))}
            {/* The verdict so far: the median, gliding to where the ticks
                agree. */}
            {medianMs !== null && (
              <motion.span
                animate={{ x: needleX, y: 2 }}
                initial={false}
                transition={SPRING_GLIDE}
                transformTemplate={MAIN_THREAD_TRANSFORM}
                className="absolute left-1/2 top-1/2 h-4 w-0.5 bg-text-primary"
              />
            )}
          </div>
          {/* The tap target, said out loud: one large button is the only place
              a pointer answers a beat. Press, not click — the press is the
              timing, and a release that drifts is still a beat answered. */}
          <button
            type="button"
            data-calibration-tap
            onPointerDown={(e) => {
              if (e.button === 0) onTap();
            }}
            onClick={(e) => {
              if (e.detail === 0) onTap();
            }}
            aria-label={t('calibration.tap')}
            className="pressable btn-primary mt-4 flex h-14 w-full items-center justify-center rounded-ctl text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            {t('calibration.tap')}
          </button>
          <p className="mt-2 text-center font-mono text-xs tabular-nums text-text-secondary">
            {t('calibration.tapTally', { n: shownCount, need: MIN_VALID })}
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
