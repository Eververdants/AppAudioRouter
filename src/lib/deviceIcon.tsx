/**
 * The one glyph a device wears wherever its name shows up as hardware: the
 * tray chip, a routed program's device rows, the settings' delay list.
 *
 * The mapping is a heuristic over the name Windows reports — the endpoint has
 * no form factor field, and a name like "Speakers (Realtek)" or "HDMI output"
 * already says what the thing physically is. An unknown name falls back to a
 * plain output plate rather than guessing.
 */
export type DeviceKind = 'headphones' | 'speaker' | 'display' | 'digital' | 'output';

function kindOf(name: string): DeviceKind {
  const n = name.toLowerCase();
  if (/headphone|earphone|耳/.test(n)) return 'headphones';
  if (/speaker|音箱|扬声器/.test(n)) return 'speaker';
  if (/hdmi|display|monitor|显示器|电视/.test(n)) return 'display';
  if (/s\/pdif|spdif|digital|同轴|光纤/.test(n)) return 'digital';
  return 'output';
}

const GLYPHS: Record<DeviceKind, React.ReactNode> = {
  headphones: (
    <>
      <path d="M4 13.5V12a8 8 0 0 1 16 0v1.5" />
      <rect x="3" y="13.5" width="4.5" height="6.5" rx="1.8" />
      <rect x="16.5" y="13.5" width="4.5" height="6.5" rx="1.8" />
    </>
  ),
  speaker: (
    <>
      <rect x="6.5" y="3" width="11" height="18" rx="2" />
      <circle cx="12" cy="13.5" r="3.2" />
      <circle cx="12" cy="7" r="1" />
    </>
  ),
  display: (
    <>
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M9 21h6" />
      <path d="M12 17v4" />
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
      <rect x="3" y="9" width="18" height="6" rx="2" />
      <circle cx="12" cy="12" r="1.6" />
    </>
  ),
};

/** The hardware glyph, 14px by default — one shape per kind of output, the
 *  same drawing in the tray, on a routed row and in the settings list, so
 *  "which kind of thing this is" reads before its name does. */
export function DeviceGlyph({
  name,
  size = 14,
  className = '',
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const glyph = GLYPHS[kindOf(name)];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`flex-none ${className}`}
    >
      {glyph}
    </svg>
  );
}
