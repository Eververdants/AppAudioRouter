import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { AudioDevice } from '@/lib/types';

import { useAudition } from './useAudition';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const DEVICES: AudioDevice[] = [
  { id: 'speakers', name: 'Speakers' },
  { id: 'tv', name: 'TV' },
];
const VALUES = { speakers: 0, tv: 20 };

const starts: number[] = [];
const stops: number[] = [];
let holdFirst: ((value: void) => void) | null = null;

type View = ReturnType<typeof useAudition>;
let current: View | null = null;
let root: Root | null = null;
let container: HTMLDivElement | null = null;

function Probe() {
  current = useAudition(DEVICES);
  return null;
}

function render(): View {
  container ??= document.createElement('div');
  document.body.appendChild(container);
  const node = container;
  act(() => {
    if (root === null) root = createRoot(node);
    root.render(<Probe />);
  });
  const view = current;
  if (view === null) throw new Error('the probe never rendered');
  return view;
}

beforeEach(() => {
  starts.length = 0;
  stops.length = 0;
  holdFirst = null;
  mockIPC((cmd, rawArgs) => {
    const args = (rawArgs ?? {}) as Record<string, unknown>;
    switch (cmd) {
      case 'audition_start': {
        const run = args.run as number;
        starts.push(run);
        if (starts.length === 1) {
          return new Promise<void>((resolve) => {
            holdFirst = resolve;
          });
        }
        return null;
      }
      case 'audition_stop':
        stops.push(args.run as number);
        return null;
      case 'audition_set_delay':
        return null;
      default:
        throw new Error(`unexpected command: ${cmd}`);
    }
  });
});

afterEach(() => {
  if (root !== null) act(() => root!.unmount());
  root = null;
  container?.remove();
  container = null;
  current = null;
});

describe('useAudition', () => {
  it('serializes starts so a late stop cannot cut the newer run short', async () => {
    const audition = render();
    let first!: Promise<void>;
    await act(async () => {
      first = audition.play(VALUES, ['speakers']);
      await Promise.resolve();
    });
    expect(starts).toHaveLength(1);

    let second!: Promise<void>;
    await act(async () => {
      second = audition.play(VALUES, ['speakers']);
      await Promise.resolve();
    });

    await act(async () => {
      holdFirst?.();
      await Promise.all([first, second]);
    });

    // The first start lost its owner while it was in the air, so it hands back
    // its own token before the second one takes the player. Stopping the second
    // token here would leave the screen claiming to listen to silence.
    expect(starts).toHaveLength(2);
    expect(stops).toEqual([starts[0]]);
    expect(current?.playing).toBe(true);
  });
});
