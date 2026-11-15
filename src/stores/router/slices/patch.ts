import i18next from 'i18next';
import type { ReplacedRoute, UndoSnapshot } from '@/lib/types';
import * as api from '@/lib/invoke';
import { programEntryOf } from '@/lib/routes';
import { isRememberableName, rememberTargets } from '../pure/memory';
import { oneProcessPerExe } from '../pure/processes';
import { deviceName } from '../pure/targets';
import type { GetRouterState, PatchActions, SetRouterState } from '../types';

/** One program a verb is about to move: its owner pid, the route list the verb
 *  is landing, and the list it replaces (empty when the program was not routed
 *  at all — that is what the undo offer reads to stop it again). */
interface Move {
  pid: number;
  exeName: string;
  next: string[];
  previous: string[];
}

/** The log line a landing writes, keyed by how many programs it moved and
 *  whether the memory came along. A literal union, so i18next's typed keys
 *  stay checked. */
type PlugLogKey =
  | 'log.plugged'
  | 'log.pluggedRemembered'
  | 'log.pluggedMulti'
  | 'log.pluggedMultiRemembered'
  | 'log.deviceSwitchedProcess';

/** The undo offer one verb leaves behind, built from the moves it was accepted
 *  for. `deviceName` is the device the *action* named — the card describes what
 *  just happened, and the undo puts the previous route back whatever that was. */
function offerFor(
  moves: Move[],
  accepted: Set<number>,
  remembered: boolean,
  deviceName: string,
  offer: UndoSnapshot['offer'],
): UndoSnapshot {
  return {
    entries: moves
      .filter((move) => accepted.has(move.pid))
      .map((move): ReplacedRoute => ({
        pid: move.pid,
        exeName: move.exeName,
        previous: move.previous.length > 0 ? [...move.previous] : null,
      })),
    remembered,
    deviceName,
    offer,
  };
}

/**
 * Routing lands as you plug. Three verbs, each one a landing: `plugDevice`
 * joins the selected programs onto a device, `unplugDevice` takes one
 * (device, program) pair down — the whole route with it when it was the last
 * device — and `makeMain` reorders a route so Windows plays that device
 * directly. There is no plan to stage and nothing to confirm: every verb moves
 * the engine immediately and leaves behind the undo offer for what it
 * replaced, which is the safety the old two-phase press used to provide.
 *
 * The discipline the staged apply carried survives intact here: exe-folding
 * (one route per program, held by its owner pid), one flight at a time, the
 * undo snapshot taken before anything moves, memory written through the same
 * `remember` flag, and one reconciliation after every engine that started or
 * stopped.
 */
