import { useCallback, useEffect, useRef, useState } from 'react';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'aar-theme';

/**
 * A theme flip changes the colour of every surface at once. Without help the
 * text and the planes snap in the same frame while the body alone eases, which
 * reads as a flash rather than as a change. `theme-fade` (styles/index.css)
 * makes every colour in the window cross over on one 260ms curve.
 *
 * The class outlives the transition by a beat so its last frame is not cut.
 * Both the class and its timer live at module scope on purpose: the settings
 * page — the only place a theme is chosen — can unmount mid-flip, and a timer
 * that died with it would leave the class on, slowing every later hover.
 */
const FADE_MS = 260;
const FADE_CLASS = 'theme-fade';
let fadeTimer: number | null = null;

function crossfade(): void {
  if (typeof window.matchMedia !== 'function') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const root = document.documentElement;
  root.classList.add(FADE_CLASS);
  if (fadeTimer !== null) window.clearTimeout(fadeTimer);
  fadeTimer = window.setTimeout(() => {
    fadeTimer = null;
    root.classList.remove(FADE_CLASS);
  }, FADE_MS + 60);
}

/**
 * Resolves the theme the same way the inline boot script in `index.html` does.
 * That script has already written the `dark` class before the first paint; this
 * hook only takes over from there, so the two readings must stay identical.
 */
function getInitialTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    /* storage may be unavailable; fall through to media query */
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(getInitialTheme);
  /** The committed theme, readable inside `setTheme` without re-creating it. */
  const current = useRef(theme);

  useEffect(() => {
    current.current = theme;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* storage may be unavailable; the preference just does not persist */
    }
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    // Choosing the theme already standing is not a change: no crossfade, and
    // no 260ms window in which every hover is slowed for nothing.
    if (next === current.current) return;
    crossfade();
    setThemeState(next);
  }, []);

  const toggle = useCallback(
    () => setTheme(current.current === 'dark' ? 'light' : 'dark'),
    [setTheme],
  );

  return { theme, toggle, setTheme };
}
