import { useTranslation } from 'react-i18next';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { PRIMARY_VOLUME_MAX, SOURCE_LEVEL_MAX } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The way back for everything, parked at the strip's far end.
 *
 * The page header that used to carry it is gone (2026-11-15): the strip is the
 * rack's topmost band, and the rack is the routing surface — a global reset
 * belongs to that domain, not to the programme list. It shows only while
 * something is routed, and it asks first: one click here would take back the
 * audio of programmes the user may not even be looking at.
 */
function StopAll() {
  const { t } = useTranslation();
  const stopAllRoutes = useRouterStore((s) => s.stopAllRoutes);
  return (
    <ConfirmButton
      label={t('rail.stopAll')}
      confirmLabel={t('rail.stopAllConfirm')}
      onConfirm={() => void stopAllRoutes()}
    />
  );
}

/**
 * What the plug buttons will act on, said in one line.
 *
 * Nothing selected: the sentence that starts the interaction. One program: its
 * identity and the one per-program value there is to turn — the source gain.
 * Several: the count, and the reminder that a plug now lands on all of them.
 * Unplug, tune and make-main never read this strip — they belong to the pair
 * their row sits on — so a multi-selection here never blocks per-program work.
 */
export function SelectionStrip() {
  const { t } = useTranslation();
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const sessions = useRouterStore((s) => s.sessions);
  const soundingExes = useRouterStore((s) => s.soundingExes);
  const sourceVolumes = useRouterStore((s) => s.sourceVolumes);
  const setSourceVolume = useRouterStore((s) => s.setSourceVolume);
  const clearSelection = useRouterStore((s) => s.clearSelection);
  const routedCount = Object.keys(useRouterStore((s) => s.routedPids)).length;

  const session = sessions.find((s) => s.pid === selectedPids[0]);
  // `''` only ever reaches the live sentence: the single-selection branch has
  // already narrowed `session` before its own `name` is read.
  const name = session?.display_name ?? session?.exe_name ?? '';
  // The one sentence a screen reader hears when the selection changes: the
  // strip's visible content swaps wholesale between branches, but this span
  // (first child of the same root in every branch) is the node that persists
  // across the swap, so its text change is what gets announced. The gain
  // scrub lives outside it on purpose — a slider reports its own value, and
  // a live region reading every step would be a second mouth on the strip.
  const liveSentence =
    selectedPids.length === 0
      ? t('rack.pickProgram')
      : selectedPids.length > 1 || session === undefined
        ? t('rack.selectedMany', { n: selectedPids.length })
        : (name ?? '');

  if (selectedPids.length === 0) {
    return (
      <div data-selection-strip className="groove-b flex h-12 flex-none items-center px-5">
        <span className="sr-only" role="status">
          {liveSentence}
        </span>
        <div className="mx-auto flex w-full max-w-[960px] items-center gap-2.5 text-xs text-text-secondary">
          {/* The empty rack's one waymark: an arrow to where the answer comes
              from. It is a signpost, not a signal — nothing is happening yet —
              and it says with ink what the disabled plug buttons would otherwise
              say only to a screen reader. */}
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="flex-none text-accent"
          >
            <path d="M13 8H3.5" />
            <path d="M7 4.5 3.5 8 7 11.5" />
          </svg>
          <span className="min-w-0">{t('rack.pickProgram')}</span>
          {routedCount > 0 && (
            <span className="ml-auto flex-none">
              <StopAll />
            </span>
          )}
        </div>
      </div>
    );
  }
  // A selection whose first row has already left the list (the stop paths prune
  // it, but a session can also die between two paints) reads as the count too.
  if (selectedPids.length > 1 || session === undefined) {
    return (
      <div data-selection-strip className="groove-b flex h-12 flex-none items-center px-5">
        <span className="sr-only" role="status">
          {liveSentence}
        </span>
        <div className="mx-auto flex w-full max-w-[960px] items-center gap-3 text-xs text-text-secondary">
          <span className="min-w-0 truncate">
            {t('rack.selectedMany', { n: selectedPids.length })}
          </span>
          {/* The batch's own way out, next to the sentence that says how many it
              holds: the rail's checkboxes un-pick one row each, but "none of
              them, actually" needs one button. */}
          <button
            type="button"
            onClick={clearSelection}
            aria-label={t('rack.clearSelection')}
            title={t('rack.clearSelection')}
            className="pressable ml-auto flex flex-none items-center gap-1 rounded-seg px-1.5 py-1 text-xs text-text-muted outline-none hover:bg-surface-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <svg
              width="9"
              height="9"
              viewBox="0 0 10 10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <line x1="1" y1="1" x2="9" y2="9" />
              <line x1="9" y1="1" x2="1" y2="9" />
            </svg>
            {t('rack.clearSelection')}
          </button>
          {routedCount > 0 && (
            <span className="flex-none">
              <StopAll />
            </span>
          )}
        </div>
      </div>
    );
  }
  const exe = session.exe_name;
  const playing = soundingExes[exe.toLowerCase()] === true;
  // 100 is the audio as the program produced it — the middle of this range, not
  // its top, so the scrub's neutral sits at a quarter of the meter. It is the
  // same Rust `SOURCE_VOLUME_NEUTRAL` the primary-volume ceiling mirrors, so it
  // is imported from the contract layer rather than copied here.
  const gain = sourceVolumes[exe] ?? PRIMARY_VOLUME_MAX;
  return (
    <div data-selection-strip className="groove-b flex h-12 flex-none items-center px-5">
      <span className="sr-only" role="status">
        {liveSentence}
      </span>
      <div className="mx-auto flex w-full max-w-[960px] items-center gap-3">
        <ProcessIcon exeName={exe} name={name} size={20} />
        <span className="min-w-0 truncate text-sm font-medium text-text-primary">{name}</span>
        {/* In the rack this lamp is the strip's own report: the program the plug
            buttons will act on is the one making sound (or not). Static — the
            pulse lives on the rail's rings, and one loop is all the app runs. */}
        <i aria-hidden="true" className={`led ${playing ? 'led-accent' : ''}`} />
        <span
          className="ml-auto flex-none text-xs font-medium text-text-muted"
          title={t('rack.sourceGainHint')}
        >
          {t('rack.sourceGain')}
        </span>
        <ScrubReadout
          value={gain}
          min={0}
          max={SOURCE_LEVEL_MAX}
          step={5}
          format={(v) => String(v)}
          unit="%"
          label={t('sourceLevel.valueLabel', { process: name })}
          hint={t('sourceLevel.hint', { step: '5%' })}
          neutral={gain === PRIMARY_VOLUME_MAX}
          onCommit={(next) => {
            void setSourceVolume(exe, next);
          }}
        />
        {routedCount > 0 && (
          <span className="flex-none">
            <StopAll />
          </span>
        )}
      </div>
    </div>
  );
}
