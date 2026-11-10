import { useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { AddDestinationPicker } from '@/components/routing/PickerMenu';
import { useFeedCandidates } from '@/components/routing/useFeedCandidates';
import { useFeedPlan } from '@/components/routing/useFeedPlan';
import { usePickers } from '@/components/routing/usePickers';
import { ScrubReadout } from '@/components/ui/ScrubReadout';
import { useProgramRoutes } from '@/hooks/useProgramRoutes';
import { DELAY_MAX_MS, clampDelay, formatStep } from '@/lib/delay';
import { alreadyApplied, effectiveFallback } from '@/lib/routing';
import { heardDevices } from '@/lib/routes';
import {
  PRIMARY_VOLUME_MAX,
  PRIMARY_VOLUME_MIN,
  SOURCE_LEVEL_MAX,
  type AudioDevice,
  type AudioSession,
} from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/** 100 is the audio as the program produced it — the middle of the range, not
 *  its top, so the bar has a notch at the centre rather than at the end. */
const SOURCE_NEUTRAL = 100;

/** Columns: order, name, delay, share, remove. The header and every row share
 *  this one string, so a number cannot drift out from under its heading. */
const GRID = 'grid grid-cols-[34px_minmax(0,1fr)_96px_84px_26px] items-center gap-0';
const PAD = 'px-[34px]';

/** A row of one of the table's groups: the small caps line that separates
 *  "assigned" from "available" without a heading above it. */
function Group({ label, count }: { label: string; count?: number }) {
  return (
    <div
      className={`${PAD} head-wash flex h-7 items-center gap-2 text-[9px] font-medium uppercase tracking-[0.16em] text-text-muted`}
    >
      {label}
      {count !== undefined && (
        <span className="font-mono tracking-normal text-text-muted/70">{count}</span>
      )}
    </div>
  );
}

/**
 * The routing table: one programme's outputs, as a panel of rows.
 *
 * This replaces the node board. The board drew a route as a wire because a wire
 * says "flow" better than a list does — but a route here is always one source
 * and a handful of sinks, and drawing that costs a 700 px canvas to express
 * four rows. A panel says the same thing in the width it needs, and spends the
 * room it saves on the numbers: delay, share, and which of them is the seat.
 *
 * What the board got right and this keeps: 01 is always the output Windows
 * plays itself, the plan is a proposal until the hub — here the apply button —
 * lands it, and a programme's route is one screen rather than a summary beside
 * it. What it drops is the wire, and with it the idea that a layout has to
 * animate to be understood.
 */
export function OutputTable() {
  const { t } = useTranslation();
  const devices = useRouterStore((s) => s.devices);
  const sessions = useRouterStore((s) => s.sessions);
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const drawn = useRouterStore((s) => s.selectedDeviceIds);
  const defaultDeviceId = useRouterStore((s) => s.defaultDeviceId);
  const routesByPid = useProgramRoutes();
  const deviceDelays = useRouterStore((s) => s.deviceDelays);
  const deviceVolumes = useRouterStore((s) => s.deviceVolumes);
  const routeDelays = useRouterStore((s) => s.routeDelays);
  const routeVolumes = useRouterStore((s) => s.routeVolumes);
  const delayStepMs = useRouterStore((s) => s.delayStepMs);
  const deviceLatencyMs = useRouterStore((s) => s.deviceLatencyMs);
  const primaryVolumes = useRouterStore((s) => s.primaryVolumes);
  const setPrimaryVolume = useRouterStore((s) => s.setPrimaryVolume);
  const sourceVolumes = useRouterStore((s) => s.sourceVolumes);
  const setSourceVolume = useRouterStore((s) => s.setSourceVolume);
  const setRouteDelayValue = useRouterStore((s) => s.setRouteDelayValue);
  const setRouteVolume = useRouterStore((s) => s.setRouteVolume);
  const applying = useRouterStore((s) => s.applying);
  const applyRoute = useRouterStore((s) => s.applyRoute);
  const toggleDeviceSelection = useRouterStore((s) => s.toggleDeviceSelection);
  const appendDeviceTarget = useRouterStore((s) => s.appendDeviceTarget);
  const setPrimaryDevice = useRouterStore((s) => s.setPrimaryDevice);
  const promoteDevice = useRouterStore((s) => s.promoteDevice);
  const selectedFeedPids = useRouterStore((s) => s.selectedFeedPids);
  const appendFeedTarget = useRouterStore((s) => s.appendFeedTarget);
  const dropFeedTarget = useRouterStore((s) => s.dropFeedTarget);
  const feedCarrier = useRouterStore((s) => s.feedCarrier);
  const feedTapFailures = useRouterStore((s) => s.feedTapFailures);
  const windowApps = useRouterStore((s) => s.windowApps);
  const loadWindowApps = useRouterStore((s) => s.loadWindowApps);
  const feeds = useRouterStore((s) => s.feeds);
  const osLoopback = useRouterStore((s) => s.osLoopback);
  const osRouting = useRouterStore((s) => s.osRouting);

  const [addLeft, setAddLeft] = useState(24);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const {
    pickerOpen,
    setPickerOpen,
    feedQuery,
    setFeedQuery,
    feedSearchRef,
    pickerReturnRef,
    addMenuRef,
    closePicker,
  } = usePickers();

  // The pickers' focus contract hands the caret back to whatever opened them;
  // the hook types that host as a generic element, and this one is a button.
  const returnRef = pickerReturnRef as unknown as RefObject<HTMLButtonElement | null>;

  const pid = selectedPids[0];
  const session = sessions.find((s) => s.pid === pid);
  const name = session?.display_name ?? session?.exe_name ?? '';
  const exe = session?.exe_name;
  // Sounding is per executable, not per process: the sibling rendering the audio
  // is often not the one the list showed first.
  const soundingExes = useRouterStore((s) => s.soundingExes);
  const playing =
    exe !== undefined ? soundingExes[exe.toLowerCase()] === true : (session?.playing ?? false);

  const { landedFeedPids, landedFeedSet, planFeedStates } = useFeedPlan({
    pid,
    exe: exe ?? '',
    sessions,
    windowApps,
    feeds,
    selectedFeedPids,
    feedCarrier,
    feedTapFailures,
  });

  const feedCandidates = useFeedCandidates({
    sessions,
    windowApps,
    pid,
    session,
    planFeedSessions: selectedFeedPids
      .map((p) => sessions.find((s) => s.pid === p))
      .filter((s): s is AudioSession => s !== undefined),
    feedQuery,
  });

  // What an unrouted programme plays through right now: the endpoint its own
  // session is on — a program with its own device menu never writes the per-app
  // assignment, so the system default is a guess — and the default only when
  // there is no session to ask. Asked per process: a multi-selection can hold
  // programmes playing on different devices, and one shared answer would call
  // half of them settled when they are not.
  const fallbackOf = (processId: number): string[] => {
    const [first] = heardDevices(sessions, devices, processId);
    return first !== undefined ? [first] : effectiveFallback(defaultDeviceId, devices);
  };
  // A feed is a destination too: a plan that stages only one is still a
  // proposal, and the same press lands it with the devices beside it.
  const feedsAnswered =
    landedFeedPids.length === selectedFeedPids.length &&
    selectedFeedPids.every((target) => landedFeedSet.has(target));
  const answered = alreadyApplied(drawn, selectedPids, routesByPid, fallbackOf) && feedsAnswered;
  const canApply = pid !== undefined && drawn.length > 0 && !answered && !applying;

  const primaryId = drawn[0];
  const assigned = drawn
    .map((id) => devices.find((d) => d.id === id))
    .filter((d): d is AudioDevice => d !== undefined);
  const available = devices.filter((d) => !drawn.includes(d.id) && d.id !== feedCarrier.render);

  const routeKey = (deviceId: string): string | null =>
    exe === undefined ? null : `${exe.toLowerCase()}|${deviceId}`;

  const delayOf = (deviceId: string): number => {
    const key = routeKey(deviceId);
    return (key !== null ? routeDelays[key] : undefined) ?? deviceDelays[deviceId] ?? 0;
  };
  const shareOf = (deviceId: string): number => {
    const key = routeKey(deviceId);
    return (key !== null ? routeVolumes[key] : undefined) ?? deviceVolumes[deviceId] ?? 100;
  };

  const gain = exe !== undefined ? (sourceVolumes[exe] ?? SOURCE_NEUTRAL) : SOURCE_NEUTRAL;

  /** Every device the plan reaches, joined the way the board always joined
   *  them: the heading's accessible name is the whole answer, not just the
   *  seat. */
  const targets = drawn
    .map((id) => devices.find((d) => d.id === id)?.name ?? t('stage.deviceGone'))
    .join(' + ');
  const headingAria = canApply
    ? selectedPids.length > 1
      ? t('stage.applyAriaMany', { n: selectedPids.length, device: targets })
      : t('stage.applyAriaOne', { process: name, device: targets })
    : t('stage.hubAria', {
        process: name,
        device: targets === '' ? t('stage.groupPrimaryEmpty') : targets,
      });

  /** A device row. The seat keeps its order number; a copy's number is the door
   *  to the seat (click it and the two swap), which is the only reassignment a
   *  table this small needs. */
  const deviceRow = (device: AudioDevice, index: number) => {
    const seat = index === 0;
    const key = routeKey(device.id);
    const delay = delayOf(device.id);
    const share = shareOf(device.id);
    const delayRoute = key !== null && routeDelays[key] !== undefined;
    const shareRoute = key !== null && routeVolumes[key] !== undefined;

    return (
      <div
        key={device.id}
        data-device-row={device.id}
        className={`${GRID} ${PAD} groove-b relative h-[62px] hover:bg-[var(--surface-hover)] ${
          seat ? 'bg-accent/[0.035]' : ''
        }`}
      >
        {seat && (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-[2px] bg-accent shadow-[0_0_10px_rgba(255,122,47,0.45)]"
          />
        )}
        {seat ? (
          <span className="font-mono text-[10px] tracking-[0.04em] text-accent">01</span>
        ) : (
          <button
            type="button"
            onClick={() => promoteDevice(device.id)}
            title={t('stage.promoteTitle')}
            aria-label={t('stage.promote')}
            className="pressable h-5 w-6 rounded-[3px] text-left font-mono text-[10px] tracking-[0.04em] text-text-muted hover:bg-[var(--surface-hover)] hover:text-accent"
          >
            {String(index + 1).padStart(2, '0')}
          </button>
        )}

        <span className="min-w-0">
          <span className="block truncate text-[13.5px] text-text-primary">{device.name}</span>
          <span className="mt-1 block truncate font-mono text-[9.5px] tracking-[0.03em] text-text-muted">
            {seat ? t('stage.main') : t('stage.copy')}
            {device.caps ? ` · ${device.caps.label}` : ''}
          </span>
        </span>

        {seat ? (
          // The seat is played by Windows itself, so it has no delay and no
          // share — but its session volume is still ours to set, and that is
          // the one lever the row keeps.
          <span className="col-span-3 flex items-center justify-end gap-3" data-row-value="primary">
            <span className="font-mono text-[9px] uppercase tracking-[0.13em] text-text-muted/70">
              {t('table.programVolume')}
            </span>
            <ScrubReadout
              value={primaryVolumes[exe ?? ''] ?? 100}
              min={PRIMARY_VOLUME_MIN}
              max={PRIMARY_VOLUME_MAX}
              step={5}
              format={(v) => String(v)}
              unit="%"
              label={t('primaryVolume.hint')}
              hint={t('sourceLevel.hint', { step: '5%' })}
              neutral={(primaryVolumes[exe ?? ''] ?? 100) === 100}
              onCommit={(next) => {
                if (exe === undefined) return;
                void setPrimaryVolume(exe, next);
              }}
            />
          </span>
        ) : (
          <>
            <span
              className="flex justify-end"
              data-row-value="delay"
              title={
                deviceLatencyMs[device.id] !== undefined
                  ? t('deviceLatency.reading', { ms: deviceLatencyMs[device.id] })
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
                  deviceLatencyMs[device.id] !== undefined
                    ? `${t('deviceLatency.reading', { ms: deviceLatencyMs[device.id] })} · ${t('sourceLevel.hint', { step: formatStep(delayStepMs) })}`
                    : t('sourceLevel.hint', { step: formatStep(delayStepMs) })
                }
                neutral={!delayRoute}
                onCommit={(next) => {
                  if (exe === undefined) return;
                  void setRouteDelayValue(exe, device.id, clampDelay(next));
                }}
              />
            </span>
            <span className="flex justify-end" data-row-value="share">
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
                onCommit={(next) => {
                  if (exe === undefined) return;
                  void setRouteVolume(exe, device.id, next);
                }}
              />
            </span>
          </>
        )}

        {seat ? (
          // The seat has no way out: a route whose sound goes nowhere is not a
          // state this app offers, and the last device is the seat.
          <span />
        ) : (
          <button
            type="button"
            onClick={() => toggleDeviceSelection(device.id)}
            title={t('stage.removeTarget')}
            aria-label={t('stage.removeTarget')}
            className="pressable grid h-5 w-5 place-items-center rounded-[3px] text-[9px] text-text-muted/40 transition-colors hover:bg-[var(--surface-hover)] hover:text-text-primary"
          >
            ✕
          </button>
        )}
      </div>
    );
  };

  return (
    <div
      ref={wrapRef}
      data-output-table
      className="relative flex min-h-0 flex-1 flex-col bg-surface-sunken"
    >
      {/* the source, as a heading rather than a card: this page is one
          programme's panel, and the panel's own top line is its title */}
      <header
        aria-label={headingAria}
        className={`${PAD} groove-b flex h-[114px] flex-none items-center gap-9`}
      >
        <div className="min-w-0">
          <h1 className="truncate font-mono text-[26px] leading-none tracking-[0.1em] text-text-primary">
            {name || t('table.pickProgram')}
          </h1>
          <div className="mt-2.5 font-mono text-[9.5px] tracking-[0.05em] text-text-muted">
            {exe ? `${exe} · PID ${pid ?? '—'}` : '—'}
          </div>
        </div>

        <div className="flex w-[300px] flex-none flex-col gap-2.5">
          <div className="flex h-3 items-stretch gap-[2px]">
            {Array.from({ length: 26 }, (_, i) => {
              const on = (i + 1) / 26 <= gain / SOURCE_LEVEL_MAX;
              const notch = i === 12;
              return (
                <i
                  key={i}
                  className={`flex-1 rounded-[1px] ${
                    on ? 'bg-accent/90' : notch ? 'bg-text-muted/30' : 'bg-text-muted/15'
                  }`}
                />
              );
            })}
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] tracking-[0.12em] text-text-muted">
              {t('table.sourceGain')}
            </span>
            <ScrubReadout
              value={gain}
              min={0}
              max={SOURCE_LEVEL_MAX}
              step={5}
              format={(v) => String(v)}
              unit="%"
              label={t('sourceLevel.valueLabel', { process: name || exe || '' })}
              hint={t('sourceLevel.hint', { step: '5%' })}
              neutral={gain === SOURCE_NEUTRAL}
              onCommit={(next) => {
                if (exe === undefined) return;
                void setSourceVolume(exe, next);
              }}
            />
          </div>
        </div>

        <div className="ml-auto flex flex-none flex-col items-end gap-2.5">
          <span className="flex items-center gap-1.5 text-[11.5px] text-text-secondary">
            <i
              aria-hidden="true"
              className={`h-1 w-1 rounded-full ${
                playing ? 'bg-accent shadow-[0_0_7px_rgba(255,122,47,0.8)]' : 'bg-text-muted/40'
              }`}
            />
            {playing ? t('stage.sounding') : t('stage.quiet')}
          </span>
          <span className="font-mono text-[9.5px] tracking-[0.08em] text-text-muted">
            {drawn.length} {t('table.assigned')} · {planFeedStates.length} {t('table.sendInto')}
          </span>
          {canApply && (
            <button
              type="button"
              data-apply-route
              onClick={() => void applyRoute()}
              className="pressable mt-1 h-8 rounded-[4px] bg-accent px-4 text-[11.5px] font-medium text-accent-ink"
            >
              {t('stage.applyHint')}
            </button>
          )}
        </div>
      </header>

      <div
        className={`${GRID} ${PAD} groove-b h-7 flex-none text-[9px] font-medium uppercase tracking-[0.16em] text-text-muted`}
      >
        <span>#</span>
        <span>{t('table.output')}</span>
        <span className="text-right">{t('table.delay')}</span>
        <span className="text-right">{t('table.share')}</span>
        <span />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <Group label={t('table.assigned')} count={drawn.length} />
        {assigned.map((device, index) => deviceRow(device, index))}

        {available.length > 0 && (
          <>
            <Group label={t('table.available')} count={available.length} />
            {available.map((device) => (
              <button
                key={device.id}
                type="button"
                data-available-row={device.id}
                onClick={() => appendDeviceTarget(device.id)}
                className={`${GRID} ${PAD} groove-b group/row h-[62px] w-full text-left hover:bg-[var(--surface-hover)]`}
              >
                <span className="font-mono text-[10px] text-text-muted/40">—</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] text-text-secondary">
                    {device.name}
                  </span>
                  <span className="mt-1 block truncate font-mono text-[9.5px] tracking-[0.03em] text-text-muted/70">
                    {device.caps?.label ?? '—'}
                  </span>
                </span>
                <span className="text-right font-mono text-[11px] text-text-muted/40">—</span>
                <span className="text-right font-mono text-[11px] text-text-muted/40">—</span>
                <span className="grid h-5 w-5 place-items-center rounded-[3px] text-[11px] text-text-muted/50 group-hover/row:bg-accent/15 group-hover/row:text-accent">
                  +
                </span>
              </button>
            ))}
          </>
        )}

        {planFeedStates.length > 0 && (
          <>
            <Group label={t('table.sendInto')} count={planFeedStates.length} />
            {planFeedStates.map((feed) => (
              <div
                key={feed.session.pid}
                data-feed-row={feed.session.pid}
                className={`${GRID} ${PAD} groove-b h-[62px]`}
              >
                <span className="font-mono text-[11px] text-text-muted/50">→</span>
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] text-type-feed">
                    {feed.session.display_name ?? feed.session.exe_name}
                  </span>
                  <span className="mt-1 block truncate font-mono text-[9.5px] tracking-[0.03em] text-text-muted">
                    {feed.session.exe_name}
                  </span>
                </span>
                <span className="col-span-2 text-right font-mono text-[9.5px] uppercase tracking-[0.13em] text-text-muted">
                  {!feed.landed || feed.state === 'live'
                    ? t('stage.feedRole')
                    : feed.state === 'suspended'
                      ? t('stage.feedHeld')
                      : t('stage.feedNoCarrier')}
                </span>
                <button
                  type="button"
                  onClick={() => dropFeedTarget(feed.session.pid)}
                  title={t('stage.removeFeed')}
                  aria-label={t('stage.removeFeed')}
                  className="pressable grid h-5 w-5 place-items-center rounded-[3px] text-[9px] text-text-muted/40 hover:bg-[var(--surface-hover)] hover:text-text-primary"
                >
                  ✕
                </button>
              </div>
            ))}
          </>
        )}

        {devices.length === 0 && (
          <div className={`${PAD} py-6 text-[12px] text-text-muted`}>{t('table.empty')}</div>
        )}
      </div>

      <button
        type="button"
        data-add-output
        ref={returnRef}
        onClick={() => {
          const box = wrapRef.current?.getBoundingClientRect();
          if (box) setAddLeft(Math.max(24, Math.min(box.width - 254, 480)));
          void loadWindowApps();
          setPickerOpen((open) => !open);
        }}
        className="flex h-[50px] flex-none items-center gap-2 border-t border-[var(--groove)] px-[34px] text-[9px] font-medium uppercase tracking-[0.16em] text-text-muted hover:bg-accent/[0.05] hover:text-accent"
      >
        <span className="text-[13px] leading-none">+</span>
        {t('table.addOutput')}
      </button>

      <AddDestinationPicker
        pickerOpen={pickerOpen}
        addMenuRef={addMenuRef}
        closePicker={closePicker}
        osLoopback={osLoopback}
        osRouting={osRouting}
        switchableDevices={devices.filter(
          (d) => d.id !== primaryId && (d.id !== feedCarrier.render || drawn.includes(d.id)),
        )}
        addableDevices={available}
        devicePickerEmpty={devices.length === 0 ? t('stage.pickNoDevices') : t('stage.pickNone')}
        feedCandidates={feedCandidates}
        feedQuery={feedQuery}
        setFeedQuery={setFeedQuery}
        feedSearchRef={feedSearchRef}
        pid={pid}
        setPrimaryDevice={setPrimaryDevice}
        appendDeviceTarget={appendDeviceTarget}
        appendFeedTarget={appendFeedTarget}
        addPickerTop={118}
        addPickerCap={420}
        left={addLeft}
      />
    </div>
  );
}

/** Kept for the type above: `copies` is read by the rows' own index, and a
 *  future per-copy control will want it without re-deriving the slice. */
export type OutputTableCopies = readonly string[];
