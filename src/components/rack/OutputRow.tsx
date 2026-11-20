import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { Icon } from '@/components/ui/Icon';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { StageRow } from './grid';
import { DELAY_MAX_MS, clampDelay, formatStep } from '@/lib/delay';
import { PRIMARY_VOLUME_MAX, PRIMARY_VOLUME_MIN } from '@/lib/types';
import { FADE, MAIN_THREAD_TRANSFORM } from '@/lib/motion';
import { useRouterStore } from '@/stores/routerStore';

/** The route-override mark: a dot after the figure, present only when the
 *  row's value is this route's own rather than the device's. */
function OverrideMark() {
  return <span aria-hidden="true" className="mt-2 h-1 w-1 flex-none rounded-full bg-accent" />;
}

/**
 * One output of a routed program: the role word, the device, its figures and
 * its verbs, on the stage's shared grid.
 *
 * A row owns everything said about *one* program–device pair, so a new
 * per-output figure is a local change: read its slice in the store hooks
 * below, render one more cell, and give the grid (`grid.tsx`) one more
 * track. The row resolves each figure's layer itself (the route's override
 * or the device's own setting), because that answer is the row's, not the
 * group's.
 *
 * The main output is played by Windows itself, so it has no delay and no
 * share — its figure is the program's Windows session volume instead. A
 * single-device route has no copies and therefore no levers at all: the
 * figures are the multi-output story, and with one output there is nothing
 * to balance.
 */
