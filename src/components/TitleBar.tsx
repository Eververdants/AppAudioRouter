import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import type { WorkView } from '@/lib/types';
import { SPRING_GLIDE } from '@/lib/motion';
import appIcon from '@/assets/app-icon.png';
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

/** The three places the window can be. */
type NavKey = 'shell.nav.routing' | 'shell.nav.activity' | 'shell.nav.settings';

const ITEMS: { id: WorkView; labelKey: NavKey; icon: IconName }[] = [
  { id: 'router', labelKey: 'shell.nav.routing', icon: 'route' },
  { id: 'activity', labelKey: 'shell.nav.activity', icon: 'activity' },
  { id: 'settings', labelKey: 'shell.nav.settings', icon: 'settings' },
];

/** A Windows caption button: 46px wide, the full height of the bar, square
 *  and flush against the window's right edge, like every native frame. Close
 *  carries the one fill of colour Windows itself gives it. */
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
      className={`grid h-full w-[46px] place-items-center text-text-muted transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60 ${
        danger
          ? 'hover:bg-error hover:text-bg-primary'
          : 'hover:bg-surface-hover hover:text-text-primary'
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
  hideNav = false,
}: {
  view: WorkView;
  onChange: (view: WorkView) => void;
  unreadErrors: number;
  /** Keep the brand, the drag region and the caption buttons; leave the three
   *  places out. The upgrade tour owns the work area while it asks, and a place
   *  the user can walk to from inside a modal question is a way out of the
   *  question, not a place to be. */
  hideNav?: boolean;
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
      className="relative z-20 flex h-10 flex-none select-none items-center gap-2 pl-4"
    >
      <div className="flex items-center gap-2">
        <img src={appIcon} alt="" aria-hidden="true" className="h-4 w-4" />
        <span className="text-xs font-medium tracking-tight text-text-secondary">
          {t('productName')}
        </span>
      </div>

      {/* The three places, on the bar itself. There is no recessed track
          around them: a well inside a bar is a panel inside a panel, and the
          active place already says which one it is with its own plate. */}
      <nav className={hideNav ? 'hidden' : 'ml-2 flex items-center gap-1'}>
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

      <div className="ml-auto flex h-full">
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
