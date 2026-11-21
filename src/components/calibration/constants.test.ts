import { describe, expect, it } from 'vitest';
import {
  BEAT_PERIOD_MS,
  PHASE_GAP_MS,
  PHASE_LEAD_MS,
  PHASE_TAIL_MS,
  TAP_EARLY_MS,
  TAP_LATE_MS,
  TONE_BURST_MS,
} from './constants';

/**
 * The numbers that decide what the measurement sounds like, and what a tap is
 * allowed to be. They are three independent literals plus one sum, and the sum
 * is the whole protocol: a grid the tapper can hold across a device change.
 */
describe('the beat grid', () => {
  it('draws one period per click', () => {
    // The backend is sent the gap; the period is the gap plus the click.
    expect(PHASE_GAP_MS + TONE_BURST_MS).toBe(BEAT_PERIOD_MS);
  });

  it('does not break when the train changes device', () => {
    // The handover is the last click's own length, the tail, and the next
    // train's lead — one beat. The lead is the *whole* silence before a train's
    // first click; giving that click an extra gap on top is what put nearly two
    // beats of silence between trains, where every tap the screen asked for had
    // no beat to answer and drew a hollow tick.
    expect(PHASE_LEAD_MS + PHASE_TAIL_MS).toBe(PHASE_GAP_MS);
    expect(TONE_BURST_MS + PHASE_TAIL_MS + PHASE_LEAD_MS).toBe(BEAT_PERIOD_MS);
  });

  it('keeps the window able to tell a slow device from a dropped tap', () => {
    // The window is asymmetric (people tap late) and has to be wide enough for
    // a Bluetooth codec's own latency, which the offset carries because the
    // beat is timed from the write: a narrow window rejects a slow device
    // wholesale rather than measuring it.
    expect(TAP_LATE_MS).toBeGreaterThanOrEqual(400);
    expect(TAP_EARLY_MS).toBeGreaterThanOrEqual(150);
    // Still shorter than a beat: a tap inside the late window always lands
    // before the *next* click is written, so the next beat's marker cannot be
    // on the grid while this tap is being assigned. That is what makes a wide
    // window safe — the ambiguity a narrow one was guarding against does not
    // exist once beats are stamped at their write.
    expect(TAP_LATE_MS).toBeLessThan(BEAT_PERIOD_MS);
  });
});
