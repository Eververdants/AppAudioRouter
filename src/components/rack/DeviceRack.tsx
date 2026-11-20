import { useTranslation } from 'react-i18next';
import { FeedTargets } from './FeedTargets';
import { PlugJack } from './PlugJack';
import { ProgramCard, type RoutedProgram } from './ProgramCard';
import { ROUTE_GRID } from './grid';
import { SelectionStrip } from './SelectionStrip';
import { programEntryOf } from '@/lib/routes';
import { useRouterStore } from '@/stores/routerStore';
import type { AudioDevice } from '@/lib/types';

/**
 * The routing page's right column: the rack.
 *
 * The ground is the window's ink plane itself, and the cards standing on it
 * are **programmes** — one card per routed programme, the selected ones
 * leading, each row naming the device that row's figures act on. The tray of
 * capsules beneath is the plug shelf: with nothing selected it lists the
 * unused hardware; with a selection standing, every output that selection
 * could still reach. A selected programme's card carries the same verb one
 * level deeper — its picker aimed at the selection like every socket.
 */
export function DeviceRack() {
  const { t } = useTranslation();
  const devices = useRouterStore((s) => s.devices);
  const sessions = useRouterStore((s) => s.sessions);
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const routedPids = useRouterStore((s) => s.routedPids);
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

  const routedDeviceIds = new Set(Object.values(routedPids).flat());

  // The tray is the rack's plug shelf, and what it holds follows the hand:
  // with nothing selected it is the unused hardware, waiting; with a
  // selection standing it is every output the selection could still reach —
  // including one another programme holds, which is how two programmes come
  // to share a device. A device every selected programme already follows has
  // no chip: a plug there would land nothing.
  const selectionHolders = selectedPids
    .map((pid) => programEntryOf(sessions, routedPids, pid) ?? pid)
    .filter((pid) => routedPids[pid] !== undefined);
  const idleDevices: AudioDevice[] =
    selectedPids.length === 0
      ? rackDevices.filter((d) => !routedDeviceIds.has(d.id))
      : rackDevices.filter(
          (d) =>
            selectionHolders.length === 0 ||
            !selectionHolders.every((pid) => routedPids[pid]?.includes(d.id) === true),
        );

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

          {/* The columns the whole rack answers to: printed once on the ground,
              ahead of the cards, so every card's figures land under the same
              heading at the same x — and pinned while the rack scrolls, because
              a column of numbers whose labels have scrolled away is a column of
              unlabeled figures. With nothing routed there is nothing to align
              under them, and a table header over an empty rack reads as
              something broken — the guide card stands in instead. */}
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

          {programs.length > 0 && (
            // One surface for the whole stage, not a card per programme: the
            // groups are the same table read down, and a gap plus a double
            // border between them was four rounded corners saying "another
            // thing" when the reader is still reading one column of figures.
            // The band each group opens with is its separator.
            <section className="cc plate overflow-hidden rounded-card">
              {programs.map((program) => (
                <ProgramCard
                  key={program.pid}
                  program={program}
                  devices={rackDevices}
                  connectedIds={connectedIds}
                />
              ))}
            </section>
          )}

          {/* With nothing routed there is no work to show, but a sentence
              telling the reader to pick a programme contradicts a selection
              that already stands — it appears only when there is nothing to
              name at all. */}
          {programs.length === 0 && devices.length > 0 && selectedPids.length === 0 && (
            <p className="pt-4 text-xs text-text-muted">{t('rack.pickProgram')}</p>
          )}

          {/* The order is the work's, not a rule's: with nothing routed the
              shelf is the page's only action, so it follows the strip; once
              cards stand they lead, the feed group follows them, and the shelf
              waits beneath both. */}
          {programs.length === 0 ? (
            <>
              {shelf}
              <FeedTargets />
            </>
          ) : (
            <>
              <FeedTargets />
              {shelf}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
