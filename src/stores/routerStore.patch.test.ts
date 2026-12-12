import { describe, expect, it } from 'vitest';
import i18next from 'i18next';

import type { AudioSession } from '@/lib/types';

import {
  SPEAKERS,
  TV,
  HEADPHONES,
  MUSIC,
  GAME,
  installBackend,
  lastLog,
  reset,
  state,
} from '@/test/routerHarness';

describe('plugDevice', () => {
  it('plugs an unrouted program and offers the way back', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      selectedPids: [1001],
      autoRemember: true,
    });

    await state().plugDevice('tv');

    const apply = backend.calls.find((call) => call.cmd === 'apply_route');
    expect(apply?.args).toMatchObject({
      pid: 1001,
      exeName: 'music.exe',
      deviceIds: ['tv'],
      remember: true,
    });
    expect(state().routedPids[1001]).toEqual(['tv']);
    expect(state().engineGenerations[1001]).toBe(0);
    expect(state().rememberedRoutes).toEqual([{ exeName: 'music.exe', deviceIds: ['tv'] }]);
    expect(state().undoSnapshot).toMatchObject({
      offer: 'plug',
      remembered: true,
      deviceName: 'TV',
      entries: [{ pid: 1001, exeName: 'music.exe', previous: null }],
    });
    expect(lastLog()?.level).toBe('success');
    expect(state().applying).toBe(false);
  });

  it('joins a routed program as a copy on the tail, leaving the seat alone', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      selectedPids: [1001],
      routedPids: { 1001: ['speakers'] },
      // A copy's own delay does not move the seat: it makes the copy wait
      // longer, it never pulls the slow device out of the first place. (A
      // value below the seat's would — that device would have to play earlier
      // than the seat, which no copy can do.)
      deviceDelays: { tv: 30 },
    });

    await state().plugDevice('tv');

    expect(state().routedPids[1001]).toEqual(['speakers', 'tv']);
    expect(backend.calls.find((c) => c.cmd === 'apply_route')?.args.deviceIds).toEqual([
      'speakers',
      'tv',
    ]);
    expect(state().undoSnapshot?.entries[0]?.previous).toEqual(['speakers']);
  });

  it('seats the device the delay values hold last, not the one just clicked', async () => {
    // The structural half of sync: the seat is the path Windows plays, so no
    // delay reaches it; a copy can only be held *later*. The device that must
    // not be held is the one the values say is earliest, and that is the one
    // that has to lead — otherwise the slower copy behind it is pushed further
    // behind and can never be pulled in. A headset with its own unavoidable
    // latency is exactly the device that must lead.
    const backend = installBackend({ sessions: [{ ...MUSIC, device_ids: ['speakers'] }] });
    reset({
      devices: [SPEAKERS, HEADPHONES],
      sessions: [{ ...MUSIC, device_ids: ['speakers'] }],
      selectedPids: [MUSIC.pid],
      // The speakers are the fast one: they are held 245 ms to match the headset.
      deviceDelays: { speakers: 245 },
    });

    await state().plugDevice('headphones');

    expect(state().routedPids[MUSIC.pid]).toEqual(['headphones', 'speakers']);
    expect(backend.calls.find((c) => c.cmd === 'apply_route')?.args.deviceIds).toEqual([
      'headphones',
      'speakers',
    ]);
    // The reorder is said out loud: the order on the board is not the one the
    // click asked for.
    expect(
      state().logs.some(
        (entry) =>
          entry.message ===
          i18next.t('log.seatForSync', { process: 'music.exe', device: 'Headphones' }),
      ),
    ).toBe(true);
  });

  it('says when a route is left with a seat no delay can hold back', async () => {
    // ⇄ is the user's own call, so it is not refused — but a group whose seat
    // is a device the engine would have to hold cannot line up, and that has to
    // be said where they can read it.
    installBackend({ sessions: [{ ...MUSIC, device_ids: ['headphones'] }] });
    reset({
      devices: [SPEAKERS, HEADPHONES],
      sessions: [{ ...MUSIC, device_ids: ['headphones'] }],
      routedPids: { [MUSIC.pid]: ['headphones', 'speakers'] },
      deviceDelays: { speakers: 245 },
    });

    await state().makeMain(MUSIC.pid, 'speakers');

    expect(state().routedPids[MUSIC.pid]).toEqual(['speakers', 'headphones']);
    expect(
      state().logs.some((entry) =>
        entry.message.startsWith(
          i18next.t('log.seatCannotHold', {
            process: 'music.exe',
            device: 'Speakers',
            own: 245,
            slowest: 0,
          }),
        ),
      ),
    ).toBe(true);
  });

  it('appends to the device an unrouted program is heard on, keeping it the seat', async () => {
    // The verb is "add an output", and the seat is structural: only a copy has
    // a delay at all, so a click that *moved* the program would hand the copy
    // seat to whatever it was already playing through. A Bluetooth headset
    // there can never be brought into step — software delay only adds, and what
    // it needs is to be earlier — so adding must leave the seat where it is.
    const backend = installBackend({ sessions: [{ ...MUSIC, device_ids: ['headphones'] }] });
    reset({
      devices: [HEADPHONES, SPEAKERS],
      sessions: [{ ...MUSIC, device_ids: ['headphones'] }],
      selectedPids: [MUSIC.pid],
      // The system default is the other device: the program's own endpoint is
      // what it is actually playing through, and the stage prints the same.
      defaultDeviceId: 'speakers',
    });

    await state().plugDevice('speakers');

    expect(state().routedPids[MUSIC.pid]).toEqual(['headphones', 'speakers']);
    expect(backend.calls.find((c) => c.cmd === 'apply_route')?.args.deviceIds).toEqual([
      'headphones',
      'speakers',
    ]);
    // A copy means an engine, and the hand's way back is a stop of the whole
    // route — the program was not routed before this click.
    expect(state().engineGenerations[MUSIC.pid]).toBeGreaterThan(0);
    expect(state().undoSnapshot?.entries[0]?.previous).toBeNull();
  });

  it('opens the route on the clicked device when the program reports no endpoint', async () => {
    // A program with no endpoint of its own is not sitting anywhere — the
    // system default is only the row's fallback, and Windows will put the
    // program wherever this route says. Appending to the default here would
    // turn "send this one to the TV" into "the TV and the laptop's speakers",
    // and on a machine whose default is the slower device it would hand the
    // copy seat to the one that cannot be brought in step.
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      selectedPids: [MUSIC.pid],
      defaultDeviceId: 'speakers',
    });

    await state().plugDevice('tv');

    expect(state().routedPids[MUSIC.pid]).toEqual(['tv']);
    expect(backend.calls.find((c) => c.cmd === 'apply_route')?.args.deviceIds).toEqual(['tv']);
  });

  it('pins a program on the device it already follows, alone', async () => {
    // The click on that very device is still a landing, and it means "stop
    // following the default and stay here" — one device, no copy.
    const backend = installBackend({ sessions: [{ ...MUSIC, device_ids: ['tv'] }] });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [{ ...MUSIC, device_ids: ['tv'] }],
      selectedPids: [MUSIC.pid],
      defaultDeviceId: 'speakers',
    });

    await state().plugDevice('tv');

    expect(state().routedPids[MUSIC.pid]).toEqual(['tv']);
    expect(backend.calls.find((c) => c.cmd === 'apply_route')?.args.deviceIds).toEqual(['tv']);
    expect(state().engineGenerations[MUSIC.pid]).toBe(0);
  });

  it('does not remember the route when auto-remember is off', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS],
      sessions: [MUSIC],
      selectedPids: [1001],
      autoRemember: false,
    });

    await state().plugDevice('speakers');

    expect(backend.calls.find((c) => c.cmd === 'apply_route')?.args.remember).toBe(false);
    expect(state().rememberedRoutes).toEqual([]);
  });

  it('plugs every selected program and skips the one already plugged there', async () => {
    const backend = installBackend({ sessions: [MUSIC, GAME] });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC, GAME],
      selectedPids: [1001, 1002],
      routedPids: { 1002: ['tv'] },
    });

    await state().plugDevice('tv');

    // music.exe gets the plug; game.exe is already there and is skipped, so the
    // second [+] press cannot put one device on a route twice.
    const applies = backend.calls.filter((c) => c.cmd === 'apply_route');
    expect(applies).toHaveLength(1);
    expect(applies[0]?.args).toMatchObject({ pid: 1001, deviceIds: ['tv'] });
    expect(state().routedPids[1002]).toEqual(['tv']);
    // The log names what moved: one program (the one already plugged in was
    // skipped, not routed a second time).
    expect(lastLog()?.message).toContain('music.exe');
  });

  it('a plug that changes nothing says so in the log instead of returning silently', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS],
      sessions: [MUSIC],
      selectedPids: [1001],
      routedPids: { 1001: ['speakers'] },
    });

    await state().plugDevice('speakers');

    expect(backend.calls.filter((c) => c.cmd === 'apply_route')).toHaveLength(0);
    expect(lastLog()?.message).toBe(i18next.t('log.plugNoop', { device: 'Speakers' }));
    expect(lastLog()?.level).toBe('info');
    // And nothing was routed a second time, so there is nothing to undo.
    expect(state().undoSnapshot).toBeNull();
  });

  it('lands on the sibling that already holds the program’s route', async () => {
    // The assignment and the engine are the executable's, kept under whichever
    // pid landed them. Plugging a sibling instead would leave the old engine
    // running beside the new one — two captures of one tree — and the undo
    // offer would name a pid whose stop finds nothing to stop.
    const SIBLING: AudioSession = { pid: 1005, exe_name: 'music.exe' };
    const backend = installBackend({ sessions: [MUSIC, SIBLING] });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC, SIBLING],
      selectedPids: [MUSIC.pid],
      routedPids: { [SIBLING.pid]: ['tv'] },
    });

    await state().plugDevice('speakers');

    const apply = backend.calls.find((call) => call.cmd === 'apply_route');
    expect(apply?.args).toMatchObject({ pid: SIBLING.pid, exeName: 'music.exe' });
    expect(state().routedPids[MUSIC.pid]).toBeUndefined();
    expect(state().routedPids[SIBLING.pid]).toEqual(['tv', 'speakers']);
    expect(state().undoSnapshot?.entries[0]).toMatchObject({
      pid: SIBLING.pid,
      previous: ['tv'],
    });
  });

  it('refuses the carrier’s playback side, the device that is not there, and an empty selection', async () => {
    const backend = installBackend({
      carrier: { render: 'speakers', capture: 'cable-out' },
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      selectedPids: [1001],
      feedCarrier: { render: 'speakers', capture: 'cable-out' },
    });

    await state().plugDevice('speakers');
    await state().plugDevice('headphones');
    await state().plugDevice('tv'); // the one real plug, after the refusals

    expect(backend.calls.filter((c) => c.cmd === 'apply_route')).toHaveLength(1);

    // And with nothing selected the verb has nothing to act on.
    reset({ devices: [SPEAKERS, TV], sessions: [MUSIC], selectedPids: [] });
    await state().plugDevice('tv');
    expect(state().routedPids).toEqual({});
  });

  it('reports a rejected plug and leaves the route state alone', async () => {
    const backend = installBackend({ fail: (cmd) => cmd === 'apply_route' });
    reset({
      devices: [SPEAKERS],
      sessions: [MUSIC],
      selectedPids: [1001],
    });

    await state().plugDevice('speakers');

    expect(state().routedPids[1001]).toBeUndefined();
    expect(state().undoSnapshot).toBeNull();
    expect(lastLog()?.level).toBe('error');
    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(true);
  });

  it('keeps the processes that succeeded when only some were rejected', async () => {
    installBackend({
      sessions: [MUSIC, GAME],
      // The second process is the one the backend refuses.
      fail: (cmd, args) => cmd === 'apply_route' && args.pid === 1002,
    });
    reset({
      devices: [SPEAKERS],
      sessions: [MUSIC, GAME],
      selectedPids: [1001, 1002],
    });

    await state().plugDevice('speakers');

    expect(state().routedPids[1001]).toEqual(['speakers']);
    expect(state().routedPids[1002]).toBeUndefined();
    expect(state().undoSnapshot?.entries).toHaveLength(1);
    expect(lastLog()?.level).toBe('error');
  });

  it('asks the engines again once the plug resolves', async () => {
    // The engine agent's requirement: a stop that lands later than this
    // resolve can tear the engine down behind the badges, so the pass has to
    // run on the resolve — the readings come back with the route instead of
    // waiting for Core Audio.
    const backend = installBackend({ devices: [SPEAKERS, TV, HEADPHONES] });
    reset({
      devices: [SPEAKERS, TV, HEADPHONES],
      sessions: [MUSIC],
      selectedPids: [MUSIC.pid],
    });

    await state().plugDevice('tv');
    await state().plugDevice('headphones');

    const seen = backend.calls.map((call) => call.cmd);
    expect(seen.lastIndexOf('apply_route')).toBeLessThan(
      seen.lastIndexOf('get_active_duplications'),
    );
    // The engine drives the copies; the seat (tv, index 0) is Windows' own and
    // never carries a reading. The last plug made headphones the copy.
    expect(state().deviceLatencyMs.headphones).toBe(20);
    expect(state().deviceLatencyMs.tv).toBeUndefined();
  });
});

