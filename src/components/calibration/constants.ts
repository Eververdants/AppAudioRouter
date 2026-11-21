/**
 * The beat the wizard draws, and the taps it keeps.
 *
 * The protocol is a rhythm game's: one steady grid runs across the whole
 * measurement — nine clicks on a device, then the next device's train, with
 * the tapper never stopping — and a device's number is the median distance
 * between its taps and the beats they answered. The steadiness is the point:
 * an anticipated click is not a bias to defeat, it is how a person keeps
 * tapping across the silence between trains, and the personal bias that
 * sits inside every tap is common to every device and cancels in every
 * difference.
 */

/** One click's length, in ms. Mirrors `TONE_BURST_MS` in
 *  `audio/calibration.rs` — the number the two markers bracket. */
export const TONE_BURST_MS = 90;

/** The audible beat period, in ms — roughly 86 BPM. Half of it is the
 *  headroom a tap may drift past the beat it answers before proximity alone
 *  would call it the next beat; a Bluetooth codec's latency plus a person's
 *  tap bias stays inside that with room to spare. The backend is sent the
 *  gap below, not this period. */
export const BEAT_PERIOD_MS = 700;

/** Silence before every click, as the backend measures it: the beat period
 *  minus the click. Mirrors `GAP_MS_DEFAULT` in `audio/calibration.rs`. */
export const PHASE_GAP_MS = BEAT_PERIOD_MS - TONE_BURST_MS;

/** Silence before a train's first click, so the device switch has a breath
 *  and the accent click arrives on a grid the tapper already holds. */
export const PHASE_LEAD_MS = 900;

/** Silence after a train's last click, before the next train's lead. */
export const PHASE_TAIL_MS = 400;

/** Clicks per train. Nine beats give a fresh lock room to drop a few taps
 *  and still land the six a median needs. */
export const CLICKS_PER_PHASE = 9;

/** How long after a marker its click becomes audible: the write-ahead this
 *  player keeps (`PADDING_TARGET_MS` in `pump.rs`) plus a period's worth of
 *  pacing slop. The travelling dot's crossing time adds this so it lands on
 *  the sound instead of ahead of it. */
export const BEAT_LAND_MS = 55;

/** Valid taps a device needs before the wizard moves on. */
export const MIN_VALID = 6;

/** Extra trains a short device plays before its silence becomes a failure. */
export const MAX_EXTENSIONS = 1;

/** How far from its beat a tap may land and still count: this much
 *  anticipation before the click and this much of a slow ear after it are
 *  still a person tapping a beat they hear. Outside the window, the tap
 *  answers nothing — it draws a hollow tick and costs nothing. */
export const TAP_EARLY_MS = 150;
export const TAP_LATE_MS = 350;

/** A device's median this far *before* its beats is the signature of a
 *  wrong-beat lock (a tap read as the next beat flips the reading to
 *  `true − period`). The result screen says so instead of writing the
 *  nonsense into the delays. */
export const SUSPECT_MS = 250;

/** What `Tab` may land on inside the dialog, in DOM order.
 *  `aria-modal` hides the page behind this dialog from assistive tech, but it
 *  does nothing to the tab order: without a trap the walk simply continues into
 *  the settings page and the stage under it, and a timed measurement spent
 *  hunting for a control the dialog is covering is a beat not heard. */
export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
