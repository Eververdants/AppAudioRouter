import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import type { WorkView } from '@/lib/types';
import { SPRING_GLIDE } from '@/lib/motion';
import {
  closeWindow,
  isWindowMaximized,
  minimizeWindow,
  onWindowResized,
  toggleMaximizeWindow,
} from '@/lib/window';

// Tracks the most recent resize-listener effect run so a StrictMode
// double-mount cannot orphan the first subscription.
let activeResizeToken: unknown = null;

/** The three places the window can be. Diagnostics is not one of them: it is
 *  a sheet the error card and the record open over wherever the user stands. */
type NavKey = 'shell.nav.routing' | 'shell.nav.activity' | 'shell.nav.settings';

const ITEMS: { id: WorkView; labelKey: NavKey; icon: IconName }[] = [
  { id: 'router', labelKey: 'shell.nav.routing', icon: 'route' },
  { id: 'activity', labelKey: 'shell.nav.activity', icon: 'activity' },
  { id: 'settings', labelKey: 'shell.nav.settings', icon: 'settings' },
];

/** Window control button, the size of a Windows 11 caption button and quiet
 *  enough not to compete with the work area under it. */
function WindowControl({
  label,
  onClick,
  danger = false,
  icon,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  icon: IconName;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`grid h-8 w-8 place-items-center rounded-ctl text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary ${
        danger ? 'hover:!text-error' : ''
      }`}
    >
      <Icon name={icon} size={12} strokeWidth={1.5} />
    </button>
  );
}

/**
 * The window's one header: the mark, the three places, and the caption buttons.
 *
 * There is no separate sidebar. Navigation used to live in a 196 px column of
 * its own, which meant the window carried two vertical bars before any work
 * could be shown — a panel within a panel. A milled panel has one face, so the
 * places a user can be are printed along its top edge and the work area gets
 * the full width underneath.
 *
 * The bar is transparent and owns the drag region, so the work area runs under
 * it rather than being cut in two by a strip of chrome.
 */
export function TitleBar({
  view,
  onChange,
  unreadErrors,
}: {
  view: WorkView;
  onChange: (view: WorkView) => void;
  unreadErrors: number;
}) {
  const { t } = useTranslation();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const token = {};
    activeResizeToken = token;
    let unlisten: (() => void) | null = null;

    const refresh = () => {
      void isWindowMaximized().then(setMaximized);
    };

    void onWindowResized(refresh).then((off) => {
      if (activeResizeToken !== token) off();
      else unlisten = off;
    });
    refresh();

    return () => {
      if (activeResizeToken === token) activeResizeToken = null;
      unlisten?.();
    };
  }, []);

  return (
    <header
      role="toolbar"
      aria-label={t('productName')}
      data-tauri-drag-region
      className="relative z-20 flex h-10 flex-none select-none items-center gap-2 pl-4 pr-2"
    >
      <div className="flex items-center gap-2">
        <svg
          width="16"
          height="16"
          viewBox="0 0 26 26"
          fill="none"
          className="text-accent"
          aria-hidden="true"
        >
          <rect
            x="1.2"
            y="1.2"
            width="23.6"
            height="23.6"
            rx="6"
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeWidth="1.4"
          />
          <path
            d="M4.6 13c2 0 2.3-4.4 4.3-4.4s2.3 6.2 4.1 6.2 2.1-8 4-8S19.8 13 21.8 13"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="text-xs font-medium tracking-tight text-text-secondary">Audio Router</span>
      </div>

      {/* The three places, on the bar itself. There is no recessed track
          around them: a well inside a bar is a panel inside a panel, and the
          active place already says which one it is with its own plate. */}
      <nav className="ml-2 flex items-center gap-1">
        {ITEMS.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-view={item.id}
              onClick={() => onChange(item.id)}
              aria-current={active ? 'page' : undefined}
              // ⚠️ The stacking order is the fix for the travelling key's white
              // flash: the key is an opaque plate inside the *chosen* button and
              // it slides across its neighbours on the way in. With every button
              // at the same level, the plate painted over the departing tab's
              // words for the length of the spring. The unchosen buttons stand
              // one level higher, so the key rides underneath every label — the
              // chosen one's included — and only the trackless gaps show it.
              className={`relative flex h-7 items-center rounded-ctl px-3 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 ${
                active ? 'z-10 text-text-primary' : 'z-20 text-text-muted hover:text-text-secondary'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="titlebar-nav-key"
                  transition={SPRING_GLIDE}
                  aria-hidden="true"
                  className="plate pointer-events-none absolute inset-0 rounded-ctl"
                />
              )}
              <span className="relative flex items-center gap-2">
                <Icon name={item.icon} size={14} />
                {t(item.labelKey)}
              </span>
              {item.id === 'activity' && unreadErrors > 0 && (
                <>
                  <span aria-hidden="true" className="led led-error relative ml-2" />
                  <span className="sr-only">
                    {unreadErrors} {t('logPanel.errorsOnly')}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </nav>

      <div className="ml-auto flex items-center">
        <WindowControl
          label={t('titleBar.minimize')}
          onClick={() => void minimizeWindow()}
          icon="window-minimize"
        />

        <WindowControl
          label={maximized ? t('titleBar.restore') : t('titleBar.maximize')}
          onClick={() => void toggleMaximizeWindow()}
          icon={maximized ? 'window-restore' : 'window-maximize'}
        />

        <WindowControl
          label={t('titleBar.close')}
          onClick={() => void closeWindow()}
          icon="close"
          danger
        />
      </div>
    </header>
  );
}
