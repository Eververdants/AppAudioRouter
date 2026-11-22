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
 * each device is told to hold itself back by, and which devices will still be
 * late because the engine's pipeline already outruns the difference measured
 * against the baseline.
 */
export interface ComputedDelays {
  values: Record<string, number>;
  lagging: { id: string; diff: number; late: number }[];
}
