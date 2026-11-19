import { type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useSectionLabel } from '@/components/settings/hooks/useSectionLabel';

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
 * The rail: the back button, one row per section, and the version at the foot.
 *
 * The chosen section is a quiet neutral fill — the accent is not spent on
 * "you are here". No travelling pane: a settings rail is not a stage.
 */
export function Rail({
  section,
  setSection,
  onBack,
  backRef,
}: {
  section: SettingsSection;
  setSection: (section: SettingsSection) => void;
  onBack: () => void;
  /** The back button, so a keyboard turned out of a dialog below it still has a
   *  landing spot when the control that opened that dialog has gone. */
  backRef: RefObject<HTMLButtonElement | null>;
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
      <button
        type="button"
        ref={backRef}
        onClick={onBack}
        className="pressable mb-2 flex h-8 items-center gap-2 self-start rounded-ctl px-2 text-xs font-medium text-text-muted outline-none hover:bg-surface-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <Icon name="arrow-left" size={14} />
        {t('settings.back')}
      </button>

      {SECTIONS.map((id) => {
        const active = id === section;
        return (
          <button
            key={id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => setSection(id)}
            className={`pressable flex h-8 items-center gap-2 rounded-ctl px-2 text-left text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 ${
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
          </button>
        );
      })}

      <div className="mt-auto px-2 pt-4 font-mono text-xs tabular-nums text-text-muted">
        v{__APP_VERSION__}
      </div>
    </nav>
  );
}
