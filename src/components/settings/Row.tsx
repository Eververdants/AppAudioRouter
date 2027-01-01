import type { ReactNode } from 'react';

/**
 * The settings-row button: the same shape as `ConfirmButton`'s, minus the
 * asking. Kept beside the components that use it so the two never drift into
 * looking like different kinds of control.
 */
export const ROW_BUTTON_CLASS =
  'pressable plate shrink-0 rounded-ctl px-2 py-1 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-default disabled:opacity-45 disabled:hover:text-text-secondary';

/** One setting: what it is on the left, the control that changes it on the
 *  right, and a hairline under it. The title is the whole explanation — it may
 *  carry a reading of its own (a count, a state) inline, which is what keeps a
 *  row one line tall instead of growing a second line of prose under the
 *  control. */
export function Row({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="groove-b flex min-h-[48px] items-center justify-between gap-4 py-3 last:border-b-0">
      <div className="min-w-0 text-sm text-text-primary">{title}</div>
      {children}
    </div>
  );
}
