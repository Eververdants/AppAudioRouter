import { useTranslation } from 'react-i18next';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The plug socket: the one verb that works on the rail's selection.
 *
 * Shared by the device card's band and the tray chip an empty device wears —
 * the socket looks and behaves the same wherever the device shows up, because
 * it is the same action wherever it shows up. With a selection standing, the
 * socket pre-lights: it is the button every picked program is waiting on.
 */
export function PlugJack({ deviceId }: { deviceId: string }) {
  const { t } = useTranslation();
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const sessions = useRouterStore((s) => s.sessions);
  const applying = useRouterStore((s) => s.applying);
  const plugDevice = useRouterStore((s) => s.plugDevice);

  const selectedCount = selectedPids.length;
  const selectedSession =
    selectedCount === 1 ? sessions.find((s) => s.pid === selectedPids[0]) : undefined;
  const selectedName = selectedSession?.display_name ?? selectedSession?.exe_name ?? undefined;
  const plugAria =
    selectedCount === 0
      ? t('rack.plugIdle')
      : selectedCount === 1
        ? t('rack.plugOne', { process: selectedName ?? '' })
        : t('rack.plugMany', { n: selectedCount });

  return (
    <button
      type="button"
      data-plug={deviceId}
      disabled={selectedCount === 0 || applying}
      onClick={() => void plugDevice(deviceId)}
      aria-label={plugAria}
      title={t('rack.plugTitle')}
      className={`hit jack pressable text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-default disabled:opacity-40 ${
        selectedCount > 0 && !applying
          ? 'border-accent/40 text-text-secondary hover:border-accent/80 hover:text-accent'
          : 'text-text-muted hover:border-accent/70 hover:text-accent'
      } disabled:hover:border-[rgb(var(--text-muted-rgb)/0.35)] disabled:hover:text-text-muted`}
    >
      +
    </button>
  );
}
