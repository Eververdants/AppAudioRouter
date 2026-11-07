import type { BridgeDevice } from './types';

/**
 * What is out there on the machine: the endpoints, the sessions, the apps with a
 * window, the icon for one executable, and the engines whose latency the board
 * reads. Mirrors `src-tauri/src/commands/discovery.rs`, down to
 * `get_active_duplications` living here rather than with the routes — it is a
 * read of what exists, even though the books it reports are the ones `apply_route`
 * wrote.
 *
 * Runs **inside the page**, after the core, and closes over nothing from this
 * module: the books its command bodies read come off `window.__AAR_BRIDGE__`, and
 * nothing else crosses the serialization boundary.
 */
export function registerDiscoveryCommands(): void {
  const { state, handlers } = window.__AAR_BRIDGE__;

  handlers.set('list_devices', () => state.devices);
  handlers.set('list_sessions', () => state.sessions);
  handlers.set('get_process_icon', (payload) => {
    // A deterministic tile hashed from the executable name, so the specs
    // exercise the real RGBA→data-URL path without binary fixtures. An
    // unknown pid reads as "no icon", the way a dead process would.
    const session = state.sessions.find((s) => s.pid === Number(payload.pid));
    if (session === undefined) return null;
    let hash = 0;
    for (const ch of session.exe_name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const rgba = new Uint8ClampedArray(8 * 8 * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = hash & 0xff;
      rgba[i + 1] = (hash >> 8) & 0xff;
      rgba[i + 2] = (hash >> 16) & 0xff;
      rgba[i + 3] = 255;
    }
    return { width: 8, height: 8, rgba: btoa(String.fromCharCode(...rgba)) };
  });
  handlers.set('diagnose_path', () => {
    // The real command walks Core Audio; the fake answers from the books the
    // specs wrote, in the same shape, so the page can be exercised without a
    // sound card. One stage per copy and a feeds stage, same as the real walk;
    // the format line rides `meta`, the way the backend's payload carries it.
    const devices = state.devices as Array<{
      id: string;
      name: string;
      caps?: { sample_rate: number; channels: number };
    }>;
    const label = (d: { caps?: { sample_rate: number; channels: number } }) =>
      d.caps ? d.caps.sample_rate / 1000 + ' kHz · ' + d.caps.channels + ' ch' : undefined;
    const session = state.sessions[0];
    const playing = session?.playing === true;
    return [
      {
        id: 'session',
        state: 'ok',
        title: 'Session · ' + (session?.display_name ?? session?.exe_name ?? 'none'),
        detail: session
          ? 'pid ' +
            session.pid +
            (playing ? ' · producing audio' : ' · not producing audio right now')
          : 'no program',
      },
      {
        id: 'endpoint',
        state: 'ok',
        title: 'Capture · ' + (devices[0]?.name ?? 'system default'),
        detail: 'Process loopback from the system default',
        meta: devices[0] ? label(devices[0]) : undefined,
      },
      {
        id: 'engine',
        state: 'ok',
        title: 'Engine · not running',
        detail: 'Windows plays this program directly; there is nothing to duplicate.',
      },
      { id: 'mirror', state: 'ok', title: 'Copies', detail: 'No copies on this route.' },
      { id: 'feed', state: 'ok', title: 'Feeds', detail: 'No feeds on this program.' },
      {
        id: 'output',
        state: 'ok',
        title: 'Output · ' + (devices[0]?.name ?? 'system default'),
        detail: 'Windows plays this program directly; there is no capture to convert.',
        meta: devices[0] ? label(devices[0]) : undefined,
      },
    ];
  });
  handlers.set(
    'export_profile',
    () =>
      'C:////////Users////////you////////AppData////////Roaming////////com.eververdants.aar////////exports////////aar-profile-1.json',
  );
  handlers.set('latest_profile', () => null);
  handlers.set('import_profile', (payload) => ({
    imported: Object.keys((payload as { files?: Record<string, unknown> }).files ?? {}),
    untouched: [],
    backup_dir:
      'C:////////Users////////you////////AppData////////Roaming////////com.eververdants.aar////////backups////////1',
    restart_required: true,
  }));
  handlers.set(
    'get_default_device',
    () =>
      state.devices.find((d: BridgeDevice) => d.id === state.defaultDeviceId) ?? state.devices[0],
  );
  handlers.set('list_capture_devices', () => state.captureDevices);
  handlers.set('list_window_apps', () => state.windowApps);
  // The fake machine is a current Windows 11: loopback — multi-device output
  // and feeds — is available and the routing channel is attested, so the entry
  // points stay quiet. `platform.rs` reads the real registry; the fake has
  // nothing to read, and a spec stages an older machine through `osSupport`.
  handlers.set('os_support', () => state.osSupport);
  handlers.set('get_active_duplications', () => {
    // The real command lists *engines*, so single-device routes — which
    // have none — never appear here. Parallel arrays, same order as the
    // real engine reports them: the primary has no stream of ours to ask,
    // so its entry is `null` — the same "not measured" the real backend
    // sends for it, and for the copies too until the engine whose
    // generation reported `duplication-ready` is still the live one.
    //
    // The one state this graph cannot reach is the held engine — every copy
    // failed, the engine stays registered and reports the primary alone —
    // because a fake mirror never fails. The rule it would exercise lives in
    // `duplication/inventory.rs` and is pinned by the engine's own tests.
    return Object.entries(state.routes)
      .filter(([, deviceIds]) => deviceIds.length > 1)
      .map(([pid, deviceIds]) => ({
        pid: Number(pid),
        generation: state.routeGenerations[pid] ?? 0,
        deviceIds,
        latencyMs: deviceIds.map((_, index) =>
          index === 0 || state.readyGenerations[pid] !== state.routeGenerations[pid] ? null : 20,
        ),
        // The third parallel array, in step with `latencyMs`: the depth before
        // the copy's own delay. The fake machine's copies carry no delays, so
        // it reads the same 20 ms wherever the total does.
        pipelineMs: deviceIds.map((_, index) =>
          index === 0 || state.readyGenerations[pid] !== state.routeGenerations[pid] ? null : 20,
        ),
      }));
  });
}
