import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { PRIMARY_VOLUME_MAX, SOURCE_LEVEL_MAX } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The band a programme's group opens with: its icon, its name, the lamp that
 * says it is sounding, and — when it is the programme the plugs are aimed at —
 * its own source gain. A group with more than one output also carries the way
 * into the sync assistant here: the group is the unit that needs aligning, so
 * the verb belongs to the line that names it, not to a settings page three
 * clicks away.
 *
 * Shared by a routed group and by the preview of a selection that has no route
 * yet, so "the selected programme carries the gain, and only it" is written
 * once. The band is also the group's separator: it sits on the page tone and
 * the rows below it are the card, so a new group starts with a change of
 * ground rather than with another border.
 */
export function ProgramBand({
  exe,
  name,
  subject,
  feedCount = 0,
  outputIds,
  fromRule = false,
}: {
  /** The executable the gain and the sounding lamp are keyed by. */
  exe: string;
  /** What a person reads: the window's title, or the exe when it has none. */
  name: string;
  /** The programme the plugs are aimed at: it carries the gain and the lamp. */
  subject: boolean;
  /** How many inputs this programme's audio feeds. */
  feedCount?: number;
  /** This programme's outputs. Two or more is a group that can be aligned; a
   *  preview with no route passes none and carries no entry. */
  outputIds?: string[];
  /** The route is the one a routing rule applied — the layer word beside the
   *  name, same register as the share's layer words on the rows. */
  fromRule?: boolean;
}) {
  const { t } = useTranslation();
  const sourceVolumes = useRouterStore((s) => s.sourceVolumes);
  const setSourceVolume = useRouterStore((s) => s.setSourceVolume);
  const soundingExes = useRouterStore((s) => s.soundingExes);
  const openSync = useRouterStore((s) => s.openSync);

  const sounding = soundingExes[exe.toLowerCase()] === true;
  const gain = sourceVolumes[exe] ?? PRIMARY_VOLUME_MAX;

  return (
    // The gain has no label of its own: the header is the program's own
    // line, and a percentage on it reads as the program's level — the rows
    // carry the same figures under the "volume" heading. The scrub's own
    // name and hint say precisely what it is, on hover and to a screen
    // reader. No background, no rule: whitespace attaches the header to the
    // rows beneath it (8px), wider whitespace (24px) parts it from the
    // section above.
    <div className="mb-2 flex h-10 items-center gap-2 pl-4 pr-2">
      <ProcessIcon exeName={exe} name={name} size={16} />
      <span className="min-w-0 truncate text-sm font-medium text-text-primary">{name}</span>
      {fromRule && <span className="flex-none text-xs text-text-muted">{t('rack.fromRule')}</span>}
      {subject && (
        <i
          aria-hidden="true"
          data-sounding-lamp
          className={`led flex-none ${sounding ? 'led-accent' : ''}`}
        />
      )}
      {subject && (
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
      )}
      <span className="ml-auto flex flex-none items-center gap-3">
        {outputIds !== undefined && outputIds.length > 1 && (
          <button
            type="button"
            data-sync-group={exe}
            onClick={() => openSync(outputIds)}
            title={t('rack.syncTitle', { process: name })}
            aria-label={t('rack.syncTitle', { process: name })}
            className="pressable flex items-center gap-1 rounded-ctl px-1.5 py-1 text-xs text-text-muted outline-none hover:bg-surface-hover hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            <Icon name="delay" size={11} strokeWidth={1.6} />
            {t('rack.sync')}
          </button>
        )}
        {feedCount > 0 && (
          <span className="text-xs text-text-muted">{t('rail.feedsCount', { n: feedCount })}</span>
        )}
      </span>
    </div>
  );
}
