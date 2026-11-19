import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import i18next from 'i18next';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GAME,
  MUSIC,
  SPEAKERS,
  TV,
  installBackend,
  reset,
  state,
  type Backend,
} from '@/test/routerHarness';
import { DeviceRack } from './DeviceRack';
import { FeedTargets } from './FeedTargets';
import { ProgramCard, type RoutedProgram } from './ProgramCard';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The rack's own promises, pinned where they are made: a figure with no
 * executable left to write under is a reading and not a control, the feed
 * picker's second tier is reached by search alone, a wire whose source left
 * the session list keeps the ✕ that takes it down, and a programme card's
 * picker refuses the device the selection already follows.
 */

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let backend: Backend;

function mount(node: React.JSX.Element): void {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
}

/** One row's figure, found the way a hand finds it: by the role it prints. */
function slider(row: string): HTMLElement {
  const host = container?.querySelector<HTMLElement>(`[data-row-value="${row}"] [role="slider"]`);
  if (host == null) throw new Error(`no ${row} figure on the card`);
  return host;
}

/** The cell a figure lives in — where the row says whether it is still a control. */
function cell(row: string): HTMLElement {
  const host = container?.querySelector<HTMLElement>(`[data-row-value="${row}"]`);
  if (host == null) throw new Error(`no ${row} cell on the card`);
  return host;
}

