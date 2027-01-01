import { readDelayStep } from '@/lib/delay';
import { readAutoRemember } from './pure/memory';
import type { RouterData } from './types';

/** The state the store is created with, before any read has landed.
 *
 *  Two of these values come from localStorage rather than the backend — the
 *  delay step and the auto-remember switch are webview-side preferences, like
 *  the theme — and they are read once, here, at creation. */
export const initialState: RouterData = {
  devices: [],
  sessions: [],
  sessionsLoaded: false,
  sessionsRefreshing: false,
  selectedPids: [],
  routedPids: {},
  deviceLatencyMs: {},
  devicePipelineMs: {},
  defaultDeviceId: null,
  deviceDelays: {},
  delayStepMs: readDelayStep(),
  deviceVolumes: {},
  routeVolumes: {},
  primaryVolumes: {},
  sourceVolumes: {},
  iconByExe: {},
  soundingPids: {},
  soundingExes: {},
  autoRemember: readAutoRemember(),
  rememberedRoutes: [],
  routeRules: [],
  ruleAppliedExes: {},
  rememberedFeeds: [],
  feeds: {},
  feedCarrier: { render: null, capture: null },
  feedTapFailures: {},
  captureDevices: [],
  windowApps: [],
  osLoopback: null,
  osRouting: null,
  closeToTray: false,
  autostart: false,
  startupNotice: null,
  startupNoticeLoaded: false,
  // The update offer starts empty and unsaid: "up to date" is a claim about
  // the endpoint, and it may only be written once one has answered.
  availableUpdate: null,
  updateChecked: false,
  updateChecking: false,
  updateInstalling: false,
  updateProgress: null,
  logs: [],
  errorNotice: null,
  applying: false,
  view: 'router',
  syncOpen: null,
  unreadErrors: 0,
  // Why the last enumeration of each list failed, in the backend's own words.
  // An empty list is a claim about the machine; a failed read is a claim about
  // this moment, and the two must never render as the same sentence.
  sessionsError: null,
  devicesError: null,
  engineGenerations: {},
  undoSnapshot: null,
};
