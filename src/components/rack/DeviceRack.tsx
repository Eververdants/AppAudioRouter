import { useTranslation } from 'react-i18next';
import { FeedTargets } from './FeedTargets';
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

  /**
   * The chips the add row offers: outputs every selected programme is *not*
   * already on. A route counts its devices; a programme without one counts the
   * endpoint its own sessions name, or the system default. A device the whole
   * selection is already using has no chip — its row is right above, in the
   * same group — so nothing the row offers can land nothing.
   */
  const selectionPlaces = selectedPids.map((pid) => {
    const holder = programEntryOf(sessions, routedPids, pid);
    if (holder !== undefined) return routedPids[holder] ?? [];
    const heard = heardDevices(sessions, devices, pid);
    if (heard.length > 0) return heard;
    return defaultDeviceId === null ? [] : [defaultDeviceId];
  });
  const addableDevices: AudioDevice[] =
    selectedPids.length === 0
      ? []
      : rackDevices.filter((d) => !selectionPlaces.every((ids) => ids.includes(d.id)));

  // The add row belongs to the group the plugs are aimed at — the first one,
  // which is the selection's own. Every other group is a reading.
  const subjectKey = selectedPids.length > 0 ? groups[0]?.key : undefined;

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
              <span className="pl-4">{t('rack.colRole')}</span>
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
                    addableDevices={group.key === subjectKey ? addableDevices : []}
                  />
                ) : (
                  <ProgramPreview
                    key={group.key}
                    preview={group.preview}
                    addableDevices={group.key === subjectKey ? addableDevices : []}
                  />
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

          {/* Feeding is the other end of the wire; the stage above is where
              everything about an output lives. */}
          <FeedTargets />
        </div>
      </div>
    </div>
  );
}
