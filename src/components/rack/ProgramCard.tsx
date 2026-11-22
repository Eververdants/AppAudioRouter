import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OutputAddRow } from './OutputAddRow';
import { OutputRow } from './OutputRow';
import { ProgramBand } from './ProgramBand';
import type { RoutedProgram } from './model';
import { useRouterStore } from '@/stores/routerStore';
import type { AudioDevice } from '@/lib/types';

export type { RoutedProgram } from './model';

/**
 * One routed program, as the group the stage stands on.
 *
 * The stage's grouping axis is the program, not the device: a group is one
 * program's whole story — the device Windows plays directly leading, its
 * copies beneath with their delay and share — so "where does *this* thing
 * go" is the first thing the eye finds, and the device a row names is the
 * thing the row's levers act on. The verbs did not move with the axis: a row
 * still unplugs itself, a copy still makes main, and the figures are the
 * same scrubs on the same column grid — only the groups they live in are
 * sorted around the reader now.
 *
 * The group is a thin shell: the band says whose story it is, each output
 * row tells its own (`OutputRow`), and the add row extends the story to one
 * more device. What the group still owns is what no single row can see: the
 * arrival report (a plug can land rows on several groups at once) and the
 * feed count under the band.
 */
export function ProgramCard({
  program,
  devices,
  addableDevices,
}: {
  program: RoutedProgram;
  /** The rack's devices, for the names of the rows. */
  devices: AudioDevice[];
  /** The outputs the selection is not on yet — the add row's chips. Empty
   *  for a group that is not the one the plugs are aimed at. */
  addableDevices: AudioDevice[];
}) {
  const { t } = useTranslation();
  const devicesById = useMemo(
    () => new Map(devices.map((device) => [device.id, device])),
    [devices],
  );
  const feeds = useRouterStore((s) => s.feeds);

  const feedCount = feeds[program.pid]?.length ?? 0;
  // The subject is the program the plug buttons are aimed at. Its group is
  // where the one per-program value lives — the source gain — and where the
  // sounding lamp stands; naming it here is what keeps the page from
  // printing the same name twice.
  const isSubjectLive = program.isSubject && !program.gone;

  // A row that was not here last render has just landed: each flashes once.
  // A plug acts on the whole selection, so one gesture can land rows on
  // several groups — the report belongs to every row it landed, not only the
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
    // One program's section of the stage's continuous table. A header names
    // whose story the rows below tell; whitespace above (24px) is wider than
    // the gap below the header (8px), so the eye attaches the header to its
    // rows and the section to the one above never. The rows live in a wrapper
    // so the hairline between them can spare the first.
    <section data-program-card={program.exe} className="mt-6">
      {/* The program's own line, shared with the preview of a selection that
          has no route yet. A gone holder keeps its section — the route is
          live, the pid is the only name left, and the figures below become
          readings. */}
      <ProgramBand
        exe={program.exe}
        name={program.name}
        subject={isSubjectLive}
        feedCount={feedCount}
        outputIds={program.deviceIds}
        fromRule={program.fromRule}
      />

      <div>
        {program.deviceIds.map((deviceId, index) => {
          // The row names the device the figures act on; a device that has
          // left the list keeps its row — the route is still live — and says
          // so instead of a GUID.
          const device = devicesById.get(deviceId);
          return (
            <OutputRow
              key={deviceId}
              pid={program.pid}
              exe={program.exe}
              programName={program.name}
              gone={program.gone}
              deviceId={deviceId}
              deviceName={device?.name ?? t('rack.deviceGone')}
              isMain={index === 0}
              routeLength={program.deviceIds.length}
              landed={landed.has(deviceId)}
              onLandedEnd={() =>
                setLanded((standing) => {
                  const rest = new Set(standing);
                  rest.delete(deviceId);
                  return rest;
                })
              }
            />
          );
        })}
      </div>

      {/* The selected program's way to one more output, inside its own
          section — the verb belongs to the rows it extends. */}
      {program.isSubject && <OutputAddRow devices={addableDevices} />}
    </section>
  );
}
