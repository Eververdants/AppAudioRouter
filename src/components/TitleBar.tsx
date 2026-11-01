import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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

/** Window control button, drawn at the size of a Windows 11 caption button and
 *  quiet enough to sit over the horizon without competing with it. */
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
      // Caption buttons read the theme's own muted ink — white over the night
      // sky, dark over the paper — not a hardcoded white that paper swallows.
      className={`grid h-7 w-[34px] place-items-center rounded-[7px] text-text-muted transition-colors ${
        danger
          ? 'hover:bg-[#c0392b] hover:text-white'
          : 'hover:bg-[var(--surface-hover)] hover:text-text-primary'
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
 * The window's caption, and nothing else.
 *
 * The frameless window has no native chrome, so this strip owns the drag
 * region and the three controls. It carries no brand and no navigation — the
 * sidebar does that — and it is transparent, because the horizon runs under it
 * and a bar with a background would cut the window in two.
 */
export function TitleBar() {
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
      className="relative z-20 flex h-11 flex-none select-none items-start justify-end px-4 pt-3"
    >
      <div className="flex items-center gap-1">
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
