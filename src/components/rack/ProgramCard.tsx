import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { AddOutput } from './AddOutput';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { DELAY_MAX_MS, clampDelay, formatStep } from '@/lib/delay';
import { DeviceGlyph } from '@/lib/deviceIcon';
import { PRIMARY_VOLUME_MAX, PRIMARY_VOLUME_MIN, type AudioDevice } from '@/lib/types';
import { FADE, MAIN_THREAD_TRANSFORM } from '@/lib/motion';
import { ROUTE_GRID } from './grid';
import { useRouterStore } from '@/stores/routerStore';

/**
 * One routed programme, as the card the rack stands on.
 *
 * The rack's grouping axis is the programme, not the device: a card is one
 * programme's whole story — the device Windows plays directly leading, its
 * copies beneath with their delay and share — so "where does *this* thing go"
 * is the first thing the eye finds, and the device a row names is the thing
 * the row's levers act on. The verbs did not move with the axis: a row still
 * unplugs itself, a copy's open socket still makes main, and the figures are
 * the same scrubs on the same column grid — only the cards they live in are
 * sorted around the reader now.
 */
export interface RoutedProgram {
  /** The holder process the route lives under — what unplug and make-main
   *  address, and what the flash keys on. */
  pid: number;
  /** The route's key: the holder's executable, or the pid spelled out once
   *  the session has left and no exe is left to write under. */
  exe: string;
  name: string;
  gone: boolean;
  /** The route's devices in route order — the main output leads. */
  deviceIds: string[];
  /** A selected programme: its card leads the rack and carries the way to
   *  reach one more device. */
  isSubject: boolean;
}

/** The route-override mark: an asterisk after the figure, present only when
 *  the row's value is this route's own rather than the device's. Hue alone
 *  used to carry that distinction — the mark adds a shape a scan can find,
 *  and the figure's accessible name and tooltip carry the sentence. */
function OverrideMark() {
  return (
    <span
      aria-hidden="true"
      className="flex-none self-start pl-0.5 font-mono text-micro leading-none text-accent"
    >
      *
    </span>
  );
}

