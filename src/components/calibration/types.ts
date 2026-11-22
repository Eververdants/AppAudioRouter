/** The assistant's screens, in order: pick the outputs, measure the beat,
 *  read the proposal, then trim it by ear. */
export type Step = 'select' | 'measure' | 'plan' | 'listen';

/** Payload of the backend's `calibration-tone` events. */
export interface ToneMarker {
  index: number;
  phase: 'start' | 'end';
  /** When the backend wrote the click's first (or last) frame, in the backend
   *  clock the assistant synced to. Absent only from an older backend or a test
   *  fake, where the arrival time is the fallback. */
  at?: number;
  /** The device the train belongs to. A marker can wait in the webview's queue
   *  past the moment the assistant moved on to the next device, so the beat has
   *  to name its own device rather than trust whichever one is current now.
   *  Absent only from an older backend, where the current device is the
   *  fallback. */
  device?: string;
}

/** Why the run stopped short of a result, when it did. */
export interface MeasureFailure {
  /** The backend's complaint, when the run itself failed. */
  message: string | null;
  /** Devices that played through their trains with not one valid tap; they
   *  get a re-run. */
  noTaps: string[];
}

/** Payload of the backend's `audition-ended` event: the sentence that stopped
 *  the preview, or `null` when it ended because the assistant asked it to. */
export interface AuditionEnded {
  error: string | null;
}

/**
 * The proposal the plan screen shows, and the starting point of the trim: what
 * each device is told to hold itself back by, the outputs the route cannot bring
 * into line, and which of them Windows plays natively.
 *
 * A `lagging` row is not a value to write: it is the residual skew the assistant
 * cannot remove. Its `late` is always in milliseconds and always the size of
 * that residual — for an output later than the baseline, how much later it will
 * stay; for the native output earlier than the baseline, how much earlier it
 * will stay (the route has no branch of ours to delay there).
 */
export interface ComputedDelays {
  values: Record<string, number>;
  lagging: {
    id: string;
    /** Measured gap to the baseline, raw (before the route's base depths). */
    diff: number;
    /** Size of the residual skew the write cannot remove. */
    late: number;
    /** True when the row is the device Windows plays natively: a positive
     *  compensation exists but no branch of ours can carry it. */
    native?: boolean;
  }[];
  /** Outputs the route plays natively — no positive delay is appliable there. */
  native: string[];
}
