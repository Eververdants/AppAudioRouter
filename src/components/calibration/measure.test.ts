import { describe, expect, it } from 'vitest';

import {
  TapScorer,
  buildProposal,
  computeHolds,
  markerDevice,
  median,
  resolveHead,
  suspectsOf,
} from '@/components/calibration/measure';

describe('median', () => {
  it('is the tap the others agree with', () => {
    expect(median([300, 500, 900])).toBe(500);
    expect(median([500])).toBe(500);
  });
});

describe('computeHolds', () => {
  // The two roles a route gives an output: a copy carries the engine's base
  // pipeline, the output Windows plays natively carries none of it.
  const copy = { baseMs: 60, native: false };
  const native = { baseMs: 0, native: true };
  const roles = (nativeIds: string[]) => (id: string) => (nativeIds.includes(id) ? native : copy);

  it('writes the baseline 0 and every copy its measured gap', () => {
    // Both endpoints are copies: the engine's base is on both sides, so the
    // measured difference *is* the compensation. No pipeline term belongs
    // here — the calibration player's write-ahead is common to both readings.
    const { values, lagging, native } = computeHolds(
      { routed: 340, unrouted: 410, baseline: 500 },
      'baseline',
      roles([]),
    );

    expect(values).toEqual({ baseline: 0, unrouted: 90, routed: 160 });
    expect(lagging).toEqual([]);
    expect(native).toEqual([]);
  });

  it('deducts the copy base when the baseline is the native output', () => {
    // The native output is the reference at 0; the copy already carries 60 ms
    // of engine pipeline, so 60 ms of the measured gap is the route's doing
    // and only the remainder is the copy's own compensation to hold.
    const { values, lagging } = computeHolds(
      { speakers: 500, tv: 340 },
      'speakers',
      roles(['speakers']),
    );

    expect(values.speakers).toBe(0);
    expect(values.tv).toBe(100);
    expect(lagging).toEqual([]);
  });

  it('reports the native output an earlier baseline cannot hold back', () => {
    // The baseline copy is later than the native output, but Windows plays the
    // native one itself: there is no branch to delay, so the assistant must
    // say the group cannot be brought into line rather than write a number the
    // route will never apply.
    const { values, lagging, native } = computeHolds(
      { speakers: 60, tv: 500 },
      'tv',
      roles(['speakers']),
    );

    expect(values.speakers).toBe(0);
    expect(values.tv).toBe(0);
    expect(native).toEqual(['speakers']);
    expect(lagging).toEqual([{ id: 'speakers', diff: 440, late: 500, native: true }]);
  });

  it('reports the one pipeline two identical outputs still differ by', () => {
    // Two identical endpoints: the copy is one base pipeline behind no matter
    // what the measurement says, because the native path has no software
    // buffer. The residual is the honest answer; 0 with a "8 ms late" would
    // understate it by the whole base.
    const { values, lagging } = computeHolds({ twinA: 66, twinB: 66 }, 'twinA', roles(['twinA']));

    expect(values).toEqual({ twinA: 0, twinB: 0 });
    expect(lagging).toEqual([{ id: 'twinB', diff: 0, late: 60 }]);
  });

  it('reports an output later than the baseline as a residual, never a negative write', () => {
    const { values, lagging } = computeHolds({ later: 700, earlier: 500 }, 'earlier', roles([]));

    expect(values.earlier).toBe(0);
    expect(values.later).toBe(0);
    expect(lagging).toEqual([{ id: 'later', diff: -200, late: 200 }]);
  });

  it('re-picking the baseline is pairwise arithmetic, not a re-measure', () => {
    // Same readings, a different seat: the reference moves to the copy and the
    // native output turns into the one that cannot be held.
    const offsets = { speakers: 60, tv: 300 };
    const first = computeHolds(offsets, 'tv', roles(['speakers']));
    const second = computeHolds(offsets, 'speakers', roles(['speakers']));

    expect(first.values).toEqual({ speakers: 0, tv: 0 });
    expect(first.lagging).toEqual([{ id: 'speakers', diff: 240, late: 300, native: true }]);
    expect(second.values).toEqual({ speakers: 0, tv: 0 });
    expect(second.lagging).toEqual([{ id: 'tv', diff: -240, late: 300 }]);
  });
});

