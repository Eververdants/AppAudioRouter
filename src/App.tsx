import { useCallback, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { DeviceRack } from '@/components/rack/DeviceRack';
import { LogPanel } from '@/components/LogPanel';
import { ProgramRail } from '@/components/ProgramRail';
import { SettingsPage } from '@/components/SettingsPage';
import { StartupWizard } from '@/components/StartupWizard';
import { SyncAssistant } from '@/components/SyncAssistant';
import { TitleBar } from '@/components/TitleBar';
import { Toast } from '@/components/Toast';
import { useBackendEvent } from '@/hooks/useBackendEvent';
import { useRouterStore } from '@/stores/routerStore';
import type {
  WorkView,
  AudioChangedEvent,
  DuplicationReadyEvent,
  DuplicationStoppedEvent,
  FeedTapFailedEvent,
  MirrorFailedEvent,
  SessionActivityEvent,
  TrayMenuEvent,
  UpdateProgress,
} from '@/lib/types';
import { FADE, MAIN_THREAD_TRANSFORM, SPRING_GLIDE } from '@/lib/motion';
import { isSilentLaunch, setTrayLabels } from '@/lib/invoke';
import { revealMainWindow } from '@/lib/window';

/**
 * A single hotplug or a device waking up reaches Core Audio as a burst of
 * notifications (added, then default, then state, then property). One
 * re-enumeration at the end of the burst is all the UI needs.
 */
const AUDIO_SYNC_DEBOUNCE_MS = 400;

/** Runs `task` once the browser is idle, falling back to a task tick. */
function afterFirstPaint(task: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(task, { timeout: 1000 });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(task, 0);
  return () => window.clearTimeout(handle);
}

export default function App() {
  const { t, i18n } = useTranslation();
  const refreshDevices = useRouterStore((s) => s.refreshDevices);
  const refreshSessions = useRouterStore((s) => s.refreshSessions);
  const loadDefaultDevice = useRouterStore((s) => s.loadDefaultDevice);
  const loadDelaySettings = useRouterStore((s) => s.loadDelaySettings);
  const loadDeviceVolumes = useRouterStore((s) => s.loadDeviceVolumes);
  const loadPrimaryVolumes = useRouterStore((s) => s.loadPrimaryVolumes);
  const loadSourceVolumes = useRouterStore((s) => s.loadSourceVolumes);
  const loadShellSettings = useRouterStore((s) => s.loadShellSettings);
  const autostart = useRouterStore((s) => s.autostart);
  const loadRememberedRoutes = useRouterStore((s) => s.loadRememberedRoutes);
  const loadRouteRules = useRouterStore((s) => s.loadRouteRules);
  const loadFeeds = useRouterStore((s) => s.loadFeeds);
  const loadFeedCarrier = useRouterStore((s) => s.loadFeedCarrier);
  const loadCaptureDevices = useRouterStore((s) => s.loadCaptureDevices);
  const loadWindowApps = useRouterStore((s) => s.loadWindowApps);
  const loadOsSupport = useRouterStore((s) => s.loadOsSupport);
  const loadRouteVolumes = useRouterStore((s) => s.loadRouteVolumes);
  const reconcileActiveDuplications = useRouterStore((s) => s.reconcileActiveDuplications);
  const loadStartupNotice = useRouterStore((s) => s.loadStartupNotice);
  const checkForUpdates = useRouterStore((s) => s.checkForUpdates);
  const dismissStartupNotice = useRouterStore((s) => s.dismissStartupNotice);
  const startupNotice = useRouterStore((s) => s.startupNotice);
  // Which surface the window shows: the store owns it, because the tray menu
  // and the error card both have to be able to move the user from where they
  // are standing.
  const view = useRouterStore((s) => s.view);
  const setView = useRouterStore((s) => s.setView);
  // The sync assistant is opened by two surfaces — a route group's band and the
  // settings page — and stands over the window, so the window owns it.
  const devices = useRouterStore((s) => s.devices);
  const syncOpen = useRouterStore((s) => s.syncOpen);
  const closeSync = useRouterStore((s) => s.closeSync);
  const unreadErrors = useRouterStore((s) => s.unreadErrors);
  const startupNoticeLoaded = useRouterStore((s) => s.startupNoticeLoaded);
  // Settings is a push, not a peer: leaving it returns to wherever the user
  // stood when they walked in — never to a fixed page they did not ask for.
  const backTo = useRef<WorkView>('router');
  useEffect(() => {
    if (view !== 'settings') backTo.current = view;
  }, [view]);
  // The launch owns the work area only when it has a question for this
  // machine: an upgrade walking in from an older version answers for its
  // predecessor's settings before anything else. A fresh install has nothing
  // to answer — the board is the explanation — so its notice is acknowledged
  // unseen and the work area opens straight onto it.
  const wizardActive = startupNoticeLoaded && startupNotice?.kind === 'upgrade';

  useEffect(() => {
    if (startupNoticeLoaded && startupNotice?.kind === 'first-run') {
      void dismissStartupNotice();
    }
  }, [startupNoticeLoaded, startupNotice, dismissStartupNotice]);

  useEffect(() => {
    // The window is created hidden so nobody sees the unstyled shell. This runs
    // after the first commit, i.e. once there is something real to show.
    //
    // A launch at sign-in carries --hidden, because a background tool that puts a
    // window in front of a user who did not ask for one is not background: the
    // tray is the way in from there.
    let cancelled = false;
    void isSilentLaunch()
      .catch((error) => {
        console.warn('[window] silent-launch check failed', error);
        return false;
      })
      .then((silent) => {
        if (!cancelled && !silent) void revealMainWindow();
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Read before the first frame rather than with the deferred pass: the work
    // area does not draw until it knows whether this launch owes the user a
    // tour, and a read that waits for the idle callback leaves the window
    // showing a blank plane for a beat too long. It is a small file read on
    // the Rust side and touches no audio.
    void loadStartupNotice();
  }, [loadStartupNotice]);

  useEffect(() => {
    void loadDelaySettings();
    void loadDeviceVolumes();
    void loadPrimaryVolumes();
    void loadSourceVolumes();
  }, [loadDelaySettings, loadDeviceVolumes, loadPrimaryVolumes, loadSourceVolumes]);

  useEffect(() => {
    // The tray menu is a native control and cannot read i18next, so its labels
    // are pushed over whenever the UI language changes — and the startup item's
    // check mark with them, so the menu and the settings page never disagree
    // about the registry entry they both describe.
    void setTrayLabels({
      show: t('tray.show'),
      openSettings: t('tray.openSettings'),
      autostart: t('tray.autostart'),
      autostartChecked: autostart,
      stopAll: t('tray.stopAll'),
      quit: t('tray.quit'),
    }).catch((error) => {
      // A plain browser tab during `vite dev` has no tray at all.
      console.warn('[tray] could not set the menu labels', error);
    });
  }, [t, i18n.language, autostart]);

  // The tray's own work one press away: it names the action and no more, and
  // the state each one changes lives here — the routes in the store, the
  // startup entry's switch on the settings page, and the settings view itself.
  useBackendEvent<TrayMenuEvent>('tray-menu', ({ action }) => {
    const store = useRouterStore.getState();
    if (action === 'open-settings') store.setView('settings');
    else if (action === 'toggle-autostart') void store.toggleAutostart();
    else if (action === 'stop-all') void store.stopAllRoutes();
  });

  useEffect(() => {
    // Enumerating devices and sessions walks the Core Audio graph on the Rust
    // side, and every result appends a log entry. Running that during the first
    // render made the IPC round-trips and the extra re-renders compete with the
    // initial paint, so wait until the first frame is on screen. The system
    // default device is fetched alongside, since it is what a process is
    // associated with until it is routed somewhere explicitly.
    return afterFirstPaint(() => {
      void refreshDevices();
      void loadDefaultDevice();
      void refreshSessions();
      // Routes can outlast the process (the audio service persists them), so
      // on boot the backend may already be duplicating for some PIDs while the
      // store still thinks nothing is routed. Reconcile before first paint so
      // the badges match reality from the moment the window shows.
      void reconcileActiveDuplications();
      // The routes an earlier session wrote down. Loading them is also what
      // asks for them to be put back, so a program that is already playing when
      // the app starts is on its remembered device without the user doing
      // anything — which is the whole point of launching into the tray.
      void loadRememberedRoutes();
      // The routing rules are the third remembered layer: matched in the
      // backend during enumeration, applied here only where the memory has
      // nothing to say. Loading them queues their pass like every other input
      // a rule application needs.
      void loadRouteRules();
      // Feed rules and the carrier pair are the other remembered half of the
      // graph; the restore waits for the lists the same way routes do, and
      // whichever of the three inputs lands last calls it.
      void loadFeeds();
      void loadFeedCarrier();
      // Recording endpoints back the carrier picker in settings; they never
      // block anything on the board.
      void loadCaptureDevices();
      // What this Windows can carry — read once, so the multi-device and feed
      // entry points can say what the machine cannot do before a route fails.
      void loadOsSupport();
      // The route layer of the share numbers: the board's strip shows which
      // layer every value came from. Delay has no route layer — one number per
      // device, loaded with the device settings.
      void loadRouteVolumes();
      // The windowed-app pool backs the feed picker's second tier, and lets a
      // remembered feed whose target runs silently resolve at boot. One read,
      // event-driven like the rest.
      void loadWindowApps();
      // The tray preference and the startup registry entry are only read by the
      // settings page, so they wait for the first paint like the rest.
      void loadShellSettings();
      // And the one read that leaves this machine: the release endpoint. Silent
      // — it writes a log line only when it finds something, and it installs
      // nothing: an update closes the app and every route with it, so the press
      // that starts one belongs to the user. See `router/slices/update.ts`.
      void checkForUpdates({ silent: true });
    });
  }, [
    refreshDevices,
    loadDefaultDevice,
    refreshSessions,
    reconcileActiveDuplications,
    loadRememberedRoutes,
    loadRouteRules,
    loadFeeds,
    loadFeedCarrier,
    loadCaptureDevices,
    loadWindowApps,
    loadOsSupport,
    loadRouteVolumes,
    loadShellSettings,
    checkForUpdates,
  ]);

  // Duplication engines report their end (user stop, process exit, error) through
  // this backend event so the badges stay honest.
  useBackendEvent<DuplicationStoppedEvent>('duplication-stopped', (payload) => {
    useRouterStore.getState().handleDuplicationStopped(payload);
  });

  // A single mirror that could not be opened leaves the rest of the route
  // running, so it is reported apart from the engine-level stop above.
  useBackendEvent<MirrorFailedEvent>('duplication-mirror-failed', (payload) => {
    useRouterStore.getState().handleMirrorFailed(payload);
  });

  // The tap that carries a feed into the carrier died. The programme's devices
  // are untouched — this is the other end of the wire — so it gets its own card
  // instead of the route's.
  useBackendEvent<FeedTapFailedEvent>('feed-tap-failed', (payload) => {
    useRouterStore.getState().handleFeedTapFailed(payload);
  });

  // An engine opens its mirror devices behind an asynchronous activation, so
  // this arrives after apply_route has already answered. It is the first moment
  // a latency reading exists for those devices.
  useBackendEvent<DuplicationReadyEvent>('duplication-ready', (payload) => {
    useRouterStore.getState().handleDuplicationReady(payload);
  });

  // How far the installer's download has got. It rides its own channel rather
  // than the reply to `update_install`, because that reply never comes on the
  // success path: the installer ends this process first.
  useBackendEvent<UpdateProgress>('update-progress', (payload) => {
    useRouterStore.getState().handleUpdateProgress(payload);
  });

  // A session flipping between playing and paused is not a list change, so it
  // rides its own channel: the routing board's liveness wants the transition
  // the moment it happens, not at the next re-enumeration.
  useBackendEvent<SessionActivityEvent>('session-activity', (payload) => {
    useRouterStore.getState().handleSessionActivity(payload);
  });

  // Core Audio says something moved — a device was plugged in, an app started or
  // stopped playing. React on a timer instead of per notification, and read the
  // store at fire time so a route applied during the wait is not overwritten.
  const pendingSync = useRef<AudioChangedEvent | null>(null);
  const syncTimer = useRef<number | null>(null);
  const queueAudioSync = useCallback((changed: AudioChangedEvent) => {
    // Two emits can straddle the debounce window; merge so neither half of what
    // they reported gets dropped by the later one.
    const merged = pendingSync.current ?? { devices: false, sessions: false };
    merged.devices = merged.devices || changed.devices;
    merged.sessions = merged.sessions || changed.sessions;
    pendingSync.current = merged;

    if (syncTimer.current !== null) window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => {
      syncTimer.current = null;
      const next = pendingSync.current;
      pendingSync.current = null;
      if (next) void useRouterStore.getState().syncFromNotification(next);
    }, AUDIO_SYNC_DEBOUNCE_MS);
  }, []);
  useBackendEvent<AudioChangedEvent>('audio-changed', queueAudioSync);

  useEffect(
    () => () => {
      if (syncTimer.current !== null) window.clearTimeout(syncTimer.current);
      pendingSync.current = null;
    },
    [],
  );

  // An icon ask that loses its race settles as a miss, and a miss gets a
  // bounded number of its own retries — after that only a refresh asks again.
  // On a quiet system nothing raises one, so a letter tile would hold for the
  // rest of the run. Each time the window comes to the front is one more ask:
  // not a poll, but a re-ask for whatever the user is actually looking at.
  useEffect(() => {
    const reAsk = () => useRouterStore.getState().loadMissingIcons();
    window.addEventListener('focus', reAsk);
    return () => window.removeEventListener('focus', reAsk);
  }, []);

  return (
    // The window is one plane. Surfaces above it separate by value and
    // hairlines — no backdrop, no sky.
    <div className="relative isolate flex h-screen flex-col overflow-hidden bg-bg-primary text-text-primary">
      {/* The bar stands over every surface, including the first-run read and
          the upgrade tour: the window's caption buttons and its drag region are
          not a property of the work area. The three places are, and the wizard
          owns the window while it asks, so they stay out of its way. */}
      <TitleBar
        view={view}
        onChange={setView}
        unreadErrors={unreadErrors}
        hideNav={!startupNoticeLoaded || wizardActive}
      />
      {!startupNoticeLoaded ? (
        // The work area holds its breath for the one read that decides what
        // belongs in it — a frame or two of nothing beats a flash of the board
        // that is about to be replaced by the tour.
        <div className="relative z-10 min-h-0 flex-1" aria-busy="true" />
      ) : wizardActive ? (
        <motion.div
          key="wizard"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={FADE}
          transformTemplate={MAIN_THREAD_TRANSFORM}
          className="relative z-10 min-h-0 flex-1"
        >
          <StartupWizard />
        </motion.div>
      ) : (
        <div className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Entrance only: the outgoing surface unmounts at once, which keeps
                a fast switch from stacking two layouts on the same frame. */}
          <motion.main
            key={view}
            initial={{ opacity: 0, y: 7 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING_GLIDE}
            transformTemplate={MAIN_THREAD_TRANSFORM}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col"
          >
            {view === 'settings' ? (
              <div className="min-h-0 flex-1 overflow-auto">
                <SettingsPage onBack={() => setView(backTo.current)} />
              </div>
            ) : view === 'activity' ? (
              <div className="min-h-0 flex-1 overflow-hidden">
                <LogPanel />
              </div>
            ) : (
              <div className="flex min-h-0 flex-1">
                <aside data-rail className="groove-r w-80 flex-none">
                  <ProgramRail />
                </aside>
                <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
                  <DeviceRack />
                </main>
              </div>
            )}
          </motion.main>
        </div>
      )}

      {/* Last children, so they cover every surface: the standing offer to undo
          the route that was just applied, the card for what just failed, and
          the sync assistant a group's band or the settings page opens. */}
      <Toast />
      {syncOpen !== null && (
        <SyncAssistant devices={devices} initialIds={syncOpen} onClose={closeSync} />
      )}
    </div>
  );
}
