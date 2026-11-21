import type { ToneMarker } from '@/components/calibration/types';

/** Median of a non-empty list — the tap the others agree with. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted[mid] ?? sorted[0] ?? 0;
}

/**
 * The result screen's numbers, from the measured per-device medians.
 *
 * The baseline starts as the slowest measured device — software delay can only
 * hold a copy back, never advance it, so the latest one is the seat everyone
 * else can reach — but a tapped row re-picks it. The baseline writes 0, and
 * every other device writes the measured gap plus the one engine-side
 * difference the gap does not contain:
 *
 *   `hold = (base − own) − (pipeline(own) − pipeline(base))`
 *
 * Both copies carry the engine's pipeline (`pipelineMsFor`: the depth before a
 * delay value — base, source chain, branch alignment, the endpoint's own
 * stream), and deducting only the device's own charges it for the baseline's as
 * well. That is a whole pipeline too much — a hundred milliseconds and more
 * once a source chain lands — and it is the difference between "measured 296,
 * wrote 269" and the 400 the machine actually needs.
 *
 * A device the pipeline outruns — its own depth is deeper than the gap, so even
 * 0 leaves it late — cannot be caught up: it writes 0 and the result says how
 * late it will stay.
 */
export function computeHolds(
  offsets: Record<string, number>,
  baselineId: string,
  pipelineMsFor: (deviceId: string) => number,
): { values: Record<string, number>; lagging: { id: string; diff: number; late: number }[] } {
  const baseOffset = offsets[baselineId];
  if (baseOffset === undefined) return { values: {}, lagging: [] };
  const basePipeline = pipelineMsFor(baselineId);
  const values: Record<string, number> = { [baselineId]: 0 };
  const lagging: { id: string; diff: number; late: number }[] = [];
  for (const [id, offset] of Object.entries(offsets)) {
    if (id === baselineId) continue;
    const diff = Math.round(baseOffset - offset);
    const hold = diff - (pipelineMsFor(id) - basePipeline);
    if (hold < 0) {
      lagging.push({ id, diff, late: -hold });
      values[id] = 0;
    } else {
      values[id] = hold;
    }
  }
  return { values, lagging };
}

/**
 * A train the backend stopped *under* the wizard rather than because this loop
 * asked it to: the window went invisible and its cancellation reached the run
 * before the loop did, or a newer generation refused this start outright.
 *
 * A stop the loop itself ordered never reaches the caller that reads this — it
 * bumps `runId` first, so the run is already stale and stands down at the guard
 * before it. So a message landing here while the loop is still the current one
 * is a run nobody in the wizard meant to end: it is not a measurement worth a
 * failure panel, but the dialog must not freeze on the measure screen either.
 * The two strings are the backend's own (`audio/calibration/state.rs` answers a
 * train it stopped mid-run with `"calibration cancelled"`, and `Refusal::Cancelled`
 * — a start whose run the user had already called off — with
 * `"calibration superseded (…)"`).
 */
export function isStaleRunMessage(message: string): boolean {
  return message.includes('calibration cancelled') || message.includes('calibration superseded');
}

/**
 * The device a click marker belongs to: the one the backend wrote into it.
 *
 * A marker can wait in the webview's queue past the moment the wizard moved on
 * to the next device — the train's last beats are the ones most likely to be
 * behind — and "whichever device is current now" then hands them to the next
 * train: the device that sounded them ends a tap or two short, and the device
 * that has not made a sound yet starts with phantom readings. The current
 * device is only the fallback for a backend that does not stamp its markers.
 */
export function markerDevice(marker: ToneMarker, current: string | null): string | null {
  return marker.device ?? current;
}

/** One tap the scorer saw, and where it landed. An invalid tap still has a
 *  place: it draws a hollow tick on the lane, which is the only feedback a
 *  discarded press gets. */
export interface ScoredTap {
  device: string;
  offset: number;
  valid: boolean;
}

/**
 * The beat grid, and the taps scored against it.
 *
 * The protocol is a rhythm game's: one steady grid runs across the whole
 * measurement, the tapper locks onto it and keeps tapping while the trains
 * change devices underneath, and every tap answers the beat it *continues* —
 * not the beat it is nearest. Continuity is what makes a long-latency device
 * safe: a first tap locks to the nearest beat, and from then on each tap is
 * assigned by counting beats forward, so a Bluetooth codec's 250 ms cannot
 * slide a slow tapper onto the next beat and flip the sign of the difference
 * the whole alignment is built from.
 *
 * The grid is fed by the backend's `start` markers — the write moments, one
 * per click — and scored in the page's clock, so the write-ahead padding this
 * player keeps sits inside every reading equally and cancels in every
 * difference. Trains are laid end to end exactly one beat apart
 * (`constants.ts`), so the grid a person holds through a device change is one
 * unbroken grid: there is no silence between trains for a tap to fall into.
 *
 * A tap that arrives before the beat it answers — its marker still in the
 * webview's queue — is held until that marker lands and scored then; so is one
 * that lands past the late window of the nearest **delivered** beat, because
 * the marker it answers may still be in flight. A tap outside the window is
 * recorded invalid and costs nothing; that window is wide on the late side
 * because the offset is measured from the write and so carries the device's
 * own output latency, which is a property of the device, not a bad tap.
 */
