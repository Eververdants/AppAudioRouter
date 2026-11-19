import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { programEntryOf } from '@/lib/routes';
import { PRIMARY_VOLUME_MAX, SOURCE_LEVEL_MAX } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * What the plug buttons will act on, said in one line — and nothing at all when
 * nothing is selected, or when a card below already says it.
 *
 * One programme with a route: the card's own header names it and carries the
 * source gain, so a strip above repeating both would be the same sentence
 * printed twice forty pixels apart. One programme without a route: no card
 * exists to say it, and the strip is the only place the gain can be reached.
 * Several: the count, and the way to clear the batch.
 */
export function SelectionStrip() {
  const { t } = useTranslation();
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const sessions = useRouterStore((s) => s.sessions);
  const routedPids = useRouterStore((s) => s.routedPids);
  const soundingExes = useRouterStore((s) => s.soundingExes);
  const sourceVolumes = useRouterStore((s) => s.sourceVolumes);
  const setSourceVolume = useRouterStore((s) => s.setSourceVolume);
  const clearSelection = useRouterStore((s) => s.clearSelection);

  const session = sessions.find((s) => s.pid === selectedPids[0]);
  const name = session?.display_name ?? session?.exe_name ?? '';
  // The pid that holds this programme's route, if any: the card standing under
  // this strip is the same programme, and its header is the better place for
  // the name and the gain.
  const routed =
    selectedPids.length === 1 && session !== undefined
      ? programEntryOf(sessions, routedPids, session.pid) !== undefined
      : false;

  // The one sentence a screen reader hears when the selection changes: the
  // strip's visible content swaps wholesale between branches, but this span
  // (first child of the same root in every branch) is the node that persists
  // across the swap.
  const liveSentence =
    selectedPids.length > 1 || session === undefined
      ? t('rack.selectedMany', { n: selectedPids.length })
      : name;

  if (selectedPids.length === 0 || routed) return null;

  if (selectedPids.length > 1 || session === undefined) {
    return (
      <div data-selection-strip className="groove-b flex h-10 flex-none items-center px-4">
        <span className="sr-only" role="status">
          {liveSentence}
        </span>
        <div className="mx-auto flex w-full max-w-[960px] items-center gap-2 text-xs text-text-secondary">
          <span className="min-w-0 truncate">
            {t('rack.selectedMany', { n: selectedPids.length })}
          </span>
          <button
            type="button"
            onClick={clearSelection}
            aria-label={t('rack.clearSelection')}
            title={t('rack.clearSelection')}
            className="pressable ml-auto grid h-6 w-6 flex-none place-items-center rounded-ctl text-text-muted outline-none hover:bg-surface-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      </div>
    );
  }

  const exe = session.exe_name;
  const playing = soundingExes[exe.toLowerCase()] === true;
  // 100 is the audio as the program produced it — the middle of this range, not
  // its top, so the scrub's neutral sits at a quarter of the meter.
  const gain = sourceVolumes[exe] ?? PRIMARY_VOLUME_MAX;
  return (
    <div data-selection-strip className="groove-b flex h-10 flex-none items-center px-4">
      <span className="sr-only" role="status">
        {liveSentence}
      </span>
      <div className="mx-auto flex w-full max-w-[960px] items-center gap-2">
        <ProcessIcon exeName={exe} name={name} size={16} />
        <span className="min-w-0 truncate text-sm font-medium text-text-primary">{name}</span>
        {/* This programme is making sound (or not). Static — the pulse lives on
            the rail's rings. */}
        <i aria-hidden="true" data-sounding-lamp className={`led ${playing ? 'led-accent' : ''}`} />
        <span
          className="ml-auto flex-none text-xs text-text-muted"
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
      </div>
    </div>
  );
}
