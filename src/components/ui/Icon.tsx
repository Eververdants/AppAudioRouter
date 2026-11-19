import type { ReactNode } from 'react';

/**
 * The one icon set.
 *
 * Every glyph is drawn on the same 24-unit grid with the same stroke, caps and
 * joins, and every call site takes it from here — so a new control cannot
 * arrive wearing a different line weight. Icons are decoration: the control
 * around them carries the name, and the glyph itself is hidden from the tree.
 */
export type IconName =
  | 'route'
  | 'activity'
  | 'settings'
  | 'appearance'
  | 'background'
  | 'delay'
  | 'about'
  | 'search'
  | 'refresh'
  | 'chevron-down'
  | 'arrow-left'
  | 'arrow-right'
  | 'plus'
  | 'minus'
  | 'close'
  | 'check'
  | 'swap'
  | 'feed'
  | 'external'
  | 'download'
  | 'copy'
  | 'alert'
  | 'sun'
  | 'moon'
  | 'headphones'
  | 'speaker'
  | 'display'
  | 'digital'
  | 'output'
  | 'window-minimize'
  | 'window-maximize'
  | 'window-restore';

const PATHS: Record<IconName, ReactNode> = {
  route: (
    <>
      <circle cx="5" cy="12" r="2" />
      <circle cx="19" cy="7" r="2" />
      <circle cx="19" cy="17" r="2" />
      <path d="M7 12c4.5 0 5.5-5 10-5" />
      <path d="M7 12c4.5 0 5.5 5 10 5" />
    </>
  ),
  activity: (
    <>
      <path d="M9 6h11M9 12h11M9 18h7" />
      <path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="8.5" cy="17" r="2" />
    </>
  ),
  appearance: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  background: (
    <>
      <path d="M12 4v11M8 11l4 4 4-4M5 20h14" />
    </>
  ),
  delay: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  about: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 16v-4.5M12 8h.01" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4-4" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.4-5.7" />
      <path d="M20 4v4.5h-4.5" />
    </>
  ),
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  'arrow-left': <path d="M19 12H5M11 5l-7 7 7 7" />,
  'arrow-right': <path d="M5 12h14M13 5l7 7-7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="M4.5 12.5 9.5 18 20 6" />,
  swap: (
    <>
      <path d="M4 8h14M14 4l4 4-4 4" />
      <path d="M20 16H6M10 12l-4 4 4 4" />
    </>
  ),
  feed: (
    <>
      <path d="M3.5 12h10M9.5 8l4 4-4 4" />
      <path d="M18.5 4v16" />
    </>
  ),
  external: (
    <>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11M8 11l4 4 4-4M5 20h14" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 5.5A1.5 1.5 0 0 0 13.5 4H6a2 2 0 0 0-2 2v7.5A1.5 1.5 0 0 0 5.5 15" />
    </>
  ),
  alert: (
    <>
      <path d="M10.3 4 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z" />
      <path d="M12 9.5v4M12 17h.01" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 6.8 6.8 0 0 0 20 14.5z" />,
  headphones: (
    <>
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <rect x="3" y="14" width="4.5" height="6.5" rx="2" />
      <rect x="16.5" y="14" width="4.5" height="6.5" rx="2" />
    </>
  ),
  speaker: (
    <>
      <rect x="6.5" y="3" width="11" height="18" rx="2.5" />
      <circle cx="12" cy="14" r="3.2" />
      <path d="M12 7h.01" />
    </>
  ),
  display: (
    <>
      <rect x="3" y="4" width="18" height="13" rx="2.5" />
      <path d="M9 21h6M12 17v4" />
    </>
  ),
  digital: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  output: (
    <>
      <rect x="3" y="9" width="18" height="6" rx="2.5" />
      <path d="M12 12h.01" />
    </>
  ),
  'window-minimize': <path d="M5 12h14" />,
  'window-maximize': <rect x="5" y="5" width="14" height="14" rx="1" />,
  'window-restore': (
    <>
      <rect x="8" y="8" width="11" height="11" rx="1" />
      <path d="M5 16V6a1 1 0 0 1 1-1h10" />
    </>
  ),
};

export function Icon({
  name,
  size = 16,
  strokeWidth = 1.75,
  className = '',
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`flex-none ${className}`}
    >
      {PATHS[name]}
    </svg>
  );
}
