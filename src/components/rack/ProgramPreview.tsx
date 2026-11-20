import { useTranslation } from 'react-i18next';
import { ProgramBand } from './ProgramBand';
import { ROUTE_GRID } from './grid';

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
 * the device the sound is on now, marked as the system's own output. The
 * sockets beneath are then what they say they are: other places it could go.
 *
 * Nothing here is a control. The row has no figures, no unplug and no role
 * button, because none of them exist yet: the route that would own them is
 * made by the first plug.
 */
export function ProgramPreview({ preview }: { preview: PreviewProgram }) {
  const { t } = useTranslation();
  const deviceName = preview.deviceName ?? t('rack.systemDefault');
  return (
    <section data-program-preview={preview.exe} className="border-t border-line first:border-t-0">
      <ProgramBand exe={preview.exe} name={preview.name} subject />
      <div className={`${ROUTE_GRID} h-12`}>
        <span className="flex justify-center">
          {/* The lit socket says Windows plays this one directly — which is
              exactly the case here, before any route exists. */}
          <span className="jack jack-lit" title={t('rack.roleMainTitle')}>
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-2 pl-3">
          <span className="min-w-0 truncate text-sm text-text-primary">{deviceName}</span>
          {/* The phrase rides with the device, not in the figures' columns: it
              says who is driving that output, and the delay and volume columns
              stay empty because this row has neither. */}
          <span className="flex-none text-xs text-text-muted">{t('rack.playedByWindows')}</span>
        </span>
        <span className="col-span-2" />
        <span />
      </div>
    </section>
  );
}
