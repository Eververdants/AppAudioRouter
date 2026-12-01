import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Block } from '@/components/settings/Block';
import { Row } from '@/components/settings/Row';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import type { AudioDevice } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The device layer of the share numbers: one row per device, with the level a
 * copy of that device plays at and how many routes override it for themselves.
 *
 * The value written here is the device's own — every route that inherits it
 * follows, and a route that carries its own override keeps it. The count beside
 * the number is what makes that distinction readable on this page: the stage
 * says which layer a single row came from, and this says how many rows will not
 * move when the device does. The count is a reading, not a control; a route's
 * override is cleared on the stage, over the number that carries it.
 */
export function DeviceShareSection({ devices }: { devices: AudioDevice[] }) {
  const { t } = useTranslation();
  const deviceVolumes = useRouterStore((s) => s.deviceVolumes);
  const routeVolumes = useRouterStore((s) => s.routeVolumes);
  const setDeviceVolume = useRouterStore((s) => s.setDeviceVolume);

  // Route keys are "exe|device", and the device id is everything after the
  // first separator — it may itself contain one, so the tail is rejoined
  // rather than read as a single segment.
  const overrides = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const key of Object.keys(routeVolumes)) {
      const deviceId = key.split('|').slice(1).join('|');
      counts[deviceId] = (counts[deviceId] ?? 0) + 1;
    }
    return counts;
  }, [routeVolumes]);

  if (devices.length === 0) return null;

  return (
    <Block title={t('settings.deviceShareTitle')}>
      <p className="mb-2 text-xs leading-snug text-text-secondary">
        {t('settings.deviceShareDesc')}
      </p>
      {devices.map((device) => {
        const share = deviceVolumes[device.id] ?? 100;
        const count = overrides[device.id] ?? 0;
        return (
          <Row key={device.id} title={device.name}>
            <div className="flex flex-col items-end gap-2">
              <ScrubReadout
                value={share}
                min={0}
                max={100}
                step={5}
                format={(value) => String(value)}
                unit="%"
                label={t('deviceVolume.valueLabel', { device: device.name })}
                neutral={share === 100}
                onCommit={(next) => void setDeviceVolume(device.id, next)}
              />
              <span className="text-xs text-text-muted">
                {count > 0
                  ? t('settings.deviceShareOverrides', { n: count })
                  : t('settings.deviceShareNone')}
              </span>
            </div>
          </Row>
        );
      })}
    </Block>
  );
}
