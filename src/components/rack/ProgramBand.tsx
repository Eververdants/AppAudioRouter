import { useTranslation } from 'react-i18next';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { PRIMARY_VOLUME_MAX, SOURCE_LEVEL_MAX } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The band a programme's group opens with: its icon, its name, the lamp that
 * says it is sounding, and — when it is the programme the plugs are aimed at —
 * its own source gain.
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
}: {
  /** The executable the gain and the sounding lamp are keyed by. */
  exe: string;
  /** What a person reads: the window's title, or the exe when it has none. */
  name: string;
  /** The programme the plugs are aimed at: it carries the gain and the lamp. */
  subject: boolean;
  /** How many inputs this programme's audio feeds. */
  feedCount?: number;
}) {
  const { t } = useTranslation();
  const sourceVolumes = useRouterStore((s) => s.sourceVolumes);
  const setSourceVolume = useRouterStore((s) => s.setSourceVolume);
  const soundingExes = useRouterStore((s) => s.soundingExes);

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
      {feedCount > 0 && (
        <span className="ml-auto flex-none text-xs text-text-muted">
          {t('rail.feedsCount', { n: feedCount })}
        </span>
      )}
    </div>
  );
}
