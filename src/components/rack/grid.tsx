import type { ReactNode } from 'react';

/**
 * The one column grid every row of the rack sits on: the role word, the
 * output, delay, volume, and the trailing actions. Shared by the column
 * header, every output row and the preview of a selection, so the figures
 * line up down the whole rack — the print runs across every group at the
 * same x, not per group.
 *
 *  The role column carries a word ("Main", "Copy", "System") rather than a
 *  glyph: the first column of a table is read before the rest of the row, and
 *  a dot and a swap arrow had to be learned before either row made sense.
 *
 *  ⚠️ The template below is scanned by Tailwind's content pass, so it must
 *  stay one full literal — building it by interpolation would leave the
 *  class ungenerated. Adding or resizing a column means editing this string
 *  in one place; every row renders through `StageRow`, so nothing else
 *  drifts. Column tracks: role 64 · output `minmax(0,1fr)` (elastic) ·
 *  delay 112 (a −/value/+ stepper, not a bare figure) · volume 88 ·
 *  actions 64.
 */
export const ROUTE_GRID = 'grid grid-cols-[64px_minmax(0,1fr)_112px_88px_64px] items-center gap-0';

/**
 * One stage row on the shared grid — the header, an output row, or a
 * preview. Rows never re-declare the grid; a layout change lands here once.
 */
export function StageRow({
  className = '',
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={`${ROUTE_GRID} ${className}`}>{children}</div>;
}
