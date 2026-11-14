/**
 * Release-only webview restrictions.
 *
 * Development keeps the full browser surface (Vite HMR, reload shortcuts and
 * DevTools). Production should behave like a desktop app: no native browser
 * context menu, no HTML drag/drop, and no inspector shortcuts. Tauri already
 * disables WebView2 DevTools for release builds; these DOM guards cover
 * shortcuts that the webview can still interpret before Tauri sees them.
 */

const EDITING_KEYS = new Set(['a', 'c', 'v', 'x', 'y', 'z']);

/** Returns true when `target` is an editable control, or sits inside one that
 *  owns its own `Escape` (the custom `Select`: it closes its menu itself, and
 *  spending the key on the page underneath would be the exact loss the settings
 *  page's own comment describes). */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  // `isContentEditable` is coerced: it is not implemented everywhere the app
  // can be loaded (a jsdom test, an older webview), and a falsy `undefined`
  // here would make the guard below undecidable rather than simply false.
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    Boolean(target.isContentEditable) ||
    target.closest('[data-owns-escape]') !== null
  );
}

/**
 * Standard editing shortcuts must keep working while an input is focused:
 * copy/paste/select-all/undo and their shifted variants (Ctrl+Shift+Z redo,
 * Ctrl+Shift+V paste without formatting). A combo the inspector guard claims is
 * not one of them — Ctrl+Shift+C is the element picker, not copy — so it is
 * never exempted, not even inside an input.
 */
export function isEditingShortcut(event: KeyboardEvent): boolean {
  if (!isEditableTarget(event.target)) return false;
  if (isInspectorShortcut(event)) return false;

  const key = event.key.toLowerCase();
  const commandKey = event.ctrlKey || event.metaKey;

  return (
    (commandKey && EDITING_KEYS.has(key)) ||
    (event.shiftKey && key === 'insert') ||
    (event.ctrlKey && key === 'insert') ||
    (event.shiftKey && key === 'delete')
  );
}

/** Returns true when the event is a browser DevTools or DOM-inspector shortcut. */
export function isInspectorShortcut(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  const code = event.code;

  if (key === 'f12' || key === 'contextmenu') return true;

  const commandKey = event.ctrlKey || event.metaKey;
  if (!commandKey) {
    return event.shiftKey && key === 'f10';
  }

  if (event.shiftKey && (code === 'KeyI' || code === 'KeyJ' || code === 'KeyC')) {
    return true;
  }

  // macOS uses Cmd+Option+I/J/C for the same inspector actions.
  if (event.altKey && (code === 'KeyI' || code === 'KeyJ' || code === 'KeyC')) {
    return true;
  }

  // View source is another browser escape hatch.
  return !event.shiftKey && code === 'KeyU';
}

function preventDefault(event: Event): void {
  event.preventDefault();
}

/** Keeps the custom title bar's native window drag working. */
function isWindowDragRegion(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-tauri-drag-region]') !== null;
}

/**
 * Installs release-only browser guards.
 *
 * Everything is a no-op in development so DevTools and browser shortcuts keep
 * working while iterating. Production blocks the native context menu, HTML
 * drag/drop and inspector/view-source shortcuts; normal keyboard shortcuts and
 * editing controls are untouched.
 */
export function installProductionGuards(): void {
  if (!import.meta.env.PROD) return;

  window.addEventListener('contextmenu', preventDefault, { capture: true });

  // Block dragging app content out and dropping files/text into the webview.
  // The custom title bar is exempt: Tauri uses it to move the native window.
  window.addEventListener(
    'dragstart',
    (event) => {
      if (isWindowDragRegion(event.target)) return;
      event.preventDefault();
    },
    { capture: true },
  );
  window.addEventListener('dragenter', preventDefault, { capture: true });
  window.addEventListener('dragover', preventDefault, { capture: true });
  window.addEventListener('drop', preventDefault, { capture: true });

  window.addEventListener(
    'keydown',
    (event) => {
      if (isEditingShortcut(event)) return;
      if (!isInspectorShortcut(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true },
  );
}
