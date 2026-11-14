import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The boundary exists for the launch that never becomes a window: a render
 * exception unmounts the tree and leaves the bare background, which reads as
 * "the app never started". These tests pin the two halves of that answer —
 * a healthy tree passes through untouched, and a crash lands on the readable
 * fallback with the error named on it.
 */

function Healthy(): string {
  return 'the board';
}

function Bomb(): string {
  throw new Error('boom');
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let consoleError: ReturnType<typeof vi.spyOn> | null = null;

function mount(node: React.JSX.Element): void {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(<ErrorBoundary>{node}</ErrorBoundary>);
  });
}

beforeEach(() => {
  // React logs every caught error before invoking the boundary; silence the
  // noise and keep the spy so the test can assert the crash was reported.
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  root?.unmount();
  container?.remove();
  root = null;
  container = null;
  consoleError?.mockRestore();
  consoleError = null;
});

describe('ErrorBoundary', () => {
  it('a healthy tree renders untouched', () => {
    mount(<Healthy />);
    expect(container?.textContent).toBe('the board');
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('a crash lands on the fallback with the error named on it', () => {
    mount(<Bomb />);
    expect(container?.textContent).toContain('App Audio Router');
    expect(container?.textContent).toContain('boom');
    // The reload button is the one way out the page offers.
    const button = container?.querySelector('button');
    expect(button?.textContent).toContain('Reload');
    // And the crash was reported to the console, not swallowed.
    expect(consoleError).toHaveBeenCalled();
  });
});