describe('unplugDevice', () => {
  it('takes one device off a multi-device route and offers the list back', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      routedPids: { 1001: ['speakers', 'tv'] },
      engineGenerations: { 1001: 1 },
      autoRemember: true,
    });

    await state().unplugDevice(1001, 'tv');

    const apply = backend.calls.find((c) => c.cmd === 'apply_route');
    expect(apply?.args).toMatchObject({
      pid: 1001,
      deviceIds: ['speakers'],
      remember: true,
    });
    expect(state().routedPids[1001]).toEqual(['speakers']);
    expect(state().undoSnapshot).toMatchObject({
      offer: 'unplug',
      deviceName: 'TV',
      entries: [{ pid: 1001, previous: ['speakers', 'tv'] }],
    });
    expect(lastLog()?.message).toContain('TV');
  });

  it('takes the whole route down when the last device leaves, and the undo puts it back', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      routedPids: { 1001: ['tv'] },
      engineGenerations: { 1001: 0 },
      autoRemember: true,
      rememberedRoutes: [{ exeName: 'music.exe', deviceIds: ['tv'] }],
    });

    await state().unplugDevice(1001, 'tv');

    // The stop path, not an empty apply_route: the backend refuses an empty
    // list, and the stop is what releases the fixed endpoint.
    expect(backend.calls.some((c) => c.cmd === 'stop_route')).toBe(true);
    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(false);
    expect(state().routedPids[1001]).toBeUndefined();
    // The stop alone leaves the memory alone — but this unplug offered to put
    // the route back, and undoing it clears the memory the plug wrote, exactly
    // as undoing a route always has.
    expect(state().undoSnapshot).toMatchObject({
      offer: 'stop',
      entries: [{ pid: 1001, previous: ['tv'] }],
    });

    // The undo replays the previous list (it was a real route, not a first
    // plug), and the memory is written straight back with it — same devices,
    // so nothing to clear.
    await state().undoLastRoute();

    expect(backend.calls.find((c) => c.cmd === 'apply_route')?.args.deviceIds).toEqual(['tv']);
    expect(state().routedPids[1001]).toEqual(['tv']);
  });

  it('is a no-op for a device the program is not plugged into', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      routedPids: { 1001: ['tv'] },
    });

    await state().unplugDevice(1001, 'speakers');

    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(false);
    expect(state().routedPids[1001]).toEqual(['tv']);
    expect(state().undoSnapshot).toBeNull();
  });

  it('hands the seat to the output that needs no holding when the seat leaves', async () => {
    // Unplugging the main output is not a choice of a new order: the seat falls
    // to whatever copy stood next, and a copy carries a delay value the seat
    // cannot spend. The remaining list is therefore seated the way a landing
    // seats one — the smallest value first, which is the device calibration
    // wrote 0 for (the physically slowest, the only one that cannot be held).
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV, HEADPHONES],
      sessions: [MUSIC],
      routedPids: { 1001: ['speakers', 'headphones', 'tv'] },
      engineGenerations: { 1001: 1 },
      deviceDelays: { headphones: 120, tv: 40 },
      autoRemember: true,
    });

    await state().unplugDevice(1001, 'speakers');

    const apply = backend.calls.find((c) => c.cmd === 'apply_route');
    expect(apply?.args.deviceIds).toEqual(['tv', 'headphones']);
    expect(state().routedPids[1001]).toEqual(['tv', 'headphones']);
    expect(lastLog()?.message).toContain('TV');
  });

  it('addresses the route through the program, from any sibling’s row', async () => {
    const SIBLING: AudioSession = { pid: 1006, exe_name: 'music.exe' };
    installBackend({ sessions: [MUSIC, SIBLING] });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC, SIBLING],
      routedPids: { [MUSIC.pid]: ['tv', 'speakers'] },
      engineGenerations: { [MUSIC.pid]: 1 },
    });

    await state().unplugDevice(SIBLING.pid, 'tv');

    expect(state().routedPids[MUSIC.pid]).toEqual(['speakers']);
  });
});

