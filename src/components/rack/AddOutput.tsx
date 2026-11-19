import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { DeviceGlyph } from '@/lib/deviceIcon';
import { useRouterStore } from '@/stores/routerStore';
import type { AudioDevice } from '@/lib/types';

/**
 * A routed programme's way to reach one more device.
 *
 * The tray's sockets answer "plug into something unused"; this row answers the
 * other half — "plug into a device another programme already holds". It exists
 * only on a selected programme's card, and its menu rows call `plugDevice`,
 * which works on the selection just like every socket: the verb stays one
 * verb, aimed wherever the hand is. A device every selected programme already
 * follows reads "already plugged" and refuses the press — the honest version
 * of a socket that would land nothing.
 *
 * The menu borrows the rack picker's keyboard contract: opening puts the
 * focus on the first row, `Escape` closes and hands it back to the row that
 * opened the menu, and a press anywhere outside closes without returning
 * anything — that click already went somewhere.
 */
export function AddOutput({
  devices,
  connectedIds,
}: {
  /** The rack's plug targets (carrier's playback half already filtered out). */
  devices: AudioDevice[];
  /** Devices every selected programme already follows: a press would be a no-op. */
  connectedIds: Set<string>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const plugDevice = useRouterStore((s) => s.plugDevice);
  const applying = useRouterStore((s) => s.applying);

  useEffect(() => {
    if (!open) return;
    // The focus lands on the first row the moment the menu opens — a menu
    // nobody can reach from the keyboard is a control with a locked door.
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-add-output
        onClick={() => setOpen((standing) => !standing)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={t('rack.plugTitle')}
        className="pressable flex h-10 w-full items-center gap-2 border-t border-line px-4 text-xs text-text-muted outline-none hover:bg-surface-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
      >
        <span className="jack">
          <Icon name="plus" size={12} />
        </span>
        {t('rack.addOutput')}
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t('rack.addOutputMenu')}
          className="plate float absolute inset-x-4 bottom-full z-20 mb-2 flex flex-col rounded-card p-1"
        >
          {devices.map((device) => {
            const connected = connectedIds.has(device.id);
            return (
              <button
                key={device.id}
                type="button"
                role="menuitem"
                disabled={connected || applying}
                onClick={() => {
                  void plugDevice(device.id);
                  setOpen(false);
                }}
                title={connected ? t('rack.plugConnected') : undefined}
                className="flex items-center gap-2 rounded-ctl px-2 py-2 text-xs text-text-secondary outline-none hover:bg-surface-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-default disabled:opacity-45 disabled:hover:bg-transparent disabled:hover:text-text-secondary"
              >
                <DeviceGlyph name={device.name} className="text-text-muted" />
                <span className="min-w-0 truncate">{device.name}</span>
                {connected && (
                  <span className="ml-auto flex-none text-xs text-text-muted">
                    {t('rack.plugConnected')}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
