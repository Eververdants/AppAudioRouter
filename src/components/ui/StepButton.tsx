import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * The ± button of the delay stepper: a hairline square.
 *
 * Flat rather than a filled circle, so it reads as a control belonging to the
 * field it steps rather than as a button standing on its own beside it.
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
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="pressable plate flex h-6 w-6 flex-none items-center justify-center rounded-ctl text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-default disabled:opacity-40 disabled:hover:text-text-secondary"
    >
      <Icon name={icon} size={10} strokeWidth={1.75} />
    </button>
  );
}
