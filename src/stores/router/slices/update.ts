import i18next from 'i18next';
import * as api from '@/lib/invoke';
import type { GetRouterState, SetRouterState, UpdateActions } from '../types';

/**
 * The update offer, driven from one row in the about section and one silent
 * pass at launch.
 *
 * Nothing installs itself here. An update closes the app and every route with
 * it, so the press that starts one is the user's — the silent launch pass only
 * reads the endpoint, which is why a found version is a line in the log and a
 * reading in the row rather than a download in the background.
 */
export function createUpdateSlice(set: SetRouterState, get: GetRouterState): UpdateActions {
  return {
    checkForUpdates: async ({ silent = false } = {}) => {
      // One at a time: the launch pass and a press can overlap, and two checks
      // racing would let the older answer land last.
      if (get().updateChecking || get().updateInstalling) return;
      set({ updateChecking: true });
      try {
        const found = await api.updateCheck();
        set({ availableUpdate: found, updateChecked: found === null });
        if (found !== null) {
          get().addLog(i18next.t('log.updateAvailable', { version: found.version }));
        } else if (!silent) {
          get().addLog(i18next.t('log.updateCurrent', { version: __APP_VERSION__ }));
        }
      } catch (e) {
        // A silent pass is a background read — the log's alone. A press is
        // something someone just asked for and did not get.
        get().addLog(i18next.t('log.updateCheckFailed', { error: String(e) }), 'error');
        if (!silent) {
          get().raiseError(i18next.t('settings.updateFailed'), { detail: String(e) });
        }
      } finally {
        set({ updateChecking: false });
      }
    },

    installUpdate: async () => {
      if (get().updateInstalling) return;
      set({ updateInstalling: true, updateProgress: null });
      try {
        // The installer takes the process on the success path, so nothing here
        // may depend on this call returning: the state below is only reached
        // when it did not start, or the download never finished.
        await api.updateInstall();
        // Unreachable in practice — kept so the row is not left saying
        // "installing" if the backend ever answers without closing.
        set({ updateInstalling: false, updateProgress: null });
      } catch (e) {
        // The endpoints were handed back before the installer was asked to
        // start, so this failure leaves a running app whose assignments are
        // already the system's. Sticky: the user has to know to restart.
        set({ updateInstalling: false, updateProgress: null });
        get().addLog(i18next.t('log.updateInstallFailed', { error: String(e) }), 'error');
        get().raiseError(i18next.t('settings.updateInstallFailed'), {
          detail: String(e),
          sticky: true,
        });
      }
    },

    handleUpdateProgress: (progress) => {
      // Only while a download this window started is running: a stray event
      // after a failed install must not resurrect the row's progress.
      if (get().updateInstalling) set({ updateProgress: progress });
    },
  };
}
