/**
 * Shared test environment: the browser APIs jsdom does not implement, and a
 * clean slate for every test.
 *
 * This is the "mock runtime" floor the unit tests stand on — no network, no
 * filesystem access outside the repository, no real Tauri shell. Tests that
 * need the backend install their own handler with `mockIPC`; this file only
 * makes sure an un-mocked call fails loudly instead of hanging.
 */

import { afterEach, beforeEach, vi } from 'vitest';
import { clearMocks } from '@tauri-apps/api/mocks';

/** jsdom has no media query engine; the theme and motion hooks read one. */
function stubMatchMedia(): void {
  if (typeof window.matchMedia === 'function') return;
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

/** jsdom has no layout engine, so anything observing element sizes needs this. */
function stubResizeObserver(): void {
  if (typeof globalThis.ResizeObserver === 'function') return;
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

/** jsdom ships no idle callback; `App` falls back to a timeout, tests use this. */
function stubIdleCallbacks(): void {
  const w = window as unknown as Record<string, unknown>;
  if (typeof w.requestIdleCallback !== 'function') {
    w.requestIdleCallback = (cb: (info: { didTimeout: boolean }) => void) =>
      window.setTimeout(() => cb({ didTimeout: false }), 0) as unknown as number;
    w.cancelIdleCallback = (handle: number) => window.clearTimeout(handle);
  }
}

/**
 * Node 22+ defines a global `localStorage` of its own, unavailable unless the
 * process was started with `--localstorage-file`. That property shadows the one
 * jsdom would install, so `window.localStorage` and the bare global both read
 * `undefined` and every test that touches storage throws before it starts.
 * (Node 20, what CI pins, has no such global, so jsdom's own storage is used
 * there.) Install a small in-memory `Storage` when the environment has none:
 * the tests only need one shared store that `clear()` resets.
 */
function stubLocalStorage(): void {
  // Node's own global is typed as a real `Storage` but is `undefined` at
  // runtime without `--localstorage-file`; the check below is the guard.
  const current = globalThis.localStorage as Storage | undefined;
  if (current !== undefined && typeof current.clear === 'function') return;
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(String(key), String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
  });
}

stubMatchMedia();
stubResizeObserver();
stubIdleCallbacks();
stubLocalStorage();

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  // Drop the fake IPC so a test that forgets its own setup cannot silently
  // inherit the previous one's backend.
  clearMocks();
  vi.restoreAllMocks();
});
