/** The one column grid every row of the rack sits on: the role word, the
 *  output, delay, volume, and the trailing actions. Shared by the column
 *  header, every device row and the preview of a selection, so the figures
 *  line up down the whole rack — the print runs across every group at the same
 *  x, not per group.
 *
 *  The role column carries a word ("Main", "Copy", "System") rather than a
 *  glyph: the first column of a table is read before the rest of the row, and
 *  a dot and a swap arrow had to be learned before either row made sense. */
export const ROUTE_GRID = 'grid grid-cols-[64px_minmax(0,1fr)_84px_88px_64px] items-center gap-0';
