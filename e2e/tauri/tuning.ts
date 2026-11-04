/**
 * The levels and the compensation: a device's delay and share, a program's
 * source level and its primary (session) volume, and the align that walks the
 * routed programs. Mirrors `src-tauri/src/commands/tuning.rs`.
 *
 * Two axes, never one: a share is a copy's attenuation, a primary volume is the
 * session's own, and the neutral point of both is the same number the config
 * calls neutral.
 *
 * Runs **inside the page**, after the core, and closes over nothing from this
 * module.
 */
export function registerTuningCommands(): void {
  const { state, handlers } = window.__AAR_BRIDGE__;

  /** `config::DELAY_MAX_MS`: a magnitude beyond it is refused, not clamped. */
  const { DELAY_MAX_MS, PRIMARY_VOLUME_MIN_PERCENT, SOURCE_VOLUME_NEUTRAL } =
    window.__AAR_CONSTANTS__;

  handlers.set('get_device_delays', () => state.delays);
  handlers.set('set_device_delay', (payload) => {
    const deviceId = String(payload.deviceId);
    const delayMs = Number(payload.delayMs);
    // `DelayConfig::set`: 0 removes the entry, a magnitude past the hard
    // bound is refused rather than clamped, and anything else is persisted
    // so a later boot reads the same number back.
    if (!Number.isFinite(delayMs)) return null;
    if (Math.abs(delayMs) > DELAY_MAX_MS) {
      throw new Error(`delay ${delayMs} ms is outside the supported ±${DELAY_MAX_MS} ms bound`);
    }
    const rest = state.delays.filter(([id]: [string, number]) => id !== deviceId);
    state.delays = delayMs === 0 ? rest : [...rest, [deviceId, delayMs]];
    return null;
  });
  handlers.set('get_device_volumes', () => state.volumes);
  handlers.set('set_device_volume', (payload) => {
    const deviceId = String(payload.deviceId);
    const percent = Number(payload.percent);
    // `set_device_volume`: a share outside 0-100 is refused rather than
    // clamped, and the neutral 100 clears the entry — the same rule
    // `set_primary_volume` follows, so a later boot reads back exactly what
    // the sliders left behind.
    if (percent > 100) throw new Error('volume out of range 0-100');
    const rest = state.volumes.filter(([id]: [string, number]) => id !== deviceId);
    state.volumes = percent === 100 ? rest : [...rest, [deviceId, percent]];
    return null;
  });
  handlers.set('get_route_delays', () => state.routeDelays);
  handlers.set('set_route_delay', (payload) => {
    const exeName = String(payload.exeName);
    const deviceId = String(payload.deviceId);
    const delayMs = Number(payload.delayMs);
    // `set_route_delay`'s rules, in its own words: the bound is the same rail
    // the device layer keeps, and writing the device's own value — or 0 over
    // an unset device — removes the override, because inheriting is the
    // absence. A blank program name is a key nothing can read back.
    if (exeName.trim().length === 0) {
      throw new Error('a route delay needs the program it applies to');
    }
    if (Math.abs(delayMs) > DELAY_MAX_MS) {
      throw new Error(`delay ${delayMs} ms is outside the supported ±${DELAY_MAX_MS} ms bound`);
    }
    const rest = state.routeDelays.filter(
      ([e, d]) => !(e.toLowerCase() === exeName.toLowerCase() && d === deviceId),
    );
    // The fake cannot compare against the device's own value (it does not
    // model the two layers collapsing), so the drop-at-inherited rule it can
    // keep honestly is the 0-over-nothing one; any other value is stored.
    state.routeDelays =
      delayMs === 0 ? rest : [...rest, [exeName, deviceId, delayMs] as [string, string, number]];
    return null;
  });
  handlers.set('get_route_volumes', () => state.routeVolumes);
  handlers.set('set_route_volume', (payload) => {
    const exeName = String(payload.exeName);
    const deviceId = String(payload.deviceId);
    const percent = Number(payload.percent);
    if (percent > 100) throw new Error('volume out of range 0-100');
    if (exeName.trim().length === 0) {
      throw new Error('a route share needs the program it applies to');
    }
    // The neutral 100 removes the override, the same rule the device layer
    // keeps; the fake cannot know the device's own value to compare against,
    // so the drop-at-neutral rule is what it replicates.
    if (percent < 100) {
      const rest = state.routeVolumes.filter(
        ([e, d]) => !(e.toLowerCase() === exeName.toLowerCase() && d === deviceId),
      );
      state.routeVolumes = [...rest, [exeName, deviceId, percent]];
    } else {
      state.routeVolumes = state.routeVolumes.filter(
        ([e, d]) => !(e.toLowerCase() === exeName.toLowerCase() && d === deviceId),
      );
    }
    return null;
  });
  handlers.set('get_primary_volumes', () => state.primaryVolumes);
  handlers.set('set_primary_volume', (payload) => {
    const exeName = String(payload.exeName);
    const percent = Number(payload.percent);
    // `PrimaryVolumeMap::store`: the span is the floor through the neutral
    // value — a stored 0 would make the captured stream true silence — and a
    // blank program name is a key nothing can read back. 100 (the neutral) is
    // stored as "no entry", the same rule the real backend follows.
    if (exeName.trim().length === 0) {
      throw new Error('a program volume needs the program it applies to');
    }
    if (percent < PRIMARY_VOLUME_MIN_PERCENT || percent > SOURCE_VOLUME_NEUTRAL) {
      throw new Error(
        `primary volume ${percent} is out of range (${PRIMARY_VOLUME_MIN_PERCENT}–${SOURCE_VOLUME_NEUTRAL})`,
      );
    }
    const rest = state.primaryVolumes.filter(([name]) => name !== exeName);
    state.primaryVolumes = percent === SOURCE_VOLUME_NEUTRAL ? rest : [...rest, [exeName, percent]];
    return null;
  });
  handlers.set('get_source_volumes', () => state.sourceVolumes);
  handlers.set('set_source_volume', (payload) => {
    const exeName = String(payload.exeName);
    const percent = Number(payload.percent);
    // 100 is the neutral level and is stored as "no entry", the same rule
    // the real backend follows.
    const rest = state.sourceVolumes.filter(([name]) => name !== exeName);
    state.sourceVolumes = percent === 100 ? rest : [...rest, [exeName, percent]];
    return null;
  });
  handlers.set('align_source_levels', () => {
    // The real command answers with what it set, what it walked past and how
    // many routed programs had a reading at all; the store destructures all
    // three, so answering `null` here made every align in e2e take the catch
    // branch and log a failure for an action the fake never performed.
    return { aligned: [], leftAlone: [], playing: 0 };
  });
}
