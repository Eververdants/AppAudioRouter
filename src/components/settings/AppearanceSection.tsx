import { useTranslation } from 'react-i18next';
import { Row } from '@/components/settings/Row';
import { MoonIcon, SunIcon } from '@/components/settings/icons';
import { SegmentedControl } from '@/components/ui/SegmentedControl';

/** Each theme, in its own colours. They are literals on purpose: a preview
 *  that borrowed the live tokens would show the *current* theme twice, and a
 *  swatch's whole job is to show the other one. Values mirror the token
 *  definitions in `styles/index.css` (`:root` / `.dark`). */
const THEME_PREVIEW: Record<
  'dark' | 'light',
  { bg: string; card: string; edge: string; line: string; accent: string }
> = {
  dark: {
    bg: '#101114',
    card: '#181a20',
    edge: 'rgba(255, 255, 255, 0.10)',
    line: 'rgba(255, 255, 255, 0.16)',
    accent: '#ff8a3d',
  },
  light: {
    bg: '#f5f6f7',
    card: '#ffffff',
    edge: 'rgba(0, 0, 0, 0.10)',
    line: 'rgba(0, 0, 0, 0.18)',
    accent: '#c2410c',
  },
};

/** Theme and language, as the page's first section. The theme is chosen on
 *  two miniature windows rather than a segmented pair of words: the choice is
 *  visual, so the control shows the thing chosen. */
export function AppearanceSection({
  theme,
  setTheme,
  language,
  setLanguage,
}: {
  theme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark') => void;
  language: 'zh-CN' | 'en';
  setLanguage: (language: 'zh-CN' | 'en') => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="groove-b py-3.5">
        <div className="text-sm text-text-primary">{t('settings.theme')}</div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {(['dark', 'light'] as const).map((value) => {
            const palette = THEME_PREVIEW[value];
            const selected = theme === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                aria-pressed={selected}
                aria-label={value === 'dark' ? t('settings.themeDark') : t('settings.themeLight')}
                className={`pressable cc rounded-card p-1.5 outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-accent/60 ${
                  selected ? 'ring-2 ring-accent' : 'ring-1 ring-line hover:ring-line-strong'
                }`}
              >
                {/* The miniature: the ink plane, one card on it with the
                    theme's own signal colour, and the reader's two lines. */}
                <span
                  aria-hidden="true"
                  className="block rounded-seg p-2"
                  style={{ background: palette.bg }}
                >
                  <span
                    className="block rounded-[4px] p-2"
                    style={{ background: palette.card, border: `1px solid ${palette.edge}` }}
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        className="block h-1.5 w-1.5 rounded-full"
                        style={{ background: palette.accent }}
                      />
                      <span
                        className="block h-1 w-14 rounded-full"
                        style={{ background: palette.line }}
                      />
                    </span>
                    <span
                      className="mt-1.5 block h-1 w-20 rounded-full"
                      style={{ background: palette.line }}
                    />
                    <span
                      className="mt-1 block h-1 w-10 rounded-full"
                      style={{ background: palette.line }}
                    />
                  </span>
                </span>
                <span
                  className={`mt-1.5 flex items-center justify-center gap-1 text-xs ${
                    selected ? 'font-medium text-accent' : 'text-text-muted'
                  }`}
                >
                  {value === 'dark' ? MoonIcon : SunIcon}
                  {value === 'dark' ? t('settings.themeDark') : t('settings.themeLight')}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <Row title={t('settings.language')}>
        <SegmentedControl
          layoutId="settings-language-pill"
          ariaLabel={t('settings.language')}
          value={language}
          onChange={setLanguage}
          options={[
            { value: 'zh-CN', label: '中文' },
            { value: 'en', label: 'EN' },
          ]}
        />
      </Row>
    </>
  );
}
