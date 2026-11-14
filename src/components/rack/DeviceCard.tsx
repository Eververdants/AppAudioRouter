import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { DELAY_MAX_MS, clampDelay, formatStep } from '@/lib/delay';
import { PRIMARY_VOLUME_MAX, PRIMARY_VOLUME_MIN, type AudioDevice } from '@/lib/types';
import { FADE, MAIN_THREAD_TRANSFORM } from '@/lib/motion';
import { ROUTE_GRID } from './grid';
import { PlugJack } from './PlugJack';
import { useRouterStore } from '@/stores/routerStore';

/** One (device, program) pair: a program plugged into this device. */
interface Pair {
  pid: number;
  exe: string;
  name: string;
  /** The route's holding process has no session any more — the name and icon
   *  fall back to the pid, and the pair stays actionable (its route is live). */
  gone: boolean;
  isMain: boolean;
  routeLength: number;
}

/**
 * One device of the rack, as a card on the ink ground.
 *
 * A device with something plugged into it is a `.plate` card: the band carries
 * its name, its measured latency and its plug socket, and its programs are rows
 * beneath it — all on the one column grid, so the delay and volume figures land
 * at the same x on every card the way printed columns do. A row that has just
 * landed flashes once and then rests: the route has been reported, and no
 * standing light is spent on it.
 */
