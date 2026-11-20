import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useSectionLabel } from '@/components/settings/hooks/useSectionLabel';
import { MAIN_THREAD_TRANSFORM, SPRING_TAP } from '@/lib/motion';

/** The sections the settings rail can show, in the order it lists them. */
export type SettingsSection = 'appearance' | 'routing' | 'background' | 'delays' | 'about';

/** One glyph per section, all from the same set as the rest of the window. */
const SECTION_ICONS: Record<SettingsSection, IconName> = {
  appearance: 'appearance',
  routing: 'route',
  background: 'background',
  delays: 'delay',
  about: 'about',
};

/**
 * The rail: one row per section, and the version at the foot.
 *
 * There is no back button. Settings is a place in the title bar, not a page
 * pushed on top of another one, so leaving it is the same gesture that brought
 * the reader in — picking another place — and Escape still works for a hand
 * that never left the keyboard. A button that repeats the tab above it only
 * teaches that the page is a dialog.
 *
 * The chosen section is a quiet neutral fill — the accent is not spent on
 * "you are here". No travelling pane: a settings rail is not a stage. Each
 * row answers a press with a short sink (`whileTap`), which is what a flat row
 * of this size needs; a colour change alone at 32px reads as a hover.
 */
export function Rail({
  section,
  setSection,
}: {
  section: SettingsSection;
  setSection: (section: SettingsSection) => void;
}) {
  const { t } = useTranslation();
  const sectionLabel = useSectionLabel();

  const SECTIONS: SettingsSection[] = ['appearance', 'routing', 'background', 'delays', 'about'];

  return (
    <nav
      data-settings-rail
      aria-label={t('settings.title')}
      className="groove-r flex w-[190px] flex-none flex-col gap-1 px-2 py-4"
    >
      {SECTIONS.map((id) => {
        const active = id === section;
        return (
          <motion.button
            key={id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => setSection(id)}
            // A press, not a state: 3% of a 32px row is enough to feel the
            // click land, and the spring returns without a bounce.
            whileTap={{ scale: 0.97 }}
            transition={SPRING_TAP}
            transformTemplate={MAIN_THREAD_TRANSFORM}
            className={`flex h-8 items-center gap-2 rounded-ctl px-2 text-left text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 ${
              active
                ? 'bg-surface-hover font-medium text-text-primary'
                : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
            }`}
          >
            <Icon
              name={SECTION_ICONS[id]}
              size={14}
              className={active ? 'text-text-secondary' : 'text-text-muted'}
            />
            <span className="truncate">{sectionLabel(id)}</span>
          </motion.button>
        );
      })}

      <div className="mt-auto px-2 pt-4 font-mono text-xs tabular-nums text-text-muted">
        v{__APP_VERSION__}
      </div>
    </nav>
  );
}
