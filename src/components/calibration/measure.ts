import { SUSPECT_MS } from '@/components/calibration/constants';
import type { ComputedDelays, ToneMarker } from '@/components/calibration/types';

/** Median of a non-empty list — the tap the others agree with. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted[mid] ?? sorted[0] ?? 0;
}

/**
 * What the real route adds to one output before any delay value.
 *
 * This is the only engine term the compensation arithmetic needs, and it is a
 * property of the *role*, not of the device: a copy carries the engine's base
 * pipeline between the tap and the endpoint; the output Windows plays natively
 * has no branch of ours at all. The calibration player's own write-ahead is
 * common to every device it measures, so it cancels in every difference and is
 * deliberately not part of this shape.
 */
export interface DeviceRole {
  /** Milliseconds the route adds before the device's own delay value. */
  baseMs: number;
  /** True when Windows plays this output directly and no software delay can be
   *  applied to it — the native head of a route. */
  native: boolean;
}

/**
 * One routing record that names a device list, head first.
 *
 * The role a measured output plays in the route the program will actually play
 * through is **not** a property of the device: it is a property of *that*
 * route's order — the first device is the one Windows plays natively, every
 * later one is a copy carrying the engine's base pipeline. Three records can
 * answer it, in falling order of authority: a route running right now (the
 * truth), one the memory will restore when the program plays again (what it
 * will be), and a rule's stored target list (what a new program of that family
 * gets).
 */
export interface RouteRecord {
  /** Targets in route order; the first is the primary endpoint. */
  deviceIds: readonly string[];
  /** Where the record came from — its rank when two of them disagree. */
  source: 'live' | 'remembered' | 'rule';
  /** The program the record belongs to, when it has one. */
  exeName?: string;
}

/**
 * What the group under calibration is, as far as the routes know it.
 *
 * `id` is the output Windows plays natively — its head. Without a record that
 * names one, every measured output is assumed to be a future copy: that is the
 * only assumption which keeps the copies aligned **to each other**, and it is
 * exactly the assumption that cannot see the 60 ms a copy will carry against a
 * head nobody measured. `measured` is the flag the surfaces read to say so.
 */
export interface GroupHead {
  /** The route's first device, when a record names one. */
  id: string | null;
  source: RouteRecord['source'] | null;
  /** The program the answering record belongs to. */
  exeName?: string;
  /** True only when that head is one of the measured outputs: the compensation
   *  arithmetic can place a device on the grid only once it has been heard. */
  measured: boolean;
}

/**
 * The devices whose median reads as a wrong-beat lock.
 *
 * A tap assigned one beat off flips the reading to roughly `true − period`, so
 * the device's median lands far *before* its beats — well past anything a
 * person's anticipation or a device's output latency can explain. That number
 * measures the wrong beat, not this output, and everything derived from it
 * (a hold of several hundred milliseconds, typically) is arithmetic about
 * nothing. The screens name these devices and ask for a re-measure.
 */
export function suspectsOf(medians: Record<string, number>): string[] {
  return Object.entries(medians)
    .filter(([, value]) => value < -SUSPECT_MS)
    .map(([id]) => id);
}

/** The proposal, and the readings it had to leave out. */
export interface Proposal {
  computed: ComputedDelays | null;
  /** Devices the proposal says nothing about — see [`suspectsOf`]. */
  suspects: string[];
}

/**
 * The proposal the plan screen shows, from the measured medians.
 *
 * **A suspect is reported, never proposed.** Its rows leave the table, the
 * preview and the write: a device given the hold its wrong-beat reading implies
 * would be handed a number no ear asked for, and that number is persisted — the
 * next route on that device plays at it too. Re-measuring is the way back, and
 * the screens say so; writing a value nobody measured is not.
 *
 * The baseline is the caller's (the slowest usable output, picked when the run
 * completed). A baseline that is itself a suspect — only possible when the
 * caller hands one over — leaves no reference for the group, so there is no
 * proposal rather than a proposal built against a wrong beat.
 */
export function buildProposal(
  medians: Record<string, number>,
  baselineId: string | null,
  roleFor: (deviceId: string) => DeviceRole,
): Proposal {
  const suspects = suspectsOf(medians);
  if (baselineId === null || !(baselineId in medians)) return { computed: null, suspects };
  const usable = Object.fromEntries(
    Object.entries(medians).filter(([id]) => !suspects.includes(id)),
  );
  if (!(baselineId in usable)) return { computed: null, suspects };
  return { computed: computeHolds(usable, baselineId, roleFor), suspects };
}

