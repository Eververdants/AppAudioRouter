import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * The ± button of the delay stepper: a hairline square.
 *
 * Flat rather than a filled circle, so it reads as a control belonging to the
 * field it steps rather than as a button standing on its own beside it.
 *
 * It steps on the press, not on the click: a 24px square beside a field is easy
 * to clip by a few pixels before release, and a click that starts here but ends
 * on the field activates nothing. Keyboard and assistive tech still arrive as a
 * click with detail 0, so they step once; a pointer click is ignored because
 * the press already did.
 */
export function StepButton({
  label,
  disabled,
  onClick,
  icon,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  icon: IconName;
}) {
  return (
    <button
      type="button"
      onPointerDown={(e) => {
        if (e.button === 0) onClick();
      }}
      onClick={(e) => {
        if (e.detail === 0) onClick();
      }}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="pressable plate flex h-6 w-6 flex-none items-center justify-center rounded-ctl text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-default disabled:opacity-40 disabled:hover:text-text-secondary"
    >
      <Icon name={icon} size={10} strokeWidth={1.75} />
    </button>
  );
}
