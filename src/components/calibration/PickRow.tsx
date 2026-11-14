import { useTranslation } from 'react-i18next';

/**
 * One device row of the selection screen: the name, and a picked word while
 * the row is selected. One flat question — which devices take part — with no
 * roles to decide up front; the measurement sorts that out by itself.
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
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={picked}
      className={`pressable flex w-full items-center justify-between gap-3 rounded-ctl px-2.5 py-1.5 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
        picked
          ? 'border border-accent bg-accent-muted text-accent'
          : 'plate text-text-secondary hover:text-accent'
      }`}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {picked && <span className="flex-none text-xs text-accent">{t('calibration.picked')}</span>}
    </button>
  );
}
