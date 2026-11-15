/** Which programs the rack's plug actions address. There is no device plan any
 *  more — routing lands as you plug — so a selection is only ever a set of
 *  programs: the "plug" verb applies to all of them, and every other verb
 *  (unplug, tune, make-main) addresses the one (device, program) pair it
 *  sits on, selection or no selection. */
export interface SelectionState {
  /** Programs targeted by the current selection. A plain click replaces the
   *  selection with one program (the everyday path — each program gets its own
   *  route); the row's checkbox or Ctrl+click adds to it, which is how a plug
   *  reaches several programs at once. */
  selectedPids: number[];
}

export interface SelectionActions {
  selectProcess: (pid: number) => void;
  toggleProcessSelection: (pid: number) => void;
  /** Empty the selection: the plug buttons go back to their idle "pick a
   *  programme first" state, and no further action addresses the rows that
   *  were picked. */
  clearSelection: () => void;
}
