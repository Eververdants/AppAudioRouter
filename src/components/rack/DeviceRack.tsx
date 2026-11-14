import { useTranslation } from 'react-i18next';
import { DeviceCard } from './DeviceCard';
import { FeedTargets } from './FeedTargets';
import { PlugJack } from './PlugJack';
import { ROUTE_GRID } from './grid';
import { SelectionStrip } from './SelectionStrip';
import { useRouterStore } from '@/stores/routerStore';
import type { AudioDevice } from '@/lib/types';

/**
 * The routing page's right column: the rack.
 *
 * The ground is the window's ink plane itself; devices with something plugged
 * into them are cards standing on it, and devices with nothing are a tray of
 * capsules beneath them — one line of invitation each, instead of five empty
 * bands pushing the work off the screen. Both shapes carry the same plug
 * socket, and plugging lands immediately: the socket is the one action that
 * works on the selection, and every pair's row carries its own unplug, tune
 * and make-main, so the overview and the levers are the same object.
 */
export function DeviceRack() {
  const { t } = useTranslation();
  const devices = useRouterStore((s) => s.devices);
  const routedPids = useRouterStore((s) => s.routedPids);
  const feedCarrier = useRouterStore((s) => s.feedCarrier);
  const osLoopback = useRouterStore((s) => s.osLoopback);
  const osRouting = useRouterStore((s) => s.osRouting);
  // The carrier's playback half is a pipe, not an output: it is never a plug
  // target. (The store refuses it too — this filter is what keeps it off screen.)
  const rackDevices = devices.filter((d) => d.id !== feedCarrier.render);

  const routedDeviceIds = new Set(Object.values(routedPids).flat());
  const liveDevices: AudioDevice[] = [];
  const idleDevices: AudioDevice[] = [];
  for (const device of rackDevices) {
    (routedDeviceIds.has(device.id) ? liveDevices : idleDevices).push(device);
  }

  return (
    <div data-rack className="relative flex min-h-0 flex-1 flex-col">
      <SelectionStrip />

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {osLoopback === false && (
          <p className="groove-b px-1 py-2 text-xs leading-snug text-type-feed">
            {t('rack.loopbackNotice')}
          </p>
        )}
        {osRouting === false && (
          <p className="groove-b px-1 py-2 text-xs leading-snug text-type-feed">
            {t('rack.routingNotice')}
          </p>
        )}

        {/* The columns the whole rack answers to: printed once on the ground,
            ahead of the cards, so every card's figures land under the same
            heading at the same x. */}
        <div className={`${ROUTE_GRID} engrave h-8 px-px pb-1 pt-2`}>
          <span />
          <span className="pl-3">{t('rack.colProgram')}</span>
          <span className="pr-1 text-right">{t('rack.colDelay')}</span>
          <span className="pr-1 text-right">{t('rack.colShare')}</span>
          <span />
        </div>

        {/* Judged from the whole list, not the rack's half of it: a machine whose
            only output is the carrier's pipe still has a device, and telling it
            Windows reports none would be a lie about the machine. */}
        {devices.length === 0 ? (
          <p className="px-1 py-4 text-center text-xs text-text-muted">{t('rack.noDevices')}</p>
        ) : (
          <div className="flex flex-col gap-3">
            {liveDevices.map((device) => (
              <DeviceCard key={device.id} device={device} />
            ))}
          </div>
        )}

        {idleDevices.length > 0 && (
          <div className="pb-1 pt-5">
            <div className="engrave px-1 pb-2">{t('rack.otherOutputs')}</div>
            <div className="flex flex-wrap gap-2">
              {idleDevices.map((device) => (
                // The invitation, folded to one capsule per idle device: the
                // socket and the name are the whole of it. Plugging here is
                // the same gesture as plugging on a card — and the capsule is
                // what a device "graduates" out of the moment it is chosen.
                <section
                  key={device.id}
                  data-device-card={device.id}
                  className="cc plate flex h-9 items-center gap-2 rounded-full pl-3 pr-1.5"
                >
                  <span className="text-xs text-text-secondary">{device.name}</span>
                  <PlugJack deviceId={device.id} />
                </section>
              ))}
            </div>
          </div>
        )}

        <FeedTargets />
      </div>
    </div>
  );
}