export function createPatchSlice(set: SetRouterState, get: GetRouterState): PatchActions {
  return {
    // The seam the routing paths in here share, and the only place this store
    // reaches for `applyRoute`: one program, one backend call, and the generation
    // of the engine it started. What that route means to the rest of the state is
    // the caller's to write — it is the only side that knows whether it is routing
    // one program or a batch.
    routeOne: (pid, exeName, deviceIds, remember) =>
      api.applyRoute(pid, exeName, deviceIds, remember),

    plugDevice: async (deviceId) => {
      if (get().applying) return;
      const { devices, feedCarrier, selectedPids, sessions } = get();
      // A device that is not on the machine (or that left between the paint and
      // the press) has nothing to plug into. The carrier's playback half is a
      // pipe, not an output: the rack never draws it as a target, and the store
      // refuses it here too — the guard the old picker carried, kept one layer
      // lower where nothing can route around it.
      if (!devices.some((d) => d.id === deviceId)) return;
      if (feedCarrier.render === deviceId) return;
      // Nothing selected → nothing to plug. The rack's plug buttons are
      // disabled for an empty selection; this is the defensive backstop.
      if (selectedPids.length === 0) return;
      // The fold the staged apply used: one route per executable, and a
      // sibling selected under a routed owner lands on the owner's pid — two
      // engines capturing one process tree is the comb filter this prevents.
      const routedNow = get().routedPids;
      const targets = oneProcessPerExe(sessions, selectedPids).map((target) => {
        const owner = programEntryOf(sessions, routedNow, target.pid);
        return owner === undefined || owner === target.pid ? target : { ...target, pid: owner };
      });
      if (targets.length === 0) {
        get().raiseError(i18next.t('log.processGone'));
        return;
      }
      // Counted against the raw selection, not the fold: a selection of four
      // that merged down to two executables lost nothing, it merged.
      const gone = selectedPids.filter((pid) => !sessions.some((s) => s.pid === pid)).length;
      if (gone > 0) get().addLog(i18next.t('log.someProcessesGone', { n: gone }), 'info');
      // Per program: the device joins the tail of its route, or opens the route
      // when the program had none (the first device is the one Windows plays).
      // A program already plugged here is skipped — pressing [+] twice must not
      // put one device on a route twice. An unrouted program is plugged even
      // when the device is the one it already follows: the click is the intent
      // to pin it there, which is exactly what the old model could not express.
      const device = deviceName(deviceId, get().devices);
      const moves = targets
        .map((target): Move | null => {
          const previous = routedNow[target.pid] ?? [];
          if (previous.includes(deviceId)) return null;
          return { ...target, next: [...previous, deviceId], previous };
        })
        .filter((move): move is Move => move !== null);
      if (moves.length === 0) {
        // Every selected program is already plugged here: the click changed
        // nothing, and a silent no-op reads as a press that missed. The log is
        // the honest version of "nothing happened, and here is why".
        get().addLog(i18next.t('log.plugNoop', { device }), 'info');
        return;
      }
      await landRoutes(set, get, {
        moves,
        device,
        logKey: (appliedCount, remember) =>
          appliedCount > 1
            ? remember
              ? 'log.pluggedMultiRemembered'
              : 'log.pluggedMulti'
            : remember
              ? 'log.pluggedRemembered'
              : 'log.plugged',
        offer: 'plug',
      });
    },

    unplugDevice: async (pid, deviceId) => {
      if (get().applying) return;
      const { sessions, routedPids } = get();
      // The pair names a program; the route lives under its owner. A sibling's
      // row addresses the same route the owner holds.
      const owner = programEntryOf(sessions, routedPids, pid);
      const session =
        owner !== undefined
          ? (sessions.find((s) => s.pid === owner) ?? sessions.find((s) => s.pid === pid))
          : undefined;
      const current = owner !== undefined ? routedPids[owner] : undefined;
      if (owner === undefined || session === undefined || current === undefined) return;
      if (!current.includes(deviceId)) return;
      const exeName = session.exe_name;
      const device = deviceName(deviceId, get().devices);
      set({ applying: true });
      try {
        if (current.length > 1) {
          // Still at least one device after this one leaves: a plain re-route
          // without it. The undo offer puts the full previous list back.
          const next = current.filter((id) => id !== deviceId);
          const remember = get().autoRemember && isRememberableName(exeName);
          try {
            const generation = await get().routeOne(owner, exeName, next, remember);
            set((s) => ({
              routedPids: { ...s.routedPids, [owner]: next },
              engineGenerations: { ...s.engineGenerations, [owner]: generation },
              rememberedRoutes: remember
                ? rememberTargets(s.rememberedRoutes, [exeName], next)
                : s.rememberedRoutes,
              undoSnapshot: offerFor(
                [{ pid: owner, exeName, next, previous: current }],
                new Set([owner]),
                remember,
                device,
                'unplug',
              ),
            }));
            get().addLog(i18next.t('log.unplugged', { process: exeName, device }), 'info');
            await get().reconcileActiveDuplications();
          } catch (e) {
            get().raiseError(i18next.t('log.routeFailed', { error: String(e) }), {
              detail: String(e),
            });
            // The refused re-route tore the old engine down backend-side before it
            // answered; rebuilding from the live engines keeps the badges honest.
            await get().reconcileActiveDuplications();
          }
        } else {
          // The last device: the route goes down entirely, through the same stop
          // a manual one uses (the fixed endpoint released, the restore claims
          // set) — and the undo offer that puts the whole list back is written
          // only once the stop has actually answered, because a refused stop
          // leaves the route live and nothing to undo.
          await get().stopRoute(owner, { keepUndo: true });
          if (get().routedPids[owner] === undefined) {
            set({
              undoSnapshot: offerFor(
                [{ pid: owner, exeName, next: [], previous: current }],
                new Set([owner]),
                get().autoRemember && isRememberableName(exeName),
                device,
                'stop',
              ),
            });
          }
        }
      } finally {
        set({ applying: false });
      }
    },

    makeMain: async (pid, deviceId) => {
      if (get().applying) return;
      const { sessions, routedPids } = get();
      const owner = programEntryOf(sessions, routedPids, pid);
      const session = owner !== undefined ? sessions.find((s) => s.pid === owner) : undefined;
      const current = owner !== undefined ? routedPids[owner] : undefined;
      if (owner === undefined || session === undefined || current === undefined) return;
      // Already the seat, or not on the route at all: nothing to move, and a
      // no-op must not churn the array the role badges key against.
      if (current[0] === deviceId || !current.includes(deviceId)) return;
      const ordered = [deviceId, ...current.filter((id) => id !== deviceId)];
      const device = deviceName(deviceId, get().devices);
      await landRoutes(set, get, {
        moves: [{ pid: owner, exeName: session.exe_name, next: ordered, previous: [...current] }],
        device,
        logKey: () => 'log.deviceSwitchedProcess',
        offer: 'plug',
        logArgs: { process: session.exe_name, device },
      });
    },
  };
}

