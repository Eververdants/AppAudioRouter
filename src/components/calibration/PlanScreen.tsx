import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { ComputedDelays } from '@/components/calibration/types';
import { FADE, MAIN_THREAD_TRANSFORM } from '@/lib/motion';
import { formatDelaySigned } from '@/lib/delay';

/**
 * The plan screen: what was measured, and what the assistant proposes to do
 * about it.
 *
 * The table is the whole proposal — one row per output, its measured offset and
 * the compensation that follows from it — because the arithmetic is the one
 * thing a person should be able to check without trusting a sentence. The
 * baseline (the latest measured output) reads 0 and the others read the gap
 * they are held back by; tapping a row moves the baseline, which is arithmetic
 * over the same medians and never a second measurement.
 *
 * The warning is the design's one piece of prose, and it is the honest half of
 * "synced": compensation can only make the quick outputs wait, so the fastest
 * one now starts later than it did. A person choosing between sync and latency
 * has to be told that before they press anything.
 */
export function PlanScreen({
  computed,
  baselineId,
  medians,
  suspects,
  deviceName,
  setBaselineId,
  beginMeasure,
  startListen,
}: {
  computed: ComputedDelays;
  baselineId: string;
  /** Each device's measured offset — the column the compensation is read from. */
  medians: Record<string, number>;
  /** Devices whose median reads as a wrong-beat lock: reported, not written. */
  suspects: string[];
  deviceName: (id: string) => string;
  setBaselineId: (id: string) => void;
  beginMeasure: () => void;
  startListen: () => void;
}) {
  const { t } = useTranslation();
  const ids = Object.keys(computed.values);
  const added = Math.max(0, ...Object.values(computed.values));

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={FADE}
      transformTemplate={MAIN_THREAD_TRANSFORM}
    >
      <p className="mt-2 text-xs leading-relaxed text-text-secondary">
        {t('sync.planNote', { name: deviceName(baselineId) })}
      </p>

      <table className="mt-4 w-full table-fixed border-collapse">
        <thead>
          <tr className="border-b border-line text-left text-xs text-text-muted">
            <th scope="col" className="pb-1.5 pl-2 font-normal">
              {t('sync.colDevice')}
            </th>
            <th scope="col" className="w-20 pb-1.5 text-right font-normal">
              {t('sync.colMeasured')}
            </th>
            <th scope="col" className="w-24 pb-1.5 pr-2 text-right font-normal">
              {t('sync.colCompensation')}
            </th>
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => {
            const baseline = id === baselineId;
            const native = computed.native.includes(id);
            const measured = medians[id];
            return (
              <tr key={id} className="border-b border-line last:border-b-0">
                <td className="max-w-0 py-0">
                  <button
                    type="button"
                    // Inert while a write is in flight would be premature here:
                    // the trim screen is where values are written, and this
                    // screen only re-does arithmetic.
                    onClick={() => setBaselineId(id)}
                    aria-pressed={baseline}
                    className={`pressable flex w-full items-center gap-2 rounded-ctl py-2 pl-2 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                      baseline
                        ? 'cursor-default text-text-primary'
                        : 'text-text-secondary hover:text-accent'
                    }`}
                  >
                    <span className="min-w-0 truncate">{deviceName(id)}</span>
                    {baseline && (
                      <span className="flex-none text-text-muted">{t('sync.roleBaseline')}</span>
                    )}
                    {!baseline && native && (
                      <span className="flex-none text-text-muted">{t('sync.roleNative')}</span>
                    )}
                  </button>
                </td>
                <td className="py-2 text-right font-mono text-xs tabular-nums text-text-secondary">
                  {measured === undefined ? '—' : `${formatDelaySigned(Math.round(measured))} ms`}
                </td>
                <td
                  data-sync-comp={id}
                  className="py-2 pr-2 text-right font-mono text-xs tabular-nums text-text-primary"
                >
                  {baseline ? '0' : `${formatDelaySigned(computed.values[id] ?? 0)} ms`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <p className="mt-1 text-xs leading-relaxed text-text-muted">{t('sync.rebaseHint')}</p>

      {added > 0 && (
        <p className="well mt-3 rounded-ctl px-3 py-2 text-xs leading-relaxed text-text-secondary">
          {t('sync.addedNote', { ms: added })}
        </p>
      )}

      {suspects.map((id) => (
        <p
          key={id}
          className="well mt-2 rounded-ctl px-3 py-2 text-xs leading-relaxed text-text-secondary"
        >
          {t('calibration.suspect', { device: deviceName(id) })}
        </p>
      ))}

      {computed.lagging.map(({ id, diff, late, native }) => (
        <p
          key={id}
          className="well mt-2 rounded-ctl px-3 py-2 text-xs leading-relaxed text-text-secondary"
        >
          {native
            ? t('calibration.nativeEarly', { device: deviceName(id), early: late })
            : diff < 0
              ? t('calibration.laggingBehind', {
                  device: deviceName(id),
                  slow: -diff,
                  late,
                })
              : t('calibration.laggingClose', { device: deviceName(id), diff, late })}
        </p>
      ))}

      <div className="mt-5 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={beginMeasure}
          className="pressable plate rounded-ctl px-3 py-2 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {t('calibration.again')}
        </button>
        <button
          type="button"
          onClick={startListen}
          className="pressable btn-primary rounded-ctl px-3 py-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {t('sync.startListen')}
        </button>
      </div>
    </motion.div>
  );
}
