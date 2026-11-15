import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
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

const ITEMS: {
  id: WorkView;
  labelKey: NavKey;
  /** The view's glyph, drawn in the key beside the label: a nav that reads at
   *  a glance even before its word does. */
  icon: ReactNode;
}[] = [
  {
    id: 'router',
    labelKey: 'shell.nav.routing',
    icon: (
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <circle cx="4.5" cy="12" r="2" />
        <circle cx="19.5" cy="7" r="2" />
        <circle cx="19.5" cy="17" r="2" />
        <path d="M6.5 12c4.5 0 5.5-5 11-5" />
        <path d="M6.5 12c4.5 0 5.5 5 11 5" />
      </svg>
    ),
  },
  {
    id: 'activity',
    labelKey: 'shell.nav.activity',
    icon: (
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M8 6h12M8 12h12M8 18h7" />
        <path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth="2.4" />
      </svg>
    ),
  },
  {
    id: 'settings',
    labelKey: 'shell.nav.settings',
    icon: (
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    ),
  },
];

/** Window control button, drawn at the size of a Windows 11 caption button and
 *  quiet enough not to compete with the work area under it. */
function WindowControl({
  label,
  onClick,
  danger = false,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      // Caption buttons read the theme's own muted ink; the close button says
      // danger in the theme's own error colour instead of a hardcoded red that
      // one theme would swallow.
      className={`grid h-7 w-[34px] place-items-center rounded-seg text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary ${
        danger ? 'hover:!text-error' : ''
      }`}
    >
      <svg
        width="10"
        height="10"
        viewBox="0 0 10 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        aria-hidden="true"
      >
        {children}
      </svg>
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
      className="relative z-20 flex h-[42px] flex-none select-none items-center gap-3 pl-[18px] pr-2"
    >
      <div className="flex items-center gap-[9px]">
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
            rx="4"
            stroke="currentColor"
            strokeOpacity="0.45"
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

      {/* The places are keys in one recessed track, printed at the window's
          leading edge where a reader's eye lands first — not parked beside the
          caption buttons, where "Settings" and "close" sit one accidental
          click apart. The chosen key is raised a step above the track; the
          keycap itself is the mark, its label stays the plain primary ink,
          because the accent is spent on signals, not on "you are here". (The
          key slides between stops rather than lighting a second time, which is
          what makes the row read as one selector instead of three buttons that
          take turns glowing.) */}
      <nav className="ml-3 flex items-center">
        <div className="well flex items-center gap-[3px] rounded-ctl p-[3px]">
          {ITEMS.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-view={item.id}
                onClick={() => onChange(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-7 items-center rounded-seg px-3 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 ${
                  active ? 'text-text-primary' : 'text-text-muted hover:text-text-secondary'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="titlebar-nav-key"
                    transition={SPRING_GLIDE}
                    aria-hidden="true"
                    className="plate pointer-events-none absolute inset-0 rounded-seg shadow-card"
                  />
                )}
                <span className="relative flex items-center gap-1.5">
                  {item.icon}
                  {t(item.labelKey)}
                </span>
                {item.id === 'activity' && unreadErrors > 0 && (
                  <>
                    <span aria-hidden="true" className="led led-error relative ml-1.5" />
                    {/* The dot is a lamp, not a word: the count beside it is what
                        a screen reader reads, so the mark is not silent. */}
                    <span className="sr-only">
                      {unreadErrors} {t('logPanel.errorsOnly')}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="ml-auto flex items-center gap-1">
        <WindowControl label={t('titleBar.minimize')} onClick={() => void minimizeWindow()}>
          <line x1="0" y1="5" x2="10" y2="5" />
        </WindowControl>

        <WindowControl
          label={maximized ? t('titleBar.restore') : t('titleBar.maximize')}
          onClick={() => void toggleMaximizeWindow()}
        >
          {maximized ? (
            <>
              <rect x="0.5" y="2.5" width="7" height="7" />
              <path d="M2.5 2.5V0.5h7v7h-2" />
            </>
          ) : (
            <rect x="0.5" y="0.5" width="9" height="9" />
          )}
        </WindowControl>

        <WindowControl label={t('titleBar.close')} onClick={() => void closeWindow()} danger>
          <line x1="0.5" y1="0.5" x2="9.5" y2="9.5" />
          <line x1="9.5" y1="0.5" x2="0.5" y2="9.5" />
        </WindowControl>
      </div>
    </header>
  );
}
