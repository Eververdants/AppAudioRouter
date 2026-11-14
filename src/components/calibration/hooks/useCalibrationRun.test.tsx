import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MIN_ROUNDS } from '@/components/calibration/constants';
import type { AudioDevice } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

import { useCalibrationRun } from './useCalibrationRun';

/**
 * The run pipeline's promise about a stop, and the write's promise about a
 * walk-out.
 *
 * A refusal the backend raises on its own ends a run the user started: it must
 * leave an error line naming the refusal, so the record can tell it from a
 * deliberate cancel — which bumps `runId` first and writes nothing. And a write
 * the user Escaped out of must stop at its next checkpoint: the value already
 * landed stays, the rest are not sent, and the dialog is not closed again.
 *
 * The backend is a scriptable fake installed with `mockIPC` (events included);
 * the store and its translations are the real ones — the log line is the thing
 * under test, so it is read where the activity record keeps it.
 */

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const DEVICES: AudioDevice[] = [
  { id: 'speakers', name: 'Speakers' },
  { id: 'tv', name: 'TV' },
];
const SELECTED = DEVICES.map((device) => device.id);

/** The player's own words for a start whose run was already called off. */
const SUPERSEDED = 'calibration superseded (this run was cancelled before it started)';

/** What the fake backend does on each call; a test sets these before beginning. */
const fake = {
  start: (): Promise<void> => Promise.resolve(),
  write: (): Promise<void> => Promise.resolve(),
  finish: null as (() => void) | null,
  refuse: null as ((error: Error) => void) | null,
  release: null as (() => void) | null,
};

/** Every `set_device_delay` the write sent, and every `onClose` the run made. */
const writes: { deviceId: string; delayMs: number }[] = [];
let closed = 0;

type View = ReturnType<typeof useCalibrationRun>;
let current: View | null = null;
let root: Root | null = null;
let container: HTMLDivElement | null = null;

function Probe() {
  current = useCalibrationRun({
    devices: DEVICES,
    selectedIds: SELECTED,
    onClose: () => {
      closed += 1;
    },
  });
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
  useRouterStore.setState({
    logs: [],
    errorNotice: null,
    devices: DEVICES,
    deviceDelays: {},
    devicePipelineMs: {},
  });
  closed = 0;
  writes.length = 0;
  fake.start = () => Promise.resolve();
  fake.write = () => Promise.resolve();
  fake.finish = null;
  fake.refuse = null;
  fake.release = null;
  mockIPC(
    (cmd, rawArgs) => {
      const args = (rawArgs ?? {}) as Record<string, unknown>;
      switch (cmd) {
        case 'calibration_start':
          return fake.start();
        case 'set_device_delay':
          writes.push({ deviceId: String(args.deviceId), delayMs: Number(args.delayMs) });
          return fake.write();
        case 'get_active_duplications':
          return [];
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
});

afterEach(() => {
  // Unmount while a fake IPC is still installed: the event subscription's
  // teardown talks to it, whichever order the cleanup hooks run in.
  mockIPC(() => null);
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  current = null;
});

/** One burst: the tone begins, the user answers it, the start call resolves. */
async function playBurst(): Promise<void> {
  await act(async () => {
    await emit('calibration-tone', { index: 0, phase: 'start' });
    current?.tap();
    fake.finish?.();
  });
}

/** A whole run: every device takes its taps, and the result screen comes up. */
async function measureToResult(): Promise<void> {
  fake.start = () =>
    new Promise<void>((resolve) => {
      fake.finish = resolve;
    });
  const view = render();
  await act(async () => {
    view.beginMeasure();
  });
  for (let burst = 0; burst < MIN_ROUNDS * DEVICES.length; burst += 1) {
    await playBurst();
  }
  expect(current?.step).toBe('result');
}

describe('useCalibrationRun', () => {
  it('logs a run the backend stopped under the wizard instead of swallowing it', async () => {
    fake.start = () => Promise.reject(new Error(SUPERSEDED));
    const view = render();
    await act(async () => {
      view.beginMeasure();
    });
    expect(current?.step).toBe('select');
    const line = useRouterStore.getState().logs.find((entry) => entry.level === 'error');
    expect(line?.message).toContain('calibration superseded');
  });

  it('leaves no such line for a cancel the wizard itself ordered', async () => {
    fake.start = () =>
      new Promise<void>((_resolve, reject) => {
        fake.refuse = reject;
      });
    const view = render();
    await act(async () => {
      view.beginMeasure();
    });
    // The cancel button: the run goes stale before the backend's refusal lands.
    act(() => {
      view.cancelRun();
      view.setStep('select');
    });
    await act(async () => {
      fake.refuse?.(new Error('calibration cancelled'));
    });
    expect(useRouterStore.getState().logs).toEqual([]);
  });

  it('apply writes every device and closes once when nothing interrupts', async () => {
    useRouterStore.setState({ deviceDelays: { speakers: 120, tv: 80 } });
    await measureToResult();
    await act(async () => {
      await current?.apply();
    });
    expect(writes.map((entry) => entry.delayMs)).toEqual([0, 0]);
    expect(closed).toBe(1);
  });

  it('Escape mid-apply stops the remaining writes and does not close again', async () => {
    useRouterStore.setState({ deviceDelays: { speakers: 120, tv: 80 } });
    await measureToResult();
    fake.write = () =>
      new Promise<void>((resolve) => {
        fake.release = resolve;
      });
    await act(async () => {
      void current?.apply();
    });
    expect(writes).toHaveLength(1);
    // What the dialog's Escape does: cancel the run, then close the surface.
    act(() => {
      current?.cancelRun();
    });
    act(() => {
      root?.unmount();
    });
    root = null;
    await act(async () => {
      fake.release?.();
    });
    expect(writes).toHaveLength(1);
    expect(closed).toBe(0);
  });
});
