import { useTranslation } from 'react-i18next';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { PRIMARY_VOLUME_MAX, SOURCE_LEVEL_MAX } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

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

  const session = sessions.find((s) => s.pid === selectedPids[0]);

  if (selectedPids.length === 0) {
    return (
      <div
        data-selection-strip
        className="groove-b flex h-12 flex-none items-center px-5 text-xs text-text-muted"
      >
        {t('rack.pickProgram')}
      </div>
    );
  }
  // A selection whose first row has already left the list (the stop paths prune
  // it, but a session can also die between two paints) reads as the count too.
  if (selectedPids.length > 1 || session === undefined) {
    return (
      <div
        data-selection-strip
        className="groove-b flex h-12 flex-none items-center px-5 text-xs text-text-secondary"
      >
        {t('rack.selectedMany', { n: selectedPids.length })}
      </div>
    );
  }
  const name = session.display_name ?? session.exe_name;
  const exe = session.exe_name;
  const playing = soundingExes[exe.toLowerCase()] === true;
  // 100 is the audio as the program produced it — the middle of this range, not
  // its top, so the scrub's neutral sits at a quarter of the meter. It is the
  // same Rust `SOURCE_VOLUME_NEUTRAL` the primary-volume ceiling mirrors, so it
  // is imported from the contract layer rather than copied here.
  const gain = sourceVolumes[exe] ?? PRIMARY_VOLUME_MAX;
  return (
    <div data-selection-strip className="groove-b flex h-12 flex-none items-center gap-3 px-5">
      <ProcessIcon exeName={exe} name={name} size={20} />
      <span className="min-w-0 truncate text-sm font-medium text-text-primary">{name}</span>
      {/* In the rack this lamp is the strip's own report: the program the plug
          buttons will act on is the one making sound (or not). Static — the
          pulse lives on the rail's rings, and one loop is all the app runs. */}
      <i aria-hidden="true" className={`led ${playing ? 'led-accent' : ''}`} />
      <span className="engrave ml-auto flex-none">{t('rack.sourceGain')}</span>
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
  );
}
