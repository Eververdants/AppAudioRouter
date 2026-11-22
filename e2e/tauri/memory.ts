/**
 * The remembered routes: what the app will re-apply on the next boot, and the
 * half of the tour that says "start clean". Plus the routing rules — the
 * family-wide layer the memory outranks. Mirrors
 * `src-tauri/src/commands/memory.rs` — keyed by executable, never by display
 * name; the rules by id, in creation order.
 *
 * Runs **inside the page**, after the core, and closes over nothing from this
 * module.
 */
export function registerMemoryCommands(): void {
  const { state, handlers } = window.__AAR_BRIDGE__;

  handlers.set('get_remembered_routes', () => state.remembered);
  handlers.set('clear_route', (payload) => {
    const exe = String(payload.exeName).toLowerCase();
    state.remembered = state.remembered.filter(
      ([name]: [string, string[]]) => name.toLowerCase() !== exe,
    );
    return null;
  });
  // The real `save_route_rule` refuses an id-less rule and a regex that cannot
  // compile (`config/route_rules.rs`) — the fake refuses the same shapes, so a
  // spec driving a bad pattern through the settings page sees the same
  // refusal the real backend answers with.
  handlers.set('save_route_rule', (payload) => {
    const rule = payload.rule as { id: string; pattern: string; is_regex: boolean };
    if (rule.id.trim() === '') throw new Error('route rule has no id');
    if (rule.is_regex && rule.pattern !== '') {
      try {
        new RegExp(rule.pattern, 'i');
      } catch {
        throw new Error(`route rule pattern does not compile: ${rule.pattern}`);
      }
    }
    const existing = state.rules.findIndex((candidate) => candidate.id === rule.id);
    if (existing < 0) {
      state.rules.push(payload.rule as (typeof state.rules)[number]);
    } else {
      state.rules[existing] = payload.rule as (typeof state.rules)[number];
    }
    return null;
  });
  handlers.set('delete_route_rule', (payload) => {
    state.rules = state.rules.filter((rule) => rule.id !== payload.id);
    return null;
  });
  handlers.set('get_route_rules', () => state.rules);
  handlers.set('forget_previous_settings', () => {
    // `commands/memory.rs`: six files, and deliberately nothing else — the
    // per-app endpoint assignments belong to the release reset (it reaches
    // what the user set by hand), the primary volumes are the program's own
    // session volume, and close-to-tray with the startup entry are habits.
    // `DelayConfig::clear` / `VolumeConfig::clear` wipe the device files and
    // the route share layer; delay has no route layer to clear. The routing
    // rules are learned state like the route memory, so they go too.
    state.remembered = [];
    state.rules = [];
    state.feeds = [];
    state.delays = [];
    state.volumes = [];
    state.routeVolumes = [];
    state.sourceVolumes = [];
    return null;
  });
}
