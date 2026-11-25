import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Icon } from '@/components/ui/Icon';
import { MAIN_THREAD_TRANSFORM, SPRING_TAP } from '@/lib/motion';

/**
 * How long an armed button waits before it forgets it was armed.
 *
 * Long enough to read the question and answer it, short enough that a button
 * nobody is looking at does not stay one click away from doing something the
 * user stopped thinking about.
 */
const CONFIRM_TIMEOUT_MS = 5000;

/** The settings-row / table-header shape: a word that asks once before it acts. */
const PILL_CLASS =
  'plate shrink-0 rounded-ctl px-2 py-1 text-xs font-medium outline-none transition-colors hover:bg-surface-hover focus-visible:ring-2 disabled:cursor-default disabled:opacity-45 disabled:hover:text-text-muted disabled:hover:bg-transparent';
/** The process-list header shape: the idle look is an icon, so the armed state
 *  has to read as "this one is asking something" on its own. */
const ICON_CLASS =
  'flex h-6 w-6 items-center justify-center rounded-ctl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/50 disabled:cursor-default disabled:opacity-45 disabled:hover:bg-transparent disabled:hover:text-text-muted';

/** Drawn in place of an icon button's glyph once it is armed. */
const CONFIRM_GLYPH = <Icon name="check" size={12} strokeWidth={2.25} />;

/**
 * A button that asks once before it acts.
 *
 * The first activation arms it and the second one fires; it disarms on Escape,
 * on blur, and after a few seconds on its own. It exists for the handful of
 * actions that reach every routed program at once, where a mis-click cannot be
 * finished off one row at a time — the window has no room for a dialog system,
 * and a destructive icon that asks in place is the whole of it.
 *
 * Keyboard and pointer take the same path: the armed state is announced through
 * the accessible name, so the second activation is never a surprise.
 */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  icon,
  variant = 'pill',
  disabled = false,
}: {
  /** Idle label: the pill's text, and the accessible name of either variant. */
  label: string;
  /** What the button says once armed — the question the second click answers. */
  confirmLabel: string;
  onConfirm: () => void;
  /** Idle glyph of the `icon` variant; the armed state draws its own. */
  icon?: ReactNode;
  /** `pill` for a settings row, `icon` for the process list header. */
  variant?: 'pill' | 'icon';
  disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), CONFIRM_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [armed]);

  // A button that became unavailable is no longer asking its question. Left
  // armed through the disabled period — "stop all" with no routes left, then a
  // new route appears — the next enabled click would fire on a question the
  // user last saw before the button greyed out, which is exactly the blind
  // second press this component exists to prevent.
  useEffect(() => {
    if (disabled) setArmed(false);
  }, [disabled]);

  const asIcon = variant === 'icon';
  // Derived, so the frame before the effect lands cannot draw an armed label
  // on a button that cannot be answered.
  const asking = armed && !disabled;
  const className = asIcon
    ? `${ICON_CLASS} ${
        asking
          ? 'bg-error/10 text-error hover:bg-error/15'
          : 'text-text-muted hover:bg-error/10 hover:text-error'
      }`
    : `${PILL_CLASS} ${
        asking
          ? 'border-error/50 bg-error/10 text-error hover:bg-error/15 focus-visible:ring-error/50'
          : 'text-text-secondary hover:text-accent focus-visible:ring-accent/60'
      }`;

  return (
    <motion.button
      type="button"
      disabled={disabled}
      // While it is asking, the button owns the Escape that answers it — the
      // page underneath must let the key through rather than closing on a press
      // meant for this question. `data-owns-escape` is what the app's own
      // Escape handlers (`isEditableTarget`) read; a listener of our own would
      // be registered too late to beat their capture-phase ones.
      {...(asking ? { 'data-owns-escape': '' } : {})}
      // The question travels with the button, so a screen reader hears the same
      // thing the pointer reads in the tooltip.
      aria-label={asking ? confirmLabel : label}
      title={asking ? confirmLabel : label}
      whileHover={disabled || !asIcon ? undefined : { scale: 1.08 }}
      whileTap={disabled ? undefined : { scale: asIcon ? 0.9 : 0.96 }}
      transformTemplate={MAIN_THREAD_TRANSFORM}
      transition={SPRING_TAP}
      onKeyDown={(event) => {
        // Escape disarms and goes no further: the key that answered this button
        // must not also close the page it sits on.
        if (asking && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setArmed(false);
        }
      }}
      onBlur={() => setArmed(false)}
      onClick={() => {
        // A disabled button should not reach this at all; refusing here is what
        // keeps a stale armed state from turning into an unconfirmed action if
        // it ever does.
        if (disabled) return;
        if (!asking) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
      className={className}
    >
      {asIcon ? (asking ? CONFIRM_GLYPH : icon) : asking ? confirmLabel : label}
    </motion.button>
  );
}
