import { describe, expect, it } from 'vitest';

import type { AudioSession, RouteRule } from '@/lib/types';

import { SPEAKERS, TV, installBackend, reset, state } from '@/test/routerHarness';

/**
 * The routing rules: the family-wide layer the route memory outranks. The
 * backend matches each enumerated executable's image path against the stored
 * patterns and rides the winning rule's id on the session (`matched_rule`);
 * these tests pin what the store does with that answer — which programs a rule
 * pass routes, what it must never touch, and the evidence the stage's layer
 * word reads.
 *
 * Like the memory tests, every test file gets a fresh module registry, so
 * `autoRestoreDecided` starts empty here and a pid claimed by one test stays
 * claimed for this file — the pids below are unique per test on purpose.
 */

/** The backend matched this session against rule `rule-1`. */
function ruled(pid: number, ruleId = 'rule-1'): AudioSession {
  return { pid, exe_name: 'game.exe', matched_rule: ruleId };
}

const GAME_RULE: RouteRule = {
  id: 'rule-1',
  pattern: 'steamapps',
  is_regex: false,
  enabled: true,
  device_ids: ['tv'],
};

describe('routing rules', () => {
  it('applies a matched rule once per program — the lowest pid of each', async () => {
    const backend = installBackend({
      sessions: [ruled(4002), ruled(4001)],
      rules: [GAME_RULE],
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [ruled(4002), ruled(4001)],
      routeRules: [GAME_RULE],
      autoRemember: true,
    });

    await state().restoreRuleRoutes();

    const applied = backend.calls.filter((c) => c.cmd === 'apply_route');
    expect(applied).toHaveLength(1);
    expect(applied[0]?.args.pid).toBe(4001);
    expect(applied[0]?.args.deviceIds).toEqual(['tv']);
    expect(applied[0]?.args.remember).toBe(false);
    expect(state().routedPids[4001]).toEqual(['tv']);
    // The stage's layer word reads this: the program the rule routed.
    expect(state().ruleAppliedExes['game.exe']).toBe('rule-1');
  });

  it('never touches a program the memory already covers', async () => {
    const backend = installBackend({
      sessions: [ruled(4101)],
      rules: [GAME_RULE],
      remembered: [['game.exe', ['speakers']]],
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [ruled(4101)],
      routeRules: [GAME_RULE],
      rememberedRoutes: [{ exeName: 'game.exe', deviceIds: ['speakers'] }],
      autoRemember: true,
    });

    await state().restoreRuleRoutes();

    // The memory is the more specific answer, whatever shape it is in — a rule
    // fills the space nothing more specific claims.
    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(false);
    expect(state().routedPids[4101]).toBeUndefined();
  });

  it('does not re-decide about a program it already decided about', async () => {
    const backend = installBackend({
      sessions: [ruled(4201)],
      rules: [GAME_RULE],
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [ruled(4201)],
      routeRules: [GAME_RULE],
      autoRemember: true,
    });

    await state().restoreRuleRoutes();
    expect(backend.calls.filter((c) => c.cmd === 'apply_route')).toHaveLength(1);

    // A second pass — the kind every audio-changed queues — finds the claim
    // standing and answers nothing: the same one-decision-per-process rule the
    // memory restore runs, which is what keeps a manually stopped route from
    // being put back.
    await state().restoreRuleRoutes();
    expect(backend.calls.filter((c) => c.cmd === 'apply_route')).toHaveLength(1);
  });

  it('does nothing while the auto-remember switch is off', async () => {
    const backend = installBackend({
      sessions: [ruled(4301)],
      rules: [GAME_RULE],
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [ruled(4301)],
      routeRules: [GAME_RULE],
      autoRemember: false,
    });

    await state().restoreRuleRoutes();

    // The rules are the same kind of automatic decision the memory restore is,
    // and the same switch governs both: with it off, nothing here routes on
    // its own — that is what the settings line says the rules are waiting for.
    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(false);
    expect(state().routedPids[4301]).toBeUndefined();
  });

  it('skips a rule whose devices are all gone, and one the backend did not match', async () => {
    const backend = installBackend({
      sessions: [ruled(4401), ruled(4402, 'rule-gone'), ruled(4403, 'rule-disabled')],
      rules: [
        GAME_RULE,
        // A stored rule pointing at a device that left: nothing to apply.
        {
          id: 'rule-gone',
          pattern: 'x',
          is_regex: false,
          enabled: true,
          device_ids: ['headphones'],
        },
        // A disabled rule still matches in the backend (matching is pattern
        // work; enabled-ness is routing work), so the store is the one that
        // has to refuse it.
        { id: 'rule-disabled', pattern: 'x', is_regex: false, enabled: false, device_ids: ['tv'] },
      ],
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [ruled(4401), ruled(4402, 'rule-gone'), ruled(4403, 'rule-disabled')],
      routeRules: [
        GAME_RULE,
        {
          id: 'rule-gone',
          pattern: 'x',
          is_regex: false,
          enabled: true,
          device_ids: ['headphones'],
        },
        { id: 'rule-disabled', pattern: 'x', is_regex: false, enabled: false, device_ids: ['tv'] },
      ],
      autoRemember: true,
    });

    await state().restoreRuleRoutes();

    const applied = backend.calls.filter((c) => c.cmd === 'apply_route');
    expect(applied).toHaveLength(1);
    expect(applied[0]?.args.pid).toBe(4401);
  });

  it('skips a program whose rule matched but that is already routed', async () => {
    const backend = installBackend({
      sessions: [ruled(4501)],
      rules: [GAME_RULE],
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [ruled(4501)],
      routedPids: { 4501: ['speakers'] },
      routeRules: [GAME_RULE],
      autoRemember: true,
    });

    await state().restoreRuleRoutes();

    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(false);
  });

  it('rolls a refused save back and raises, keeping the prior row', async () => {
    const prior: RouteRule = {
      id: 'rule-1',
      pattern: 'old',
      is_regex: false,
      enabled: true,
      device_ids: ['tv'],
    };
    const backend = installBackend({ rules: [prior] });
    reset({
      devices: [SPEAKERS, TV],
      routeRules: [prior],
      autoRemember: true,
    });
    backend.fail = (cmd) => cmd === 'save_route_rule';

    const edited: RouteRule = { ...prior, pattern: 'edited' };
    await state().saveRouteRule(edited);

    // The file does not carry the edit, so the list must not show it: the
    // prior row returns, and the refusal is on screen as an error card.
    expect(state().routeRules).toEqual([prior]);
    expect(state().errorNotice).not.toBeNull();
  });

  it('saves a new rule and keeps its creation order', async () => {
    const backend = installBackend();
    reset({ devices: [SPEAKERS, TV], autoRemember: true });

    const first: RouteRule = {
      id: 'rule-a',
      pattern: 'steamapps',
      is_regex: false,
      enabled: true,
      device_ids: ['tv'],
    };
    const second: RouteRule = {
      id: 'rule-b',
      pattern: 'epic',
      is_regex: false,
      enabled: false,
      device_ids: [],
    };
    await state().saveRouteRule(first);
    await state().saveRouteRule(second);

    expect(state().routeRules.map((rule) => rule.id)).toEqual(['rule-a', 'rule-b']);
    const saved = backend.calls.filter((c) => c.cmd === 'save_route_rule');
    expect(saved).toHaveLength(2);
    // An edit keeps its position: rule order is first-match-wins, and saving
    // must not reshuffle it.
    await state().saveRouteRule({ ...first, pattern: 'steamapps\\common' });
    expect(state().routeRules.map((rule) => rule.id)).toEqual(['rule-a', 'rule-b']);
    expect(state().routeRules[0]?.pattern).toBe('steamapps\\common');
  });

  it('re-reads the process list after a save, so the rule lands on a program already running', async () => {
    // `matched_rule` is the backend's answer at enumeration time: the sessions
    // on screen were read before the rule existed, so without a fresh list the
    // save would be recorded and never reach the program it covers. The fake
    // answers the next enumeration with the rule it has just stored.
    const backend = installBackend({ sessions: [], rules: [] });
    reset({ devices: [SPEAKERS, TV], sessions: [], autoRemember: true });

    const rule: RouteRule = { ...GAME_RULE, id: 'rule-save-live' };
    backend.sessions = [ruled(4701, rule.id)];
    await state().saveRouteRule(rule);

    expect(backend.calls.filter((c) => c.cmd === 'list_sessions')).toHaveLength(1);
    // The refresh queues the restore behind it; one turn of the queue is what
    // lets the rule pass land.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const applied = backend.calls.filter((c) => c.cmd === 'apply_route');
    expect(applied).toHaveLength(1);
    expect(applied[0]?.args.pid).toBe(4701);
    expect(applied[0]?.args.deviceIds).toEqual(['tv']);
    expect(applied[0]?.args.remember).toBe(false);
    expect(state().routedPids[4701]).toEqual(['tv']);
  });

  it('re-reads the process list after a delete, so the next matching rule takes over', async () => {
    // The session still names the deleted rule until it is enumerated again.
    // The re-read is what lets the backend answer with the rule that now covers
    // the program — and the restore pass behind the read lands it.
    const SECOND: RouteRule = {
      id: 'rule-2',
      pattern: 'steamapps',
      is_regex: false,
      enabled: true,
      device_ids: ['speakers'],
    };
    const backend = installBackend({
      sessions: [ruled(4801, 'rule-2')],
      rules: [GAME_RULE, SECOND],
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [],
      routeRules: [GAME_RULE, SECOND],
      autoRemember: true,
    });

    await state().deleteRouteRule('rule-1');

    expect(backend.calls.filter((c) => c.cmd === 'list_sessions')).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const applied = backend.calls.filter((c) => c.cmd === 'apply_route');
    expect(applied).toHaveLength(1);
    expect(applied[0]?.args.pid).toBe(4801);
    expect(applied[0]?.args.deviceIds).toEqual(['speakers']);
    expect(state().routedPids[4801]).toEqual(['speakers']);
    expect(state().ruleAppliedExes['game.exe']).toBe('rule-2');
  });

  it('deletes a rule and leaves the route it applied alone', async () => {
    const backend = installBackend({
      sessions: [ruled(4601)],
      rules: [GAME_RULE],
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [ruled(4601)],
      routeRules: [GAME_RULE],
      routedPids: { 4601: ['tv'] },
      ruleAppliedExes: { 'game.exe': 'rule-1' },
      autoRemember: true,
    });

    await state().deleteRouteRule('rule-1');

    // Deleting re-enumerates too: what remains has to be allowed to take over.
    expect(backend.calls.filter((c) => c.cmd === 'list_sessions')).toHaveLength(1);
    expect(state().routeRules).toEqual([]);
    // Deleting a rule says nothing about the route that exists now: taking it
    // away unasked would be the app undoing a route on its own. The stage's
    // layer word goes away by itself — the model reads the rule through this
    // list, and the rule is no longer in it.
    expect(state().routedPids[4601]).toEqual(['tv']);
    expect(state().ruleAppliedExes['game.exe']).toBe('rule-1');
  });
});
