/** Median of a non-empty list — the press the others agree with. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted[mid] ?? sorted[0] ?? 0;
}

/** The result screen's numbers, from the measured per-device medians.
 *
 * The baseline starts as the slowest measured device — the only seat the
 * engine can fully align to, since the OS plays it directly and software
 * delay can only hold the others back — but a tapped row re-picks it. The
 * baseline writes 0 (always the group's smallest, so the delay order can
 * never push another device onto the seat) and every other device writes
 * how much it has to be held back to meet it, minus the pipeline a routed
 * copy carries before its delay value: `pipelineMsFor` answers with the
 * engine's own reading for a device that is mirrored right now, and the base
 * target for one that is not. A device the pipeline outruns — it measured
 * within the pipeline's reach of the baseline, or slower still — cannot be
 * caught up: it writes 0 and the result says how late it will stay. */
export function computeHolds(
  offsets: Record<string, number>,
  baselineId: string,
  pipelineMsFor: (deviceId: string) => number,
): { values: Record<string, number>; lagging: { id: string; diff: number; late: number }[] } {
  const baseOffset = offsets[baselineId];
  if (baseOffset === undefined) return { values: {}, lagging: [] };
  const values: Record<string, number> = { [baselineId]: 0 };
  const lagging: { id: string; diff: number; late: number }[] = [];
  for (const [id, offset] of Object.entries(offsets)) {
    if (id === baselineId) continue;
    const diff = Math.round(baseOffset - offset);
    const pipelineMs = pipelineMsFor(id);
    const hold = diff - pipelineMs;
    if (hold < 0) {
      lagging.push({ id, diff, late: pipelineMs - diff });
      values[id] = 0;
    } else {
      values[id] = hold;
    }
  }
  return { values, lagging };
}

/**
 * A burst the backend stopped *under* the wizard rather than because this loop
 * asked it to: the window went invisible and its cancellation reached the run
 * before the loop did, or a newer generation refused this start outright.
 *
 * A stop the loop itself ordered never reaches the caller that reads this — it
 * bumps `runId` first, so the run is already stale and stands down at the guard
 * before it. So a message landing here while the loop is still the current one
 * is a run nobody in the wizard meant to end: it is not a measurement worth a
 * failure panel, but the dialog must not freeze on the measure screen either.
 * The two strings are the backend's own (`audio/calibration/state.rs` answers a burst it
 * stopped mid-run with `"calibration cancelled"`, and `Refusal::Cancelled` — a
 * start whose run the user had already called off — with
 * `"calibration superseded (…)"`).
 */
export function isStaleRunMessage(message: string): boolean {
  return message.includes('calibration cancelled') || message.includes('calibration superseded');
}

/** Fisher–Yates on a copy: the round order rotates so no device is always
 * first, and reaction drift cannot settle on one of them. */
export function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = out[i] as T;
    const b = out[j] as T;
    out[i] = b;
    out[j] = a;
  }
  return out;
}
