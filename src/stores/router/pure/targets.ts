import i18next from 'i18next';
import type { AudioDevice } from '@/lib/types';
import { heardDevices, programEntryOf } from '@/lib/routes';
import type { RouterState } from '../types';

/** The system default device as a route target, when it is still present. */
function defaultTargets(state: Pick<RouterState, 'devices' | 'defaultDeviceId'>): string[] {
  const id = state.defaultDeviceId;
  return id !== null && state.devices.some((d) => d.id === id) ? [id] : [];
}

/**
 * Where one process's program plays right now, in the order of what is known:
 *
 * 1. **the live route** the program holds — the user's own decision, written to
 *    the audio service and played by Windows;
 * 2. **the endpoint its own session is on** — the program's actual audio path.
 *    A program that picked its output device itself (a game, a recorder, a
 *    player with its own device menu) never writes the per-app assignment the
 *    volume mixer shows, so without this the board answered with the system
 *    default and showed a program under a device it was not playing on;
 * 3. **the system default** — only for a program with no session to ask (one
 *    that has not started playing yet). It is what Windows *would* use.
 *
 * All three are read through the program's owner: a route is one per executable,
 * and the board must draw a sibling process's route rather than a default the
 * program is not on. The remembered route is deliberately not a guess: until it
 * has been restored into a live route the program is playing somewhere else, and
 * proposing a route the user just stopped back at them is not a guess about where
 * the process plays.
 *
 * Only the **first** endpoint of a program's session list enters the plan: the
 * board draws one primary and its copies, and a program heard on two endpoints
 * at once is a fact about the program, not a proposal to duplicate it.
 */
export function selectionTargets(
  state: Pick<RouterState, 'sessions' | 'routedPids' | 'devices' | 'defaultDeviceId'>,
  pid: number,
): string[] {
  const owner = programEntryOf(state.sessions, state.routedPids, pid);
  const routed = owner !== undefined ? state.routedPids[owner] : undefined;
  if (routed !== undefined && routed.length > 0) return routed;
  const heard = heardDevices(state.sessions, state.devices, pid);
  const first = heard[0];
  if (first !== undefined) return [first];
  return defaultTargets(state);
}

/**
 * The live feed targets of the program `pid` belongs to, as the feeds map holds
 * them — the answer the feed plan is prefilled with, and what the prefilled
 * plan keeps tracking. Like `selectionTargets`, it resolves through the
 * program's holder: the map is keyed by the lowest pid, and the board can be
 * open on any sibling.
 */
export function feedTargetsOf(
  state: Pick<RouterState, 'sessions' | 'feeds'>,
  pid: number,
): number[] {
  const owner = programEntryOf(state.sessions, state.feeds, pid);
  return owner === undefined ? [] : [...(state.feeds[owner] ?? [])];
}

/** A device's name for a user-visible string, or its id when it is not in the
 * list. Never the raw id: an endpoint GUID answers nothing, and the store's
 * strings have the same hole the components were called out for — they name a
 * device that has left, with the words `stage.deviceGone` already carries. */
export function deviceName(deviceId: string | undefined, devices: AudioDevice[]): string {
  if (deviceId === undefined) return '';
  return devices.find((device) => device.id === deviceId)?.name ?? i18next.t('stage.deviceGone');
}