export class TapScorer {
  /** Every click marker so far, in arrival order. */
  private beats: { device: string; at: number }[] = [];
  /** Index of the beat the grid is currently locked to. */
  private cursor: number | null = null;
  /** Taps heard before the beat they answer; retried as markers land. */
  private pending: number[] = [];
  /** Valid offsets per device — the medians the wizard reads. */
  private offsets = new Map<string, number[]>();
  /** Every tap, valid or not, for the lane. */
  readonly history: ScoredTap[] = [];

  constructor(
    /** The audible beat period: `gap + burst`, the grid's spacing. */
    private readonly periodMs: number,
    /** How far a tap may sit before its beat and still count. */
    private readonly earlyMs: number,
    /** How far after its beat. */
    private readonly lateMs: number,
  ) {}

  countFor(device: string): number {
    return this.offsets.get(device)?.length ?? 0;
  }

  offsetsByDevice(): Record<string, number[]> {
    return Object.fromEntries(this.offsets);
  }

  /** A click marker landed: the grid grows, and taps held for it are scored. */
  pushBeat(device: string, at: number): void {
    this.beats.push({ device, at });
    if (this.pending.length === 0) return;
    const waiting = this.pending;
    this.pending = [];
    for (const tap of waiting) this.score(tap);
  }

  /** A tap landed: scored now when its beat is on the grid, held otherwise. */
  pushTap(at: number): void {
    this.score(at);
  }

  /** Assign one tap, or hold it for the next marker. */
  private score(at: number): void {
    const scored = this.assign(at);
    if (scored === null) {
      this.pending.push(at);
      return;
    }
    this.history.push(scored);
    if (!scored.valid) return;
    const list = this.offsets.get(scored.device) ?? [];
    list.push(scored.offset);
    this.offsets.set(scored.device, list);
  }

  /** Where one tap answers, and whether it counts. `null` holds the tap —
   *  its beat has not landed yet, which is a timing fact, not a verdict. */
  private assign(at: number): ScoredTap | null {
    const last = this.cursor === null ? null : (this.beats[this.cursor] ?? null);
    // Fresh lock, or a pause long enough that the grid was lost (a retry
    // after the failure panel): the tap answers the beat it is nearest.
    const lost = last === null || at - last.at > this.periodMs * 3 || at - last.at < -this.periodMs;
    if (lost) {
      let best: number | null = null;
      let bestDistance = Infinity;
      for (const [index, beat] of this.beats.entries()) {
        const distance = Math.abs(at - beat.at);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = index;
        }
      }
      if (best === null) return null;
      const nearest = this.beats[best] as { device: string; at: number };
      // Past the late window of the nearest beat already on the grid: this tap
      // cannot be answering that one. The beat it does answer may still be in
      // flight — an event queue, or the first beat after a train change — so
      // hold it for the next marker instead of pinning it to a distant beat and
      // throwing it away. A tap too early for a beat already on the grid is
      // still scored against it (and invalid): its beat is known.
      if (at > nearest.at && at - nearest.at > this.lateMs) return null;
      return this.accept(best as number, at);
    }
    // Locked: the tap answers one of the next beats, counted forward — never
    // re-locked by proximity, which is what would let a slow device flip the
    // measurement's sign.
    const candidates: number[] = [];
    for (let step = 1; step <= 3; step += 1) {
      const index = (this.cursor as number) + step;
      if (index < this.beats.length) candidates.push(index);
    }
    if (candidates.length === 0) return null;
    let best: number | null = null;
    let bestDistance = Infinity;
    for (const index of candidates) {
      const distance = Math.abs(at - (this.beats[index] as { at: number }).at);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return this.accept(best as number, at);
  }

  /** Score a tap against beat `index`; a valid one moves the grid's cursor. */
  private accept(index: number, at: number): ScoredTap {
    const beat = this.beats[index] as { device: string; at: number };
    const offset = at - beat.at;
    const valid = offset >= -this.earlyMs && offset <= this.lateMs;
    if (valid) this.cursor = index;
    return { device: beat.device, offset, valid };
  }
}
