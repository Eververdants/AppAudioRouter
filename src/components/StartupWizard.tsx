import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Spinner } from '@/components/ui/Spinner';
import { FADE, MAIN_THREAD_TRANSFORM } from '@/lib/motion';
import type { ResetOutcome } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/** The only stops an upgrade earns: what to do with the predecessor's
 *  settings, and — when it could have left endpoint assignments pinned — the
 *  offer to hand those back. A fresh install gets no tour: the board is the
 *  explanation, and a first run has nothing to answer. */
type StepId = 'inherit' | 'legacy-endpoints';

/**
 * The upgrade's two questions, and nothing else.
 *
 * "Keep" is the whole of what an older version left behind — the routes and
 * feeds it remembered and every value they were tuned to — and the question is
 * asked rather than guessed because both answers are reasonable and only the
 * user knows whose machine this is. The cleanup stands apart from it on
 * purpose: that one forgets what this app remembers, this one hands Windows
 * back what it holds.
 *
 * It is a page, not an overlay: it replaces the work area for as long as the
 * un-acknowledged notice stands, so the title bar (and its window controls)
 * stay live. Done, skip, and Escape all acknowledge the notice, which is what
 * makes this a once-per-version event and never a nag.
 */
export function StartupWizard() {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const notice = useRouterStore((s) => s.startupNotice);
  const dismiss = useRouterStore((s) => s.dismissStartupNotice);
  const startClean = useRouterStore((s) => s.startClean);
  const resetPinnedEndpoints = useRouterStore((s) => s.resetPinnedEndpoints);
  /** The inherit question's answer: keeping is the default, and the one line
   *  under the choice changes with it so neither answer is a blind press. */
  const [keepSettings, setKeepSettings] = useState(true);
  const [cleaning, setCleaning] = useState(false);
  /** Why the inherit step could not be carried out, in the backend's own words.
   *  It holds the step: the question will not be offered to this machine twice,
   *  so advancing past a wipe that failed would report a clean slate that is
   *  not. */
  const [cleanError, setCleanError] = useState<string | null>(null);
  /** Guards the wipe against a second door reaching it while the first is still
   *  running: Skip and Escape are not buttons the `cleaning` flag can disable. */
  const settling = useRef(false);
  /** The wipe already succeeded once. Back can return to the inherit screen,
   *  and a second pass through it must not run the wipe again — nor report a
   *  failure for a wipe that landed. */
  const wiped = useRef(false);
  /** The legacy-endpoints reset's flight and outcome live here, not in the
   *  step: a step unmounts when the footer moves on, and state kept inside it
   *  would let a second press race the first reset for the same processes. */
  const [resetBusy, setResetBusy] = useState(false);
  const [resetOutcome, setResetOutcome] = useState<ResetOutcome | null>(null);

  const steps: StepId[] = ['inherit'];
  if (notice?.leftover_endpoints === true) steps.push('legacy-endpoints');
  const current = steps[step] ?? 'inherit';
  const last = step === steps.length - 1;

  // Escape leaves the tour exactly the way the skip link does — carrying the
  // inherit answer with it, which is the one thing no door may drop. The
  // listener lives only while the wizard does; the app's Escape paths never
  // overlap.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat) return;
      // Capture phase, and the key is consumed: leaving the tour must not also
      // spend whatever the toast layer is still holding — an undo offer or a
      // failure the user did not cause is one bubble-phase listener away.
      e.stopPropagation();
      // The footer's buttons refuse the same way while a reset is in flight.
      if (resetBusy) return;
      void leave();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  /** Act on the inherit answer; true when the tour may move on.
   * Both doors go through here. Choosing 「重新开始」 and then leaving by any
   * of them is still choosing it — and the answer is worth more than the walk
   * behind it, so a refusal holds the step instead of advancing over it. */
  async function settleInherit(): Promise<boolean> {
    if (current !== 'inherit' || keepSettings) return true;
    // The wipe already landed once: a second pass through this screen — Back
    // can return to it — must not run the wipe again, and choosing 「保留」
    // afterwards cannot mean anything (what would be kept is already gone), so
    // the tour simply moves on.
    if (wiped.current) return true;
    // A second pass must not start a second wipe: the first is still in flight,
    // and its own success or failure is the answer this one would give anyway.
    if (settling.current) return false;
    settling.current = true;
    setCleaning(true);
    try {
      await startClean();
      wiped.current = true;
      setCleanError(null);
      return true;
    } catch (e) {
      setCleanError(String(e));
      return false;
    } finally {
      settling.current = false;
      setCleaning(false);
    }
  }

  async function advance() {
    if (!(await settleInherit())) return;
    setStep((s) => Math.min(s + 1, steps.length - 1));
  }

  async function leave() {
    if (!(await settleInherit())) return;
    await dismiss();
  }

  return (
    // The tour has no container at all: content sits straight on the work
    // area, the way the settings page does.
    <div className="flex h-full min-h-0 flex-col items-center justify-center px-8">
      <div className="flex w-full max-w-[520px] flex-col">
        <div className="flex min-h-[200px] flex-col justify-center">
          <motion.div
            key={step}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={FADE}
            transformTemplate={MAIN_THREAD_TRANSFORM}
          >
            {current === 'inherit' ? (
              <InheritStep
                keep={keepSettings}
                cleaning={cleaning}
                error={cleanError}
                onKeep={(value) => {
                  setKeepSettings(value);
                  // The refusal described the attempt that just failed; a new
                  // answer makes it stale.
                  setCleanError(null);
                }}
                previousVersion={notice?.previous_version ?? null}
              />
            ) : (
              <LegacyEndpointsStep
                previousVersion={notice?.previous_version ?? null}
                busy={resetBusy}
                outcome={resetOutcome}
                onReset={() => {
                  setResetBusy(true);
                  void resetPinnedEndpoints()
                    .then((outcome) => {
                      if (outcome !== null) setResetOutcome(outcome);
                    })
                    .finally(() => setResetBusy(false));
                }}
              />
            )}
          </motion.div>
        </div>

        <div className="mt-8 flex items-center justify-between">
          <button
            type="button"
            disabled={cleaning || resetBusy}
            onClick={() => void leave()}
            className="hit pressable rounded-ctl py-1 pl-0 pr-3 text-xs font-medium text-text-muted outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60"
          >
            {t('wizard.skip')}
          </button>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => setStep(step - 1)}
                className="pressable plate rounded-ctl px-3 py-2 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60"
              >
                {t('wizard.back')}
              </button>
            )}
            <button
              type="button"
              autoFocus
              disabled={cleaning || resetBusy}
              onClick={() => (last ? void leave() : void advance())}
              className="pressable btn-primary rounded-ctl px-4 py-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60"
            >
              {last ? t('wizard.start') : t('wizard.next')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The one screen an upgrade earns: what to do with the predecessor's settings.
 *
 * "Keep" is the whole of what an older version left behind — the routes and
 * feeds it remembered and every value they were tuned to — and the question is
 * asked rather than guessed because both answers are reasonable and only the
 * user knows whose machine this is.
 */
function InheritStep({
  keep,
  onKeep,
  cleaning,
  error,
  previousVersion,
}: {
  keep: boolean;
  onKeep: (keep: boolean) => void;
  /** The wipe this answer asked for is running: the choice it describes cannot
   *  be taken back, so the control that makes it is inert until the wipe has
   *  answered — and the doors that leave the tour are greyed beside it. */
  cleaning: boolean;
  error: string | null;
  previousVersion: string | null;
}) {
  const { t } = useTranslation();
  return (
    <div>
      <h1 className="text-lg font-semibold tracking-tight text-text-primary">
        {t('wizard.inheritTitle')}
      </h1>
      <p className="mt-2 text-sm text-text-secondary">
        {previousVersion === null
          ? t('wizard.inheritBody')
          : t('wizard.inheritBodyVersion', { version: previousVersion })}
      </p>
      <div className="mt-6">
        <fieldset disabled={cleaning}>
          <div className="flex">
            <SegmentedControl
              layoutId="wizard-inherit"
              ariaLabel={t('wizard.inheritTitle')}
              value={keep ? 'keep' : 'clean'}
              onChange={(value) => onKeep(value === 'keep')}
              options={[
                { value: 'keep', label: t('wizard.inheritKeep') },
                { value: 'clean', label: t('wizard.inheritClean') },
              ]}
            />
          </div>
        </fieldset>
        <p className="mt-3 text-xs text-text-muted">
          {keep ? t('wizard.inheritKeepHint') : t('wizard.inheritCleanHint')}
        </p>
        {error !== null && (
          <p className="well mt-3 rounded-ctl px-3 py-2 text-xs text-error">
            {t('wizard.inheritCleanFailed', { error })}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The cleanup the old upgrade offered: Windows keeps a per-app endpoint
 * assignment after the program that wrote it is gone, and 2.1.0 could leave a
 * program stuck on one device. Nothing in the app can tell such a leftover
 * from an assignment the user made by hand in the volume mixer, so this is an
 * offer pressed on purpose, never a silent step.
 */
function LegacyEndpointsStep({
  previousVersion,
  busy,
  outcome,
  onReset,
}: {
  previousVersion: string | null;
  /** The reset's flight and its outcome are the wizard's, not this step's. */
  busy: boolean;
  outcome: ResetOutcome | null;
  onReset: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div>
      <h1 className="text-lg font-semibold tracking-tight text-text-primary">
        {t('startup.upgradeTitle')}
      </h1>
      <p className="mt-2 text-sm text-text-secondary">
        {previousVersion === null
          ? t('startup.upgradeBody')
          : t('startup.upgradeBodyVersion', { version: previousVersion })}
      </p>
      <div className="mt-6">
        <button
          type="button"
          onClick={onReset}
          disabled={busy}
          className="pressable plate flex items-center gap-2 rounded-ctl px-3 py-2 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60"
        >
          {busy && <Spinner size={11} />}
          {busy ? t('startup.resetting') : t('startup.resetAction')}
        </button>
        <p className="mt-3 text-xs text-text-muted">{t('startup.resetHint')}</p>
        {outcome !== null && (
          <p
            className={`mt-3 font-mono text-xs tabular-nums ${
              outcome.still_pinned.length === 0 ? 'text-accent' : 'text-text-secondary'
            }`}
          >
            {t('startup.resetDone', { n: outcome.released })}
            {outcome.still_pinned.length > 0 &&
              ` ${t('startup.resetRemaining', { processes: outcome.still_pinned.join(', ') })}`}
          </p>
        )}
      </div>
    </div>
  );
}
