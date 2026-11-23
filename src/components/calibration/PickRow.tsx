/**
 * One device row of the selection screen: the name, and the chosen state as a
 * border. One flat question — which devices take part — with no roles to
 * decide up front; the measurement sorts that out by itself.
 */
export function PickRow({
  label,
  picked,
  onToggle,
}: {
  label: string;
  picked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={picked}
      className={`pressable flex w-full items-center rounded-ctl px-3 py-2 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
        picked
          ? 'plate border-accent text-text-primary'
          : 'plate text-text-secondary hover:text-accent'
      }`}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}
