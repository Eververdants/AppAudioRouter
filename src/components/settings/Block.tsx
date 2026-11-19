import type { ReactNode } from 'react';

/** A stacked block: a title, then whatever the setting owns. */
export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="groove-b py-4 last:border-b-0">
      <div className="text-sm text-text-primary">{title}</div>
      <div className="mt-4">{children}</div>
    </div>
  );
}