export function ProgramCard({
  program,
  devices,
  connectedIds,
}: {
  program: RoutedProgram;
  /** The rack's plug targets, carrier's playback half already filtered out. */
  devices: AudioDevice[];
  /** Devices every selected programme already follows — the picker's
   *  "already plugged" rows. */
  connectedIds: Set<string>;
}) {
  const { t } = useTranslation();
  const devicesById = useMemo(
    () => new Map(devices.map((device) => [device.id, device])),
    [devices],
  );
  const feeds = useRouterStore((s) => s.feeds);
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

  const feedCount = feeds[program.pid]?.length ?? 0;
  const routeLength = program.deviceIds.length;

  // A row that was not here last render has just landed: each flashes once.
  // A plug acts on the whole selection, so one gesture can land rows on
  // several cards — the report belongs to every row it landed, not only the
  // first. The first pass records without flashing, so entering this view —
  // or the whole window — does not light every existing route up like a
  // panel test.
  const [landed, setLanded] = useState<Set<string>>(() => new Set());
  const knownDevices = useRef<Set<string> | null>(null);
  useEffect(() => {
    const prev = knownDevices.current;
    const next = new Set(program.deviceIds);
    knownDevices.current = next;
    if (prev === null) return;
    const fresh = program.deviceIds.filter((id) => !prev.has(id));
    if (fresh.length > 0) setLanded((standing) => new Set([...standing, ...fresh]));
  }, [program.deviceIds]);

  return (
    <section data-program-card={program.exe} className="cc plate overflow-hidden rounded-card">
      {/* The programme's own line: who this card is the story of. A gone
          holder keeps its card — the route is live, the pid is the only name
          left, and the figures below become readings. */}
      <div className="head-wash groove-b flex h-11 items-center gap-2 pl-3 pr-2">
        <ProcessIcon exeName={program.exe} name={program.name} size={16} />
        <span className="min-w-0 truncate text-sm font-medium text-text-primary">
          {program.name}
        </span>
        {program.gone && (
          <span className="flex-none font-mono text-micro tabular-nums text-text-muted">
            PID {program.pid}
          </span>
        )}
        {feedCount > 0 && (
          // The count, not the wires: a feed's wire lives in the inputs group
          // it lands on — one relationship, one place on the rack.
          <span className="ml-auto flex-none text-xs text-text-muted">
            {t('rail.feedsCount', { n: feedCount })}
          </span>
        )}
      </div>

      {program.deviceIds.map((deviceId, index) => {
        // The row names the device the figures act on; a device that has left
        // the list keeps its row — the route is still live — and says so
        // instead of a GUID.
        const device = devicesById.get(deviceId);
        const deviceName = device?.name ?? t('rack.deviceGone');
        const isMain = index === 0;
        // The route-level tunings key on the exe the route was applied under;
        // a gone programme can no longer name its values, so the tunings fall
        // back to the device's own — dimmed and inert, readings not controls.
        const routeKey = program.gone ? null : `${program.exe.toLowerCase()}|${deviceId}`;
        const delay =
          (routeKey !== null ? routeDelays[routeKey] : undefined) ?? deviceDelays[deviceId] ?? 0;
        const share =
          (routeKey !== null ? routeVolumes[routeKey] : undefined) ??
          deviceVolumes[deviceId] ??
          100;
        const delayRoute = routeKey !== null && routeDelays[routeKey] !== undefined;
        const shareRoute = routeKey !== null && routeVolumes[routeKey] !== undefined;
        const latencyMs = device === undefined ? undefined : deviceLatencyMs[deviceId];
        return (
          <div
            key={deviceId}
            data-pair={`${deviceId}:${program.exe}`}
            className="relative border-t border-line"
          >
            <div className={`${ROUTE_GRID} h-12`}>
              {/* The role socket: lit for the output Windows plays directly,
                  open for a copy — and a copy's socket is the make-main
                  button, the ⇄ saying so before its title is read. At rest it
                  wears the copy's own identity colour (the steel blue every
                  copy signal carries); hover and focus still turn the accent —
                  interaction semantics belong to the accent alone. */}
              <span className="flex justify-center">
                {isMain ? (
                  <span className="jack jack-lit" title={t('rack.roleMainTitle')}>
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
                  </span>
                ) : (
                  <button
                    type="button"
                    data-make-main={deviceId}
                    onClick={() => void makeMain(program.pid, deviceId)}
                    title={t('rack.makeMainTitle')}
                    aria-label={t('rack.makeMainAria', {
                      process: program.name,
                      device: deviceName,
                    })}
                    className="hit jack pressable border-type-mirror/50 text-type-mirror outline-none hover:border-accent/80 hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    <svg
                      width="11"
                      height="11"
                      viewBox="0 0 12 12"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M2.5 4.5h6.5" />
                      <path d="m7 2.5 2 2-2 2" />
                      <path d="M9.5 7.5H3" />
                      <path d="m5 5.5-2 2 2 2" />
                    </svg>
                  </button>
                )}
              </span>
              <span className="flex min-w-0 items-center gap-2 pl-3">
                <DeviceGlyph name={deviceName} className="text-text-muted" />
                <span className="min-w-0 truncate text-sm text-text-primary">{deviceName}</span>
                {/* The row belongs to the programme whose card names it, but a
                    screen reader that has tabbed into the row is one level
                    deep — the exe rides along invisibly so the row names both
                    ends of the pair it acts on. */}
                <span className="sr-only">{program.exe}</span>
                {routeLength > 1 && isMain && (
                  // One word for the seat, printed once per card where a scan
                  // can find it: the lit socket says the same thing to the
                  // eye that has already learned it; the word says it to
                  // everybody else.
                  <span className="flex-none rounded-full border border-[rgb(var(--accent-rgb)/0.35)] bg-[rgb(var(--accent-rgb)/0.08)] px-1.5 py-px font-mono text-micro uppercase tracking-[0.14em] text-accent">
                    {t('rack.mainBadge')}
                  </span>
                )}
              </span>

              {isMain ? (
                // The seat is played by Windows itself, so it has no delay and
                // no share — but its session volume is still ours to set. The
                // column header has already said "volume"; the figure needs no
                // second label of its own.
                <span
                  className="col-span-2 flex items-center justify-end pr-1"
                  data-row-value="primary"
                  inert={program.gone}
                >
                  <ScrubReadout
                    value={primaryVolumes[program.exe] ?? PRIMARY_VOLUME_MAX}
                    min={PRIMARY_VOLUME_MIN}
                    max={PRIMARY_VOLUME_MAX}
                    step={5}
                    format={(v) => String(v)}
                    unit="%"
                    label={t('primaryVolume.hint')}
                    hint={t('sourceLevel.hint', { step: '5%' })}
                    neutral={
                      (primaryVolumes[program.exe] ?? PRIMARY_VOLUME_MAX) === PRIMARY_VOLUME_MAX
                    }
                    dim={program.gone}
                    onCommit={(next) => {
                      if (program.gone) return;
                      void setPrimaryVolume(program.exe, next);
                    }}
                  />
                </span>
              ) : (
                routeLength > 1 && (
                  <>
                    <span
                      className="flex justify-end pr-1"
                      data-row-value="delay"
                      inert={program.gone}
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
                        dim={program.gone}
                        onCommit={(next) => {
                          if (program.gone) return;
                          void setRouteDelay(program.exe, deviceId, clampDelay(next));
                        }}
                      />
                      {delayRoute && <OverrideMark />}
                    </span>
                    <span
                      className="flex flex-col items-end justify-center gap-1 pr-1"
                      data-row-value="share"
                      inert={program.gone}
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
                          dim={program.gone}
                          onCommit={(next) => {
                            if (program.gone) return;
                            void setRouteVolume(program.exe, deviceId, next);
                          }}
                        />
                        {shareRoute && <OverrideMark />}
                      </span>
                      {/* The share's own gauge: a setting drawn as the
                          setting, wearing the layer's colour (accent = this
                          route's own override, muted ink = the device's).
                          The unfilled track stays a touch stronger than a
                          whisper — at 0.18 it all but vanished against the
                          card. */}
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

              {/* The way out, on the row. The programme's only device: pulling
                  it takes the whole route down, so it wears the ✕ a stop wears
                  and asks first — everywhere else one click unplugs, undo on
                  the toast. */}
              {routeLength > 1 ? (
                <span className="flex items-center justify-end pr-2">
                  <button
                    type="button"
                    data-unplug={deviceId}
                    onClick={() => void unplugDevice(program.pid, deviceId)}
                    title={t('rack.unplugTitle', { process: program.name, device: deviceName })}
                    aria-label={t('rack.unplugAria', {
                      process: program.name,
                      device: deviceName,
                    })}
                    className="pressable rounded-seg px-1 py-0.5 text-xs text-text-muted outline-none hover:bg-surface-hover hover:text-error focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    {t('rack.unplug')}
                  </button>
                </span>
              ) : (
                <span className="flex items-center justify-center" data-unplug={deviceId}>
                  {/* The glyph has to be passed, not assumed: an icon variant
                      without one renders a hollow circle — the route's only
                      way out, invisible. The rail's stop button wears the
                      same ✕. */}
                  <ConfirmButton
                    variant="icon"
                    label={t('rail.stopRoute')}
                    confirmLabel={t('rail.stopRouteConfirm')}
                    onConfirm={() => void unplugDevice(program.pid, deviceId)}
                    icon={
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 10 10"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        aria-hidden="true"
                      >
                        <line x1="1" y1="1" x2="9" y2="9" />
                        <line x1="9" y1="1" x2="1" y2="9" />
                      </svg>
                    }
                  />
                </span>
              )}
            </div>
            {landed.has(deviceId) && (
              // The one-shot arrival report: a breath of the accent colour,
              // fading where the row now stands. It is not a loop — it fires
              // once, says "this landed", and unmounts.
              <motion.span
                key={`landed-${deviceId}`}
                aria-hidden="true"
                initial={{ opacity: 1 }}
                animate={{ opacity: 0 }}
                transition={FADE}
                onAnimationComplete={() =>
                  setLanded((standing) => {
                    const rest = new Set(standing);
                    rest.delete(deviceId);
                    return rest;
                  })
                }
                transformTemplate={MAIN_THREAD_TRANSFORM}
                className="pointer-events-none absolute inset-0 bg-[rgb(var(--accent-rgb)/0.13)]"
              />
            )}
          </div>
        );
      })}

      {program.isSubject && devices.length > routeLength && (
        // The selected programme's way to one more device — the only place a
        // card carries a plug, and it works on the selection like every
        // socket does. A card that already holds every target has no row:
        // an invitation to do nothing is not an invitation.
        <AddOutput devices={devices} connectedIds={connectedIds} />
      )}
    </section>
  );
}
