import type { UpdateInfo, UpdateProgress } from '@/lib/types';

/**
 * The update offer: what the last look at the release endpoint found, whether
 * one is in flight, and how far the installer has got.
 *
 * It lives in the store rather than in the section that shows it because two
 * surfaces are involved — the launch pass reads the endpoint before anyone has
 * opened settings, and the about section unmounts whenever the rail moves. A
 * found version is also the one reading in this window that describes the
 * window itself, so it must not be re-asked for to be shown again.
 */
export interface UpdateState {
  /** The newer version the endpoint announced, or null when there is nothing
   *  newer. Cleared by every check that comes back empty, so an offer can never
   *  outlive the release it described. */
  availableUpdate: UpdateInfo | null;
  /** A check has come back and found nothing newer — the one other answer the
   *  page can honestly write ("up to date" is not the same as "not asked yet"). */
  updateChecked: boolean;
  /** One check at a time: the row's button says so while this is true. */
  updateChecking: boolean;
  /** The installer is downloading, or is about to take the process. */
  updateInstalling: boolean;
  /** Bytes landed so far. Null while nothing is downloading; the progress
   *  event writes it, and the store keeps no history of it. */
  updateProgress: UpdateProgress | null;
}

export interface UpdateActions {
  /**
   * Ask the endpoint. `silent` is the launch pass: it writes nothing to the
   * activity record unless it found something, because "you are up to date"
   * every boot is a line nobody asked for. A failed silent check is a
   * background read and reaches the log alone; a failed press is reported to
   * the person who pressed.
   */
  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  /**
   * Download, hand this run's endpoints back, and let the installer close the
   * process. The promise does not settle on the success path on Windows — the
   * process is gone before the reply — so nothing may be chained after it.
   */
  installUpdate: () => Promise<void>;
  /** One progress report from the backend's download. */
  handleUpdateProgress: (progress: UpdateProgress) => void;
}
