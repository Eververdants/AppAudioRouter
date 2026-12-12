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

/**
 * Silence after a train's last click: long enough that the click finishes
 * audibly, and long enough that the last press it earns still lands while the
 * measure screen is up — the wizard hands the screen to its result on the same
 * schedule, and a reaction that arrives after that has no button to press.
 *
 * Together with the lead it adds up to `PHASE_GAP_MS`, which is what keeps the
 * grid unbroken across a device change: the last click of one train and the
 * first click of the next are exactly one beat apart.
 */
export const PHASE_TAIL_MS = 250;

/**
 * Silence before a train's first click — all of it: the click follows this
 * directly, and every later one comes a beat after its predecessor. It is not a
 * preamble to a gap as well.
 *
 * This is where the protocol asks the most of the person at the keyboard: the
 * screen says keep tapping, so any silence between trains that is not a beat
 * punishes exactly that. The old numbers put `900 + 400` ms there — nearly two
 * beats — and the clicks that should have filled it waited a whole gap on top
 * of the lead besides: the taps in that silence had no beat to answer, drew
 * hollow ticks, and the tally stalled once per device, every run.
 */
export const PHASE_LEAD_MS = PHASE_GAP_MS - PHASE_TAIL_MS;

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
 *  still a person tapping a beat they hear.
 *
 *  The late side is generous on purpose. A tap's offset is measured from the
 *  **write** time the backend stamps, so it carries the device's own output
 *  latency — a Bluetooth endpoint's codec and radio hold the click back by a
 *  fifth of a second before anyone can hear it — on top of the pump's
 *  write-ahead and the person's reaction. A window tight enough to look tidy
 *  here rejects a slow device wholesale: with ±350 the speakers scored and the
 *  headphones did not, and after the clock fix the same failure moved to
 *  whichever device was slower than the window.
 *
 *  A window this wide is safe because a tap is assigned by counting forward
 *  from the cursor, never by proximity, and because beats are stamped when they
 *  are *written*: the next beat's marker cannot be on the grid while a tap for
 *  this one is being scored, since it has not been written yet. */
export const TAP_EARLY_MS = 200;
export const TAP_LATE_MS = 600;

/** A device's median this far *before* its beats is the signature of a
 *  wrong-beat lock (a tap read as the next beat flips the reading to
 *  `true − period`). The result screen says so instead of writing the
 *  nonsense into the delays.
 *
 *  ⚠️ **It cannot fire as the numbers stand.** A tap is only kept as a reading
 *  when it lands inside the window above, so every recorded offset is at least
 *  `TAP_EARLY_MS` (200) before its beat — and a median of such offsets is
 *  therefore never below −200, while this mark sits at −250. The taps that
 *  would carry the signature are the ones the scorer has already thrown away,
 *  and a run made of them surfaces as "recorded no taps" (the failure panel and
 *  its re-run), which is the protection that actually works. The mark and the
 *  write-side guard it feeds (`buildProposal`) are kept because that is where
 *  "reported, never written" belongs; making the check live means widening the
 *  window, which changes what counts as a measurement and needs the ear to
 *  agree first. */
export const SUSPECT_MS = 250;

/** What `Tab` may land on inside the dialog, in DOM order.
 *  `aria-modal` hides the page behind this dialog from assistive tech, but it
 *  does nothing to the tab order: without a trap the walk simply continues into
 *  the settings page and the stage under it, and a timed measurement spent
 *  hunting for a control the dialog is covering is a beat not heard. */
export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
