/** Delay compensation helpers, shared by the delay panel and the settings page. */

import { DELAY_MAX_MS, LATENCY_TARGET_MS } from './types';

/**
 * The two delay literals live in `lib/types.ts` with every other wire constant,
 * because each one has a Rust twin and nothing binds the two halves:
 * `DELAY_MAX_MS` ↔ `config::DELAY_MAX_MS`, `LATENCY_TARGET_MS` ↔ the same name
 * in `audio::duplication`. Re-exported here so the delay panel and the wizard
 * keep importing them from the module they read everything else from; the
 * numbers themselves are pinned by `types.test.ts`.
 */
export { DELAY_MAX_MS, LATENCY_TARGET_MS };

/**
 * Step sizes (milliseconds) offered by the settings. 10 ms is the default:
 * finer than that is below what matters for aligning two devices, and the
 * field between the step buttons accepts an exact value for anything else.
 */
export const DELAY_STEP_OPTIONS: readonly number[] = [1, 10, 50, 100, 1000];
export const DEFAULT_DELAY_STEP_MS = 10;
/** Bounds a stored step is accepted within. */
const DELAY_STEP_MIN_MS = 1;
const DELAY_STEP_MAX_MS = 1000;

/**
 * The largest compensation the sync assistant's audition can play, in
 * milliseconds. Mirrors `MAX_DELAY_MS` in
 * `src-tauri/src/audio/calibration/audition.rs`: its pulse repeats once a
 * second, and a value that reached the period would sound like no delay at
 * all. This bounds the assistant's own ± only — the per-device list on the
 * settings page still writes what a route will play, and a route's delay range
 * is the engine's.
 */
export const SYNC_TRIM_MAX_MS = 900;

/** localStorage key holding the preferred step, next to the aar-theme /
 * aar-language keys written by the boot script. */
export const DELAY_STEP_STORAGE_KEY = 'aar-delay-step';

/** Clamp a step to the accepted bounds, rounded to whole milliseconds. */
export function clampStep(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_DELAY_STEP_MS;
  return Math.min(DELAY_STEP_MAX_MS, Math.max(DELAY_STEP_MIN_MS, Math.round(ms)));
}

/**
 * Read the preferred step from storage, falling back to the default. Any value
 * inside the bounds is honoured, not just the offered presets.
 */
export function readDelayStep(): number {
  try {
    const stored = Number(localStorage.getItem(DELAY_STEP_STORAGE_KEY));
    if (stored > 0) return clampStep(stored);
  } catch {
    /* storage may be unavailable; fall through to the default */
  }
  return DEFAULT_DELAY_STEP_MS;
}

/** Clamp a delay to whole milliseconds inside the hard bound. */
export function clampDelay(ms: number): number {
  // A value that is not a finite number (a malformed read, a NaN on the way
  // in) would clamp to NaN, which would then be written back and displayed.
  const rounded = Math.round(Number.isFinite(ms) ? ms : 0);
  return Math.max(-DELAY_MAX_MS, Math.min(DELAY_MAX_MS, rounded));
}

/**
 * Parse a typed delay, or `null` when there is no number in it.
 *
 * The field prints a typographic minus (U+2212) because a hyphen reads as a
 * stray dash at tabular widths — but `Number()` does not accept it, nor the
 * full-width hyphen a Chinese IME produces. A field that shows `−250` and
 * refuses to commit it until every character is retyped is a trap, so both
 * spellings (and the en dash a paste may carry) are normalised here. Spaces and
 * grouping commas are dropped for the same reason: a pasted "1 000" is one
 * number, not a NaN.
 */
export function parseDelay(text: string): number | null {
  const normalised = text.replace(/[\u2212\u2013\uFF0D]/g, '-').replace(/[,\s]/g, '');
  if (normalised === '') return null;
  const parsed = Number(normalised);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Delay as a signed label: `0`, `+250`, `−2500`.
 *
 * The minus sign is U+2212, not the hyphen the ASCII value carries: at tabular
 * widths a hyphen reads as a stray dash, while the real minus sits on the same
 * axis as the plus on the other side of zero.
 */
export function formatDelaySigned(ms: number): string {
  if (ms === 0) return '0';
  return ms > 0 ? `+${ms}` : `\u2212${Math.abs(ms)}`;
}

/**
 * Next delay when stepping `times` times up or down.
 *
 * The current value is snapped to the step first, so a value left behind by a
 * coarser or finer step lands on the current grid instead of keeping an odd
 * offset.
 */
export function stepDelay(ms: number, direction: 1 | -1, stepMs: number, times = 1): number {
  const snapped = Math.round(ms / stepMs) * stepMs;
  return clampDelay(snapped + direction * stepMs * times);
}

/** Step size as a label: whole seconds read as seconds, anything else as ms. */
export function formatStep(stepMs: number): string {
  return stepMs >= 1000 && stepMs % 1000 === 0 ? `${stepMs / 1000} s` : `${stepMs} ms`;
}

/**
 * A route's device list ordered so the seat belongs to the device that must not
 * be held back — or the list unchanged when the delay values say nothing.
 *
 * The seat (the first device) is the one Windows plays natively: no stream of
 * ours runs through it, so **no delay of ours can touch it**. Every further
 * device is a copy, and the engine holds a copy *later* by its own value minus
 * the group's smallest (`duplication::mix`'s `target_frames`) on top of the base
 * pipeline. Copies can be held; the seat cannot.
 *
 * So the device that needs no holding at all is the physically slowest one — the
 * one the sync assistant writes 0 for. Seat anything else and the slower copy
 * behind it can only be pushed further behind: a headset with an unavoidable
 * codec/radio latency in the copy seat can never be brought in step, and a
 * value typed for the seat is ignored by Windows (it only lowers the copies'
 * reference, i.e. holds them *less*).
 *
 * Equal values are no evidence — nobody has been calibrated — and then the order
 * the caller has is the user's own arrangement, kept as it is.
 */
export function orderSeat(deviceIds: string[], delays: Record<string, number>): string[] {
  const first = deviceIds[0];
  if (first === undefined || deviceIds.length < 2) return deviceIds;
  const delayOf = (id: string): number => delays[id] ?? 0;
  let seat = first;
  for (const id of deviceIds) if (delayOf(id) < delayOf(seat)) seat = id;
  if (seat === first) return deviceIds;
  return [seat, ...deviceIds.filter((id) => id !== seat)];
}
