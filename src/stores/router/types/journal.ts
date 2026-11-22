import type { ErrorNotice, LogEntry, WorkView } from '@/lib/types';

/** The activity record, the one notice the user has to see without opening it,
 *  and which surface the window is showing. */
export interface JournalState {
  logs: LogEntry[];
  /**
   * A failure the user has to see without opening the activity record, while
   * the notice stands. One at a time: a second failure replaces the first, the
   * way a new route replaces the undo offer that described the last one.
   */
  errorNotice: ErrorNotice | null;
  /** Error lines written since the activity surface was last open. The record
   * tab's own dot: a failure nobody saw is a failure nobody can act on. */
  unreadErrors: number;
  /**
   * Which surface the window is showing. It lives here rather than in a
   * component because more than one place has to be able to move the user:
   * the tray menu opens settings, the error card offers the activity record.
   */
  view: WorkView;
  /**
   * Whether the diagnostics sheet is standing over the surface. A sheet, not a
   * view: it reports on demand from the error card's "why" or the log page,
   * and closes back onto whatever the user was doing.
   */
  diagnosticsOpen: boolean;
  /**
   * The program a diagnostics visit is about, when a door named one. `null`
   * leaves the page its own pick — the first routed program, then the first
   * sounding one, then anything — which is the program a person asking "why is
   * this silent" would have picked in.
   */
  diagnosticsPid: number | null;
  /**
   * The sync assistant, standing over whatever surface opened it. `null` while
   * it is closed; otherwise the outputs it opens with already checked — a
   * route group passes its own, the settings page passes what is routed.
   *
   * It lives here because two surfaces open it — a group's band and the
   * settings page — and because the assistant outlives a section switch: it is
   * a surface over the window, not a row of the page that opened it.
   */
  syncOpen: string[] | null;
}

/** The two channels, which are not interchangeable (AGENTS.md red line):
 *  `raiseError` is only for what someone just asked for and did not get;
 *  a background read that failed reaches `addLog` alone. */
export interface JournalActions {
  addLog: (message: string, level?: LogEntry['level']) => void;
  /**
   * Report a failure where the user is looking, and in the log. Only for the
   * things someone just asked for that did not happen — a background read that
   * failed reaches the log alone, or every launch would open holding a stack of
   * complaints nobody caused.
   *
   * `options.detail` is the backend's own words: they travel with the card,
   * small and second, because they are evidence for a report rather than the
   * sentence a person reads. `options.sticky` holds the card up: a failure the
   * user has to act on (an engine that would not start, a mirror that went
   * quiet) must not disappear eight seconds later and leave them with silence.
   */
  raiseError: (message: string, options?: { detail?: string; sticky?: boolean }) => void;
  dismissError: () => void;
  /** Which surface the window shows. */
  setView: (view: WorkView) => void;
  /**
   * Open the diagnostics sheet, optionally naming the program the visit is
   * about. The door the error card's "why" and the log page share —
   * navigation, never a diagnosis of its own.
   */
  openDiagnostics: (pid?: number) => void;
  /** Take the diagnostics sheet down; the surface under it never moved. */
  closeDiagnostics: () => void;
  /**
   * Open the sync assistant with these outputs checked. The group a caller
   * stands on passes its own outputs; the settings page passes whatever is
   * routed. The assistant filters them against the live device list itself.
   */
  openSync: (deviceIds: string[]) => void;
  /** Close the assistant; its own unmount stops whatever it was playing. */
  closeSync: () => void;
}
