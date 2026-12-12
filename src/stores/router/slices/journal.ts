import { currentLanguage } from '@/i18n';
import { collectErrorMessage, isInErrorBatch, nextErrorId, nextLogId } from '../gates';
import type { GetRouterState, JournalActions, SetRouterState } from '../types';

/** The activity record, the notice, and where the window is showing.
 *
 *  Two channels, not one: `addLog` is the record, `raiseError` is the record
 *  *plus* a card where the user is looking — and only for what someone just
 *  asked for and did not get. A background read that failed reaches the log
 *  alone, or every launch would open holding a stack of complaints nobody
 *  caused. Inside a batch (`beginErrorBatch` in `../gates`) the card is
 *  collected instead of replaced, so one action says everything it failed at in
 *  one card. */
export function createJournalSlice(set: SetRouterState, get: GetRouterState): JournalActions {
  return {
    addLog: (message, level = 'info') => {
      const ts = new Date().toLocaleTimeString(currentLanguage(), { hour12: false });
      set((s) => ({
        logs: [...s.logs, { id: nextLogId(), timestamp: ts, message, level }].slice(-200),
        // An error line written while the record is closed is one nobody has
        // read: the record tab wears the count until it is opened, because a
        // failure nobody saw is a failure nobody can act on.
        unreadErrors:
          level === 'error' && s.view !== 'activity' ? s.unreadErrors + 1 : s.unreadErrors,
      }));
    },

    raiseError: (message, options = {}) => {
      // Inside a batched action, collect rather than replace: the card goes up
      // once when the action ends (see `beginErrorBatch`). The log line is never
      // deferred — every failure is on the record the moment it happens.
      if (isInErrorBatch()) {
        collectErrorMessage({
          message,
          ...(options.detail === undefined ? {} : { detail: options.detail }),
          ...(options.sticky === true ? { sticky: true } : {}),
        });
        get().addLog(message, 'error');
        return;
      }
      // Keyed on a counter, not on the text: the same refusal happening twice is
      // two notices, and the second one's countdown starts on its own arrival.
      set({
        errorNotice: {
          id: nextErrorId(),
          message,
          ...(options.detail === undefined ? {} : { detail: options.detail }),
          ...(options.sticky === true ? { sticky: true } : {}),
        },
      });
      get().addLog(message, 'error');
    },

    dismissError: () => set({ errorNotice: null }),

    setView: (view) => set(view === 'activity' ? { view, unreadErrors: 0 } : { view }),

    // Folded by id: one route per program means the same output can be named
    // by two routes at once, and the settings page opens the assistant with
    // every routed output in one list. Kept as given, such a device would get
    // two rows on the selection screen and two trains of its own in the
    // measurement — the same device measured twice, counted twice, and written
    // once. Order is the caller's: the first mention is where it stands.
    openSync: (deviceIds) => set({ syncOpen: [...new Set(deviceIds)] }),

    closeSync: () => set({ syncOpen: null }),
  };
}
