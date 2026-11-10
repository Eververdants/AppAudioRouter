import { describe, expect, it } from 'vitest';

import { alreadyApplied, effectiveFallback } from './routing';

/**
 * The guard that keeps the apply affordance quiet when the screen already shows
 * the answer: right after a route, on a programme whose remembered route was
 * just restored, and on an unrouted programme staged on the device it already
 * plays through — staged and live are the same list in all three and there is
 * nothing to ask.
 */
describe('alreadyApplied', () => {
  const NONE = (): string[] => [];
  const DEFAULT = (): string[] => ['speakers'];

  it('is false when nothing is staged or nobody is selected', () => {
    const routed = { 1001: ['speakers'] };
    expect(alreadyApplied([], [1001], routed, NONE)).toBe(false);
    expect(alreadyApplied(['speakers'], [], routed, NONE)).toBe(false);
  });

  it('is true when every selected programme plays exactly the staged list', () => {
    const routed = { 1001: ['tv', 'speakers'], 1002: ['tv', 'speakers'] };
    expect(alreadyApplied(['tv', 'speakers'], [1001, 1002], routed, NONE)).toBe(true);
  });

  it('is false when a selected programme has no route at all', () => {
    expect(alreadyApplied(['tv'], [1001], {}, DEFAULT)).toBe(false);
    expect(alreadyApplied(['tv'], [1001], { 1001: undefined }, DEFAULT)).toBe(false);
  });

  it('is false when the route holds the same devices in another order', () => {
    // Live routes are kept in delay order and the stage draws that same order,
    // so a difference here means the apply would produce a different primary —
    // which is a real change, not the answer already on screen.
    const routed = { 1001: ['speakers', 'tv'] };
    expect(alreadyApplied(['tv', 'speakers'], [1001], routed, NONE)).toBe(false);
  });

  it('is false when one programme in the batch is somewhere else', () => {
    const routed = { 1001: ['tv'], 1002: ['speakers'] };
    expect(alreadyApplied(['tv'], [1001, 1002], routed, NONE)).toBe(false);
  });

  it('is true for a programme staged only on the default it already plays through', () => {
    // The case the board used to get wrong: an unrouted programme's plan is
    // the system default, which is where its sound already goes. Pressing it
    // would move nothing audible and pin the programme to that endpoint.
    expect(alreadyApplied(['speakers'], [1001], {}, DEFAULT)).toBe(true);
    expect(alreadyApplied(['speakers'], [1001, 1002], {}, DEFAULT)).toBe(true);
  });

  it('asks each programme where it plays through on its own', () => {
    // A batch of two unrouted programmes heard on two different devices: one
    // shared fallback would call the plan answered for both when it only names
    // one of them, and the press would move the other's audio.
    const fallbackOf = (pid: number): string[] => (pid === 1001 ? ['tv'] : ['speakers']);
    expect(alreadyApplied(['tv'], [1001], {}, fallbackOf)).toBe(true);
    expect(alreadyApplied(['tv'], [1001, 1002], {}, fallbackOf)).toBe(false);
    expect(alreadyApplied(['tv', 'speakers'], [1001, 1002], {}, fallbackOf)).toBe(false);
  });

  it('is false for a plan that differs from the default, routed or not', () => {
    expect(alreadyApplied(['tv'], [1001], {}, DEFAULT)).toBe(false);
    expect(alreadyApplied(['speakers', 'tv'], [1001], {}, DEFAULT)).toBe(false);
    // Routed to the default device explicitly, but on more than one device:
    // the extra copy is a change even though the head is not.
    expect(alreadyApplied(['speakers', 'tv'], [1001], { 1001: ['speakers'] }, DEFAULT)).toBe(false);
  });

  it('is false when the machine reports no default at all', () => {
    // Nothing is known about where the sound goes, so nothing is the answer.
    expect(alreadyApplied([], [1001], {}, NONE)).toBe(false);
    expect(alreadyApplied(['speakers'], [1001], {}, NONE)).toBe(false);
  });
});

describe('effectiveFallback', () => {
  it('is the system default when the list still reports it', () => {
    expect(effectiveFallback('speakers', [{ id: 'speakers' }, { id: 'tv' }])).toEqual(['speakers']);
  });

  it('is empty when the default is unknown or has left', () => {
    expect(effectiveFallback(null, [{ id: 'speakers' }])).toEqual([]);
    expect(effectiveFallback('gone', [{ id: 'speakers' }])).toEqual([]);
  });
});