export function OutputRow({
  pid,
  exe,
  programName,
  gone,
  deviceId,
  deviceName,
  isMain,
  routeLength,
  landed,
  onLandedEnd,
}: {
  /** The holder the row's verbs address. */
  pid: number;
  /** The executable the route-level tunings key on. */
  exe: string;
  /** What the verbs name in their labels. */
  programName: string;
  /** No session left for the program: the figures are readings, not controls. */
  gone: boolean;
  deviceId: string;
  /** The device's name, or the gone-programme wording when it has left. */
  deviceName: string;
  isMain: boolean;
  routeLength: number;
  /** This row just landed: play the one-shot arrival report. */
  landed: boolean;
  onLandedEnd: () => void;
}) {
  const { t } = useTranslation();
  const unplugDevice = useRouterStore((s) => s.unplugDevice);
  const makeMain = useRouterStore((s) => s.makeMain);
  const primaryVolumes = useRouterStore((s) => s.primaryVolumes);
  const setPrimaryVolume = useRouterStore((s) => s.setPrimaryVolume);
  const setRouteDelay = useRouterStore((s) => s.setRouteDelayValue);
  const setRouteVolume = useRouterStore((s) => s.setRouteVolume);
  const routeDelays = useRouterStore((s) => s.routeDelays);
  const routeVolumes = useRouterStore((s) => s.routeVolumes);
  const deviceDelays = useRouterStore((s) => s.deviceDelays);
  const deviceVolumes = useRouterStore((s) => s.deviceVolumes);
  const delayStepMs = useRouterStore((s) => s.delayStepMs);
  const deviceLatencyMs = useRouterStore((s) => s.deviceLatencyMs);

  // The route-level tunings key on the exe the route was applied under; a
  // gone program can no longer name its values, so the tunings fall back to
  // the device's own — dimmed and inert, readings not controls.
  const routeKey = gone ? null : `${exe.toLowerCase()}|${deviceId}`;
  const delay =
    (routeKey !== null ? routeDelays[routeKey] : undefined) ?? deviceDelays[deviceId] ?? 0;
  const share =
    (routeKey !== null ? routeVolumes[routeKey] : undefined) ?? deviceVolumes[deviceId] ?? 100;
  const delayRoute = routeKey !== null && routeDelays[routeKey] !== undefined;
  const shareRoute = routeKey !== null && routeVolumes[routeKey] !== undefined;
  const latencyMs = deviceLatencyMs[deviceId];

  return (
    <div
      data-pair={`${deviceId}:${exe}`}
      className="relative border-t border-line transition-colors first:border-t-0 hover:bg-surface-hover"
    >
      <StageRow className="h-12">
        {/* The role, in a word. The first column of a table is read before
            the rest of the row; a lit dot and a swap arrow had to be learned
            first, and "why is this row's square different" was the question
            the stage kept inviting. */}
        <span className="flex min-w-0 items-center pl-4 text-xs text-text-muted">
          <span className="truncate">{isMain ? t('rack.roleMain') : t('rack.roleCopy')}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2 pl-3">
          <span className="min-w-0 truncate text-sm text-text-primary">{deviceName}</span>
          {/* The row belongs to the program whose group names it, but a
              screen reader that has tabbed into the row is one level deep —
              the exe rides along invisibly so the row names both ends of the
              pair it acts on. */}
          <span className="sr-only">{exe}</span>
        </span>

        {isMain ? (
          // The seat is played by Windows itself, so it has no delay and no
          // share — but its session volume is still ours to set. The column
          // header has already said "volume"; the figure needs no second
          // label of its own.
          <span
            className="col-span-2 flex items-center justify-end pr-1"
            data-row-value="primary"
            inert={gone}
          >
            <ScrubReadout
              value={primaryVolumes[exe] ?? PRIMARY_VOLUME_MAX}
              min={PRIMARY_VOLUME_MIN}
              max={PRIMARY_VOLUME_MAX}
              step={5}
              format={(v) => String(v)}
              unit="%"
              label={t('primaryVolume.hint')}
              hint={t('sourceLevel.hint', { step: '5%' })}
              neutral={(primaryVolumes[exe] ?? PRIMARY_VOLUME_MAX) === PRIMARY_VOLUME_MAX}
              dim={gone}
              onCommit={(next) => {
                if (gone) return;
                void setPrimaryVolume(exe, next);
              }}
            />
          </span>
        ) : (
          routeLength > 1 && (
            <>
              <span
                className="flex justify-end pr-1"
                data-row-value="delay"
                inert={gone}
                title={
                  latencyMs !== undefined
                    ? t('deviceLatency.reading', { ms: latencyMs })
                    : undefined
                }
              >
                <ScrubReadout
                  value={delay}
                  min={-DELAY_MAX_MS}
                  max={DELAY_MAX_MS}
                  step={delayStepMs}
                  format={(v) => (v === 0 ? '0' : v > 0 ? `+${v}` : String(v))}
                  unit="ms"
                  label={`${t('deviceDelay.valueLabel', { device: deviceName })} · ${delayRoute ? t('rack.layerRoute') : t('rack.layerDevice')}`}
                  hint={
                    latencyMs !== undefined
                      ? `${t('rack.layerRoute')} · ${t('deviceLatency.reading', { ms: latencyMs })} · ${t('sourceLevel.hint', { step: formatStep(delayStepMs) })}`
                      : `${delayRoute ? t('rack.layerRoute') : t('rack.layerDevice')} · ${t('sourceLevel.hint', { step: formatStep(delayStepMs) })}`
                  }
                  neutral={!delayRoute}
                  dim={gone}
                  onCommit={(next) => {
                    if (gone) return;
                    void setRouteDelay(exe, deviceId, clampDelay(next));
                  }}
                />
                {delayRoute && <OverrideMark />}
              </span>
              <span
                className="flex flex-col items-end justify-center gap-1 pr-1"
                data-row-value="share"
                inert={gone}
              >
                <span className="flex items-start">
                  <ScrubReadout
                    value={share}
                    min={0}
                    max={100}
                    step={5}
                    format={(v) => String(v)}
                    unit="%"
                    label={`${t('deviceVolume.valueLabel', { device: deviceName })} · ${shareRoute ? t('rack.layerRoute') : t('rack.layerDevice')}`}
                    hint={`${shareRoute ? t('rack.layerRoute') : t('rack.layerDevice')} · ${t('sourceLevel.hint', { step: '5%' })}`}
                    neutral={!shareRoute}
                    dim={gone}
                    onCommit={(next) => {
                      if (gone) return;
                      void setRouteVolume(exe, deviceId, next);
                    }}
                  />
                  {shareRoute && <OverrideMark />}
                </span>
                {/* The share's own gauge: a setting drawn as the setting,
                    wearing the layer's colour (accent = this route's own
                    override, muted ink = the device's). The unfilled track
                    stays a touch stronger than a whisper — at 0.18 it all but
                    vanished against the card. */}
                <span className="h-[3px] w-[64px] overflow-hidden rounded-full bg-[rgb(var(--text-muted-rgb)/0.30)]">
                  <span
                    className={`block h-full rounded-full ${
                      shareRoute ? 'bg-accent/80' : 'bg-[rgb(var(--text-muted-rgb)/0.45)]'
                    }`}
                    style={{ width: `${share}%` }}
                  />
                </span>
              </span>
            </>
          )
        )}

        {/* The row's actions, at the trailing edge where a table keeps them:
            promote a copy to the seat (⇄, only when there is more than one
            output), then take the output off. A program's only output wears
            the ✕ a stop wears and asks first — everywhere else one click
            unplugs, undo on the toast. */}
        <span className="flex items-center justify-end gap-1 pr-2">
          {routeLength > 1 && !isMain && (
            <button
              type="button"
              data-make-main={deviceId}
              onClick={() => void makeMain(pid, deviceId)}
              title={t('rack.makeMainTitle')}
              aria-label={t('rack.makeMainAria', {
                process: programName,
                device: deviceName,
              })}
              className="pressable grid h-6 w-6 place-items-center rounded-ctl text-text-muted outline-none hover:bg-surface-hover hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Icon name="swap" size={12} strokeWidth={1.6} />
            </button>
          )}
          {routeLength > 1 ? (
            <button
              type="button"
              data-unplug={deviceId}
              onClick={() => void unplugDevice(pid, deviceId)}
              title={t('rack.unplugTitle', { process: programName, device: deviceName })}
              aria-label={t('rack.unplugAria', {
                process: programName,
                device: deviceName,
              })}
              className="pressable grid h-6 w-6 place-items-center rounded-ctl text-text-muted outline-none hover:bg-surface-hover hover:text-error focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <Icon name="close" size={11} />
            </button>
          ) : (
            <span className="flex items-center justify-center" data-unplug={deviceId}>
              {/* The glyph has to be passed, not assumed: an icon variant
                  without one renders a hollow circle — the route's only way
                  out, invisible. The rail's stop button wears the same ✕. */}
              <ConfirmButton
                variant="icon"
                label={t('rail.stopRoute')}
                confirmLabel={t('rail.stopRouteConfirm')}
                onConfirm={() => void unplugDevice(pid, deviceId)}
                icon={<Icon name="close" size={10} strokeWidth={2} />}
              />
            </span>
          )}
        </span>
      </StageRow>

      {landed && (
        // The one-shot arrival report: a breath of the accent colour, fading
        // where the row now stands. It is not a loop — it fires once, says
        // "this landed", and unmounts.
        <motion.span
          key={`landed-${deviceId}`}
          aria-hidden="true"
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={FADE}
          onAnimationComplete={onLandedEnd}
          transformTemplate={MAIN_THREAD_TRANSFORM}
          className="pointer-events-none absolute inset-0 bg-[rgb(var(--accent-rgb)/0.13)]"
        />
      )}
    </div>
  );
}