/** jsdom has no typing: the native setter is the value React's onChange reads. */
function setNativeValue(field: HTMLInputElement, text: string): void {
  const write = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  write?.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Enter opens the field, the digits go in, Enter writes them — the three
 *  presses ScrubReadout answers to. */
async function commitFigure(row: string, digits: string): Promise<void> {
  const host = slider(row);
  act(() => {
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  const field = host.querySelector('input');
  if (field === null) throw new Error(`the ${row} field did not open`);
  act(() => {
    setNativeValue(field, digits);
  });
  await act(async () => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
}

async function fill(field: HTMLInputElement, text: string): Promise<void> {
  await act(async () => {
    setNativeValue(field, text);
  });
}

async function press(node: Element | null | undefined): Promise<void> {
  if (node == null) throw new Error('nothing to press');
  await act(async () => {
    node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

beforeEach(() => {
  backend = installBackend();
  reset();
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

describe('ProgramCard', () => {
  /** The programme a card is the story of, built per test: the store's own
   *  grouping lives in DeviceRack, so these hand it the shape it would hand
   *  the card. */
  function programOf(overrides: Partial<RoutedProgram>): RoutedProgram {
    return {
      pid: 1001,
      exe: 'music.exe',
      name: 'music.exe',
      gone: false,
      deviceIds: ['speakers'],
      isSubject: false,
      ...overrides,
    };
  }

  it('a gone programme writes no primary volume: its figure is a reading', async () => {
    reset({ devices: [SPEAKERS], sessions: [], routedPids: { 1001: ['speakers'] } });
    mount(
      <ProgramCard
        program={programOf({ gone: true, exe: 'PID 1001', name: 'PID 1001' })}
        devices={[SPEAKERS]}
        connectedIds={new Set()}
      />,
    );
    expect(cell('primary').hasAttribute('inert')).toBe(true);
    expect(slider('primary').className).toContain('opacity-50');

    await commitFigure('primary', '60');

    expect(backend.calls.filter((c) => c.cmd === 'set_primary_volume')).toEqual([]);
    expect(state().primaryVolumes).toEqual({});
  });

  it('a live programme writes the primary volume under its exe', async () => {
    reset({ devices: [SPEAKERS], sessions: [MUSIC], routedPids: { 1001: ['speakers'] } });
    mount(<ProgramCard program={programOf({})} devices={[SPEAKERS]} connectedIds={new Set()} />);
    expect(cell('primary').hasAttribute('inert')).toBe(false);

    await commitFigure('primary', '60');

    expect(backend.calls).toContainEqual({
      cmd: 'set_primary_volume',
      args: { exeName: 'music.exe', percent: 60 },
    });
    expect(state().primaryVolumes['music.exe']).toBe(60);
  });

  it('a gone copy keeps its delay and share as readings, not controls', async () => {
    reset({ devices: [SPEAKERS, TV], sessions: [], routedPids: { 1001: ['speakers', 'tv'] } });
    mount(
      <ProgramCard
        program={programOf({
          gone: true,
          exe: 'PID 1001',
          name: 'PID 1001',
          deviceIds: ['speakers', 'tv'],
        })}
        devices={[SPEAKERS, TV]}
        connectedIds={new Set()}
      />,
    );
    for (const row of ['delay', 'share']) {
      expect(cell(row).hasAttribute('inert')).toBe(true);
      expect(slider(row).className).toContain('opacity-50');
    }

    await commitFigure('delay', '120');
    await commitFigure('share', '40');

    expect(
      backend.calls.filter((c) => c.cmd === 'set_route_delay' || c.cmd === 'set_route_volume'),
    ).toEqual([]);
  });

  it('one plug that lands two rows flashes both', async () => {
    reset({ devices: [SPEAKERS, TV], sessions: [MUSIC], routedPids: {} });
    mount(
      <ProgramCard
        program={programOf({ deviceIds: [] })}
        devices={[SPEAKERS, TV]}
        connectedIds={new Set()}
      />,
    );
    expect(container?.querySelectorAll('[data-pair]')).toHaveLength(0);

    // The route landing arrives as the programme's device list growing — the
    // rows that were not here last render are the ones the flash reports.
    await act(async () => {
      root?.render(
        <ProgramCard
          program={programOf({ deviceIds: ['speakers', 'tv'] })}
          devices={[SPEAKERS, TV]}
          connectedIds={new Set()}
        />,
      );
    });

    expect(container?.querySelectorAll('[data-pair] > span[aria-hidden="true"]')).toHaveLength(2);
  });
});

describe('FeedTargets', () => {
  it('an empty query lists the session tier alone; search opens the window pool', async () => {
    reset({ sessions: [MUSIC, GAME], windowApps: [{ pid: 1004, exe_name: 'obs.exe' }] });
    mount(<FeedTargets />);
    expect(container?.querySelector('[data-feed-target="obs.exe"]')).toBeNull();
    expect(container?.querySelector('[data-feed-target="game.exe"]')).not.toBeNull();

    const field = container?.querySelector('input');
    if (field == null) throw new Error('no search field');
    await fill(field, 'obs');

    expect(container?.querySelector('[data-feed-target="obs.exe"]')).not.toBeNull();
    expect(container?.querySelector('[data-feed-target="game.exe"]')).toBeNull();
  });

  it('a wire already feeding a silent window app keeps its row at an empty query', () => {
    reset({
      sessions: [MUSIC, GAME],
      windowApps: [{ pid: 1004, exe_name: 'obs.exe' }],
      feeds: { 1001: [1004] },
    });
    mount(<FeedTargets />);
    const row = container?.querySelector('[data-feed-target="obs.exe"]');
    expect(row?.querySelector('[data-feed-wire="music.exe"]')).not.toBeNull();
  });

  it('a source that left the session list keeps its wire and its only way out', async () => {
    reset({
      sessions: [GAME],
      feeds: { 1001: [1002] },
      feedCarrier: { render: 'speakers', capture: 'cable-out' },
    });
    mount(<FeedTargets />);
    const wire = container?.querySelector('[data-feed-wire="PID 1001"]');
    expect(wire).not.toBeNull();
    expect(wire?.textContent).toContain(i18next.t('rack.feedState.suspended'));
    expect(wire?.textContent).not.toContain(i18next.t('rack.feedState.live'));

    await press(wire?.querySelector('[data-feed-cut]'));

    expect(backend.calls).toContainEqual({
      cmd: 'remove_feed_target',
      args: { sourcePid: 1001, targetPid: 1002 },
    });
  });
});

describe('DeviceRack', () => {
  it('a machine whose only output is the carrier does not claim Windows reports none', () => {
    reset({ devices: [SPEAKERS], feedCarrier: { render: 'speakers', capture: 'cable-out' } });
    mount(<DeviceRack />);
    expect(container?.textContent).not.toContain(i18next.t('rack.noDevices'));
  });

  it('an empty device list says so', () => {
    reset({ devices: [] });
    mount(<DeviceRack />);
    expect(container?.textContent).toContain(i18next.t('rack.noDevices'));
  });
});

describe('PlugJack', () => {
  it('a tray socket with nothing selected stays disabled, and the reason is its name', () => {
    reset({ devices: [SPEAKERS], sessions: [MUSIC], selectedPids: [] });
    mount(<DeviceRack />);
    const jack = container?.querySelector<HTMLButtonElement>('[data-plug="speakers"]');
    expect(jack?.hasAttribute('disabled')).toBe(true);
    expect(jack?.getAttribute('aria-label')).toBe(i18next.t('rack.plugIdle'));
    expect(jack?.querySelector('svg')).not.toBeNull();
  });

  it('a tray socket under a selection still offers the plug', () => {
    reset({ devices: [SPEAKERS], sessions: [MUSIC], selectedPids: [1001] });
    mount(<DeviceRack />);
    const jack = container?.querySelector<HTMLButtonElement>('[data-plug="speakers"]');
    expect(jack?.hasAttribute('disabled')).toBe(false);
    expect(jack?.getAttribute('aria-label')).toBe(
      i18next.t('rack.plugOne', { process: 'music.exe' }),
    );
    expect(jack?.querySelector('svg')).not.toBeNull();
  });
});

describe('AddOutput', () => {
  /** The picker is a selected programme's card tail; these hand the card the
   *  shape DeviceRack would hand it. */
  function mountCard(overrides: { deviceIds?: string[]; connectedIds?: string[] }): void {
    reset({
      devices: [SPEAKERS, TV],
      sessions: [MUSIC],
      selectedPids: [1001],
      routedPids: { 1001: overrides.deviceIds ?? ['speakers'] },
    });
    mount(
      <ProgramCard
        program={{
          pid: 1001,
          exe: 'music.exe',
          name: 'music.exe',
          gone: false,
          deviceIds: overrides.deviceIds ?? ['speakers'],
          isSubject: true,
        }}
        devices={[SPEAKERS, TV]}
        connectedIds={new Set(overrides.connectedIds ?? ['speakers'])}
      />,
    );
  }

  it('a card that already holds every target carries no invitation', () => {
    mountCard({ deviceIds: ['speakers', 'tv'], connectedIds: ['speakers', 'tv'] });
    expect(container?.querySelector('[data-add-output]')).toBeNull();
  });

  it('the picker arms the plug on a device the route does not hold yet', async () => {
    mountCard({ deviceIds: ['speakers'], connectedIds: ['speakers'] });
    await press(container?.querySelector('[data-add-output]'));

    const rows = [...(container?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const tvRow = rows.find((row) => row.textContent?.includes('TV'));
    expect(tvRow).toBeDefined();
    expect(tvRow?.hasAttribute('disabled')).toBe(false);

    await press(tvRow);

    expect(backend.calls).toContainEqual({
      cmd: 'apply_route',
      args: expect.objectContaining({ pid: 1001, deviceIds: ['speakers', 'tv'] }),
    });
  });

  it('the picker refuses a device every selected programme already follows', async () => {
    mountCard({ deviceIds: ['speakers'], connectedIds: ['speakers', 'tv'] });
    await press(container?.querySelector('[data-add-output]'));

    const rows = [...(container?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const tvRow = rows.find((row) => row.textContent?.includes('TV'));
    expect(tvRow?.hasAttribute('disabled')).toBe(true);
    expect(tvRow?.textContent).toContain(i18next.t('rack.plugConnected'));

    await press(tvRow);

    expect(backend.calls.filter((c) => c.cmd === 'apply_route')).toEqual([]);
  });
});
