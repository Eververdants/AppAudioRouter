import { DelayStepper } from '@/components/ui/DelayStepper';
import { DeviceGlyph } from '@/lib/deviceIcon';

/**
 * A device row in the delay section: its name, and the same stepper the
 * routing page's copy row mounts.
 *
 * The number is the device's own, not one route's: editing it here changes what
 * every programme using this device plays at, and the row on the stage shows
 * the very same value the moment it is written.
 */
export function DelayRow({ deviceId, name }: { deviceId: string; name: string }) {
  return (
    <div className="groove-b flex items-center gap-3 py-3 last:border-b-0">
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <DeviceGlyph name={name} className="text-text-muted" />
        <span className="block truncate text-sm text-text-secondary" title={name}>
          {name}
        </span>
      </span>
      <DelayStepper deviceId={deviceId} name={name} />
    </div>
  );
}
