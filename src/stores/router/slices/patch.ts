import i18next from 'i18next';
import type { ReplacedRoute, UndoSnapshot } from '@/lib/types';
import * as api from '@/lib/invoke';
import { orderSeat } from '@/lib/delay';
import { heardDevices, programEntryOf } from '@/lib/routes';
import { isRememberableName, rememberTargets } from '../pure/memory';
import { oneProcessPerExe } from '../pure/processes';
import { deviceName } from '../pure/targets';
import type { GetRouterState, PatchActions, RouterData, SetRouterState } from '../types';

/** One program a verb is about to move: its owner pid, the route list the verb
 *  is landing, and the list it replaces (empty when the program was not routed
 *  at all — that is what the undo offer reads to stop it again). */
interface Move {
  pid: number;
  exeName: string;
  next: string[];
  previous: string[];
  /** The device `orderSeat` moved to the front of `next`, when the delay values
   *  said the seat had been given to a device that cannot hold the group in
   *  step. Logged after the landing, never before: a refused route has nothing
   *  to explain. */
  seatMoved?: string;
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
      // Per program: the device joins the tail of its route — and a program
      // with no route of ours that is still sounding somewhere the sessions can
      // name gets that device appended *in front*, rather than opening a route
      // on the clicked device alone.
      //
      // That half is structural, not cosmetic. A route's first device is the
      // one Windows plays natively: no stream of ours, no delay. Every further
      // device is a copy, and a copy is the only seat with a delay at all. So
      // a click that *moved* the program turned the device it was already on
      // into the copy — hand a Bluetooth headset that seat and it can never be
      // brought into step, because software delay only adds, and what the
      // headset needs is to be earlier. "Add an output" therefore appends; the
      // seat moves only by ⇄ (`makeMain`).
      //
      // A program already plugged here is skipped — pressing [+] twice must not
      // put one device on a route twice. The click on the device it already
      // follows is still a landing: pinning it there is a real decision (it
      // stops following the system default), which is what the old model could
      // not express.
      const device = deviceName(deviceId, get().devices);
      const moves = targets
        .map((target): Move | null => {
          const previous = routedNow[target.pid] ?? [];
          if (previous.includes(deviceId)) return null;
          // Where it plays right now, named the way the stage names it: the
          // endpoint its own session reports. A pin left on the executable by
          // an earlier route is exactly what that session reports, so the
          // append keeps the seat the user is already listening to. No reading
          // means no seat of its own to keep — see `heardOutputOf`.
          const base = previous.length > 0 ? undefined : heardOutputOf(get(), target.pid);
          const raw =
            previous.length > 0
              ? [...previous, deviceId]
              : base !== undefined && base !== deviceId
                ? [base, deviceId]
                : [deviceId];
          // The seat is not a preference: it is the one path Windows plays and we
          // never touch, so nothing of ours can hold it back. A device whose
          // delay value is above the group's smallest is a device the engine
          // would have to hold — it cannot sit in the seat (see `orderSeat`).
          const next = orderSeat(raw, get().deviceDelays);
          const seatMoved = next[0] !== raw[0] ? next[0] : undefined;
          return { ...target, next, previous, ...(seatMoved === undefined ? {} : { seatMoved }) };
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
          const remaining = current.filter((id) => id !== deviceId);
          // When the device that leaves *is* the seat, the head of the route
          // falls to whatever copy stood beside it — and a copy carries a delay
          // value, which the seat cannot spend (see `orderSeat`): the group
          // would then play one pipeline out of step with nothing able to hold
          // it back. The remaining list is therefore seated exactly as a
          // landing seats one. With no calibration the values are all zero and
          // the user's own order is kept as it is.
          const next = orderSeat(remaining, get().deviceDelays);
          const seatMoved = next[0] !== remaining[0] ? next[0] : undefined;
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
            if (seatMoved !== undefined) {
              get().addLog(
                i18next.t('log.seatForSync', {
                  process: exeName,
                  device: deviceName(seatMoved, get().devices),
                }),
                'info',
              );
            }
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

/** The device a program is playing through right now, if anything says so.
 *
 *  Only a *reading* counts here: the endpoint its own session reports — a
 *  per-app assignment an earlier route left on the executable still shows up
 *  there, and that is the device the user is listening to. Devices the machine
 *  no longer has were already dropped by `heardDevices`.
 *
 *  The system default is deliberately **not** part of this. It is what the
 *  stage prints on an unrouted row as a fallback, and it is what Windows will
 *  use if nobody decides anything — but a program with no endpoint of its own is
 *  not sitting anywhere we could be taking a seat from: opening its route on the
 *  device just clicked is the honest answer there. Falling back to the default
 *  would turn "send this program to the TV" into "TV *and* whatever the laptop
 *  plays through", which is the double-route complaint this verb exists to
 *  avoid, and on a machine whose default is slower than the target it would
 *  hand the copy seat to the device that cannot be brought in step.
 */
function heardOutputOf(state: RouterData, pid: number): string | undefined {
  return heardDevices(state.sessions, state.devices, pid)[0];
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
    // The seat is the one path Windows plays, so it is the one path no delay of
    // ours reaches. Two things are owed here, after the landing and never
    // before one: a seat `orderSeat` had to move (the order on the board is not
    // the order that was asked for), and a seat the values say is faster than
    // its own group — a route that only sounds right by luck.
    for (const landed of applied) {
      if (landed.seatMoved !== undefined) {
        get().addLog(
          i18next.t('log.seatForSync', {
            process: landed.exeName,
            device: deviceName(landed.seatMoved, get().devices),
          }),
          'info',
        );
      }
      if (landed.next.length < 2) continue;
      const delays = get().deviceDelays;
      const delayOf = (id: string): number => delays[id] ?? 0;
      const seat = landed.next[0];
      if (seat === undefined) continue;
      const slowest = landed.next.reduce((id, other) =>
        delayOf(other) < delayOf(id) ? other : id,
      );
      if (delayOf(seat) <= delayOf(slowest)) continue;
      get().addLog(
        i18next.t('log.seatCannotHold', {
          process: landed.exeName,
          device: deviceName(seat, get().devices),
          own: delayOf(seat),
          slowest: delayOf(slowest),
        }),
        'info',
      );
    }
    // A copy lives only as long as its engine does: Windows keeps the per-app
    // endpoint assignment for the program, never the devices we duplicated
    // into. So a landing that is not written down, and that put a copy
    // somewhere, is a route the user will find half gone the next time the
    // program starts — with nothing on the board to explain it. Say so here,
    // where the decision was made, instead of leaving it to be discovered.
    if (!autoRemember) {
      const copies = applied.reduce((most, t) => Math.max(most, t.next.length - 1), 0);
      if (copies > 0) {
        get().addLog(
          i18next.t('log.routeNotRemembered', {
            process: applied[0]?.exeName ?? '',
            m: copies,
          }),
          'info',
        );
      }
    }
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
