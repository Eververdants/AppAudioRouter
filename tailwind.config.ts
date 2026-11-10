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
         The ladder is deliberately short and tight: this interface is a milled
         panel, not a stack of cards, so a plane squares off as it gets smaller.
         window 10 / panel 8 / card 6 / ctl 5 / seg 4, then full. Anything that
         floats is a capsule (`rounded-full`) or a true circle, so the
         rectangular steps below are only for planes that sit still.
         No component invents its own step, and no bare `rounded` (4 px)
         survives — a control is either on the ladder or round. */
      borderRadius: {
        window: '10px',
        panel: '8px',
        card: '6px',
        ctl: '5px',
        seg: '4px',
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
      /* One scale, four steps, and nothing readable below it. The interface
         used to run on thirteen arbitrary sizes from 8 to 19px — 9.5px for a
         delay reading, 10.5px for a share, 11px for body copy — which is not a
         type system, it is a pile. Anything a person has to read is `xs` or
         larger; the only smaller marks left are glyphs inside 16px controls
         (✕, ⌄) and the letter tile of a program with no icon yet. The steps
         were raised one notch with the 2.4.1 workspace palette: 11px body copy
         was the floor, now it is the exception. */
      fontSize: {
        xs: ['12px', { lineHeight: '17px' }],
        sm: ['13px', { lineHeight: '19px' }],
        base: ['14px', { lineHeight: '21px' }],
        lg: ['18px', { lineHeight: '26px' }],
      },
    },
  },
  plugins: [],
};

export default config;