describe('makeMain', () => {
  it('reorders the route so Windows plays the picked device directly', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      routedPids: { 1001: ['speakers', 'tv'] },
      engineGenerations: { 1001: 1 },
    });

    await state().makeMain(1001, 'tv');

    expect(backend.calls.find((c) => c.cmd === 'apply_route')?.args.deviceIds).toEqual([
      'tv',
      'speakers',
    ]);
    expect(state().routedPids[1001]).toEqual(['tv', 'speakers']);
    expect(state().undoSnapshot?.entries[0]?.previous).toEqual(['speakers', 'tv']);
    expect(lastLog()?.message).toContain('TV');
  });

  it('is a no-op when the device already holds the seat or is not on the route', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      routedPids: { 1001: ['tv', 'speakers'] },
      engineGenerations: { 1001: 1 },
    });

    await state().makeMain(1001, 'tv');
    await state().makeMain(1001, 'headphones');

    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(false);
    expect(state().routedPids[1001]).toEqual(['tv', 'speakers']);
  });
});

describe('engine events', () => {
  it('clears the route when the engine reports an error for the live generation', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS],
      sessions: [MUSIC],
      routedPids: { 1001: ['speakers'] },
      engineGenerations: { 1001: 3 },
    });

    state().handleDuplicationStopped({
      pid: 1001,
      generation: 3,
      reason: 'error',
      error: 'device lost',
    });

    expect(state().routedPids[1001]).toBeUndefined();
    expect(state().engineGenerations[1001]).toBeUndefined();
    expect(lastLog()?.level).toBe('error');
    // And it ends through the stop, not just locally: the engine took its
    // mirrors down with itself but not the endpoint Windows was told to play
    // this program on, and an assignment left behind with no route on the rack
    // is one the user has no way to release.
    await new Promise((r) => setTimeout(r, 0));
    expect(backend.calls.some((c) => c.cmd === 'stop_route')).toBe(true);
  });

  it('ignores a stop that belongs to a route that has already been replaced', () => {
    installBackend();
    reset({
      devices: [SPEAKERS],
      sessions: [MUSIC],
      routedPids: { 1001: ['speakers'] },
      engineGenerations: { 1001: 4 },
    });

    state().handleDuplicationStopped({
      pid: 1001,
      generation: 2,
      reason: 'error',
      error: 'stale',
    });

    expect(state().routedPids[1001]).toEqual(['speakers']);
  });

  it('ignores the ack of a stop the store already applied', () => {
    installBackend();
    reset({
      devices: [SPEAKERS],
      sessions: [MUSIC],
      routedPids: {},
      engineGenerations: { 1001: 1 },
    });

    state().handleDuplicationStopped({ pid: 1001, generation: 1, reason: 'stopped', error: null });

    expect(state().routedPids[1001]).toBeUndefined();
    expect(lastLog()).toBeUndefined();
  });

  it('drops only the mirror that failed', () => {
    installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      // The first id is the primary the OS plays itself; 'tv' is the copy.
      routedPids: { 1001: ['speakers', 'tv'] },
      engineGenerations: { 1001: 1 },
    });

    state().handleMirrorFailed({ pid: 1001, generation: 1, deviceId: 'tv', error: 'busy' });

    expect(state().routedPids[1001]).toEqual(['speakers']);
    expect(lastLog()?.level).toBe('error');
  });

  it('ends the route when the device that failed is the one the OS plays', async () => {
    // The backend reports a mirror and never the primary, so this is the store
    // and the engine disagreeing about the route. Dropping the primary would
    // promote the copy into its place: drawn as the device Windows plays,
    // driven as a duplicate of a stream that is no longer being produced.
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      routedPids: { 1001: ['speakers', 'tv'] },
      engineGenerations: { 1001: 1 },
    });

    state().handleMirrorFailed({ pid: 1001, generation: 1, deviceId: 'speakers', error: 'busy' });

    expect(state().routedPids[1001]).toBeUndefined();
    expect(state().engineGenerations[1001]).toBeUndefined();
    expect(lastLog()?.level).toBe('error');
    // Ended the way a stop ends: the program's fixed endpoint goes back with it.
    await new Promise((r) => setTimeout(r, 0));
    expect(backend.calls.some((c) => c.cmd === 'stop_route')).toBe(true);
  });

  it('ignores a mirror failure from a superseded engine', () => {
    installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      routedPids: { 1001: ['tv', 'speakers'] },
      engineGenerations: { 1001: 2 },
    });

    state().handleMirrorFailed({ pid: 1001, generation: 1, deviceId: 'tv', error: 'busy' });

    expect(state().routedPids[1001]).toEqual(['tv', 'speakers']);
  });

  it('reports a dead feed tap on the feed’s channel, not as a route that never existed', () => {
    // A programme that only feeds runs an engine with no device on the rack and
    // therefore no generation here, so the route guard would swallow its death.
    // What it is, is the wire into the carrier going quiet: the rows have to say
    // so, and nothing may be retired as a route.
    const SOURCE: AudioSession = { pid: 9001, exe_name: 'sender.exe' };
    installBackend();
    reset({
      devices: [SPEAKERS],
      sessions: [SOURCE],
      feeds: { [SOURCE.pid]: [9002] },
      feedCarrier: { render: 'cable-in', capture: 'cable-out' },
    });

    state().handleDuplicationStopped({
      pid: SOURCE.pid,
      generation: 7,
      reason: 'error',
      error: 'the carrier left',
    });

    expect(state().feedTapFailures['sender.exe']).toBe('the carrier left');
    expect(state().routedPids[SOURCE.pid]).toBeUndefined();
    expect(state().errorNotice?.message).toContain('sender.exe');
    expect(lastLog()?.level).toBe('error');
  });

  it('does not dress the late death of a generationless engine up as a dead feed wire', () => {
    // "No generation on the rack" is also what a *routed* engine looks like
    // once its generation has been retired — a stop's second retirement, or a
    // reconciliation that landed first. For a programme that feeds nothing,
    // reading that as a tap-only engine's death raised the feed's card for a
    // wire that does not exist; without a feed the event is simply stale,
    // and the stop that retired the generation has already told its story.
    const PLAYER: AudioSession = { pid: 9101, exe_name: 'quiet-end.exe' };
    installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [PLAYER],
      routedPids: {},
      engineGenerations: {},
    });

    state().handleDuplicationStopped({
      pid: PLAYER.pid,
      generation: 4,
      reason: 'error',
      error: 'the device left',
    });

    expect(state().feedTapFailures).toEqual({});
    expect(state().errorNotice).toBeNull();
    expect(lastLog()).toBeUndefined();
  });

  it('does not let a reconciliation asked before the engine died put the route back', async () => {
    // Same shape as a stop, and the reason it cannot be left to "the next pass":
    // the process exited, so the session refresh that would prune the badge has
    // already run by the time the held reply lands. The answer still lists the
    // engine and re-creates both the badge and its generation — a route drawn as
    // playing for a program that has left, with nothing left to correct it.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const PLAYER: AudioSession = { pid: 8401, exe_name: 'exited-engine.exe' };
    installBackend({
      sessions: [PLAYER],
      routes: { [PLAYER.pid]: ['speakers', 'tv'] },
      routeGenerations: { [PLAYER.pid]: 6 },
      holdActive: gate,
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [PLAYER],
      routedPids: { [PLAYER.pid]: ['speakers', 'tv'] },
      engineGenerations: { [PLAYER.pid]: 6 },
    });

    const reconciling = state().reconcileActiveDuplications();
    state().handleDuplicationStopped({
      pid: PLAYER.pid,
      generation: 6,
      reason: 'process-exited',
      error: null,
    });
    expect(state().routedPids[PLAYER.pid]).toBeUndefined();
    release();
    await reconciling;

    expect(state().routedPids[PLAYER.pid]).toBeUndefined();
    expect(state().engineGenerations[PLAYER.pid]).toBeUndefined();
  });

  it('asks for the stale sweep when an unknown engine reports its process gone', async () => {
    // The one report that can outlive its own record: a parked engine — a route
    // whose every device left — sits out a session refresh that pruned its
    // generation before the engine's poll noticed the exit. The event then
    // names a generation the store does not hold; the guard must not swallow
    // the one message that asks for the sweep, because the assignment the dead
    // route pinned is otherwise reachable by nothing this session runs. There
    // is no state to edit — both tables are already without the pid — so the
    // pass itself is the whole answer, and it logs what it released.
    const backend = installBackend();
    reset({ devices: [SPEAKERS], sessions: [MUSIC] });

    state().handleDuplicationStopped({
      pid: 8402,
      generation: 9,
      reason: 'process-exited',
      error: null,
    });
    // The sweep rides the assignment queue, one microtask behind the ask.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(backend.calls.some((c) => c.cmd === 'release_stale_routes')).toBe(true);
    expect(state().routedPids[8402]).toBeUndefined();
  });

  it('does not let a reconciliation asked before an unknown engine died put its ghost route back', async () => {
    // Same window as the stop and the known-generation exit, but with no
    // record to clear: the engine's process is gone, yet the ask already in
    // the air still lists it. Left standing, that reply would write a badge
    // and a generation for an engine this event has just declared dead.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const GHOST: AudioSession = { pid: 8421, exe_name: 'ghost-engine.exe' };
    installBackend({
      routes: { [GHOST.pid]: ['speakers', 'tv'] },
      routeGenerations: { [GHOST.pid]: 9 },
      holdActive: gate,
    });
    reset({ devices: [SPEAKERS, TV], sessions: [MUSIC] });

    const reconciling = state().reconcileActiveDuplications();
    state().handleDuplicationStopped({
      pid: GHOST.pid,
      generation: 9,
      reason: 'process-exited',
      error: null,
    });
    release();
    await reconciling;

    expect(state().routedPids[GHOST.pid]).toBeUndefined();
    expect(state().engineGenerations[GHOST.pid]).toBeUndefined();
  });

  it('does not let a reconciliation asked before a mirror died put that device back', async () => {
    // One engine finishing its devices asks for the readings, and a mirror can go
    // quiet inside that window. The reply still names the dead device: the badge
    // regains it, and a latency reading appears for a stream the engine stopped
    // writing — the exact lie `duplication-mirror-failed` exists to report.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const PLAYER: AudioSession = { pid: 8411, exe_name: 'lost-mirror.exe' };
    installBackend({
      sessions: [PLAYER],
      routes: { [PLAYER.pid]: ['speakers', 'tv'] },
      routeGenerations: { [PLAYER.pid]: 1 },
      holdActive: gate,
    });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [PLAYER],
      routedPids: { [PLAYER.pid]: ['speakers', 'tv'] },
      engineGenerations: { [PLAYER.pid]: 1 },
    });

    const reconciling = state().reconcileActiveDuplications();
    state().handleMirrorFailed({ pid: PLAYER.pid, generation: 1, deviceId: 'tv', error: 'busy' });
    expect(state().routedPids[PLAYER.pid]).toEqual(['speakers']);
    release();
    await reconciling;

    expect(state().routedPids[PLAYER.pid]).toEqual(['speakers']);
    expect(state().deviceLatencyMs.tv).toBeUndefined();
  });

  it('names a mirror that is no longer on the list as one that has left', () => {
    // The notice this event exists to raise must not print an endpoint GUID:
    // the device may be gone from `devices` faster than the badge is pruned,
    // and an id in a sentence is the same lie on the store's side that the
    // components were called out for.
    installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      routedPids: { 1001: ['speakers', 'vanished-endpoint'] },
      engineGenerations: { 1001: 1 },
    });

    state().handleMirrorFailed({
      pid: 1001,
      generation: 1,
      deviceId: 'vanished-endpoint',
      error: 'busy',
    });

    expect(state().errorNotice?.message).toContain(i18next.t('rack.deviceGone'));
    expect(state().errorNotice?.message).not.toContain('vanished-endpoint');
  });

  it('takes the dead program out of the selection as a whole program', () => {
    // The engine died with one process; the route was the program's, and the
    // selection is drawn per process. A sibling left standing keeps the rack's
    // plug buttons aimed at a program nothing runs — the same stale aim a
    // manual stop clears for every process of the executable, so this local
    // clear has to follow the exe rule too.
    const HOLDER: AudioSession = { pid: 4201, exe_name: 'dying.exe' };
    const SIBLING: AudioSession = { pid: 4202, exe_name: 'dying.exe' };
    installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [HOLDER, SIBLING, GAME],
      routedPids: { [HOLDER.pid]: ['speakers', 'tv'] },
      engineGenerations: { [HOLDER.pid]: 1 },
      selectedPids: [SIBLING.pid, GAME.pid],
    });

    state().handleDuplicationStopped({
      pid: HOLDER.pid,
      generation: 1,
      reason: 'process-exited',
      error: null,
    });

    expect(state().routedPids).toEqual({});
    expect(state().selectedPids).toEqual([GAME.pid]);
  });
});

