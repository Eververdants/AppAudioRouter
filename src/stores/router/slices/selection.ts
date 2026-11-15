import type { GetRouterState, SelectionActions, SetRouterState } from '../types';

/** Which programs the rack's plug actions address. A plain click replaces the
 *  selection (the everyday path — each program gets its own route); the row's
 *  checkbox or Ctrl+click adds to it. Nothing here touches a device list:
 *  there is no plan to stage, and the plug verb reads the selection when it
 *  fires. */
export function createSelectionSlice(set: SetRouterState, get: GetRouterState): SelectionActions {
  void get;
  return {
    selectProcess: (pid) => set({ selectedPids: [pid] }),

    toggleProcessSelection: (pid) =>
      set((s) => ({
        selectedPids: s.selectedPids.includes(pid)
          ? s.selectedPids.filter((p) => p !== pid)
          : [...s.selectedPids, pid],
      })),

    clearSelection: () => set({ selectedPids: [] }),
  };
}
