import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: {
          primary: 'var(--bg-primary)',
          tertiary: 'rgb(var(--bg-tertiary-rgb) / <alpha-value>)',
        },
        text: {
          primary: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          muted: 'rgb(var(--text-muted-rgb) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          hover: 'var(--accent-hover)',
          muted: 'var(--accent-muted)',
          /* Text and glyphs sitting on an accent fill. */
          ink: 'var(--accent-ink)',
        },
        error: 'rgb(var(--error-rgb) / <alpha-value>)',
        /* Flat planes: the ground, the card, the recess. */
        surface: {
          DEFAULT: 'rgb(var(--surface-rgb) / <alpha-value>)',
          sunken: 'var(--surface-sunken)',
          raised: 'var(--surface-raised)',
          hover: 'var(--surface-hover)',
        },
        line: {
          DEFAULT: 'rgb(var(--hairline-rgb) / <alpha-value>)',
          strong: 'var(--hairline-strong)',
        },
      },
      /* Three radii, and the nesting rule is arithmetic: a 10px card with 4px
         of padding holds a 6px control. A 16px surface holds 10px cards.
         Circles (`rounded-full`) are indicators, never controls. */
      borderRadius: {
        window: '16px',
        panel: '16px',
        card: '10px',
        ctl: '6px',
        seg: '6px',
      },
      /* Shadow only under what floats. */
      boxShadow: {
        pop: 'var(--shadow-pop)',
      },
      fontFamily: {
        sans: [
          'Inter',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Microsoft YaHei UI',
          'Roboto',
          'sans-serif',
        ],
        mono: ['JetBrains Mono', 'Fira Code', 'Consolas', 'monospace'],
      },
      /* Four steps for reading, one for identifiers. Nothing smaller than
         `micro`, and `micro` is mono print only. */
      fontSize: {
        micro: ['10px', { lineHeight: '14px' }],
        xs: ['13px', { lineHeight: '18px' }],
        sm: ['14px', { lineHeight: '20px' }],
        base: ['15px', { lineHeight: '22px' }],
        lg: ['24px', { lineHeight: '32px' }],
      },
      /* Spacing is the 4px scale. These names exist so a row height is read as
         a token instead of a number: heights are not gaps. */
      spacing: {
        row: '40px',
        'row-lg': '48px',
      },
    },
  },
  plugins: [],
};

export default config;
