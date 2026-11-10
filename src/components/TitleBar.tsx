import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorkView } from '@/lib/types';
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

/** The five places the window can be. */
type NavKey =
  | 'shell.nav.routing'
  | 'shell.nav.status'
  | 'shell.nav.diagnostics'
  | 'shell.nav.activity'
  | 'shell.nav.settings';

const ITEMS: { id: WorkView; labelKey: NavKey }[] = [
  { id: 'router', labelKey: 'shell.nav.routing' },
  { id: 'status', labelKey: 'shell.nav.status' },
  { id: 'diagnostics', labelKey: 'shell.nav.diagnostics' },
  { id: 'activity', labelKey: 'shell.nav.activity' },
  { id: 'settings', labelKey: 'shell.nav.settings' },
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
      className={`grid h-7 w-[34px] place-items-center rounded-[4px] text-text-muted transition-colors hover:bg-[var(--surface-hover)] hover:text-text-primary ${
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
 * The window's one header: the mark, the five places, and the caption buttons.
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
          width="15"
          height="15"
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
        <span className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-text-muted">
          Audio Router
        </span>
      </div>

      <nav className="ml-auto flex items-center gap-0.5">
        {ITEMS.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-view={item.id}
              onClick={() => onChange(item.id)}
              aria-current={active ? 'page' : undefined}
              // The chosen place is the one tinted row in the header: the
              // accent marks "this is where you are", and nothing else up here
              // is allowed to wear it.
              className={`relative h-7 rounded-seg px-3 text-[11.5px] transition-colors ${
                active
                  ? 'bg-accent/10 text-accent'
                  : 'text-text-muted hover:bg-[var(--surface-hover)] hover:text-text-secondary'
              }`}
            >
              {t(item.labelKey)}
              {item.id === 'activity' && unreadErrors > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-1.5 top-1.5 h-1 w-1 rounded-full bg-error"
                />
              )}
            </button>
          );
        })}
      </nav>

      <div className="ml-2 flex items-center gap-1">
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
