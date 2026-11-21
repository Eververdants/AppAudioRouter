import { describe, expect, it } from 'vitest';

import { TapScorer, computeHolds, markerDevice, median } from '@/components/calibration/measure';

describe('median', () => {
  it('is the tap the others agree with', () => {
    expect(median([300, 500, 900])).toBe(500);
    expect(median([500])).toBe(500);
  });
});

describe('computeHolds', () => {
  // Three devices measured against a slowest one. The engine mirrors the first
  // copy right now and reports a 100 ms pipeline for it; the second copy is
  // unrouted, and the hook answers with the base target a future engine aims at;
  // the baseline is unrouted too, so its 60 is the same base it would carry.
  const offsets = { routed: 340, unrouted: 410, baseline: 500 };

  it('writes the baseline 0 and every other device its measured gap minus the pipeline difference', () => {
    const { values, lagging } = computeHolds(offsets, 'baseline', (id) =>
      id === 'routed' ? 100 : 60,
    );

    expect(values.baseline).toBe(0);
    // 160 ms measured gap. The routed copy carries 100 ms of engine depth and
    // the baseline 60, so 40 ms of the gap is the engine's doing and only the
    // other 120 is this device's own compensation to hold.
    expect(values.routed).toBe(120);
    // Same engine depth on both sides: nothing to deduct, the gap is the value.
    expect(values.unrouted).toBe(90);
    expect(lagging).toEqual([]);
  });

  it('never deducts one side alone', () => {
    // The bug this replaces: subtracting the device's pipeline and not the
    // baseline's charges the copy for a depth the baseline carries too. With
    // the same 100 ms on both sides the hold must stay the measured gap — the
    // wizard wrote 100 ms less than the machine needed, every time.
    const { values } = computeHolds({ copy: 300, baseline: 700 }, 'baseline', () => 100);
    expect(values.copy).toBe(400);
  });

  it('says how late a device the pipeline outruns will stay', () => {
    // The copy's engine depth is 110 ms deeper than the baseline's, and the
    // measurement only found 50 ms between them: even at 0 it plays 60 ms late.
    const { values, lagging } = computeHolds({ fast: 450, baseline: 500 }, 'baseline', (id) =>
      id === 'fast' ? 130 : 20,
    );

    expect(values.fast).toBe(0);
    expect(lagging).toEqual([{ id: 'fast', diff: 50, late: 60 }]);
  });

  it('re-picking the baseline is pairwise arithmetic, not a re-measure', () => {
    // The user tapped a row and made a faster device the baseline: a device
    // slower than the new baseline cannot be caught up by holding, so it
    // writes 0 and the result reports how late it will stay.
    const { values, lagging } = computeHolds({ slower: 500, faster: 340 }, 'faster', () => 60);

    expect(values.faster).toBe(0);
    expect(values.slower).toBe(0);
    expect(lagging).toEqual([{ id: 'slower', diff: -160, late: 160 }]);
  });
});

describe('markerDevice', () => {
  it('takes the device the marker names, not the one the wizard moved on to', () => {
    // A marker can wait in the webview's queue past the device change. Trusting
    // the current device put the previous train's last beats on the next
    // train's tally: the device that sounded them ended a tap short and the one
    // that had not sounded yet started with readings nobody tapped for.
    expect(markerDevice({ index: 8, phase: 'start', device: 'speakers' }, 'tv')).toBe('speakers');
  });

  it('falls back to the current device for a marker that names none', () => {
    expect(markerDevice({ index: 0, phase: 'start' }, 'tv')).toBe('tv');
    expect(markerDevice({ index: 0, phase: 'start' }, null)).toBeNull();
  });
});

