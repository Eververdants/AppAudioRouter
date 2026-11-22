import { useCallback, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { Audition } from '@/components/calibration/hooks/useAudition';
import { Spinner } from '@/components/ui/Spinner';
import { StepButton } from '@/components/ui/StepButton';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import type { AudioDevice } from '@/lib/types';
import { FADE, MAIN_THREAD_TRANSFORM } from '@/lib/motion';
import { SYNC_TRIM_MAX_MS, formatDelaySigned } from '@/lib/delay';

/** Step sizes in the trim. 5 ms is the assistant's own default: finer than a
 *  stride a person can hear, coarse enough to cross a real gap in a few
 *  presses. 1 ms is there for the last nudge. */
const TRIM_STEPS = [1, 5, 10] as const;

/**
 * The listening screen: the pulse train plays on every output and the values
 * move under the ear.
 *
 * This is the only screen where the assistant is not arithmetic. Its controls
 * are deliberately few — one value per output, a step size, a hold-to-compare,
 * a way back to the proposal — because the job is to hear whether two ticks
 * land together, and every extra control is something to read instead of
 * listen to.
 *
 * The comparison is a hold, not a toggle: pressing it drops every compensation
 * to zero, and releasing puts the trimmed values back. A toggle leaves the
 * user comparing from memory of a state they have to remember they are in;
 * the hold is the A/B a person already knows how to do with a finger.
 *
 * The baseline keeps 0 and cannot be trimmed here. Software can only hold an
 * output back, so "making the baseline later" is the same as adding to
 * everything else — the other rows already do exactly that.
 */
export function ListenScreen({
  devices,
  baselineId,
  nativeIds,
  recommended,
  deviceName,
  saving,
  saveFailed,
  audition,
  onBack,
  onSave,
}: {
  /** The live device list; a device that left drops its row and its sound. */
  devices: AudioDevice[];
  baselineId: string;
  /** Outputs Windows plays natively. Their row has no branch of ours to
   *  delay, so it is read-only here: nudging it would move the preview and
   *  not the route. */
  nativeIds: readonly string[];
  /** The proposal from the plan screen — the starting point and the reset. */
  recommended: Record<string, number>;
  deviceName: (id: string) => string;
  saving: boolean;
  saveFailed: boolean;
  /** The preview, owned by the assistant: one run for the whole dialog,
   *  started by the plan screen's press. */
  audition: Audition;
  onBack: () => void;
  onSave: (values: Record<string, number>) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Record<string, number>>(() => ({ ...recommended }));
  const [stepMs, setStepMs] = useState<number>(5);
  const [holding, setHolding] = useState(false);
  const { playing, failure, play, setDelay, applyAll } = audition;

  const rows = devices.filter((device) => device.id in recommended);

  const nudge = useCallback(
    (id: string, next: number) => {
      const clamped = Math.max(0, Math.min(SYNC_TRIM_MAX_MS, Math.round(next)));
      setDraft((values) => ({ ...values, [id]: clamped }));
      setDelay(id, clamped);
    },
    [setDelay],
  );

  const reset = () => {
    setDraft({ ...recommended });
    applyAll(recommended);
  };

  /** Hold-to-compare: every compensation to zero, then back. */
  const compare = (down: boolean) => {
    if (saving) return;
    setHolding(down);
    applyAll(down ? Object.fromEntries(Object.keys(recommended).map((id) => [id, 0])) : draft);
  };

  const step = (id: string, direction: 1 | -1) => {
    if (holding) return;
    nudge(id, (draft[id] ?? 0) + direction * stepMs);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={FADE}
      transformTemplate={MAIN_THREAD_TRANSFORM}
    >
      <p aria-live="polite" className="mt-2 text-xs leading-relaxed text-text-secondary">
        {failure !== null
          ? t('sync.previewFailed', { error: failure })
          : playing
            ? t('sync.listening', { count: rows.length })
            : t('sync.previewStopped')}
      </p>
      {!playing && failure !== null && (
        <button
          type="button"
          onClick={() => void play(draft, nativeIds)}
          className="pressable plate mt-2 rounded-ctl px-3 py-1 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {t('sync.previewAgain')}
        </button>
      )}

      <div className="mt-3">
        {rows.map((device) => {
          const baseline = device.id === baselineId;
          const native = nativeIds.includes(device.id);
          const value = baseline || native ? 0 : (draft[device.id] ?? 0);
          return (
            <div
              key={device.id}
              data-sync-row={device.id}
              className="flex h-11 items-center justify-between gap-3 border-b border-line last:border-b-0"
            >
              <span className="min-w-0 flex-1 truncate text-xs text-text-primary">
                {deviceName(device.id)}
              </span>
              {baseline ? (
                <span className="flex flex-none items-center gap-2 text-xs text-text-muted">
                  {t('sync.roleBaseline')}
                  <span className="w-14 text-right font-mono tabular-nums text-text-primary">
                    0
                  </span>
                </span>
              ) : native ? (
                <span className="flex flex-none items-center gap-2 text-xs text-text-muted">
                  {t('sync.roleNative')}
                  <span
                    data-sync-value={device.id}
                    className="w-16 text-right font-mono text-xs tabular-nums text-text-primary"
                  >
                    0
                  </span>
                </span>
              ) : (
                <span className="flex flex-none items-center gap-1">
                  <StepButton
                    label={t('sync.trimDown', { step: stepMs, device: deviceName(device.id) })}
                    disabled={holding || value <= 0}
                    onClick={() => step(device.id, -1)}
                    icon="minus"
                  />
                  <span
                    data-sync-value={device.id}
                    className="w-16 text-right font-mono text-xs tabular-nums text-text-primary"
                  >
                    {formatDelaySigned(value)} ms
                  </span>
                  <StepButton
                    label={t('sync.trimUp', { step: stepMs, device: deviceName(device.id) })}
                    disabled={holding || value >= SYNC_TRIM_MAX_MS}
                    onClick={() => step(device.id, 1)}
                    icon="plus"
                  />
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-xs text-text-muted">{t('sync.step')}</span>
        <SegmentedControl
          layoutId="sync-trim-step"
          ariaLabel={t('sync.step')}
          value={String(stepMs)}
          onChange={(next) => setStepMs(Number(next))}
          options={TRIM_STEPS.map((ms) => ({ value: String(ms), label: `${ms} ms` }))}
        />
      </div>

      <button
        type="button"
        data-hold-original
        aria-pressed={holding}
        disabled={saving || !playing}
        onPointerDown={(e) => {
          if (e.button === 0) compare(true);
        }}
        onPointerUp={() => compare(false)}
        onPointerLeave={() => {
          if (holding) compare(false);
        }}
        onPointerCancel={() => {
          if (holding) compare(false);
        }}
        onKeyDown={(e) => {
          if (e.key !== ' ' && e.key !== 'Enter') return;
          // A held key auto-repeats; only the first press switches.
          e.preventDefault();
          if (!e.repeat) compare(true);
        }}
        onKeyUp={(e) => {
          if (e.key === ' ' || e.key === 'Enter') compare(false);
        }}
        onBlur={() => {
          if (holding) compare(false);
        }}
        className={`pressable mt-3 flex h-9 w-full items-center justify-center rounded-ctl border text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50 ${
          holding
            ? 'border-accent/50 bg-[rgb(var(--accent-rgb)/0.08)] text-accent'
            : 'plate text-text-secondary hover:text-accent'
        }`}
      >
        {t('sync.holdOriginal')}
      </button>
      {/* The hold's two states are the point: one is what the room sounds like
          now, the other is what it would sound like with the outputs left to
          their own clocks. */}
      <span className="sr-only">
        {holding ? t('sync.compareOriginal') : t('sync.compareCompensated')}
      </span>

      {saveFailed && (
        <p className="mt-2 text-xs leading-relaxed text-text-secondary">
          {t('calibration.applyFailed')}
        </p>
      )}

      <div className="mt-5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={reset}
          disabled={saving}
          className="pressable plate rounded-ctl px-3 py-2 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60"
        >
          {t('sync.resetRecommended')}
        </button>
        <span className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            disabled={saving}
            className="pressable plate rounded-ctl px-3 py-2 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60"
          >
            {t('sync.back')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => onSave(draft)}
            className="pressable btn-primary flex items-center gap-2 rounded-ctl px-3 py-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60"
          >
            {saving && <Spinner size={11} />}
            {saving ? t('sync.saving') : t('sync.save')}
          </button>
        </span>
      </div>
    </motion.div>
  );
}
