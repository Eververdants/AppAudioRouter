import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * The glyph a device wears wherever its name shows up as hardware.
 *
 * The mapping is a heuristic over the name Windows reports — the endpoint has
 * no form factor field, and a name like "Speakers (Realtek)" or "HDMI output"
 * already says what the thing physically is. An unknown name falls back to a
 * plain output plate rather than guessing. The drawing itself comes from the
 * one icon set, so this file only decides *which* glyph.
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

const GLYPH: Record<DeviceKind, IconName> = {
  headphones: 'headphones',
  speaker: 'speaker',
  display: 'display',
  digital: 'digital',
  output: 'output',
};

export function DeviceGlyph({
  name,
  size = 14,
  className = '',
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  return <Icon name={GLYPH[kindOf(name)]} size={size} className={className} />;
}
