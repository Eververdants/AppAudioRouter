import { describe, expect, it } from 'vitest';
import type { AudioDevice, AudioSession } from '@/lib/types';
import { buildStageModel, type StageGroup, type StageModel } from './model';

/**
 * The stage model's own promises, pinned at the pure layer: the selection's
 * group leads, an unrouted selection stands as a preview on the device it is
 * heard on (folded by executable), a gone holder keeps its route group, and
 * the chips exclude the devices every selected program is already on. The
 * components (`DeviceRack`, `rack.test.tsx`) read this model, so these tests
 * guard the data contract the render depends on — a regression here moves
 * rows before any pixel notices.
 */

const SPEAKERS: AudioDevice = { id: 'speakers', name: 'Speakers' };
const TV: AudioDevice = { id: 'tv', name: 'TV' };

const MUSIC: AudioSession = { pid: 1001, exe_name: 'music.exe' };
const GAME: AudioSession = { pid: 1002, exe_name: 'game.exe' };
/** A second window of the same program — previews fold by executable. */
const MUSIC_SECOND_WINDOW: AudioSession = { pid: 1003, exe_name: 'music.exe' };

function modelOf(overrides: Partial<Parameters<typeof buildStageModel>[0]>) {
  return buildStageModel({
    sessions: [MUSIC, GAME],
    devices: [SPEAKERS, TV],
    plugDevices: [SPEAKERS, TV],
    routedPids: {},
    selectedPids: [],
    defaultDeviceId: 'speakers',
    ruleAppliedExes: {},
    routeRules: [],
    ...overrides,
  });
}

/** The only group of a one-group model, asserted so the `if` below narrows. */
function onlyGroup(model: StageModel): StageGroup {
  expect(model.groups).toHaveLength(1);
  const group = model.groups[0];
  if (group === undefined) throw new Error('the model promised one group');
  return group;
}

describe('buildStageModel', () => {
  it('the selection’s group leads; the other routes keep their order', () => {
    const model = modelOf({
      routedPids: { 1001: ['speakers'], 1002: ['tv'] },
      selectedPids: [1002],
    });
    expect(model.groups.map((g) => g.key)).toEqual(['route-1002', 'route-1001']);
    const first = model.groups[0];
    if (first === undefined || first.kind !== 'route') throw new Error('no route group first');
    expect(first.program.isSubject).toBe(true);
    expect(model.subjectKey).toBe('route-1002');
  });

  it('an unrouted selection stands as a preview on the device it is heard on', () => {
    const model = modelOf({
      sessions: [{ ...MUSIC, device_ids: ['tv'] }],
      selectedPids: [1001],
    });
    const group = onlyGroup(model);
    if (group.kind !== 'preview') throw new Error('no preview group');
    expect(group.preview.deviceName).toBe('TV');
    expect(model.subjectKey).toBe(group.key);
  });

  it('a preview with no session answer falls back to the system default', () => {
    const model = modelOf({ selectedPids: [1001] });
    const group = onlyGroup(model);
    if (group.kind !== 'preview') throw new Error('no preview group');
    expect(group.preview.deviceName).toBe('Speakers');
  });

  it('previews fold by executable: two windows of one program, one row', () => {
    const model = modelOf({
      sessions: [MUSIC, MUSIC_SECOND_WINDOW],
      selectedPids: [1001, 1003],
    });
    expect(model.groups).toHaveLength(1);
    expect(model.groups[0]?.kind).toBe('preview');
  });

  it('a gone holder keeps its route group, named by its pid', () => {
    const model = modelOf({ routedPids: { 1001: ['speakers'] }, sessions: [GAME] });
    const group = onlyGroup(model);
    if (group.kind !== 'route') throw new Error('no route group');
    expect(group.program.gone).toBe(true);
    expect(group.program.name).toBe('PID 1001');
    expect(group.program.deviceIds).toEqual(['speakers']);
  });

  it('chips exclude the devices every selected program is already routed to', () => {
    // Both hold a route on the speakers — that is the only sense in which a
    // device is "already there". The only chip left is the TV.
    const model = modelOf({
      sessions: [MUSIC, GAME],
      routedPids: { 1001: ['speakers'], 1002: ['speakers'] },
      selectedPids: [1001, 1002],
    });
    expect(model.addableDevices.map((d) => d.id)).toEqual(['tv']);
  });

  it('an unrouted program heard on every device still has something to plug', () => {
    // The audio service can list one program on several endpoints (a session
    // left on the device beside the sounding one). Counting those as places
    // the program "is already on" filtered every chip out, and the row — the
    // only way to route the programme at all — disappeared with them.
    const model = modelOf({
      sessions: [{ ...MUSIC, device_ids: ['speakers', 'tv'] }],
      selectedPids: [1001],
    });
    expect(model.addableDevices.map((d) => d.id)).toEqual(['speakers', 'tv']);
    // The row above still says where it is heard right now.
    const group = onlyGroup(model);
    if (group.kind !== 'preview') throw new Error('no preview group');
    expect(group.preview.deviceName).toBe('Speakers');
  });

  it('the carrier’s playback half is not a plug target even though it is a device', () => {
    const model = modelOf({
      devices: [SPEAKERS, TV],
      plugDevices: [TV],
      selectedPids: [1001],
    });
    expect(model.addableDevices.map((d) => d.id)).toEqual(['tv']);
  });

  it('with nothing selected there are no chips and no subject', () => {
    const model = modelOf({ routedPids: { 1001: ['speakers'] } });
    expect(model.addableDevices).toEqual([]);
    expect(model.subjectKey).toBeUndefined();
  });

  it('a route a rule applied and still owns wears the layer word', () => {
    const model = modelOf({
      routedPids: { 1001: ['tv'] },
      ruleAppliedExes: { 'music.exe': 'rule-1' },
      routeRules: [
        { id: 'rule-1', pattern: 'x', is_regex: false, enabled: true, device_ids: ['tv'] },
      ],
    });
    const group = onlyGroup(model);
    if (group.kind !== 'route') throw new Error('no route group');
    expect(group.program.fromRule).toBe(true);
  });

  it('a manual change to the route takes the layer word away on its own', () => {
    // The evidence survives (`ruleAppliedExes` is not cleared), but the route
    // is no longer the one the rule produced — the word would be a lie, and
    // the model is the place that refuses to say it.
    const model = modelOf({
      routedPids: { 1001: ['tv', 'speakers'] },
      ruleAppliedExes: { 'music.exe': 'rule-1' },
      routeRules: [
        { id: 'rule-1', pattern: 'x', is_regex: false, enabled: true, device_ids: ['tv'] },
      ],
    });
    const group = onlyGroup(model);
    if (group.kind !== 'route') throw new Error('no route group');
    expect(group.program.fromRule).toBe(false);
  });

  it('a deleted rule takes the layer word away on its own', () => {
    const model = modelOf({
      routedPids: { 1001: ['tv'] },
      ruleAppliedExes: { 'music.exe': 'rule-1' },
      routeRules: [],
    });
    const group = onlyGroup(model);
    if (group.kind !== 'route') throw new Error('no route group');
    expect(group.program.fromRule).toBe(false);
  });
});
