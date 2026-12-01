/**
 * Applying a route and stopping one: the per-app endpoint, and the engine a
 * second device starts. Mirrors `src-tauri/src/commands/routes.rs`.
 *
 * The generation this domain hands out is the fact the rest of the fake reads
 * before it reports anything about an engine — `get_active_duplications` will not
 * invent a latency for a run that has not said it is ready, and `deliver` will not
 * believe a `duplication-ready` that names a generation the route no longer holds.
 *
 * Runs **inside the page**, after the core, and closes over nothing from this
 * module.
 */
export function registerRouteCommands(): void {
  const { state, handlers } = window.__AAR_BRIDGE__;
  const { MAX_DEVICE_ID_LEN } = window.__AAR_CONSTANTS__;

  handlers.set('apply_route', (payload) => {
    const pid = Number(payload.pid);
    const exeName = String(payload.exeName ?? '');
    const requested = [...(payload.deviceIds as string[])];
    // The boundary of `commands/routes.rs`, word for word: pid 0 is the
    // system-sounds session, a nameless route has nothing to be remembered
    // under, an empty list is not a route, and a device named twice is a
    // mirror on the device the OS already plays natively — so the repeat is
    // dropped where it first appeared, which is also what decides the primary.
    if (pid === 0) throw new Error('a route needs a process');
    if (exeName.trim() === '') throw new Error('a route needs the program it applies to');
    if (requested.length === 0) throw new Error('no devices selected');
    const deviceIds = requested.filter((id, index) => requested.indexOf(id) === index);
    // Every id crosses into COM, so the whole deduped list is validated at the
    // boundary before anything is written — the head inside the endpoint write,
    // the rest as the engine's mirrors. A blank or absurd id is a route the board
    // draws and no device answers, refused with the position it holds.
    deviceIds.forEach((id, index) => {
      let reason: string | null = null;
      if (id.length === 0) reason = 'empty device id';
      else if (id.length > MAX_DEVICE_ID_LEN) reason = 'device id too long';
      // `validate_device_id` also refuses whitespace and control characters: a
      // padded id is one no enumeration can name again, and a newline in it
      // forges a log line.
      else if (/\s/.test(id) || /[\u0000-\u001f\u007f-\u009f]/.test(id)) {
        reason = 'device id contains whitespace or control characters';
      }
      if (reason !== null) {
        throw new Error(`device ${index + 1} of this route is not usable: ${reason}`);
      }
    });
    // The engine door's valve (`duplication/start.rs`), mirrored at the command
    // boundary: copies ride on process loopback, and on a machine without it
    // the real command refuses here — its caller rolls the per-app endpoint
    // back, so nothing was routed and the proposal stands unanswered.
    if (deviceIds.length > 1 && !state.osSupport.loopback) {
      throw new Error(
        `multi-device output needs process loopback (Windows 11, build 20348 or newer); ` +
          `this machine reports ${state.osSupport.build ?? 'an unreadable build'}`,
      );
    }
    state.routes[String(pid)] = deviceIds;
    // The real command starts an engine only when there are copies; a
    // single-device route is just the per-app endpoint and reports 0.
    if (deviceIds.length <= 1) {
      delete state.routeGenerations[pid];
      delete state.readyGenerations[pid];
    } else {
      state.generation += 1;
      state.routeGenerations[pid] = state.generation;
      // A new engine has not opened its mirrors yet, so it has no reading to
      // report until it says it is ready.
      delete state.readyGenerations[pid];
    }
    // `if remember { config.save_route(...) }`, after the landing has taken:
    // one entry per executable, the new list replacing the old, the rest of
    // the book untouched — what a later boot restores from and what the
    // settings page lists and forgets. `save_route` drops any stored key that
    // differs only in case first, so one exe holds one entry whatever spelling
    // an earlier launch used.
    if (payload.remember === true) {
      state.remembered = [
        ...state.remembered.filter(
          ([name]: [string, string[]]) => name.toLowerCase() !== exeName.toLowerCase(),
        ),
        [exeName, deviceIds],
      ];
    }
    return deviceIds.length <= 1 ? 0 : state.generation;
  });
  handlers.set('stop_route', (payload) => {
    // PID 0 is the system-sounds session: the release walk skips it and answers
    // with no outcomes at all, which the real command's `.all()` would read as
    // "everything came back" — a stop reported as done for a step that never ran.
    // Refusing at the boundary is what keeps that honest.
    if (Number(payload.pid) === 0) throw new Error('a stop needs a process');
    delete state.routes[String(payload.pid)];
    delete state.routeGenerations[String(payload.pid)];
    delete state.readyGenerations[String(payload.pid)];
    // `released: true` is the only answer this graph can honestly give: the
    // release the real command performs is answered by Windows, and the fake's
    // Windows is the scripted graph, which never refuses. The outcome shape
    // with `released: false` is covered where the decision is made — the
    // store's own suite injects `StopOutcome`s through its harness — so an
    // e2e knob to fake a refusal would test the knob, not the product.
    return { released: true, pinned_device: null, sibling_held: false };
  });
}
