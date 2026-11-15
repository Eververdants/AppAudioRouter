import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DelayStepper } from '@/components/ui/DelayStepper';
import { DeviceGlyph } from '@/lib/deviceIcon';
import { useRouterStore } from '@/stores/routerStore';

/** A device row: name + the shared −/value/+ delay stepper. This edits the
 *  device's *own* delay — the layer the calibration wizard writes too; a route
 *  that asked for a different number keeps it, and the row says how many. */
export function DelayRow({ deviceId, name }: { deviceId: string; name: string }) {
  const { t } = useTranslation();
  // The store reference is what the selector returns (a fresh array here would
  // re-render this row on every store write); the count is derived in render.
  const routeDelays = useRouterStore((s) => s.routeDelays);
  // Which routes hold an override for this device: the count is the hint that
  // this row's number is not the whole story — the strip's copies may differ.
  const overrideCount = useMemo(
    () =>
      Object.entries(routeDelays).filter(
        ([key, value]) => key.endsWith(`|${deviceId}`) && value !== undefined,
      ).length,
    [routeDelays, deviceId],
  );
  return (
    <div className="groove-b flex items-center gap-3 py-2.5 last:border-b-0">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <DeviceGlyph name={name} className="text-text-muted" />
          <span className="block truncate text-sm text-text-secondary" title={name}>
            {name}
          </span>
        </span>
        {overrideCount > 0 && (
          <span className="mt-0.5 block font-mono text-micro text-text-muted">
            {t('settings.delayOverridden', { n: overrideCount })}
          </span>
        )}
      </span>
      <DelayStepper deviceId={deviceId} name={name} />
    </div>
  );
}
