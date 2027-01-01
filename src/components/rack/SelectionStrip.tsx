import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The bar that says what a plug will land on when several programmes stand
 * selected — and nothing at all for one.
 *
 * A single programme is named by its group on the stage, which also carries
 * its gain; a second bar repeating the name forty pixels above it is the
 * duplication this strip used to be the whole of. What is left here is the
 * one thing a group cannot say: that the next plug is a batch, and the way to
 * clear it. A selection that outlived its session also lands here — it has no
 * group left to stand in.
 */
export function SelectionStrip() {
  const { t } = useTranslation();
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const sessions = useRouterStore((s) => s.sessions);
  const clearSelection = useRouterStore((s) => s.clearSelection);

  const single = selectedPids.length === 1;
  const hasSession = single && sessions.some((s) => s.pid === selectedPids[0]);
  if (selectedPids.length === 0 || hasSession) return null;

  return (
    <div data-selection-strip className="groove-b flex h-10 flex-none items-center px-4">
      {/* pl-4, the same inset the stage's own rows take inside the shared
          column: the strip names the batch the rows below act on, so its words
          open on the group names' left edge rather than 16px beside them. */}
      <div className="mx-auto flex w-full max-w-[960px] items-center gap-2 pl-4 text-xs text-text-secondary">
        <span className="min-w-0 truncate">
          {t('rack.selectedMany', { n: selectedPids.length })}
        </span>
        <button
          type="button"
          onClick={clearSelection}
          aria-label={t('rack.clearSelection')}
          className="pressable ml-auto grid h-6 w-6 flex-none place-items-center rounded-ctl text-text-muted outline-none hover:bg-surface-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <Icon name="close" size={12} />
        </button>
      </div>
    </div>
  );
}
