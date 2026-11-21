import type { AudioSession } from '@/lib/types';

/**
 * Which entry of a per-program map answers for a process.
 *
 * Every key this app writes — the route, the feed, and the per-app output
 * assignment behind both — belongs to the *executable*, not to a process: the
 * audio service keeps one assignment per image, one route is applied per
 * program (the lowest pid of it), and a browser with a dozen processes has one
 * of each. Those maps are therefore keyed by the single pid that holds the
 * entry, and every other process of the same program has to resolve to it
 * before it can look anything up.
 *
 * Returns `pid` itself when it holds an entry, otherwise the sibling process
 * that does, otherwise `undefined` — the program has no entry at all. Empty
 * entries are treated as absent: they cannot occur (the store prunes them), and
 * reading one as an answer would say a program is routed to nothing.
 */
export function programEntryOf<T>(
  sessions: AudioSession[],
  map: Record<number, T[]>,
  pid: number,
): number | undefined {
  const own = map[pid];
  if (own !== undefined && own.length > 0) return pid;
  const session = sessions.find((s) => s.pid === pid);
  if (session === undefined) return undefined;
  const exe = session.exe_name.toLowerCase();
  for (const raw of Object.keys(map)) {
    const other = Number(raw);
    if (other === pid) continue;
    const ids = map[other];
    if (ids === undefined || ids.length === 0) continue;
    const sibling = sessions.find((s) => s.pid === other);
    if (sibling !== undefined && sibling.exe_name.toLowerCase() === exe) return other;
  }
  return undefined;
}

/**
 * The process holding each program's entry, for a whole list at once: the same
 * answer `programEntryOf` gives per process, folded in two passes so a list
 * that draws one row per process does not re-scan the sessions — and every
 * other program's entries — for what its neighbour already knows.
 *
 * Every process of a program maps to that program's holder, so a row can name
 * the entry to address without knowing which of its siblings landed it.
 */
export function programOwners<T>(
  sessions: AudioSession[],
  map: Record<number, T[]>,
): Record<number, number> {
  const holderByExe = new Map<string, number>();
  for (const session of sessions) {
    if ((map[session.pid]?.length ?? 0) === 0) continue;
    const key = session.exe_name.toLowerCase();
    const known = holderByExe.get(key);
    // The lowest pid, like the address every write to these maps uses.
    if (known === undefined || session.pid < known) holderByExe.set(key, session.pid);
  }
  const owners: Record<number, number> = {};
  for (const session of sessions) {
    owners[session.pid] = holderByExe.get(session.exe_name.toLowerCase()) ?? session.pid;
  }
  return owners;
}

/**
 * The app list's rows: one per **program**, folded from the processes that
 * hold sessions.
 *
 * One route is one program's — the audio service keeps the per-app assignment
 * per executable, so every process of it moves together whatever row the user
 * pressed. Drawing a row per process made that fact a surprise: two windows of
 * one browser looked like two independently routable programs, and routing one
 * "changed all of them". The list therefore folds to what Windows actually
 * addresses — the executable — and the fold's shape is what the rack already
 * draws: one group per program, held by its lowest pid.
 *
 * `key` is the row's identity (the lower-cased executable, like every other
 * exe key in this app): a sibling leaving or joining updates the row instead of
 * removing and re-adding it. `pid` is the lowest live one — the address every
 * per-app write uses, and the pid the row's own actions carry. `name` is the
 * first window title the fold meets (the process that owns a window speaks for
 * the program), falling back to nothing so the row can print the executable
 * itself. `members` counts the processes the fold saw.
 *
 * The input's order is the output's order: callers that filter sort first, and
 * the fold preserves what remains.
 */
export interface ProgramRow {
  key: string;
  /** The executable as the lowest pid's own process spells it. */
  exe: string;
  pid: number;
  /** The first window title seen across the program's processes, if any. */
  name: string | null;
  /** How many processes of this program hold sessions right now. */
  members: number;
}

export function programRows(sessions: AudioSession[]): ProgramRow[] {
  const byExe = new Map<string, ProgramRow>();
  for (const session of sessions) {
    const key = session.exe_name.toLowerCase();
    const known = byExe.get(key);
    if (known === undefined) {
      byExe.set(key, {
        key,
        exe: session.exe_name,
        pid: session.pid,
        name: session.display_name ?? null,
        members: 1,
      });
      continue;
    }
    known.members += 1;
    // The lowest pid carries its own spelling: the address the audio service
    // is written at should not depend on which sibling the walk met first.
    if (session.pid < known.pid) {
      known.pid = session.pid;
      known.exe = session.exe_name;
    }
    if (known.name === null && session.display_name != null) {
      known.name = session.display_name;
    }
  }
  return [...byExe.values()];
}

/**
 * Where a program's sound is actually going right now, as its sessions report
 * it: the endpoints it holds a session on, sounding one first.
 *
 * Folded over the program — every process of the executable — because the
 * enumeration may list the same program under any of its processes, while the
 * question ("where does this sound come from") is one answer. Endpoints the
 * session walk named but the device list no longer has are dropped: an id that
 * answers to no device is not somewhere sound can come from, and saying it
 * would be worse than saying "unknown".
 *
 * An empty answer is a real answer — nothing is known about this program's
 * output — and callers must keep it apart from "it plays on the default".
 */
export function heardDevices(
  sessions: AudioSession[],
  devices: { id: string }[],
  pid: number,
): string[] {
  const session = sessions.find((s) => s.pid === pid);
  if (session === undefined) return [];
  const exe = session.exe_name.toLowerCase();
  const known = new Set(devices.map((d) => d.id));
  const heard: string[] = [];
  const add = (ids: string[] | undefined): void => {
    for (const id of ids ?? []) {
      if (known.has(id) && !heard.includes(id)) heard.push(id);
    }
  };
  // The process the caller is drawing first, then its siblings in list order:
  // the row's own session is the best witness of where that row's sound goes.
  add(session.device_ids);
  for (const sibling of sessions) {
    if (sibling.pid === pid) continue;
    if (sibling.exe_name.toLowerCase() !== exe) continue;
    add(sibling.device_ids);
  }
  return heard;
}

/**
 * The route of the program each process belongs to, keyed by process id.
 *
 * `routedPids` holds one entry per routed program, under the pid it was applied
 * to. Everything that draws a route **per process** — the rail's row, its output
 * count and its place in the order — asks by the process it is drawing, and a
 * program's sibling processes have to read the same route as the one holding
 * it: left to the raw entry they would describe a program that is not routed and
 * offer no way out of a route that is running. The holder is the one
 * `programOwners` names, so the route a row draws and the entry its ✕ addresses
 * are the same one. Callers that need one entry per program (the rack's device
 * cards) read the raw table instead, keyed by that owner.
 */
export function programRoutes(
  sessions: AudioSession[],
  routedPids: Record<number, string[]>,
): Record<number, string[]> {
  const owners = programOwners(sessions, routedPids);
  const routes: Record<number, string[]> = {};
  for (const session of sessions) {
    const owner = owners[session.pid];
    const ids = owner === undefined ? undefined : routedPids[owner];
    if (ids !== undefined && ids.length > 0) routes[session.pid] = ids;
  }
  return routes;
}
