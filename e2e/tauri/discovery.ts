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
  handlers.set('diagnose_path', (payload) => {
    // The real command walks Core Audio (`commands/diagnostics.rs`); the fake
    // answers from the books the specs wrote, in the same shape and the same
    // order: session, capture endpoint, engine, one stage per copy, the feeds,
    // the output. The scripted graph's device and session lists are always
    // readable, so the `unknown` branches a failed read would take are
    // unreachable here — an absent copy is the permanent absence that warns,
    // never the failed read that stays unknown.
    type DiagDevice = {
      id: string;
      name: string;
      caps?: { sample_rate: number; channels: number };
    };
    const devices = state.devices as DiagDevice[];
    const sessions = state.sessions;
    const label = (d: DiagDevice | undefined): string | undefined =>
      d?.caps ? `${d.caps.sample_rate / 1000} kHz · ${d.caps.channels} ch` : undefined;
    const deviceById = (id: string | undefined): DiagDevice | undefined =>
      id === undefined ? undefined : devices.find((d) => d.id === id);
    const defaultDevice = deviceById(state.defaultDeviceId) ?? devices[0];

    // `active_routes` are the engine-backed routes: a single-device route runs
    // no engine (a tap-only one is deliberately left out), so only a
    // multi-device entry is a route the diagnosis can find.
    const routePids = Object.keys(state.routes)
      .filter((pid) => (state.routes[pid]?.length ?? 0) > 1)
      .map(Number);
    const pidArg = payload.pid == null ? undefined : Number(payload.pid);
    const chosenPid =
      pidArg ??
      routePids[0] ??
      sessions.find((s) => s.playing === true && s.pid !== 0)?.pid ??
      sessions[0]?.pid;
    const session = sessions.find((s) => s.pid === chosenPid);
    const route = (() => {
      if (chosenPid === undefined) return undefined;
      const ids = state.routes[String(chosenPid)];
      if (ids === undefined || ids.length <= 1) return undefined;
      return {
        pid: chosenPid,
        deviceIds: ids,
        generation: state.routeGenerations[String(chosenPid)] ?? 0,
      };
    })();
    const program =
      session?.display_name ??
      session?.exe_name ??
      (chosenPid === undefined ? 'no program' : `pid ${chosenPid}`);

    const stages: { id: string; state: string; title: string; detail: string; meta?: string }[] =
      [];

    // 1 · the session
    if (session !== undefined) {
      const playing = session.playing === true;
      const endpoint = deviceById(session.device_ids?.[0]);
      let detail = `pid ${session.pid} · ${
        playing ? 'producing audio' : 'not producing audio right now'
      }`;
      if (endpoint !== undefined) {
        detail += playing ? ` · through ${endpoint.name}` : ` · session on ${endpoint.name}`;
      }
      stages.push({
        id: 'session',
        state: playing ? 'ok' : 'warn',
        title: `Session · ${program}`,
        detail,
      });
    } else {
      stages.push({
        id: 'session',
        state: 'fail',
        title: 'Session · none',
        detail: 'No program is holding an audio session on this machine.',
      });
    }

    // 2 · the capture endpoint
    if (defaultDevice !== undefined) {
      const build = state.osSupport.build;
      stages.push({
        id: 'endpoint',
        state: 'ok',
        title: `Capture · ${defaultDevice.name}`,
        detail:
          build === null
            ? 'Process loopback from the system default'
            : `Process loopback from the system default · Windows build ${build}`,
        meta: label(defaultDevice),
      });
    } else {
      stages.push({
        id: 'endpoint',
        state: 'unknown',
        title: 'Capture · system default',
        detail: 'The default endpoint could not be read.',
      });
    }

    // 3 · the engine
    const LOOPBACK_BUILD = 20348; // `platform::LOOPBACK_BUILD`
    if (route !== undefined && !state.osSupport.loopback) {
      stages.push({
        id: 'engine',
        state: 'fail',
        title: `Engine · duplicating to ${route.deviceIds.length}`,
        detail: `Multi-device output needs Windows 11 build ${LOOPBACK_BUILD} or newer; this machine reports ${
          state.osSupport.build ?? 'an unreadable build'
        }. The program's own audio is untouched.`,
      });
    } else if (route !== undefined) {
      stages.push({
        id: 'engine',
        state: 'ok',
        title: `Engine · duplicating to ${route.deviceIds.length}`,
        detail: `generation ${route.generation} · pid ${route.pid}`,
      });
    } else {
      stages.push({
        id: 'engine',
        state: 'ok',
        title: 'Engine · not running',
        detail: 'Windows plays this program directly; there is nothing to duplicate.',
      });
    }

    // 4 · the copies, one stage each — a copy is its own device with its own
    // clock, so merging them made the second device's warning read like a
    // footnote to the first.
    if (route !== undefined) {
      const ready =
        state.readyGenerations[String(route.pid)] === state.routeGenerations[String(route.pid)];
      route.deviceIds.slice(1).forEach((id) => {
        const device = deviceById(id);
        // The fake's engine never converts (the scripted graph reports no
        // conversions), so every copy plays as captured; its latency is the
        // same 20 ms `get_active_duplications` reports once the engine is ready.
        const latency = ready ? '20 ms' : 'not measured';
        if (device !== undefined) {
          stages.push({
            id: 'mirror',
            state: 'ok',
            title: device.name,
            detail: `Software delay ${latency} · Plays as captured.`,
            meta: label(device),
          });
        } else {
          stages.push({
            id: 'mirror',
            state: 'warn',
            title: id.slice(0, 12),
            detail: 'The device is not present; its copy is silent.',
          });
        }
      });
    } else {
      stages.push({
        id: 'mirror',
        state: 'ok',
        title: 'Copies',
        detail: 'No copies on this route.',
      });
    }

    // 5 · the feeds, resolved by executable: the tap ledger is keyed by the
    // holder (lowest pid) while the diagnosis is asked about whichever process
    // is sounding, so any process of this program carrying a rule means it feeds.
    const exe = session?.exe_name;
    const targets =
      exe === undefined
        ? []
        : state.feeds
            .filter(([s]: [string, string]) => s.toLowerCase() === exe.toLowerCase())
            .map(([, t]: [string, string]) => t);
    const carrierConfigured =
      state.feedCarrier.render !== null && state.feedCarrier.capture !== null;
    // The fake keeps no tap ledger; a rule with a configured carrier on a
    // loopback machine is delivered (`set_feed_target` answers delivered:true),
    // which is the healthy state the real `feeding` read reports.
    const feeding = targets.length > 0 && carrierConfigured && state.osSupport.loopback;
    let feedState = 'ok';
    let feedDetail = 'No feeds on this program.';
    if (targets.length > 0) {
      if (!carrierConfigured) {
        feedState = 'warn';
        feedDetail = 'Recorded but silent: no carrier pair is configured — pick one in Settings.';
      } else if (feeding) {
        feedDetail =
          "Writing into the carrier's playback side; each target records from the recording " +
          "side, its input replaced. The program's own output is unaffected.";
      } else {
        feedState = 'warn';
        feedDetail = 'The write into the carrier is down; selecting the feed again restores it.';
      }
    }
    stages.push({ id: 'feed', state: feedState, title: 'Feeds', detail: feedDetail });

    // 6 · the output: a routed program plays where the route says; an unrouted
    // one plays where its own session was found, and only a program with no
    // endpoint to name falls back to the system default.
    const routePrimary = route?.deviceIds[0];
    const sessionPrimary = session?.device_ids?.[0];
    const output = deviceById(routePrimary ?? sessionPrimary) ?? defaultDevice;
    if (output !== undefined) {
      let detail: string;
      if (route !== undefined) {
        detail = "Plays as captured — the engine records in this device's own format.";
      } else if (
        sessionPrimary !== undefined &&
        defaultDevice !== undefined &&
        sessionPrimary !== defaultDevice.id
      ) {
        detail = `Windows plays this program directly here: its own session is on this endpoint, not on the system default (${defaultDevice.name}).`;
      } else {
        detail = 'Windows plays this program directly; there is no capture to convert.';
      }
      stages.push({
        id: 'output',
        state: 'ok',
        title: `Output · ${output.name}`,
        detail,
        meta: label(output),
      });
    } else {
      stages.push({
        id: 'output',
        state: 'unknown',
        title: 'Output',
        detail: 'The output endpoint could not be read.',
      });
    }

    return stages;
  });
  handlers.set('export_profile', () => {
    // The real command writes the newest export and answers its path; that
    // path is also what `latest_profile` reports (the export screen's
    // "open the folder" walk), so the fake keeps it in the books.
    const path =
      'C:////////Users////////you////////AppData////////Roaming////////com.eververdants.aar////////exports////////aar-profile-1.json';
    state.lastProfile = path;
    return path;
  });
  handlers.set('latest_profile', () => state.lastProfile ?? null);
  handlers.set('import_profile', (payload) => {
    // The real command takes a `path` (`commands/profile.rs`), not a `files`
    // map, and imports the profile's files ∩ `PROFILE_FILES`. The fake has no
    // filesystem to read, so it models the export→import round trip the UI
    // offers: a complete profile carries all nine managed files.
    const path = payload.path;
    if (typeof path !== 'string' || path.length === 0) {
      throw new Error('a profile import needs the file to restore from');
    }
    const managed = [
      'route-memory.json',
      'route-rules.json',
      'device-delays.json',
      'device-volumes.json',
      'source-volumes.json',
      'primary-volumes.json',
      'feed-memory.json',
      'feed-carrier.json',
      'app-settings.json',
    ];
    return {
      imported: managed,
      untouched: [],
      backup_dir:
        'C:////////Users////////you////////AppData////////Roaming////////com.eververdants.aar////////backups////////1',
      restart_required: true,
    };
  });
  handlers.set('get_default_device', () => {
    // `get_default_render_device` answers Err when the machine has no default
    // endpoint; the fake's scripted graph always names one, but an empty list
    // must refuse the same way rather than answer `undefined` as if it were a
    // device.
    const device =
      state.devices.find((d: BridgeDevice) => d.id === state.defaultDeviceId) ?? state.devices[0];
    if (device === undefined) {
      throw new Error('GetDefaultAudioEndpoint failed: no default render endpoint');
    }
    return device;
  });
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
