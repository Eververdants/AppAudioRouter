/**
 * The arithmetic behind "is this plan already the truth?".
 *
 * One question, asked in three places — the routing table's apply button, the
 * brief status page's pending line, and the store before it does any work — and
 * it has to answer the same way in all of them. Nothing here knows about
 * layout, columns or wires; it only compares two lists of device ids.
 */

/**
 * Where a programme's sound actually goes right now, when no route holds it:
 * the endpoint its session is on, and only failing that, the system default.
 *
 * The table stages it for an unrouted programme — that is what "the screen
 * shows the reality" means — so the same list has to answer for both halves of
 * the question.
 */
export function effectiveFallback(
  defaultDeviceId: string | null,
  devices: { id: string }[],
): string[] {
  if (defaultDeviceId === null) return [];
  return devices.some((d) => d.id === defaultDeviceId) ? [defaultDeviceId] : [];
}

/**
 * Whether every selected programme is already playing through exactly what is
 * staged.
 *
 * Nothing is a question when the answer is already on screen: this is the state
 * the store lands in right after a route, the state a programme with a
 * remembered route starts in, and — the case that used to slip through — the
 * state of an unrouted programme staged on the device it already plays through.
 * Asking there — lighting an apply affordance, showing a sentence — would be
 * asking someone to confirm what they can hear, and pressing it would pin the
 * programme to the endpoint it was already using without moving any sound.
 *
 * Both sides are read in the order the route goes out in — the plan's own
 * order, which is what the table draws and the store keeps live routes in — so
 * the comparison is like with like.
 *
 * `fallbackOf` is what a programme with no route at all plays through right
 * now: the endpoint its own session is on, and only for a programme with no
 * session to ask, the system default. It is asked per process because a
 * multi-selection can hold programmes playing on different devices — one
 * fallback for the batch would call half of them answered when they are not.
 */
export function alreadyApplied(
  staged: string[],
  pids: number[],
  routedPids: Record<number, string[] | undefined>,
  fallbackOf: (pid: number) => string[],
): boolean {
  if (staged.length === 0 || pids.length === 0) return false;
  return pids.every((pid) => {
    const ids = routedPids[pid] ?? fallbackOf(pid);
    return ids.length === staged.length && ids.every((id, index) => id === staged[index]);
  });
}