describe('suspects, and the proposal that leaves them out', () => {
  const copy = { baseMs: 60, native: false };
  const roleFor = () => copy;

  it('names the readings that landed a beat early', () => {
    // A mis-lock flips a reading to about `true − period`, so it sits hundreds
    // of milliseconds before the beat — far past any tap bias or device
    // latency, and past the threshold that marks it.
    expect(suspectsOf({ speakers: 420, tv: -460 })).toEqual(['tv']);
    expect(suspectsOf({ speakers: 420, tv: 180 })).toEqual([]);
    // Exactly at the threshold is still a tap a person could have made.
    expect(suspectsOf({ tv: -250 })).toEqual([]);
  });

  it('reports a suspect and never proposes a value for it', () => {
    // The reported bug: the suspect's row was flagged with one sentence and
    // then written anyway — a hold of several hundred milliseconds derived
    // from a tap that answered the next beat, persisted for every later route
    // on that device. A suspect must leave `values` entirely; the screens show
    // the note instead of a number.
    const proposal = buildProposal({ speakers: 480, tv: -460 }, 'speakers', roleFor);

    expect(proposal.suspects).toEqual(['tv']);
    expect(proposal.computed?.values).toEqual({ speakers: 0 });
    expect(Object.keys(proposal.computed?.values ?? {})).not.toContain('tv');
  });

  it('has no proposal when the only reading left is a suspect', () => {
    const proposal = buildProposal({ speakers: -600, tv: -460 }, 'speakers', roleFor);
    expect(proposal.computed).toBeNull();
    expect(proposal.suspects).toEqual(['speakers', 'tv']);
  });

  it('keeps every row when nothing is suspect', () => {
    const proposal = buildProposal({ speakers: 480, tv: 400 }, 'speakers', roleFor);
    expect(proposal.suspects).toEqual([]);
    // Both are copies, so the base cancels and the measured gap is the hold.
    expect(proposal.computed?.values).toEqual({ speakers: 0, tv: 80 });
  });
});

describe('resolveHead', () => {
  const live = (deviceIds: string[]) => ({ deviceIds, source: 'live' as const });
  const remembered = (exeName: string, deviceIds: string[]) => ({
    deviceIds,
    source: 'remembered' as const,
    exeName,
  });

  it('finds the head in the live route that shares the selection', () => {
    expect(resolveHead([live(['speakers', 'tv', 'dac'])], ['speakers', 'tv'])).toEqual({
      id: 'speakers',
      source: 'live',
      exeName: undefined,
      measured: true,
    });
  });

  it('reads a remembered route when nothing is running', () => {
    // The settings page is opened while no program plays — `routedPids` is
    // empty and the route lives in the memory. Assuming "every output is a
    // copy" here is the 60 ms the preview used to certify as aligned.
    const head = resolveHead([remembered('chrome.exe', ['tv', 'speakers'])], ['speakers', 'tv']);
    expect(head).toEqual({ id: 'tv', source: 'remembered', exeName: 'chrome.exe', measured: true });
  });

  it('prefers a running route over a remembered one', () => {
    const head = resolveHead(
      [remembered('chrome.exe', ['tv', 'speakers']), live(['speakers', 'dac'])],
      ['speakers', 'tv', 'dac'],
    );
    expect(head.id).toBe('speakers');
    expect(head.source).toBe('live');
  });

  it('answers null when no record is about this group', () => {
    // A record that shares one output is a different route using the same
    // device: it says nothing about which of these outputs is the head.
    expect(resolveHead([live(['speakers', 'tv'])], ['speakers', 'dac'])).toEqual({
      id: null,
      source: null,
      measured: false,
    });
    expect(resolveHead([], ['speakers', 'tv'])).toEqual({
      id: null,
      source: null,
      measured: false,
    });
  });

  it('marks a head outside the measurement, so the copies are not sold as synced', () => {
    // The route plays through `speakers` natively, but the user measured the
    // two copies only: their compensation is right between themselves and says
    // nothing about the head. `measured` is what the screen says so with.
    const head = resolveHead([live(['speakers', 'tv', 'dac'])], ['tv', 'dac']);
    expect(head.id).toBe('speakers');
    expect(head.measured).toBe(false);
  });

  it('reports the residual a group with an unmeasured head still carries', () => {
    // The concrete failure this whole resolution exists for: two measured
    // outputs, no head among them, every role a copy — the 60 ms base cancels
    // out of every difference and the plan reads as perfectly aligned.
    const copiesOnly = (_id: string) => ({ baseMs: 60, native: false });
    const blind = computeHolds({ a: 400, b: 400 }, 'a', copiesOnly);
    expect(blind.values).toEqual({ a: 0, b: 0 });
    expect(blind.lagging).toEqual([]);

    // With the head known and the same readings, the plan says what the route
    // will do: the copy sits one base pipeline behind it.
    const headKnown = (id: string) => (id === 'a' ? { baseMs: 0, native: true } : copiesOnly(id));
    const honest = computeHolds({ a: 400, b: 400 }, 'a', headKnown);
    expect(honest.values).toEqual({ a: 0, b: 0 });
    expect(honest.lagging).toEqual([{ id: 'b', diff: 0, late: 60 }]);
    expect(honest.native).toEqual(['a']);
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
