import type { AudioDevice, AudioSession, RouteRule } from '@/lib/types';
import { heardDevices, programEntryOf } from '@/lib/routes';

/**
 * The stage's data model: everything the rack renders, assembled from the
 * store's plain lists before any component reads it.
 *
 * The rack used to build this inside `DeviceRack`, which made the component
 * the only way into the logic and every change to it a component diff. Here it
 * is a pure function over plain data instead: the component subscribes, calls
 * `buildStageModel`, and renders what comes back. A new stage feature extends
 * the model's shape in one place; a new surface renders the same model without
 * re-deriving it.
 */

/** One routed program, as the stage renders its group. */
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
  /** A selected program: its group leads the rack and carries the way to
   *  reach one more device. */
  isSubject: boolean;
  /** The route is the one a routing rule applied, still equal to that rule's
   *  device list — the band's layer word. A manual change (plug, unplug,
   *  make-main, stop) alters the list, and a deleted rule loses its entry;
   *  either takes the word away on its own. */
  fromRule: boolean;
}

/**
 * A selected program that has no route yet, as the stage shows it: the
 * output it is playing through right now — heard from its own session, or
 * the system default when the session does not say. Null when neither can
 * name a device, and the row says "System default" instead.
 */
export interface PreviewProgram {
  /** The executable the gain and the lamp are keyed by. */
  exe: string;
  name: string;
  deviceName: string | null;
}

/** One row of the stage: a route, or a selected program that has none yet. */
export type StageGroup =
  | { kind: 'route'; key: string; program: RoutedProgram }
  | { kind: 'preview'; key: string; preview: PreviewProgram };

/** The plain store slices the stage reads. */
export interface StageInput {
  sessions: AudioSession[];
  /** The machine's outputs, for readings (where a preview is heard, and the
   *  honest "no devices" answer). */
  devices: AudioDevice[];
  /** The outputs a plug may target: the machine's outputs minus the feed
   *  carrier's playback half, which is a pipe, not a destination. */
  plugDevices: AudioDevice[];
  routedPids: Record<number, string[]>;
  selectedPids: number[];
  defaultDeviceId: string | null;
  /** Programs whose route came from a rule (lowercased exe name -> rule id),
   *  and the rules themselves — the pair the layer word cross-checks. */
  ruleAppliedExes: Record<string, string>;
  routeRules: RouteRule[];
}

export interface StageModel {
  /** The groups, in the order the stage reads them. */
  groups: StageGroup[];
  /** The outputs no selected program is on yet — the chips of the subject
   *  group. Empty when nothing stands selected. */
  addableDevices: AudioDevice[];
  /** The group the plugs are aimed at — the selection's own. Undefined when
   *  nothing stands selected. */
  subjectKey?: string;
}

export function buildStageModel(input: StageInput): StageModel {
  const {
    sessions,
    devices,
    plugDevices,
    routedPids,
    selectedPids,
    defaultDeviceId,
    ruleAppliedExes,
    routeRules,
  } = input;

  // A rule-applied route is one whose device list is still exactly the rule's:
  // the rule id recorded at apply time has to name a rule that still exists,
  // and the route has to still be the one the rule produced. Any manual change
  // (plug, unplug, make-main, stop) alters the list, and a deleted rule takes
  // the entry away — either ends the word without anyone clearing state.
  const ruleOriginFor = (exe: string, ids: string[]): boolean => {
    const ruleId = ruleAppliedExes[exe.toLowerCase()];
    if (ruleId === undefined) return false;
    const rule = routeRules.find((candidate) => candidate.id === ruleId);
    if (rule === undefined) return false;
    return ids.length === rule.device_ids.length && ids.every((id, i) => id === rule.device_ids[i]);
  };

  // One card per routed program. The holder pid owns the route; the exe
  // names it while a session exists, and the spelled-out pid once it does
  // not — a gone holder keeps its group, because its route is still live.
  const subjectPids = new Set(
    selectedPids.map((pid) => programEntryOf(sessions, routedPids, pid) ?? pid),
  );
  const programs: RoutedProgram[] = Object.entries(routedPids)
    .map(([pidStr, ids]) => {
      const pid = Number(pidStr);
      const session = sessions.find((s) => s.pid === pid);
      return {
        pid,
        exe: session?.exe_name ?? `PID ${pid}`,
        name: session?.display_name ?? session?.exe_name ?? `PID ${pid}`,
        gone: session === undefined,
        deviceIds: [...ids],
        isSubject: subjectPids.has(pid),
        fromRule: ruleOriginFor(session?.exe_name ?? `PID ${pid}`, ids),
      };
    })
    // The selected programs' groups lead; the rest keep their enumeration
    // order, so groups do not reshuffle among themselves while audio comes
    // and goes.
    .sort((a, b) => Number(b.isSubject) - Number(a.isSubject));

  /**
   * The stage's groups, in the order it reads: the selection first (a
   * program without a route shows the output it is on now), then every other
   * routed program in the list's own order.
   *
   * The previews are folded by executable: two selected windows of one
   * program play to the same place, and the row is that place. A route is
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
   * The chips the add row offers: outputs every selected program is *not*
   * already on. Only a **route** can be "already on" a device — a program
   * without one is merely *heard* somewhere, and where it is heard is a
   * reading, not a destination: Windows plays it there until somebody plugs
   * it, and plugging it there is exactly the pin the store's own verb is for
   * ("an unrouted program is plugged even when the device it already follows:
   * the click is the intent to pin it there").
   *
   * Reading that place as a route is what made the row vanish: a program the
   * audio service happened to list on more than one endpoint (a leftover
   * session beside the sounding one) counted as being on *all* of them, so
   * every chip was filtered out and the programme could not be routed from
   * the stage at all — no route, no chips, nothing to press.
   */
  const selectionPlaces = selectedPids.map((pid) => {
    const holder = programEntryOf(sessions, routedPids, pid);
    return holder === undefined ? [] : (routedPids[holder] ?? []);
  });
  const addableDevices: AudioDevice[] =
    selectedPids.length === 0
      ? []
      : plugDevices.filter((d) => !selectionPlaces.every((ids) => ids.includes(d.id)));

  // The add row belongs to the group the plugs are aimed at — the first one,
  // which is the selection's own. Every other group is a reading.
  const subjectKey = selectedPids.length > 0 ? groups[0]?.key : undefined;

  return { groups, addableDevices, subjectKey };
}