describe('TapScorer', () => {
  // The production numbers: a 700 ms beat, a tap valid from 200 ms before its
  // beat to 600 ms after — the late side has to cover a Bluetooth endpoint's own
  // latency, which the offset carries because the beat is timed from the write.
  const PERIOD = 700;
  const scorer = () => new TapScorer(PERIOD, 200, 600);

  /** A train's beat markers: `count` clicks on one device, period apart. */
  const train = (device: string, startAt: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ device, at: startAt + i * PERIOD }));

  const playBeats = (grid: TapScorer, beats: { device: string; at: number }[]) => {
    for (const beat of beats) grid.pushBeat(beat.device, beat.at);
  };

  it('locks the first tap to the beat it is nearest and counts the run from there', () => {
    const grid = scorer();
    playBeats(grid, train('a', 1000, 9));
    // The tapper joins one beat in, 80 ms late — a person, not a metronome.
    for (let beat = 1; beat < 9; beat += 1) grid.pushTap(1000 + beat * PERIOD + 80);

    expect(grid.countFor('a')).toBe(8);
    expect(grid.offsetsByDevice()['a']).toEqual(Array.from({ length: 8 }, () => 80));
  });

  it('assigns a tap by counting beats forward, so a slow device cannot wrap onto the next beat', () => {
    const grid = scorer();
    playBeats(grid, train('a', 1000, 9));
    // A Bluetooth codec's latency plus a slow ear: 340 ms, one beat's hair
    // inside the window. Proximity alone would call a 340 ms tap the *next*
    // beat once it crossed 350; the count keeps it on the beat it answered.
    for (let beat = 0; beat < 9; beat += 1) grid.pushTap(1000 + beat * PERIOD + 340);

    expect(grid.countFor('a')).toBe(9);
    expect(grid.offsetsByDevice()['a']).toEqual(Array.from({ length: 9 }, () => 340));
  });

  it('carries the lock across a dropped beat', () => {
    const grid = scorer();
    playBeats(grid, train('a', 1000, 9));
    grid.pushTap(1000 + 80);
    // Beat 2 was missed entirely; the next tap is 80 ms after beat 3.
    grid.pushTap(1000 + 3 * PERIOD + 80);

    expect(grid.countFor('a')).toBe(2);
    expect(grid.history[1]).toMatchObject({ device: 'a', offset: 80, valid: true });
  });

  it('discards a tap between beats and keeps the grid where it was', () => {
    const grid = scorer();
    playBeats(grid, train('a', 1000, 9));
    grid.pushTap(1000 + 80);
    // A double tap: 250 ms after the last one, nowhere near a beat.
    grid.pushTap(1000 + 250);
    // The grid did not move: the next tap still answers beat 2.
    grid.pushTap(1000 + PERIOD + 80);

    expect(grid.history[1]).toMatchObject({ device: 'a', offset: -450, valid: false });
    expect(grid.countFor('a')).toBe(2);
  });

  it('discards a tap that outruns the window', () => {
    const grid = scorer();
    playBeats(grid, train('a', 1000, 9));
    // 400 ms after beat 0 is nearer beat 1 than beat 0 — proximity locks it
    // there, and −300 ms is too early to be an answer to anything.
    grid.pushTap(1000 + 400);

    expect(grid.history[0]).toMatchObject({ device: 'a', offset: -300, valid: false });
    expect(grid.countFor('a')).toBe(0);
  });

  it('discards a tap during the lead, before any beat has landed', () => {
    const grid = scorer();
    playBeats(grid, train('a', 1000, 9));
    // 250 ms before the first click: past the early window, so it answers
    // nothing — the lead is silence, not an early beat.
    grid.pushTap(750);

    expect(grid.history[0]).toMatchObject({ device: 'a', offset: -250, valid: false });
    expect(grid.countFor('a')).toBe(0);
  });

  it('scores a tap that lands on the beat itself, and one a hair before it', () => {
    // The cadence the screen asks for is a press *on* the beat: offset zero, or
    // a few milliseconds either side of it. It is the most common tap of all and
    // the one a fencepost error in the window or the hold would lose.
    const grid = scorer();
    playBeats(grid, train('a', 1000, 3));
    grid.pushTap(1000);
    grid.pushTap(1700 - 1);
    grid.pushTap(2400 + 1);

    expect(grid.countFor('a')).toBe(3);
    expect(grid.offsetsByDevice()['a']).toEqual([0, -1, 1]);
  });

  it('counts a slow device instead of calling its taps late', () => {
    // The offset is measured from the write, so an endpoint's own output
    // latency sits inside every reading of it: 550 ms after the write is a
    // person tapping the beat they heard, on a device whose codec held the
    // click back. The 350 ms window this replaced rejected that device
    // wholesale — it scored the speakers and not the headphones.
    const grid = scorer();
    // Markers arrive as they are written, one beat ahead of the tap that
    // answers them: the next beat cannot be on the grid yet.
    for (let beat = 0; beat < 9; beat += 1) {
      grid.pushBeat('bt', 1000 + beat * PERIOD);
      grid.pushTap(1000 + beat * PERIOD + 550);
    }

    expect(grid.countFor('bt')).toBe(9);
    expect(grid.offsetsByDevice()['bt']).toEqual(Array.from({ length: 9 }, () => 550));
  });

  it('holds a tap until the beat it answers lands, then scores it against that beat', () => {
    const grid = scorer();
    // Train a plays out; the tapper keeps tapping through the silence.
    playBeats(grid, train('a', 1000, 9));
    grid.pushTap(1000 + 8 * PERIOD + 80);
    expect(grid.countFor('a')).toBe(1);

    // Train b's accent click is written late in the page clock relative to
    // the tap that anticipated it: the tap is held, then scored on arrival.
    const nextTrain = 1000 + 9 * PERIOD + 600;
    grid.pushTap(nextTrain - 30);
    expect(grid.countFor('b')).toBe(0);
    grid.pushBeat('b', nextTrain);
    expect(grid.countFor('b')).toBe(1);
    expect(grid.history.at(-1)).toMatchObject({ device: 'b', offset: -30, valid: true });
  });

  it('re-locks by proximity after a pause long enough to lose the grid', () => {
    const grid = scorer();
    playBeats(grid, train('a', 1000, 9));
    grid.pushTap(1000 + 80);
    // The user walked away and came back mid train b — beats b land from 8600,
    // and the next tap is 100 ms before the third of them.
    playBeats(grid, train('b', 8600, 9));
    grid.pushTap(8600 + 2 * PERIOD - 100);

    expect(grid.countFor('b')).toBe(1);
    expect(grid.history.at(-1)).toMatchObject({ device: 'b', offset: -100, valid: true });
    // The grid re-locked to that beat: the next tap is counted forward from it.
    grid.pushTap(8600 + 3 * PERIOD - 100);
    expect(grid.countFor('b')).toBe(2);
    expect(grid.history.at(-1)).toMatchObject({ device: 'b', offset: -100, valid: true });
  });

  it('does not re-lock for a pause that is only one missed beat', () => {
    const grid = scorer();
    playBeats(grid, train('a', 1000, 9));
    grid.pushTap(1000 + 80);
    // One missed beat: the tap that follows still counts forward — re-locking
    // by proximity here is exactly what would let a slow device flip the
    // reading's sign.
    grid.pushTap(1000 + 2 * PERIOD + 80);
    expect(grid.countFor('a')).toBe(2);
    expect(grid.history[1]).toMatchObject({ offset: 80, valid: true });
  });

  it('holds a tap past the late window of the last delivered beat for the next marker', () => {
    // The user answered the next device's first click, but its marker is still
    // in the webview's queue. The nearest beat on the grid is the previous
    // train's last one, far behind: scoring the tap against it throws the tap
    // away and leaves the cursor there, so every later tap cascades the same
    // way. Hold it instead; the marker that lands next is the beat it answers.
    const grid = scorer();
    playBeats(grid, train('a', 1000, 9));
    for (let beat = 0; beat < 9; beat += 1) grid.pushTap(1000 + beat * PERIOD + 80);
    expect(grid.countFor('a')).toBe(9);

    const nextFirst = 1000 + 8 * PERIOD + 1900;
    grid.pushTap(nextFirst + 240);
    expect(grid.countFor('b')).toBe(0);

    grid.pushBeat('b', nextFirst);
    expect(grid.countFor('b')).toBe(1);
    expect(grid.offsetsByDevice()['b']).toEqual([240]);
  });
});
