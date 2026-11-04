import { useTranslation } from 'react-i18next';
import { Ring } from '@/components/ui/Ring';
import { DELAY_MAX_MS, clampDelay, formatDelaySigned, formatStep } from '@/lib/delay';
import { PRIMARY_VOLUME_MAX, PRIMARY_VOLUME_MIN } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';
import { StripValue } from './StripValue';
import type { InspectorKey } from './shared';

/** The bottom strip of the board: the levers that exist for the clicked row.
 *  It is only mounted while a row is picked — the caller decides that — so
 *  everything here may assume the row it names is on the plan. */
export function Inspector({
  inspectorKey,
  onClear,
  drawn,
  deviceLatencyMs,
}: {
  inspectorKey: InspectorKey;
  onClear: () => void;
  drawn: string[];
  deviceLatencyMs: Record<string, number>;
}) {
  const { t } = useTranslation();
  const devices = useRouterStore((s) => s.devices);
  const sessions = useRouterStore((s) => s.sessions);
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const deviceDelays = useRouterStore((s) => s.deviceDelays);
  const routeDelays = useRouterStore((s) => s.routeDelays);
  const delayStepMs = useRouterStore((s) => s.delayStepMs);
  const deviceVolumes = useRouterStore((s) => s.deviceVolumes);
  const routeVolumes = useRouterStore((s) => s.routeVolumes);
  const primaryVolumes = useRouterStore((s) => s.primaryVolumes);
  const setPrimaryVolume = useRouterStore((s) => s.setPrimaryVolume);
  const setRouteVolume = useRouterStore((s) => s.setRouteVolume);
  const setRouteDelayValue = useRouterStore((s) => s.setRouteDelayValue);

  const exeName = sessions.find((s) => s.pid === selectedPids[0])?.exe_name;
  const deviceId = inspectorKey.slice(4);
  const device = devices.find((d) => d.id === deviceId);
  // A staged device that has left `devices` is named as one that has left, not
  // by its GUID — the strip speaks to the user, and between two refreshes the
  // honest sentence is "this one is gone", not an unreadable identifier.
  const deviceLabel = device?.name ?? t('stage.deviceGone');
  // The strip only exists while the plan has copies (`drawn.length > 1`, the
  // caller's guard), so a device at index 0 is the primary and every other one
  // is a copy. A device whose delay is not the group's smallest is still a
  // mirror; the role words below follow the plan's own order.
  const isPrimary = drawn.indexOf(deviceId) === 0;
  // What this route's copy of the device plays at, and which layer said so:
  // the route's override when one stands, the device's own value when not.
  // The two scopes (device = the hardware's number, route = this route's copy
  // of it) are the config's layers, and the strip is the only place a route
  // may write its own.
  const routeKey = exeName !== undefined ? `${exeName.toLowerCase()}|${deviceId}` : null;
  const delayOverridden = routeKey !== null && routeDelays[routeKey] !== undefined;
  const shareOverridden = routeKey !== null && routeVolumes[routeKey] !== undefined;

  let body: React.ReactNode;
  if (isPrimary) {
    const volume = primaryVolumes[exeName ?? ''] ?? 100;
    // The strip keeps painting for as long as its exit animation runs, and by
    // then the program it tunes may have left the session list. Writing through
    // an empty key would land in the user's config as a rule no process matches.
    const stepPrimary = (percent: number) => {
      if (exeName === undefined) return;
      void setPrimaryVolume(exeName, percent);
    };
    body = (
      <>
        <div className="flex items-center gap-2.5">
          <Ring tone="main" size={14} />
          <span>
            <span className="block text-[12.5px] font-bold">{deviceLabel}</span>
            <span className="text-xs text-text-muted">{t('stage.main')}</span>
          </span>
        </div>
        <StripValue
          kind="primary"
          label={t('stage.stripPrimaryVolume')}
          title={t('primaryVolume.hint')}
          value={volume}
          min={PRIMARY_VOLUME_MIN}
          max={PRIMARY_VOLUME_MAX}
          step={5}
          format={(v) => `${v}%`}
          unit=""
          neutral={volume === 100}
          ariaLabel={t('primaryVolume.hint')}
          stepLabels={{
            up: t('primaryVolume.stepUp', { step: '5%' }),
            down: t('primaryVolume.stepDown', { step: '5%' }),
          }}
          onCommit={(next) => stepPrimary(next)}
        />
        <span className="text-xs text-text-muted">{t('stage.stripPrimaryNote')}</span>
      </>
    );
  } else {
    const delayOverride = routeKey !== null ? routeDelays[routeKey] : undefined;
    const shareOverride = routeKey !== null ? routeVolumes[routeKey] : undefined;
    const delay = delayOverride ?? deviceDelays[deviceId] ?? 0;
    const share = shareOverride ?? deviceVolumes[deviceId] ?? 100;
    const latency = deviceLatencyMs[deviceId];
    const stepRouteDelay = (next: number) => {
      // A program that left the list has no route to tune — the same guard the
      // primary volume's step keeps.
      if (exeName === undefined) return;
      void setRouteDelayValue(exeName, deviceId, clampDelay(next));
    };
    body = (
      <>
        <div className="flex items-center gap-2.5">
          <Ring tone="copy" size={14} />
          <span>
            <span className="block text-[12.5px] font-bold">{deviceLabel}</span>
            <span className="text-xs text-text-muted">{t('stage.copy')}</span>
          </span>
        </div>
        <StripValue
          kind="delay"
          label={t('stage.stripDelay')}
          title={
            latency !== undefined
              ? t('deviceLatency.reading', { ms: latency })
              : t('deviceDelay.valueLabel', { device: deviceLabel })
          }
          value={delay}
          min={-DELAY_MAX_MS}
          max={DELAY_MAX_MS}
          step={delayStepMs}
          format={(v) => formatDelaySigned(v)}
          unit="ms"
          neutral={delay === 0}
          ariaLabel={t('deviceDelay.valueLabel', { device: deviceLabel })}
          stepLabels={{
            up: t('deviceDelay.stepUp', { step: formatStep(delayStepMs) }),
            down: t('deviceDelay.stepDown', { step: formatStep(delayStepMs) }),
          }}
          onCommit={stepRouteDelay}
        />
        <span
          className="flex-none self-center font-mono text-[9.5px] uppercase tracking-[0.08em] text-text-muted"
          title={delayOverridden ? t('stage.layerRouteTitle') : t('stage.layerDeviceTitle')}
        >
          {delayOverridden ? t('stage.layerRoute') : t('stage.layerDevice')}
        </span>
        <StripValue
          kind="share"
          label={t('stage.stripShare')}
          title={t('deviceVolume.valueLabel', { device: deviceLabel })}
          value={share}
          min={0}
          max={100}
          step={5}
          format={(v) => `${v}%`}
          unit=""
          neutral={share === 100}
          ariaLabel={t('deviceVolume.valueLabel', { device: deviceLabel })}
          stepLabels={{
            up: t('deviceVolume.stepUp', { step: '5%' }),
            down: t('deviceVolume.stepDown', { step: '5%' }),
          }}
          onCommit={(next) => {
            if (exeName === undefined) return;
            void setRouteVolume(exeName, deviceId, next);
          }}
        />
        <span
          className="flex-none self-center font-mono text-[9.5px] uppercase tracking-[0.08em] text-text-muted"
          title={shareOverridden ? t('stage.layerRouteTitle') : t('stage.layerDeviceTitle')}
        >
          {shareOverridden ? t('stage.layerRoute') : t('stage.layerDevice')}
        </span>
      </>
    );
  }

  return (
    <div
      data-tuner-strip
      className="flex flex-none items-center gap-4 overflow-x-auto border-t border-line px-4 py-2.5"
    >
      <button
        type="button"
        onClick={onClear}
        className="pressable hit flex h-5 w-5 flex-none items-center justify-center rounded-full text-xs text-text-muted hover:bg-surface-hover hover:text-text-primary focus-visible:bg-surface-hover focus-visible:text-text-primary"
        title={t('stage.inspectClear')}
        aria-label={t('stage.inspectClear')}
      >
        ✕
      </button>
      {body}
      {/* A primary delay reading would describe a stream that does not exist:
          the system plays this device itself. The strip says so in words. */}
      {isPrimary && (
        <span className="text-xs text-text-muted">{t('stage.stripPrimaryLatency')}</span>
      )}
    </div>
  );
}
