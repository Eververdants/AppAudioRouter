import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConfirmButton } from './ConfirmButton';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(disabled: boolean, onConfirm: () => void): void {
  act(() => {
    root?.render(
      <ConfirmButton
        label="Stop all routes"
        confirmLabel="Stop every route"
        onConfirm={onConfirm}
        disabled={disabled}
      />,
    );
  });
}

function button(): HTMLButtonElement {
  const found = container?.querySelector<HTMLButtonElement>('button');
  if (!found) throw new Error('the button is not rendered');
  return found;
}

function click(): void {
  act(() => {
    button().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

/**
 * The two presses the component promises: the first one asks, the second one
 * acts, and neither is a surprise.
 */
it('asks on the first press and fires on the second', () => {
  const onConfirm = vi.fn();
  render(false, onConfirm);

  click();
  expect(button().textContent).toBe('Stop every route');
  expect(onConfirm).not.toHaveBeenCalled();

  click();
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(button().textContent).toBe('Stop all routes');
});

/**
 * The action's availability can be gone while the question stands — "stop all"
 * with no routes left, then a new route appears. Left armed through that, the
 * next enabled press would act without the user ever seeing the question
 * again; the button must be back at its idle label and need both presses.
 */
it('forgets an armed question while it is unavailable', () => {
  const onConfirm = vi.fn();
  render(false, onConfirm);
  click();
  expect(button().textContent).toBe('Stop every route');

  render(true, onConfirm);
  expect(button().textContent).toBe('Stop all routes');

  render(false, onConfirm);
  click();
  expect(onConfirm).not.toHaveBeenCalled();
  expect(button().textContent).toBe('Stop every route');

  click();
  expect(onConfirm).toHaveBeenCalledTimes(1);
});