/**
 * The head of the group `selection` describes.
 *
 * Why this exists at all: the assistant's arithmetic carries one engine term —
 * a copy plays one base pipeline (60 ms) later than a head — and that term only
 * cancels out of a difference when *both* sides carry it. Treat every output as
 * a copy and the term disappears into every difference: the plan reads all
 * zeros, the preview sounds perfectly aligned, and the route then plays the
 * copies a full base pipeline behind a head nobody told the arithmetic about.
 * That is the one failure this function exists to prevent, so the head is
 * resolved from the routing records rather than assumed away.
 *
 * A record must share at least two outputs with the selection to be about this
 * group at all — one shared output is a different route that happens to use the
 * same device. Among the records that qualify, a live route outranks a
 * remembered one and both outrank a rule, and within a rank the record covering
 * more of the selection wins: that is the group the user is listening to.
 */
export function resolveHead(
  records: readonly RouteRecord[],
  selection: readonly string[],
): GroupHead {
  const chosen = new Set(selection);
  /** Authority of each source: a smaller number is a better answer. */
  const rank: Record<RouteRecord['source'], number> = { live: 0, remembered: 1, rule: 2 };
  let best: RouteRecord | null = null;
  let bestRank = Number.POSITIVE_INFINITY;
  let bestCover = 0;
  for (const record of records) {
    // A one-device route is not a group: there is nothing to align against it.
    if (record.deviceIds.length < 2) continue;
    const cover = record.deviceIds.filter((id) => chosen.has(id)).length;
    if (cover < 2) continue;
    const authority = rank[record.source];
    const better = authority < bestRank || (authority === bestRank && cover > bestCover);
    if (!better) continue;
    best = record;
    bestRank = authority;
    bestCover = cover;
  }
  if (best === null) return { id: null, source: null, measured: false };
  const id = best.deviceIds[0] ?? null;
  return {
    id,
    source: best.source,
    exeName: best.exeName,
    measured: id !== null && chosen.has(id),
  };
}

/**
 * The result screen's numbers, from the measured per-device medians.
 *
 * Every device's real arrival is the same measurement plus the route's own
 * depth for that output: `L = measured + base(role)`. The baseline starts as
 * the slowest measured output — software delay can only hold a copy back, never
 * advance it, so the latest one is the seat everyone else can reach — but a
 * tapped row re-picks it. The reference is that baseline's `L`, and every
 * device writes the difference:
 *
 *   `required = L(baseline) − L(own)`
 *
 * A copy writes it as-is. The native head of the route cannot: when the
 * baseline is a copy, the native output is earlier by the base pipeline and no
 * branch of ours can hold it back. Its row writes 0 and reports the residual —
 * which is not a measurement failure but a structural one, and the only cure is
 * to make the slowest output the route's main output.
 *
 * A copy whose own base outruns the gap (two identical outputs, where the copy
 * is one pipeline behind by construction) writes 0 and reports the residual the
 * same way. The native flag tells the surfaces which of the two residuals it is.
 */
export function computeHolds(
  offsets: Record<string, number>,
  baselineId: string,
  roleFor: (deviceId: string) => DeviceRole,
): ComputedDelays {
  const baseOffset = offsets[baselineId];
  if (baseOffset === undefined) return { values: {}, lagging: [], native: [] };
  const reference = baseOffset + roleFor(baselineId).baseMs;
  const values: Record<string, number> = { [baselineId]: 0 };
  const lagging: ComputedDelays['lagging'] = [];
  const native: string[] = [];
  for (const [id, offset] of Object.entries(offsets)) {
    const role = roleFor(id);
    if (role.native) native.push(id);
    if (id === baselineId) continue;
    const diff = Math.round(baseOffset - offset);
    const required = Math.round(reference - (offset + role.baseMs));
    if (required < 0) {
      // A later output cannot be advanced — whether it is a copy the reference
      // undercuts or the native head of a route the baseline outruns.
      lagging.push({ id, diff, late: -required });
      values[id] = 0;
    } else if (role.native && required > 0) {
      // A positive compensation exists, but the native path has no branch of
      // ours to carry it: report it rather than write a number nothing applies.
      lagging.push({ id, diff, late: required, native: true });
      values[id] = 0;
    } else {
      values[id] = required;
    }
  }
  return { values, lagging, native };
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
