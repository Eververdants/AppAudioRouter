import type { ReactNode } from 'react';

/**
 * The one header every work view opens with: what this place is, one line of
 * live state under it, and the actions that belong to the whole view rather
 * than to any row inside it.
 *
 * The header is the page's opening sentence — before it, the router started at
 * a selection strip and the record started at its filter row, neither of them
 * saying where the reader had landed. The subtitle's discipline is counts:
 * the moment it starts naming rows it has become a second summary of work the
 * body already does, and the interface grows a voice that repeats itself.
 */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-none items-center gap-4 px-5 pb-2 pt-4">
      <div className="min-w-0">
        <h1 className="truncate text-lg font-semibold tracking-tight text-text-primary">{title}</h1>
        {subtitle !== undefined && (
          <p className="mt-0.5 truncate text-sm text-text-muted">{subtitle}</p>
        )}
      </div>
      {actions !== undefined && (
        <div className="ml-auto flex flex-none items-center gap-1.5">{actions}</div>
      )}
    </header>
  );
}
