/** The wizard's three screens, in order. */
export type Step = 'select' | 'measure' | 'result';

/** Payload of the backend's `calibration-tone` events. */
export interface ToneMarker {
  index: number;
  phase: 'start' | 'end';
  /** When the backend wrote the click's first (or last) frame, in the backend
   *  clock the wizard synced to. Absent only from an older backend or a test
   *  fake, where the arrival time is the fallback. */
  at?: number;
}

/** Why the run stopped short of a result, when it did. */
export interface MeasureFailure {
  /** The backend's complaint, when the run itself failed. */
  message: string | null;
  /** Devices that played through their trains with not one valid tap; they
   *  get a re-run. */
  noTaps: string[];
}

/**
 * The proposal the results screen shows, and the write-out of one choice of
 * baseline: what each device is told to hold itself back by, and which devices
 * will still be late because the engine's pipeline already outruns the
 * difference measured against the baseline.
 */
export interface ComputedDelays {
  values: Record<string, number>;
  lagging: { id: string; diff: number; late: number }[];
}
