import { describe, expect, it } from 'vitest';

import { TapScorer, computeHolds, median } from '@/components/calibration/measure';

describe('median', () => {
  it('is the tap the others agree with', () => {
    expect(median([300, 500, 900])).toBe(500);
    expect(median([500])).toBe(500);
  });
});

describe('computeHolds', () => {
  // Three devices measured against a slowest one. The engine mirrors the
  // first copy right now, so the hook answers with the engine's own pipeline
  // reading for it; the second copy is unrouted, and the hook answers with
  // the base target a future engine will aim at.
  const offsets = { routed: 340, unrouted: 410, baseline: 500 };

  it('writes the baseline 0 and every other device its hold past the pipeline it carries anyway', () => {
    const { values, lagging } = computeHolds(offsets, 'baseline', (id) =>
      id === 'routed' ? 100 : 60,
    );

    expect(values.baseline).toBe(0);
    // 160 ms measured gap, minus the 60 ms pipeline the copy arrives late by
    // no matter what the delay says → 60 ms of its own compensation to hold.
    expect(values.routed).toBe(60);
    // 90 ms gap minus the 60 ms base → 30 ms.
    expect(values.unrouted).toBe(30);
    expect(lagging).toEqual([]);
  });

  it('says how late a device the pipeline outruns will stay', () => {
    const { values, lagging } = computeHolds({ fast: 450, baseline: 500 }, 'baseline', () => 60);

    // 50 ms measured gap against a 60 ms pipeline: even zero compensation
    // leaves the copy 10 ms late.
    expect(values.fast).toBe(0);
    expect(lagging).toEqual([{ id: 'fast', diff: 50, late: 10 }]);
  });

  it('re-picking the baseline is pairwise arithmetic, not a re-measure', () => {
    // The user tapped a row and made a faster device the baseline: a device
    // slower than the new baseline cannot be caught up by holding, so it
    // writes 0 and the result reports how late it will stay.
    const { values, lagging } = computeHolds({ slower: 500, faster: 340 }, 'faster', () => 60);

    expect(values.faster).toBe(0);
    expect(values.slower).toBe(0);
    expect(lagging).toEqual([{ id: 'slower', diff: -160, late: 220 }]);
  });
});

describe('TapScorer', () => {
  // The production numbers: a 700 ms beat, a tap valid from 150 ms before its
  // beat to 350 ms after.
  const PERIOD = 700;
  const scorer = () => new TapScorer(PERIOD, 150, 350);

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
    grid.pushTap(800);

    expect(grid.history[0]).toMatchObject({ device: 'a', offset: -200, valid: false });
    expect(grid.countFor('a')).toBe(0);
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
