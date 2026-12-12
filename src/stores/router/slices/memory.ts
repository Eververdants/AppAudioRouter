import i18next from 'i18next';
import * as api from '@/lib/invoke';
import { orderSeat } from '@/lib/delay';
import { programEntryOf } from '@/lib/routes';
import { autoRestoreDecided, queueAssignmentWork } from '../gates';
import { AUTO_REMEMBER_STORAGE_KEY, pickRestorable, pickRuleTargets } from '../pure/memory';
import { deviceName } from '../pure/targets';
import type { GetRouterState, MemoryActions, SetRouterState } from '../types';

/** The route memory and the restore pass that reads it.
 *
 *  Both halves are keyed by executable, never by display name; the restore
 *  claims a pid once and for all (`autoRestoreDecided` is never pruned against
 *  liveness — a pid that disappeared must not be retried), and it is queued
 *  behind the stale sweep rather than run beside it. */
export function createMemorySlice(set: SetRouterState, get: GetRouterState): MemoryActions {
  return {
    toggleAutoRemember: () => {
      const next = !get().autoRemember;
      set({ autoRemember: next });
      try {
        localStorage.setItem(AUTO_REMEMBER_STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* storage may be unavailable; the preference just does not persist */
      }
      // Turning it on asks for the routes that are already remembered, not for a
      // promise about the next time something happens to move in the audio graph.
      // The rules ride the same switch — they are the same kind of automatic
      // decision — so the pass they get is the same one.
      if (next) {
        queueAssignmentWork(() => get().restoreRememberedRoutes());
        queueAssignmentWork(() => get().restoreRuleRoutes());
      }
    },

    loadRememberedRoutes: async () => {
      try {
        const routes = await api.getRememberedRoutes();
        set({
          rememberedRoutes: routes.map(([exeName, deviceIds]) => ({ exeName, deviceIds })),
        });
      } catch (e) {
        get().addLog(i18next.t('log.rememberedRoutesFailed', { error: String(e) }), 'error');
        return;
      }
      // The device list, the process list and the memory arrive in no particular
      // order, and a restore needs all three — so whichever lands last is the one
      // that can actually do something, and each of them asks.
      queueAssignmentWork(() => get().restoreRememberedRoutes());
    },

    restoreRememberedRoutes: async () => {
      const { autoRemember, applying, rememberedRoutes, routedPids, devices, sessions } = get();
      if (!autoRemember || rememberedRoutes.length === 0) return;
      // A route the user is applying right now already owns these processes.
      // Nothing is claimed here, so the next pass picks them up again.
      if (applying) return;
      const targets = pickRestorable(sessions, rememberedRoutes, routedPids, devices);
      if (targets.length === 0) return;
      // Claimed before the first await: a refresh landing while these are in
      // flight must not start a second engine for the same process.
      for (const target of targets) autoRestoreDecided.add(target.pid);

      const results = await Promise.allSettled(
        targets.map(async (target) => {
          // The snapshot holds the order the user last landed, primary first —
          // it replays as is. Not re-remembered — it came out of the memory.
          const ordered = [...target.deviceIds];
          const generation = await api.applyRoute(target.pid, target.exeName, ordered, false);
          return { target, ordered, generation };
        }),
      );

      const restored: Record<number, string[]> = {};
      const generations: Record<number, number> = {};
      results.forEach((result, index) => {
        const target = targets[index];
        if (result.status === 'fulfilled') {
          const { ordered, generation } = result.value;
          if (target === undefined) return;
          restored[target.pid] = [...ordered];
          generations[target.pid] = generation;
          const copies = ordered.length - 1;
          get().addLog(
            i18next.t(copies > 0 ? 'log.routeRestoredMulti' : 'log.routeRestored', {
              process: target.exeName,
              device: deviceName(ordered[0], devices),
              m: copies,
            }),
            'info',
          );
        } else {
          // Left claimed: retrying on every refresh would fill the log with the
          // same failure, and the program can still be routed by hand.
          get().addLog(
            i18next.t('log.routeRestoreFailed', {
              process: target?.exeName ?? '',
              error: String(result.reason),
            }),
            'error',
          );
        }
      });
      if (Object.keys(restored).length === 0) return;
      set((s) => {
        const routedPids = { ...s.routedPids };
        const engineGenerations = { ...s.engineGenerations };
        for (const [pidKey, ids] of Object.entries(restored)) {
          const pid = Number(pidKey);
          // Something claimed this program while the restore was in flight — the
          // user applied a route, an undo put the old devices back, a sibling
          // landed one. That route owns the badge and the engine identity: the
          // remembered list written over it would name devices the engine is not
          // playing, and wearing this generation would make every later event of
          // the live engine read as stale — the same reason the stops below merge
          // rather than restore their snapshot.
          if (programEntryOf(s.sessions, routedPids, pid) !== undefined) continue;
          if (engineGenerations[pid] !== undefined) continue;
          routedPids[pid] = ids;
          const generation = generations[pid];
          if (generation !== undefined) engineGenerations[pid] = generation;
        }
        return { routedPids, engineGenerations };
      });
      // A restored route starts an engine just like a manual one, and the boot
      // reconciliation ran alongside this pass rather than after it — so without
      // this, routes restored at launch would carry no reading until the user
      // happened to apply something by hand.
      await get().reconcileActiveDuplications();
    },

    forgetRememberedRoute: async (exeName) => {
      const previous = get().rememberedRoutes;
      // Matched on the lowercased name like every other read of this memory — the
      // backend forgets case-insensitively, so a spelling-sensitive filter here
      // would leave the row standing for a route the file no longer carries, and
      // the next apply would write it straight back.
      const key = exeName.toLowerCase();
      set({ rememberedRoutes: previous.filter((entry) => entry.exeName.toLowerCase() !== key) });
      try {
        await api.clearRoute(exeName);
        get().addLog(i18next.t('log.rememberedRouteCleared', { process: exeName }), 'info');
      } catch (e) {
        // The file still carries it, so the list must too: showing a route as
        // forgotten while the next launch restores it is the worse lie. Only this
        // executable's own rows go back, though — the array as it stood before the
        // await can be a stale picture of somebody else's memory, since a route
        // applied meanwhile rewrites its row, and restoring the whole list would put
        // that row's old device list back on the settings page. Order is not
        // load-bearing here (this list is not numbered the way the feed board is), so
        // the row rejoins at the end.
        set((s) => {
          const gone = previous.filter((entry) => entry.exeName.toLowerCase() === key);
          if (gone.length === 0) return {};
          if (s.rememberedRoutes.some((entry) => entry.exeName.toLowerCase() === key)) return {};
          return { rememberedRoutes: [...s.rememberedRoutes, ...gone] };
        });
        get().raiseError(
          i18next.t('log.rememberedRouteClearedFailed', { process: exeName, error: String(e) }),
        );
      }
    },

    loadRouteRules: async () => {
      try {
        const rules = await api.getRouteRules();
        set({ routeRules: rules });
      } catch (e) {
        // A background read of the rules file: logged, never raised — the app
        // opens with no rules and the settings page is where a save will say it.
        get().addLog(i18next.t('log.routeRulesFailed', { error: String(e) }), 'error');
        return;
      }
      // The device list, the process list and the rules are the three inputs a
      // rule pass needs; whichever lands last is the one that can act.
      queueAssignmentWork(() => get().restoreRuleRoutes());
    },

    saveRouteRule: async (rule) => {
      const previous = get().routeRules;
      // Optimistic, in place: an edit keeps its creation-order position (rule
      // order is first-match-wins, an edit must not reshuffle it), a new rule
      // joins at the end.
      const next = previous.some((existing) => existing.id === rule.id)
        ? previous.map((existing) => (existing.id === rule.id ? rule : existing))
        : [...previous, rule];
      set({ routeRules: next });
      try {
        await api.saveRouteRule(rule);
      } catch (e) {
        // The file does not carry this edit, so the list must not show it: an
        // edit puts its own prior row back, a refused new rule leaves. A row
        // somebody else's action rewrote meanwhile is left alone — theirs is
        // the newer intent, and clobbering it with ours would be the same
        // stale-restoration mistake the route memory's rollback documents.
        const prior = previous.find((existing) => existing.id === rule.id);
        set((s) => {
          if (prior === undefined) {
            return s.routeRules.some((existing) => existing.id === rule.id)
              ? {}
              : { routeRules: s.routeRules.filter((existing) => existing.id !== rule.id) };
          }
          const current = s.routeRules.find((existing) => existing.id === rule.id);
          if (current !== undefined && current !== rule) return {};
          return {
            routeRules: s.routeRules.map((existing) =>
              existing.id === rule.id ? prior : existing,
            ),
          };
        });
        get().raiseError(i18next.t('log.routeRuleSaveFailed', { error: String(e) }));
        return;
      }
      // A saved rule is the moment already-running, not-yet-routed programs get
      // theirs — but the sessions on screen were enumerated before the rule
      // existed: `matched_rule` is the backend's answer at enumeration time, so
      // only a fresh read tells a program that the rule now covers it. That read
      // (`refreshSessions`) is itself what queues the memory-then-rules pass, in
      // the one order the two layers obey; queueing a restore here as well would
      // run the rules a second time with nothing new to decide.
      await get().refreshSessions(true);
    },

    deleteRouteRule: async (id) => {
      const previous = get().routeRules;
      set({ routeRules: previous.filter((existing) => existing.id !== id) });
      try {
        await api.deleteRouteRule(id);
      } catch (e) {
        // The file still carries it, so the list must too; only the removed
        // row returns, and only if no other edit claimed its place meanwhile.
        set((s) => {
          if (s.routeRules.some((existing) => existing.id === id)) return {};
          const gone = previous.find((existing) => existing.id === id);
          return gone === undefined ? {} : { routeRules: [...s.routeRules, gone] };
        });
        get().raiseError(i18next.t('log.routeRuleDeleteFailed', { error: String(e) }));
        return;
      }
      // A routes-already-applied-by-it stays: deleting the rule says nothing
      // about the route that exists now, and taking it away unasked would be
      // the app undoing a route on its own. The stage's layer word goes away
      // on its own — the model reads the rule through this list, and the rule
      // is no longer in it.
      //
      // The sessions still carry the deleted rule's id as `matched_rule`, and
      // the next rule in order may now be the one that covers a program — but
      // that is an enumeration answer, so the list is read again. The pass
      // `refreshSessions` queues behind the read is what lets the surviving
      // rule take over; the routes already up stay untouched either way.
      await get().refreshSessions(true);
    },

    restoreRuleRoutes: async () => {
      const {
        autoRemember,
        applying,
        routeRules,
        rememberedRoutes,
        routedPids,
        devices,
        sessions,
      } = get();
      // The rules ride the same master switch as the memory restore: with it
      // off, nothing here decides a route on its own. The settings page says
      // so where the rules live.
      if (!autoRemember) return;
      if (applying) return;
      if (routeRules.length === 0) return;
      const targets = pickRuleTargets(sessions, routeRules, rememberedRoutes, routedPids, devices);
      if (targets.length === 0) return;
      // Claimed before the first await, exactly like the memory restore: a
      // refresh landing while these are in flight must not start a second
      // engine for the same process, and a claim is for life — a program this
      // pass decided about is never decided about again.
      for (const target of targets) autoRestoreDecided.add(target.pid);

      const results = await Promise.allSettled(
        targets.map(async (target) => {
          // A rule's list is the family-wide default, not a seating plan: the
          // seat is the one path Windows plays and nothing of ours can hold it
          // back, so the device the delay values need no holding for leads
          // (see `orderSeat`). A hand-made route keeps the order it was landed
          // with; only this automatic one is arranged.
          const ordered = orderSeat([...target.deviceIds], get().deviceDelays);
          const generation = await api.applyRoute(target.pid, target.exeName, ordered, false);
          return { target, ordered, generation };
        }),
      );

      const restored: Record<number, string[]> = {};
      const generations: Record<number, number> = {};
      const appliedByRule: Record<string, string> = {};
      results.forEach((result, index) => {
        const target = targets[index];
        if (result.status === 'fulfilled') {
          const { ordered, generation } = result.value;
          if (target === undefined) return;
          restored[target.pid] = [...ordered];
          generations[target.pid] = generation;
          // The layer word's evidence, keyed the way every exe comparison is.
          appliedByRule[target.exeName.toLowerCase()] = target.ruleId;
          get().addLog(
            i18next.t('log.ruleApplied', {
              process: target.exeName,
              device: deviceName(ordered[0], devices),
            }),
            'info',
          );
        } else {
          // Left claimed, like a failed restore: retrying on every refresh
          // would fill the log with the same failure, and the program can
          // still be routed by hand.
          get().addLog(
            i18next.t('log.ruleApplyFailed', {
              process: target?.exeName ?? '',
              error: String(result.reason),
            }),
            'error',
          );
        }
      });
      if (Object.keys(restored).length === 0) return;
      set((s) => {
        const routedPids = { ...s.routedPids };
        const engineGenerations = { ...s.engineGenerations };
        const ruleAppliedExes = { ...s.ruleAppliedExes };
        for (const [pidKey, ids] of Object.entries(restored)) {
          const pid = Number(pidKey);
          // The same ownership guard the memory restore runs: something that
          // claimed this program while the pass was in flight owns the badge
          // and the engine identity now.
          if (programEntryOf(s.sessions, routedPids, pid) !== undefined) continue;
          if (engineGenerations[pid] !== undefined) continue;
          routedPids[pid] = ids;
          const generation = generations[pid];
          if (generation !== undefined) engineGenerations[pid] = generation;
          const target = targets.find((t) => t.pid === pid);
          if (target !== undefined) ruleAppliedExes[target.exeName.toLowerCase()] = target.ruleId;
        }
        return { routedPids, engineGenerations, ruleAppliedExes };
      });
      // A rule-applied route starts an engine just like a manual one; without
      // this the restored routes carry no readings until something lands by
      // hand.
      await get().reconcileActiveDuplications();
    },
  };
}