describe('retryRegainedMirrors', () => {
  // The retry claims a pid+device pair for the whole run (mirrorRetryDecided),
  // and the set is never reset between tests. Each test therefore uses its own
  // pid: sharing one would let the first test's claim empty `regains` for the
  // rest, so a deleted guard (device-back / applying / auto-remember) would
  // still read as green.
  const RETURNING: AudioSession = { pid: 6301, exe_name: 'returning.exe' };
  const AWAY: AudioSession = { pid: 6302, exe_name: 'returning.exe' };
  const IN_FLIGHT: AudioSession = { pid: 6303, exe_name: 'returning.exe' };
  const UNBACKED: AudioSession = { pid: 6304, exe_name: 'returning.exe' };
  const SUPERSEDED: AudioSession = { pid: 6305, exe_name: 'returning.exe' };
  const SUPERSEDED_AGAIN: AudioSession = { pid: 6307, exe_name: 'returning.exe' };
  const RECOVERED_NEXT: AudioSession = { pid: 6308, exe_name: 'returning.exe' };

  it('re-lands the remembered copy the route lost, once per device', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [RETURNING],
      // The TV's mirror failed while the device was away; the badge carries
      // what still plays.
      routedPids: { [RETURNING.pid]: ['speakers'] },
      engineGenerations: { [RETURNING.pid]: 3 },
      rememberedRoutes: [{ exeName: 'returning.exe', deviceIds: ['speakers', 'tv'] }],
    });

    await state().retryRegainedMirrors();

    const apply = backend.calls.find((c) => c.cmd === 'apply_route');
    expect(apply?.args).toMatchObject({
      pid: RETURNING.pid,
      exeName: 'returning.exe',
      deviceIds: ['speakers', 'tv'],
      // Not re-remembered — it came out of the memory.
      remember: false,
    });
    // The notification's own reconciliation has already answered by the time
    // this retry lands, so the new generation has to be written here. Without
    // it the next event from the new engine is dropped as stale and the badge
    // keeps describing the failed engine.
    expect(state().routedPids[RETURNING.pid]).toEqual(['speakers', 'tv']);
    expect(state().engineGenerations[RETURNING.pid]).toBe(backend.routeGenerations[RETURNING.pid]);
    expect(lastLog()?.level).toBe('info');

    // One try per pair: a device that flaps must not be re-applied — and log —
    // on every notification pass.
    await state().retryRegainedMirrors();
    expect(backend.calls.filter((c) => c.cmd === 'apply_route').length).toBe(1);
  });

  it('re-lands only the remembered devices that are actually live', async () => {
    // The memory still names a device that is away: handing it to the backend
    // as part of the route would ask for an endpoint the list does not hold.
    // The retry lands the live tail of the memory, in the memory's order.
    const MIXED: AudioSession = { pid: 6310, exe_name: 'returning.exe' };
    const backend = installBackend();
    reset({
      devices: [TV, HEADPHONES],
      sessions: [MIXED],
      routedPids: { [MIXED.pid]: ['tv'] },
      engineGenerations: { [MIXED.pid]: 3 },
      rememberedRoutes: [{ exeName: 'returning.exe', deviceIds: ['speakers', 'tv', 'headphones'] }],
    });

    await state().retryRegainedMirrors();

    const apply = backend.calls.find((c) => c.cmd === 'apply_route');
    expect(apply?.args.deviceIds).toEqual(['tv', 'headphones']);
    expect(state().routedPids[MIXED.pid]).toEqual(['tv', 'headphones']);
  });

  it('does not put an old retry over a newer engine that landed while it was in the air', async () => {
    let answer!: () => void;
    const hold = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const backend = installBackend({ holdRestore: hold });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [SUPERSEDED],
      routedPids: { [SUPERSEDED.pid]: ['speakers'] },
      engineGenerations: { [SUPERSEDED.pid]: 3 },
      rememberedRoutes: [{ exeName: 'returning.exe', deviceIds: ['speakers', 'tv'] }],
    });

    const retry = state().retryRegainedMirrors();
    // Another route claimed this program while the retry was waiting on the
    // backend. Its generation is the one every later event has to be measured
    // against, so the retry's older answer must not overwrite it.
    reset({
      devices: [SPEAKERS, TV],
      sessions: [SUPERSEDED],
      routedPids: { [SUPERSEDED.pid]: ['speakers', 'headphones'] },
      engineGenerations: { [SUPERSEDED.pid]: 9 },
      rememberedRoutes: [{ exeName: 'returning.exe', deviceIds: ['speakers', 'tv'] }],
    });
    answer();
    await retry;

    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(true);
    expect(state().routedPids[SUPERSEDED.pid]).toEqual(['speakers', 'headphones']);
    expect(state().engineGenerations[SUPERSEDED.pid]).toBe(9);
  });

  it('keeps recovering the other programs when one retry is superseded', async () => {
    let answer!: () => void;
    const hold = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const backend = installBackend({ holdRestore: hold });
    reset({
      devices: [SPEAKERS, TV],
      sessions: [SUPERSEDED_AGAIN, RECOVERED_NEXT],
      routedPids: {
        [SUPERSEDED_AGAIN.pid]: ['speakers'],
        [RECOVERED_NEXT.pid]: ['speakers'],
      },
      engineGenerations: { [SUPERSEDED_AGAIN.pid]: 3, [RECOVERED_NEXT.pid]: 4 },
      rememberedRoutes: [{ exeName: 'returning.exe', deviceIds: ['speakers', 'tv'] }],
    });

    const retry = state().retryRegainedMirrors();
    // Only the first program was claimed by a newer engine. The second one's
    // retry is still the answer the machine needs.
    reset({
      devices: [SPEAKERS, TV],
      sessions: [SUPERSEDED_AGAIN, RECOVERED_NEXT],
      routedPids: {
        [SUPERSEDED_AGAIN.pid]: ['speakers', 'headphones'],
        [RECOVERED_NEXT.pid]: ['speakers'],
      },
      engineGenerations: { [SUPERSEDED_AGAIN.pid]: 9, [RECOVERED_NEXT.pid]: 4 },
      rememberedRoutes: [{ exeName: 'returning.exe', deviceIds: ['speakers', 'tv'] }],
    });
    expect(state().engineGenerations[SUPERSEDED_AGAIN.pid]).toBe(9);
    answer();
    await retry;

    expect(backend.calls.filter((c) => c.cmd === 'apply_route')).toHaveLength(2);
    expect(state().engineGenerations[SUPERSEDED_AGAIN.pid]).toBe(9);
    expect(state().routedPids[RECOVERED_NEXT.pid]).toEqual(['speakers', 'tv']);
    expect(state().engineGenerations[RECOVERED_NEXT.pid]).toBe(
      backend.routeGenerations[RECOVERED_NEXT.pid],
    );
  });

  it('waits for the device to actually be back in the list', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS],
      sessions: [AWAY],
      routedPids: { [AWAY.pid]: ['speakers'] },
      engineGenerations: { [AWAY.pid]: 3 },
      rememberedRoutes: [{ exeName: 'returning.exe', deviceIds: ['speakers', 'tv'] }],
    });

    await state().retryRegainedMirrors();

    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(false);
    expect(lastLog()).toBeUndefined();
  });

  it('stands down while a plug is in flight', async () => {
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [IN_FLIGHT],
      applying: true,
      routedPids: { [IN_FLIGHT.pid]: ['speakers'] },
      engineGenerations: { [IN_FLIGHT.pid]: 3 },
      rememberedRoutes: [{ exeName: 'returning.exe', deviceIds: ['speakers', 'tv'] }],
    });

    await state().retryRegainedMirrors();

    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(false);
  });

  it('does not resurrect a memory the automatic switch no longer backs', async () => {
    // With the switch off the remembered list can be a stale shadow of a route
    // the user changed on purpose; re-landing it would put devices back that
    // they removed.
    const backend = installBackend();
    reset({
      devices: [SPEAKERS, TV],
      sessions: [UNBACKED],
      autoRemember: false,
      routedPids: { [UNBACKED.pid]: ['speakers'] },
      engineGenerations: { [UNBACKED.pid]: 3 },
      rememberedRoutes: [{ exeName: 'returning.exe', deviceIds: ['speakers', 'tv'] }],
    });

    await state().retryRegainedMirrors();

    expect(backend.calls.some((c) => c.cmd === 'apply_route')).toBe(false);
  });
});