export function DeviceCard({ device }: { device: AudioDevice }) {
  const { t } = useTranslation();
  const routedPids = useRouterStore((s) => s.routedPids);
  const sessions = useRouterStore((s) => s.sessions);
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

  const pairs = useMemo<Pair[]>(() => {
    const out: Pair[] = [];
    for (const [pidStr, ids] of Object.entries(routedPids)) {
      if (!ids.includes(device.id)) continue;
      const pid = Number(pidStr);
      const session = sessions.find((s) => s.pid === pid);
      out.push({
        pid,
        exe: session?.exe_name ?? `PID ${pid}`,
        name: session?.display_name ?? session?.exe_name ?? `PID ${pid}`,
        gone: session === undefined,
        isMain: ids[0] === device.id,
        routeLength: ids.length,
      });
    }
    // The main output leads; the rest keep their enumeration order.
    return out.sort((a, b) => Number(b.isMain) - Number(a.isMain));
  }, [routedPids, sessions, device.id]);

  // Pairs that were not here last render have just landed: each flashes once.
  // A plug acts on the whole selection, so one gesture can land several rows at
  // once — the report belongs to every row it landed, not only the first. The
  // first pass records without flashing, so entering this view — or the whole
  // window — does not light every existing route up like a panel test.
  const [landed, setLanded] = useState<Set<number>>(() => new Set());
  const knownPids = useRef<Set<number> | null>(null);
  useEffect(() => {
    const prev = knownPids.current;
    const next = new Set(pairs.map((p) => p.pid));
    knownPids.current = next;
    if (prev === null) return;
    const fresh = pairs.filter((p) => !prev.has(p.pid)).map((p) => p.pid);
    if (fresh.length > 0) setLanded((standing) => new Set([...standing, ...fresh]));
  }, [pairs]);
  const latencyMs = deviceLatencyMs[device.id];

  return (
    <section data-device-card={device.id} className="cc plate overflow-hidden rounded-card">
      {/* The device's own line: name, format and measured latency printed on
          the band, the plug socket at the trailing edge where a hand lands
          last. */}
      <div className={`${ROUTE_GRID} head-wash h-11`}>
        <span />
        <span className="flex min-w-0 items-center gap-2 pl-3">
          <span className="truncate text-sm font-medium text-text-primary">{device.name}</span>
          {device.caps && <span className="engrave truncate">{device.caps.label}</span>}
          {latencyMs !== undefined && (
            <span
              title={t('deviceLatency.reading', { ms: latencyMs })}
              className="flex-none font-mono text-micro tabular-nums text-text-muted"
            >
              {latencyMs}ms
            </span>
          )}
        </span>
        <span />
        <span />
        <span className="flex justify-end pr-2">
          <PlugJack deviceId={device.id} />
        </span>
      </div>

      {pairs.map((pair) => {
        // The route-level tunings key on the exe the route was applied under;
        // a pair whose program left the list keeps its live route but can no
        // longer name its values, so the tunings fall back to the device's own.
        // Its figures are then readings, not controls: there is no exe left to
        // write under, and a number that springs back on release says nothing.
        // They are dimmed and inert, the same gone state the row's `PID` tag
        // already prints.
        const routeKey = pair.gone ? null : `${pair.exe.toLowerCase()}|${device.id}`;
        const delay =
          (routeKey !== null ? routeDelays[routeKey] : undefined) ?? deviceDelays[device.id] ?? 0;
        const share =
          (routeKey !== null ? routeVolumes[routeKey] : undefined) ??
          deviceVolumes[device.id] ??
          100;
        const delayRoute = routeKey !== null && routeDelays[routeKey] !== undefined;
        const shareRoute = routeKey !== null && routeVolumes[routeKey] !== undefined;
        return (
          <div
            key={pair.pid}
            data-pair={`${device.id}:${pair.exe}`}
            className="relative border-t border-line"
          >
            <div className={`${ROUTE_GRID} h-12`}>
              {/* The role socket: lit for the output Windows plays directly,
                  open for a copy — and a copy's socket is the make-main button. */}
              <span className="flex justify-center">
                {pair.isMain ? (
                  <span className="jack jack-lit" title={t('rack.roleMainTitle')}>
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
                  </span>
                ) : (
                  <button
                    type="button"
                    data-make-main={device.id}
                    onClick={() => void makeMain(pair.pid, device.id)}
                    title={t('rack.makeMainTitle')}
                    aria-label={t('rack.makeMainAria', {
                      process: pair.name,
                      device: device.name,
                    })}
                    className="hit jack pressable hover:border-accent/70"
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-text-muted/40"
                    />
                  </button>
                )}
              </span>
              <span className="flex min-w-0 items-center gap-2 pl-3">
                <ProcessIcon exeName={pair.exe} name={pair.name} size={16} />
                <span className="min-w-0 truncate text-sm text-text-primary">{pair.name}</span>
                {pair.routeLength > 1 && pair.isMain && (
                  // One word for the seat, printed once per card where a scan
                  // can find it: the lit socket says the same thing to the
                  // eye that has already learned it; the word says it to
                  // everybody else.
                  <span className="flex-none rounded-full border border-[rgb(var(--accent-rgb)/0.35)] bg-[rgb(var(--accent-rgb)/0.08)] px-1.5 py-px font-mono text-micro uppercase tracking-[0.14em] text-accent">
                    {t('rack.mainBadge')}
                  </span>
                )}
                {pair.gone && (
                  <span className="flex-none font-mono text-micro tabular-nums text-text-muted">
                    PID {pair.pid}
                  </span>
                )}
              </span>

              {pair.isMain ? (
                // The seat is played by Windows itself, so it has no delay and
                // no share — but its session volume is still ours to set. The
                // column header has already said "volume"; the figure needs no
                // second label of its own.
                <span
                  className="col-span-2 flex items-center justify-end pr-1"
                  data-row-value="primary"
                  inert={pair.gone}
                >
                  <ScrubReadout
                    value={primaryVolumes[pair.exe] ?? PRIMARY_VOLUME_MAX}
                    min={PRIMARY_VOLUME_MIN}
                    max={PRIMARY_VOLUME_MAX}
                    step={5}
                    format={(v) => String(v)}
                    unit="%"
                    label={t('primaryVolume.hint')}
                    hint={t('sourceLevel.hint', { step: '5%' })}
                    neutral={
                      (primaryVolumes[pair.exe] ?? PRIMARY_VOLUME_MAX) === PRIMARY_VOLUME_MAX
                    }
                    dim={pair.gone}
                    onCommit={(next) => {
                      if (pair.gone) return;
                      void setPrimaryVolume(pair.exe, next);
                    }}
                  />
                </span>
              ) : (
                pair.routeLength > 1 && (
                  <>
                    <span
                      className="flex justify-end pr-1"
                      data-row-value="delay"
                      inert={pair.gone}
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
                        label={t('deviceDelay.valueLabel', { device: device.name })}
                        hint={
                          latencyMs !== undefined
                            ? `${t('deviceLatency.reading', { ms: latencyMs })} · ${t('sourceLevel.hint', { step: formatStep(delayStepMs) })}`
                            : t('sourceLevel.hint', { step: formatStep(delayStepMs) })
                        }
                        neutral={!delayRoute}
                        dim={pair.gone}
                        onCommit={(next) => {
                          if (pair.gone) return;
                          void setRouteDelay(pair.exe, device.id, clampDelay(next));
                        }}
                      />
                    </span>
                    <span
                      className="flex justify-end pr-1"
                      data-row-value="share"
                      inert={pair.gone}
                    >
                      <ScrubReadout
                        value={share}
                        min={0}
                        max={100}
                        step={5}
                        format={(v) => String(v)}
                        unit="%"
                        label={t('deviceVolume.valueLabel', { device: device.name })}
                        hint={t('sourceLevel.hint', { step: '5%' })}
                        neutral={!shareRoute}
                        dim={pair.gone}
                        onCommit={(next) => {
                          if (pair.gone) return;
                          void setRouteVolume(pair.exe, device.id, next);
                        }}
                      />
                    </span>
                  </>
                )
              )}

              {/* The way out, on the pair's row. The program's only device: pulling
                  it takes the whole route down, so it wears the ✕ a stop wears and
                  asks first — everywhere else one click unplugs, undo on the toast. */}
              {pair.routeLength > 1 ? (
                <span className="flex items-center justify-end pr-2">
                  <button
                    type="button"
                    data-unplug={device.id}
                    onClick={() => void unplugDevice(pair.pid, device.id)}
                    title={t('rack.unplugTitle', { process: pair.name, device: device.name })}
                    aria-label={t('rack.unplugAria', {
                      process: pair.name,
                      device: device.name,
                    })}
                    className="pressable rounded-seg px-1 py-0.5 text-xs text-text-muted outline-none hover:bg-surface-hover hover:text-error focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    {t('rack.unplug')}
                  </button>
                </span>
              ) : (
                <span className="flex items-center justify-center" data-unplug={device.id}>
                  <ConfirmButton
                    variant="icon"
                    label={t('rail.stopRoute')}
                    confirmLabel={t('rail.stopRouteConfirm')}
                    onConfirm={() => void unplugDevice(pair.pid, device.id)}
                  />
                </span>
              )}
            </div>
            {landed.has(pair.pid) && (
              // The one-shot arrival report: a breath of the accent colour,
              // fading where the pair now stands. It is not a loop — it fires
              // once, says "this landed", and unmounts.
              <motion.span
                key={`landed-${pair.pid}`}
                aria-hidden="true"
                initial={{ opacity: 1 }}
                animate={{ opacity: 0 }}
                transition={FADE}
                onAnimationComplete={() =>
                  setLanded((standing) => {
                    const rest = new Set(standing);
                    rest.delete(pair.pid);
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
    </section>
  );
}
