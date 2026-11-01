import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorkView } from '@/lib/types';

/** The four places the window can be. Five once diagnostics lands. */
type NavKey =
  | 'shell.nav.home'
  | 'shell.nav.routing'
  | 'shell.nav.status'
  | 'shell.nav.diagnostics'
  | 'shell.nav.activity'
  | 'shell.nav.settings';

const ITEMS: { id: WorkView; labelKey: NavKey; icon: ReactNode }[] = [
  {
    id: 'home',
    labelKey: 'shell.nav.home',
    icon: (
      <path d="M2.6 6.6 8 2.4l5.4 4.2v6.2a1 1 0 0 1-1 1H3.6a1 1 0 0 1-1-1z M6.3 13.4V9.4h3.4v4" />
    ),
  },
  {
    id: 'router',
    labelKey: 'shell.nav.routing',
    icon: (
      <>
        <circle cx="3.4" cy="8" r="1.7" />
        <circle cx="12.6" cy="4.2" r="1.7" />
        <circle cx="12.6" cy="11.8" r="1.7" />
        <path d="M5 7.3 11 4.7M5 8.7l6 2.6" />
      </>
    ),
  },
  {
    id: 'status',
    labelKey: 'shell.nav.status',
    icon: (
      <>
        <circle cx="8" cy="8" r="5.6" />
        <path d="M8 4.8v3.4l2.2 1.4" />
      </>
    ),
  },
  {
    id: 'diagnostics',
    labelKey: 'shell.nav.diagnostics',
    icon: <path d="M1.8 9.2h2.4l1.8-5 2.4 9.6 1.8-4.6h4" />,
  },
  {
    id: 'activity',
    labelKey: 'shell.nav.activity',
    icon: <path d="M1.8 8.4h2.6l1.7-4.6 2.6 9 1.7-4.4h3.8" />,
  },
  {
    id: 'settings',
    labelKey: 'shell.nav.settings',
    icon: (
      <>
        <path d="M3 4.6h10M3 11.4h10" />
        <circle cx="6.2" cy="4.6" r="1.6" />
        <circle cx="10" cy="11.4" r="1.6" />
      </>
    ),
  },
];

/**
 * The window's one navigation surface.
 *
 * It is a flat column on the same plane as the work area — not a card, not a
 * second header. The active item carries the only filled row in the window,
 * because "where am I" should be answerable from across the room.
 */
export function Sidebar({
  view,
  onChange,
  unreadErrors,
  version,
}: {
  view: WorkView;
  onChange: (view: WorkView) => void;
  unreadErrors: number;
  version: string;
}) {
  const { t } = useTranslation();

  return (
    <aside
      aria-label={t('productName')}
      className="aar-rail relative z-10 flex w-[196px] flex-none flex-col px-3 pb-4 pt-5"
    >
      {/* The mark. A rounded frame holding one waveform — the same glyph the
          reference keeps — lit from inside by a mint bloom behind it. The
          strokes read the accent tokens, so the glyph is mint in the dark and
          the deep cyan the light theme writes words in, not a colour that
          washes out on paper. */}
      <div
        data-tauri-drag-region
        className="relative mb-9 ml-2.5 mt-1 grid h-12 w-12 place-items-center"
      >
        <span
          aria-hidden="true"
          className="absolute inset-[-12px] rounded-[18px] bg-[radial-gradient(closest-side,var(--accent-muted),transparent_74%)] blur-[12px]"
        />
        <svg width="30" height="30" viewBox="0 0 30 30" fill="none" aria-hidden="true">
          <rect
            x="2.2"
            y="2.2"
            width="25.6"
            height="25.6"
            rx="8.5"
            stroke="var(--accent)"
            strokeOpacity="0.4"
            strokeWidth="1.2"
          />
          <path
            d="M6.4 15c2.1 0 2.4-4.6 4.5-4.6s2.4 6.4 4.3 6.4 2.2-8.4 4.2-8.4S21.5 15 23.6 15"
            stroke="var(--accent)"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ filter: 'drop-shadow(0 0 6px var(--accent-muted))' }}
          />
        </svg>
      </div>

      <nav className="flex flex-col gap-[3px]">
        {ITEMS.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-view={item.id}
              onClick={() => onChange(item.id)}
              aria-current={active ? 'page' : undefined}
              // The selected row is neutral glass, not accent: the reference
              // reserves mint for the things that are alive (the mark, the orb,
              // the spectrum), and "where am I" is not one of them. One white
              // wash serves both materials — a highlight on the milk in the
              // dark, a faint lift on the paper in the light — with the
              // hairline and the shadow doing the rest; only the hover reads
              // a surface token.
              className={`relative flex h-[38px] items-center gap-3 rounded-[10px] px-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/50 ${
                active
                  ? 'border border-line-strong bg-white/[0.075] text-text-primary shadow-[0_10px_24px_-18px_rgba(0,0,0,0.8)]'
                  : 'border border-transparent text-text-muted hover:bg-[var(--surface-hover)] hover:text-text-secondary'
              }`}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {item.icon}
              </svg>
              <span className="text-[13px] font-normal">{t(item.labelKey)}</span>
              {item.id === 'activity' && unreadErrors > 0 && (
                <span
                  aria-hidden="true"
                  className="ml-auto h-1.5 w-1.5 rounded-full bg-error shadow-[0_0_8px_var(--error)]"
                />
              )}
            </button>
          );
        })}
      </nav>

      <div className="mt-auto">
        <div className="aar-glass !rounded-[14px] px-3 py-3">
          <div aria-hidden="true" className="mb-2.5 flex h-6 items-end gap-[3px]">
            {[8, 15, 22, 12, 18, 7, 11].map((h, i) => (
              <i key={i} style={{ height: h }} className="w-[3px] rounded-[2px] bg-accent/55" />
            ))}
          </div>
          <div className="flex items-center gap-1.5 text-[11.5px] text-text-secondary">
            <b className="font-medium text-text-primary">AAR</b>
            <span className="font-mono tabular-nums">v{version}</span>
            <span
              aria-hidden="true"
              className="ml-0.5 h-[5px] w-[5px] rounded-full bg-accent shadow-[0_0_8px_var(--accent-muted)]"
            />
          </div>
          <div className="mt-0.5 text-[10px] text-text-muted">{t('shell.versionLine')}</div>
        </div>
      </div>
    </aside>
  );
}
