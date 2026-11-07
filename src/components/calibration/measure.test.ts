import { describe, expect, it } from 'vitest';

import { computeHolds, median } from '@/components/calibration/measure';

describe('median', () => {
  it('is the press the others agree with', () => {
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
    // 160 ms measured gap, minus the 100 ms pipeline the copy arrives late by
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
