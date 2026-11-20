import { useTranslation } from 'react-i18next';
import { FeedTargets } from './FeedTargets';
import { PlugJack } from './PlugJack';
import { ProgramCard, type RoutedProgram } from './ProgramCard';
import { ProgramPreview, type PreviewProgram } from './ProgramPreview';
import { ROUTE_GRID } from './grid';
import { SelectionStrip } from './SelectionStrip';
import { heardDevices, programEntryOf } from '@/lib/routes';
import { useRouterStore } from '@/stores/routerStore';
import type { AudioDevice } from '@/lib/types';

/** One row of the stage: a route, or a selected programme that has none yet. */
type StageGroup =
  | { kind: 'route'; key: string; program: RoutedProgram }
  | { kind: 'preview'; key: string; preview: PreviewProgram };

/**
 * The routing page's right column: the stage and its plug shelf.
 *
 * The stage is one surface holding a group per programme of interest: the
 * selection first, then every other routed programme. A selected programme
 * that has no route is not an absence — Windows is already playing it
 * somewhere — so it stands in the same table with the output it is on, marked
 * as the system's own; the first plug is what turns that reading into a route
 * this app owns.
 *
 * The tray beneath is the plug shelf: with nothing selected it lists the
 * unused hardware; with a selection standing, every output the selection could
 * still reach. A selected programme's card carries the same verb one level
 * deeper — its picker aimed at the selection like every socket.
 */
