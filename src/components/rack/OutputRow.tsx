import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { DelayStepper } from '@/components/ui/DelayStepper';
import { Icon } from '@/components/ui/Icon';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { StageRow } from './grid';
import { PRIMARY_VOLUME_MAX, PRIMARY_VOLUME_MIN } from '@/lib/types';
import { FADE, MAIN_THREAD_TRANSFORM } from '@/lib/motion';
import { useRouterStore } from '@/stores/routerStore';

/** The route-override mark: a dot after the figure, present only when the
 *  row's share is this route's own rather than the device's. Delay has no such
 *  layer — one number per device — so only the share wears it. */
function OverrideMark() {
  return <span aria-hidden="true" className="h-1 w-1 flex-none rounded-full bg-accent" />;
}

/**
 * One output of a routed program: the role word, the device, its figures and
 * its verbs, on the stage's shared grid.
 *
 * A row owns everything said about *one* program–device pair, so a new
 * per-output figure is a local change: read its slice in the store hooks
 * below, render one more cell, and give the grid (`grid.tsx`) one more
 * track. The delay is the device's own number, so this row mounts the same
 * stepper the settings page does; the share still resolves the route's
 * override over the device's setting, because a balance may differ per
 * programme in a way a hardware delay cannot.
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
  const setRouteVolume = useRouterStore((s) => s.setRouteVolume);
  const routeVolumes = useRouterStore((s) => s.routeVolumes);
  const deviceDelays = useRouterStore((s) => s.deviceDelays);
  const deviceVolumes = useRouterStore((s) => s.deviceVolumes);
  const deviceLatencyMs = useRouterStore((s) => s.deviceLatencyMs);

  // The share is the only figure with a route layer left: the delay is the
  // device's own value, written by the same stepper the settings page mounts.
  // A gone program can no longer name the share's override, so it falls back
  // to the device's own — dimmed and inert, a reading not a control.
  const routeKey = gone ? null : `${exe.toLowerCase()}|${deviceId}`;
  const delay = deviceDelays[deviceId] ?? 0;
  const share =
    (routeKey !== null ? routeVolumes[routeKey] : undefined) ?? deviceVolumes[deviceId] ?? 100;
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
              {/* The same stepper the settings page mounts, at the table's
                  density: the column header carries the unit, so the row is
                  just − value +. The measured reading is the cell's title —
                  it exists only while an engine is mirroring the device. */}
              <span
                className="flex items-center justify-center"
                data-row-value="delay"
                data-delay-ms={delay}
                inert={gone}
                title={
                  latencyMs !== undefined
                    ? t('deviceLatency.reading', { ms: latencyMs })
                    : undefined
                }
              >
                <DelayStepper deviceId={deviceId} name={deviceName} variant="row" dim={gone} />
              </span>
              <span
                className="flex items-center justify-end pr-1"
                data-row-value="share"
                inert={gone}
              >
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
