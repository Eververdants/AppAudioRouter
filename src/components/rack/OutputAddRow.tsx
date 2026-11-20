import { useTranslation } from 'react-i18next';
import { PlugJack } from './PlugJack';
import type { AudioDevice } from '@/lib/types';

/**
 * The last row of a selected programme's group: every output that programme
 * (or the batch it belongs to) is not on yet, folded to one chip per device.
 *
 * The chips live inside the group rather than in a shelf under the stage: the
 * verb belongs to the programme whose row they extend, and a separate block of
 * "reachable outputs" left the reader to work out which programme they would
 * land on. A device the selection is already on has no chip — its row is above,
 * in the same group — so nothing here can land nothing.
 *
 * The row appears only for the group the plugs are aimed at; a programme that
 * is merely routed is a reading, not a target.
 */
export function OutputAddRow({ devices }: { devices: AudioDevice[] }) {
  const { t } = useTranslation();
  if (devices.length === 0) return null;

  return (
    // The chips carry no visible label: a row of device names with plug
    // sockets under a program's outputs reads as what it is — the other
    // places the sound could go. The name exists for screen readers.
    <div
      data-add-output
      className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2"
    >
      <span className="sr-only">{t('rack.addOutput')}</span>
      {devices.map((device) => (
        <section
          key={device.id}
          data-device-card={device.id}
          className="cc plate flex h-8 items-center gap-2 rounded-ctl pl-3 pr-1"
        >
          <span className="text-xs text-text-secondary">{device.name}</span>
          <PlugJack deviceId={device.id} />
        </section>
      ))}
    </div>
  );
}