export function DeviceRack() {
  const { t } = useTranslation();
  const devices = useRouterStore((s) => s.devices);
  const sessions = useRouterStore((s) => s.sessions);
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const routedPids = useRouterStore((s) => s.routedPids);
  const defaultDeviceId = useRouterStore((s) => s.defaultDeviceId);
  const feedCarrier = useRouterStore((s) => s.feedCarrier);
  const osLoopback = useRouterStore((s) => s.osLoopback);
  const osRouting = useRouterStore((s) => s.osRouting);
  // The carrier's playback half is a pipe, not an output: it is never a plug
  // target. (The store refuses it too — this filter is what keeps it off screen.)
  const rackDevices = devices.filter((d) => d.id !== feedCarrier.render);

  // One card per routed programme. The holder pid owns the route; the exe
  // names it while a session exists, and the spelled-out pid once it does not
  // — a gone holder keeps its card, because its route is still live.
  const subjectPids = new Set(
    selectedPids.map((pid) => programEntryOf(sessions, routedPids, pid) ?? pid),
  );
  const programs: RoutedProgram[] = Object.entries(routedPids)
    .map(([pidStr, ids]) => {
      const pid = Number(pidStr);
      const session = sessions.find((s) => s.pid === pid);
      const exe = session?.exe_name ?? `PID ${pid}`;
      return {
        pid,
        exe,
        name: session?.display_name ?? session?.exe_name ?? `PID ${pid}`,
        gone: session === undefined,
        deviceIds: [...ids],
        isSubject: subjectPids.has(pid),
      };
    })
    // The selected programmes' cards lead; the rest keep their enumeration
    // order, so cards do not reshuffle among themselves while audio comes
    // and goes.
    .sort((a, b) => Number(b.isSubject) - Number(a.isSubject));

  /**
   * The stage's groups, in the order it reads: the selection first (a
   * programme without a route shows the output it is on now), then every other
   * routed programme in the list's own order.
   *
   * The previews are folded by executable: two selected windows of one
   * programme play to the same place, and the row is that place. A route is
   * keyed by its holder pid, because that is what the group's verbs address.
   */
  const groups: StageGroup[] = [];
  const placedRoutes = new Set<number>();
  const placedPreviews = new Set<string>();
  for (const pid of selectedPids) {
    const holder = programEntryOf(sessions, routedPids, pid);
    if (holder !== undefined) {
      const routed = programs.find((p) => p.pid === holder);
      if (routed !== undefined && !placedRoutes.has(holder)) {
        placedRoutes.add(holder);
        groups.push({
          kind: 'route',
          key: `route-${holder}`,
          program: { ...routed, isSubject: true },
        });
      }
      continue;
    }
    const session = sessions.find((s) => s.pid === pid);
    if (session === undefined || devices.length === 0) continue;
    const exeKey = session.exe_name.toLowerCase();
    if (placedPreviews.has(exeKey)) continue;
    placedPreviews.add(exeKey);
    // Where the sound is now: the endpoint its own sessions name, or the
    // system default when they name none. Only a machine with no outputs at
    // all has neither, and that case shows the no-devices line instead.
    const heard = heardDevices(sessions, devices, session.pid)[0] ?? defaultDeviceId ?? undefined;
    const device = heard === undefined ? undefined : devices.find((d) => d.id === heard);
    groups.push({
      kind: 'preview',
      key: `preview-${exeKey}`,
      preview: {
        exe: session.exe_name,
        name: session.display_name ?? session.exe_name,
        deviceName: device?.name ?? null,
      },
    });
  }
  for (const program of programs) {
    if (placedRoutes.has(program.pid)) continue;
    groups.push({ kind: 'route', key: `route-${program.pid}`, program });
  }

  const routedDeviceIds = new Set(Object.values(routedPids).flat());

  /**
   * Where each selected programme already is: the devices of its route when it
   * has one, and otherwise the endpoint its own sessions name — or the system
   * default, which is where Windows is playing it.
   *
   * The shelf is what the selection could still reach, so a device *every*
   * selected programme is already on gets no chip. A programme without a route
   * is not an empty socket: showing its own output as something to plug into
   * would either land nothing or move it onto the place it already plays.
   */
  const selectionPlaces = selectedPids.map((pid) => {
    const holder = programEntryOf(sessions, routedPids, pid);
    if (holder !== undefined) return routedPids[holder] ?? [];
    const heard = heardDevices(sessions, devices, pid);
    if (heard.length > 0) return heard;
    return defaultDeviceId === null ? [] : [defaultDeviceId];
  });
  const idleDevices: AudioDevice[] =
    selectedPids.length === 0
      ? rackDevices.filter((d) => !routedDeviceIds.has(d.id))
      : rackDevices.filter((d) => !selectionPlaces.every((ids) => ids.includes(d.id)));

  // Devices every selected programme already follows: the picker's honest
  // "already plugged" rows — a press there would land nothing.
  const subjectPrograms = programs.filter((p) => p.isSubject);
  const connectedIds = new Set(
    rackDevices
      .filter(
        (d) =>
          subjectPrograms.length > 0 && subjectPrograms.every((p) => p.deviceIds.includes(d.id)),
      )
      .map((d) => d.id),
  );

  // The plug shelf: the invitation, folded to one control per reachable
  // device — the socket and the name are the whole of it. Its title follows
  // the hand, like its contents.
  const shelf =
    idleDevices.length > 0 ? (
      <div className="pb-1 pt-6">
        <div className="pb-2 text-xs font-medium text-text-muted">
          {selectedPids.length === 0 ? t('rack.outputs') : t('rack.outputsSelected')}
        </div>
        <div className="flex flex-wrap gap-2">
          {idleDevices.map((device) => (
            <section
              key={device.id}
              data-device-card={device.id}
              // The chip itself is not a control — the socket is — so it takes
              // no hover of its own: a bordered block that lights up and does
              // nothing when pressed is a dead affordance.
              className="cc plate flex h-8 items-center gap-2 rounded-ctl pl-3 pr-1"
            >
              <span className="text-xs text-text-secondary">{device.name}</span>
              <PlugJack deviceId={device.id} />
            </section>
          ))}
        </div>
      </div>
    ) : null;

  return (
    <div data-rack className="relative flex min-h-0 flex-1 flex-col">
      {/* The selection, said once for a screen reader. The region persists
          across the change on purpose: a live region that mounts with its text
          is not announced, and the visual cue (a group arriving, a bar
          appearing) is not one every reader receives. */}
      <span className="sr-only" role="status">
        {selectedPids.length > 1
          ? t('rack.selectedMany', { n: selectedPids.length })
          : selectedPids.length === 1
            ? (sessions.find((s) => s.pid === selectedPids[0])?.display_name ??
              sessions.find((s) => s.pid === selectedPids[0])?.exe_name ??
              '')
            : ''}
      </span>
      <SelectionStrip />

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {/* The work column holds a reading measure: on a wide window an
            uncapped column stretches each row's name field across the whole
            width and parks its figures at the far edge — a form, not a rack.
            Everything inside shares one centred column, the way a settings
            surface does. */}
        <div className="mx-auto w-full max-w-[960px]">
          {osLoopback === false && (
            <p className="groove-b py-2 text-xs leading-snug text-text-secondary">
              {t('rack.loopbackNotice')}
            </p>
          )}
          {osRouting === false && (
            <p className="groove-b py-2 text-xs leading-snug text-text-secondary">
              {t('rack.routingNotice')}
            </p>
          )}

          {/* The columns the whole stage answers to: printed once on the
              ground, ahead of the groups, so every figure lands under the same
              heading at the same x — and pinned while the stage scrolls,
              because a column of numbers whose labels have scrolled away is a
              column of unlabeled figures. Only routes have figures; a stage of
              previews alone is a set of readings and needs no legend. */}
          {programs.length > 0 && (
            <div
              className={`${ROUTE_GRID} groove-b sticky top-0 z-10 h-8 bg-bg-primary text-xs font-medium text-text-muted`}
            >
              <span />
              <span className="pl-3">{t('rack.colProgram')}</span>
              <span className="pr-1 text-right" title={t('rack.colDelayHint')}>
                {t('rack.colDelay')}
              </span>
              <span className="pr-1 text-right" title={t('rack.colShareHint')}>
                {t('rack.colShare')}
              </span>
              <span />
            </div>
          )}

          {/* Judged from the whole list, not the rack's half of it: a machine whose
              only output is the carrier's pipe still has a device, and telling it
              Windows reports none would be a lie about the machine. */}
          {devices.length === 0 && (
            <p className="py-4 text-center text-xs text-text-muted">{t('rack.noDevices')}</p>
          )}

          {groups.length > 0 && (
            // One surface for the whole stage, not a card per programme: the
            // groups are the same table read down, and a gap plus a double
            // border between them was four rounded corners saying "another
            // thing" when the reader is still reading one column of figures.
            // The band each group opens with is its separator.
            <section className="cc plate overflow-hidden rounded-card">
              {groups.map((group) =>
                group.kind === 'route' ? (
                  <ProgramCard
                    key={group.key}
                    program={group.program}
                    devices={rackDevices}
                    connectedIds={connectedIds}
                  />
                ) : (
                  <ProgramPreview key={group.key} preview={group.preview} />
                ),
              )}
            </section>
          )}

          {/* With nothing to show there is nothing to name, but a sentence
              telling the reader to pick a programme contradicts a selection
              that already stands — it appears only when there is neither. */}
          {groups.length === 0 && devices.length > 0 && selectedPids.length === 0 && (
            <p className="pt-4 text-xs text-text-muted">{t('rack.pickProgram')}</p>
          )}

          {/* The outputs come before the inputs: the shelf is what the stage's
              verbs land on, and feeding is the other end of the wire. */}
          {shelf}
          <FeedTargets />
        </div>
      </div>
    </div>
  );
}
