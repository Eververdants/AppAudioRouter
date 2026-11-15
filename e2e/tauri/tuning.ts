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

  const {
    DELAY_MAX_MS,
    PRIMARY_VOLUME_MIN_PERCENT,
    SOURCE_VOLUME_NEUTRAL,
    SOURCE_VOLUME_MAX,
    MAX_DEVICE_ID_LEN,
  } = window.__AAR_CONSTANTS__;

  /** `audio::routing::validate_device_id` (`routing/endpoints.rs`): the key is
   *  checked even though a delay never reaches a COM call — a blank or absurd id
   *  is an entry no enumeration can name, list back or clear. */
  const validateDeviceId = (deviceId: string): void => {
    if (deviceId.length === 0) throw new Error('empty device id');
    if (deviceId.length > MAX_DEVICE_ID_LEN) throw new Error('device id too long');
  };

  /** `DelayMap::default_of`: the device's own delay, 0 when unset. The route
   *  layer's delete-on-equal rule reads this, so the fake keeps the device layer
   *  it already stores rather than pretending it cannot see it. */
  const deviceDelayOf = (deviceId: string): number =>
    state.delays.find(([id]: [string, number]) => id === deviceId)?.[1] ?? 0;

  /** `VolumeMap::default_of`: the device's own share, 100 (the neutral) when
   *  unset. */
  const deviceShareOf = (deviceId: string): number =>
    state.volumes.find(([id]: [string, number]) => id === deviceId)?.[1] ?? 100;

  handlers.set('get_device_delays', () => state.delays);
  handlers.set('set_device_delay', (payload) => {
    const deviceId = String(payload.deviceId);
    const delayMs = Number(payload.delayMs);
    // `delay_ms: i32` never deserializes a non-finite value, and the command
    // validates the key before `DelayConfig::set` refuses a magnitude past the
    // rail. 0 removes the entry; anything else is persisted so a later boot
    // reads the same number back.
    if (!Number.isFinite(delayMs)) {
      throw new Error(`delay ${payload.delayMs} is not a whole number of milliseconds`);
    }
    validateDeviceId(deviceId);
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
    // `percent: u32` never deserializes a negative, and the command body refuses
    // anything above 100 before it validates the key. `VolumeConfig::set` then
    // clears the entry at the neutral 100 — the same rule the route layer keeps.
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      throw new Error('volume out of range 0-100');
    }
    validateDeviceId(deviceId);
    const rest = state.volumes.filter(([id]: [string, number]) => id !== deviceId);
    state.volumes = percent === 100 ? rest : [...rest, [deviceId, percent]];
    return null;
  });
  handlers.set('get_route_delays', () => state.routeDelays);
  handlers.set('set_route_delay', (payload) => {
    const exeName = String(payload.exeName);
    const deviceId = String(payload.deviceId);
    const delayMs = Number(payload.delayMs);
    // `set_route_delay`: the key is required, then validated, then
    // `DelayMap::store_override` refuses a magnitude past the rail and removes
    // the override when it repeats the device's own value — inheriting is the
    // absence, and a second copy of the same number is a drift waiting to happen.
    if (!Number.isFinite(delayMs)) {
      throw new Error(`delay ${payload.delayMs} is not a whole number of milliseconds`);
    }
    if (exeName.trim().length === 0) {
      throw new Error('a route delay needs the program it applies to');
    }
    validateDeviceId(deviceId);
    if (Math.abs(delayMs) > DELAY_MAX_MS) {
      throw new Error(`delay ${delayMs} ms is outside the supported ±${DELAY_MAX_MS} ms bound`);
    }
    const rest = state.routeDelays.filter(
      ([e, d]) => !(e.toLowerCase() === exeName.toLowerCase() && d === deviceId),
    );
    state.routeDelays =
      delayMs === deviceDelayOf(deviceId)
        ? rest
        : [...rest, [exeName, deviceId, delayMs] as [string, string, number]];
    return null;
  });
  handlers.set('get_route_volumes', () => state.routeVolumes);
  handlers.set('set_route_volume', (payload) => {
    const exeName = String(payload.exeName);
    const deviceId = String(payload.deviceId);
    const percent = Number(payload.percent);
    // `set_route_volume`: u32 first, then the key, then the 0-100 rail, then the
    // device id. `VolumeMap::store_override` removes the override at the neutral
    // 100 *or* at the device's own share — the same delete-on-equal the delays
    // keep, so writing the inherited number back returns the copy to its device.
    if (!Number.isFinite(percent) || percent < 0) {
      throw new Error('volume out of range 0-100');
    }
    if (exeName.trim().length === 0) {
      throw new Error('a route share needs the program it applies to');
    }
    if (percent > 100) throw new Error('volume out of range 0-100');
    validateDeviceId(deviceId);
    const rest = state.routeVolumes.filter(
      ([e, d]) => !(e.toLowerCase() === exeName.toLowerCase() && d === deviceId),
    );
    state.routeVolumes =
      percent >= 100 || percent === deviceShareOf(deviceId)
        ? rest
        : [...rest, [exeName, deviceId, percent]];
    return null;
  });
  handlers.set('get_primary_volumes', () => state.primaryVolumes);
  handlers.set('set_primary_volume', (payload) => {
    const exeName = String(payload.exeName);
    const percent = Number(payload.percent);
    // `PrimaryVolumeMap::store`: the span is the floor through the neutral
    // value — a stored 0 would make the captured stream true silence — and a
    // blank program name is a key nothing can read back. 100 (the neutral) is
    // stored as "no entry", and one exe holds one entry whatever case it was
    // written under, the same rule every exe-keyed map keeps.
    if (exeName.trim().length === 0) {
      throw new Error('a program volume needs the program it applies to');
    }
    if (
      !Number.isFinite(percent) ||
      percent < PRIMARY_VOLUME_MIN_PERCENT ||
      percent > SOURCE_VOLUME_NEUTRAL
    ) {
      throw new Error(
        `primary volume ${percent} is out of range (${PRIMARY_VOLUME_MIN_PERCENT}–${SOURCE_VOLUME_NEUTRAL})`,
      );
    }
    const rest = state.primaryVolumes.filter(
      ([name]) => name.toLowerCase() !== exeName.toLowerCase(),
    );
    state.primaryVolumes = percent === SOURCE_VOLUME_NEUTRAL ? rest : [...rest, [exeName, percent]];
    return null;
  });
  handlers.set('get_source_volumes', () => state.sourceVolumes);
  handlers.set('set_source_volume', (payload) => {
    const exeName = String(payload.exeName);
    const percent = Number(payload.percent);
    // `set_source_volume`: the key is required, then `SourceVolumeMap::store`
    // refuses a level past the ceiling rather than clamping. 100 is the neutral
    // and is stored as "no entry"; one exe holds one entry whatever its case.
    if (!Number.isFinite(percent) || percent < 0) {
      throw new Error(`source volume ${percent} is out of range (0–${SOURCE_VOLUME_MAX})`);
    }
    if (exeName.trim().length === 0) {
      throw new Error('a program level needs the program it applies to');
    }
    if (percent > SOURCE_VOLUME_MAX) {
      throw new Error(`source volume ${percent} is out of range (0–${SOURCE_VOLUME_MAX})`);
    }
    const rest = state.sourceVolumes.filter(
      ([name]) => name.toLowerCase() !== exeName.toLowerCase(),
    );
    state.sourceVolumes = percent === SOURCE_VOLUME_NEUTRAL ? rest : [...rest, [exeName, percent]];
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
