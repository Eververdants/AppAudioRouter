import { useTranslation } from 'react-i18next';
import { DelayStepper } from '@/components/ui/DelayStepper';
import { useRouterStore } from '@/stores/routerStore';

/** A device row: name + the shared −/value/+ delay stepper. This edits the
 *  device's *own* delay — the layer the calibration wizard writes too; a route
 *  that asked for a different number keeps it, and the row says how many. */
export function DelayRow({ deviceId, name }: { deviceId: string; name: string }) {
  const { t } = useTranslation();
  // Which routes hold an override for this device: the count is the hint that
  // this row's number is not the whole story — the strip's copies may differ.
  const overrides = useRouterStore((s) =>
    Object.entries(s.routeDelays).filter(
      ([key, value]) => key.endsWith(`|${deviceId}`) && value !== undefined,
    ),
  );
  return (
    <div className="flex items-center gap-3 border-b border-line py-2.5 last:border-b-0">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs text-text-secondary" title={name}>
          {name}
        </span>
        {overrides.length > 0 && (
          <span className="mt-0.5 block text-[10.5px] text-text-muted">
            {t('settings.delayOverridden', { n: overrides.length })}
          </span>
        )}
      </span>
      <DelayStepper deviceId={deviceId} name={name} />
    </div>
  );
}
