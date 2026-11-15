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
          /* Text and glyphs sitting on top of an accent fill. Nested here so
             the pair reads as one decision (`bg-accent text-accent-ink`)
             instead of two independent colours. */
          ink: 'var(--accent-ink)',
        },
        success: 'var(--success)',
        error: 'rgb(var(--error-rgb) / <alpha-value>)',
        /* Flat planes of the editor layout: the sidebar and work-area
           background, the raised plane used only by things that float, and the
           1px rules between rows and sections. */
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
        /* The four roles a route target can be in, as node accents. One colour
           paints three things on the stage: the node's role word, its number
           badge and the reading that belongs to it; nothing else may use these.
           `feed` marks a program's *input* rather than an output device — amber
           so it reads at a glance as a different kind of wire. */
        type: {
          primary: 'rgb(var(--type-primary-rgb) / <alpha-value>)',
          mirror: 'rgb(var(--type-mirror-rgb) / <alpha-value>)',
          idle: 'rgb(var(--type-idle-rgb) / <alpha-value>)',
          feed: 'rgb(var(--type-feed-rgb) / <alpha-value>)',
        },
      },
      /* Corner radii, in steps of "how far from the window edge is this".
         The ladder is deliberately short: window 12 / panel 12 / card 10 /
         ctl 8 / seg 6, then full. Cards on the ink ground read as soft, held
         shapes; controls are gentler still. Anything that floats beyond the
         layout is a capsule (`rounded-full`) or a true circle.
         No component invents its own step, and no bare `rounded` (4 px)
         survives — a control is either on the ladder or round. */
      borderRadius: {
        window: '12px',
        panel: '12px',
        card: '10px',
        ctl: '8px',
        seg: '6px',
      },
      /* Shadow only exists under what floats. `pop` is the full elevation of
         a toast, a menu, a dialog; `card` is the 1px whisper a selected row
         may wear. Both resolve to theme tokens so the two palettes can tune
         their own depth without a second class. */
      boxShadow: {
        pop: 'var(--shadow-pop)',
        card: 'var(--shadow-card)',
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
      /* One scale, five steps, and nothing readable outside it. Anything a
         person has to read is `xs` or larger; the one exception is `micro`,
         the machine's own print: mono, all caps, wide-tracked, always through
         the `.engrave` class — never a sentence, never body copy. The only
         other marks below `xs` are glyphs inside 16px controls (✕, ⌄) and the
         letter tile of a program with no icon yet. The 2026-11-15 pass raised
         every reading size one step — the rack and the record read as a
         product, not an instrument panel — and left `micro` alone: print is
         print at any density. */
      fontSize: {
        micro: ['10px', { lineHeight: '14px' }],
        xs: ['13px', { lineHeight: '18px' }],
        sm: ['14px', { lineHeight: '20px' }],
        base: ['15px', { lineHeight: '22px' }],
        lg: ['24px', { lineHeight: '32px' }],
      },
    },
  },
  plugins: [],
};

export default config;
