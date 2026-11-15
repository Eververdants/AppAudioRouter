import { describe, expect, it } from 'vitest';

import { MUSIC, GAME, installBackend, reset, state } from '@/test/routerHarness';

describe('process selection', () => {
  it('a plain click selects one program, replacing the previous one', () => {
    installBackend();
    reset({ sessions: [MUSIC, GAME], selectedPids: [1002] });

    state().selectProcess(1001);

    expect(state().selectedPids).toEqual([1001]);

    // The everyday path — set up Music one way, then Game another — never
    // accumulates: each click re-aims the plug buttons at exactly one program.
    state().selectProcess(1002);
    expect(state().selectedPids).toEqual([1002]);
  });

  it('the checkbox (or Ctrl+click) toggles a program in and out of the selection', () => {
    installBackend();
    reset({ sessions: [MUSIC, GAME], selectedPids: [] });

    state().toggleProcessSelection(1001);
    state().toggleProcessSelection(1002);
    expect(state().selectedPids).toEqual([1001, 1002]);

    state().toggleProcessSelection(1001);
    expect(state().selectedPids).toEqual([1002]);

    state().toggleProcessSelection(1002);
    expect(state().selectedPids).toEqual([]);
  });

  it('clearSelection empties the batch at once', () => {
    installBackend();
    reset({ sessions: [MUSIC, GAME], selectedPids: [1001, 1002] });

    state().clearSelection();

    expect(state().selectedPids).toEqual([]);
  });
});