/** Where the three verbs converge: one flight, one snapshot taken before
 *  anything moves, one `Promise.allSettled` of per-program routes (each with
 *  its own list and its own remember flag), one `set` for the whole batch, one
 *  log line, one reconciliation. A total refusal raises its card and rebuilds
 *  from the live engines; a partial one keeps the accepted programs and says
 *  so. The undo offer covers exactly the programs the backend accepted. */
async function landRoutes(
  set: SetRouterState,
  get: GetRouterState,
  input: {
    moves: Move[];
    device: string;
    logKey: (appliedCount: number, remember: boolean) => PlugLogKey;
    offer: UndoSnapshot['offer'];
    logArgs?: Record<string, unknown>;
  },
): Promise<void> {
  const { autoRemember } = get();
  set({ applying: true });
  try {
    // One invoke per program, all of them in flight together: the backend routes
    // each PID on its own, so awaiting them in a loop simply added their
    // latencies up — a ten-program selection cost ten times one.
    const results = await Promise.allSettled(
      input.moves.map((move) =>
        get().routeOne(
          move.pid,
          move.exeName,
          move.next,
          autoRemember && isRememberableName(move.exeName),
        ),
      ),
    );
    const applied: (Move & { generation: number })[] = [];
    const errors: string[] = [];
    results.forEach((result, index) => {
      const move = input.moves[index];
      if (move === undefined) return;
      if (result.status === 'fulfilled') {
        applied.push({ ...move, generation: result.value });
      } else {
        errors.push(String(result.reason));
      }
    });
    if (applied.length === 0) {
      get().raiseError(i18next.t('log.routeFailed', { error: errors[0] ?? 'unknown error' }), {
        detail: errors[0],
      });
      // Every landing tears the old engines down before it starts new ones, so
      // a refused move may have left the backend with no engine for these pids
      // while the badges above may still carry the old route. Rebuilding from
      // the live engines retires them.
      await get().reconcileActiveDuplications();
      return;
    }
    const accepted = new Set(applied.map((t) => t.pid));
    // One `set` for the whole batch, so the rack repaints once. Programs the
    // backend accepted keep a badge, an engine identity and (when the switch is
    // on) a memory naming their own list — a batch plug can leave programs on
    // different lists, so the memory mirror is written per program.
    set((s) => {
      let rememberedRoutes = s.rememberedRoutes;
      if (autoRemember) {
        for (const t of applied) {
          if (!isRememberableName(t.exeName)) continue;
          rememberedRoutes = rememberTargets(rememberedRoutes, [t.exeName], t.next);
        }
      }
      return {
        routedPids: {
          ...s.routedPids,
          ...Object.fromEntries(applied.map((t) => [t.pid, [...t.next]])),
        },
        rememberedRoutes,
        engineGenerations: {
          ...s.engineGenerations,
          ...Object.fromEntries(applied.map((t) => [t.pid, t.generation])),
        },
        undoSnapshot: offerFor(input.moves, accepted, autoRemember, input.device, input.offer),
      };
    });
    const count = applied.length;
    const remember = autoRemember && applied.every((t) => isRememberableName(t.exeName));
    get().addLog(
      i18next.t(input.logKey(count, remember), {
        n: count,
        process: applied[0]?.exeName ?? '',
        device: input.device,
        ...(input.logArgs ?? {}),
      }),
      'success',
    );
    // The route is in effect and the 自动记忆 switch is on, so one of them did
    // not happen — say which and why, or the next launch looks like the switch
    // was ignored. Only reached for a process this app cannot open a file name
    // for, which is rare enough that a line in the log is the right cost.
    const skipped = applied.map((t) => t.exeName).filter((name) => !isRememberableName(name));
    if (autoRemember && skipped.length > 0) {
      get().addLog(i18next.t('log.notRememberable', { process: skipped.join(', ') }), 'info');
    }
    if (errors.length > 0) {
      get().raiseError(
        i18next.t('log.routePartiallyFailed', {
          ok: count,
          n: input.moves.length,
          error: errors[0],
        }),
      );
    }
    // The engines are up now, and this is the only pass that asks each of them
    // how far behind its device plays. The rack says what landed; this is what
    // makes the readings appear with the route instead of waiting for the next
    // one, or for Core Audio to move.
    await get().reconcileActiveDuplications();
  } catch (e) {
    get().raiseError(i18next.t('log.routeFailed', { error: String(e) }), {
      detail: String(e),
    });
  } finally {
    set({ applying: false });
  }
}
