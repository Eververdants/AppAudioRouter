import { useTranslation } from 'react-i18next';
import { OutputAddRow } from './OutputAddRow';
import { ProgramBand } from './ProgramBand';
import { ROUTE_GRID } from './grid';
import type { AudioDevice } from '@/lib/types';

/** A selected programme that has no route yet, as the stage shows it. */
export interface PreviewProgram {
  /** The executable the gain and the lamp are keyed by. */
  exe: string;
  name: string;
  /** The output it is playing through right now — heard from its own session,
   *  or the system default when the session does not say. Null when neither
   *  can name a device, and the row says "System default" instead. */
  deviceName: string | null;
}

/**
 * A programme the reader has selected but not routed.
 *
 * A process always has an output — Windows plays it somewhere before this app
 * is involved — so the stage cannot show the selection as a set of empty
 * sockets waiting for a first plug. It shows the truth instead: one row naming
 * the device the sound is on now, with the role column saying who owns it
 * (System, as opposed to a route's Main or Copy). The chips beneath are then
 * what they say they are: other places it could go.
 *
 * Nothing in the row is a control. It has no figures, no unplug and no promote
 * because none of them exist yet: the route that would own them is made by the
 * first chip.
 */
export function ProgramPreview({
  preview,
  addableDevices,
}: {
  preview: PreviewProgram;
  /** The outputs the selection is not on yet — the add row's chips. */
  addableDevices: AudioDevice[];
}) {
  const { t } = useTranslation();
  const deviceName = preview.deviceName ?? t('rack.systemDefault');
  return (
    <section data-program-preview={preview.exe} className="border-t border-line first:border-t-0">
      <ProgramBand exe={preview.exe} name={preview.name} subject />
      <div className={`${ROUTE_GRID} h-12`}>
        <span
          className="flex min-w-0 items-center pl-4 text-xs text-text-muted"
          title={t('rack.roleSystemTitle')}
        >
          <span className="truncate">{t('rack.roleSystem')}</span>
        </span>
        <span className="flex min-w-0 items-center pl-3">
          <span className="min-w-0 truncate text-sm text-text-primary">{deviceName}</span>
        </span>
        <span className="col-span-2" />
        <span />
      </div>
      <OutputAddRow devices={addableDevices} />
    </section>
  );
}
