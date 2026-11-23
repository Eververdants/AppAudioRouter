import { useCallback, useEffect, useRef, useState } from 'react';
import { mintRunToken } from '@/components/calibration/runToken';
import type { AuditionEnded } from '@/components/calibration/types';
import { useBackendEvent } from '@/hooks/useBackendEvent';
import { auditionSetDelay, auditionStart, auditionStop } from '@/lib/invoke';
import { LATENCY_TARGET_MS } from '@/lib/delay';
import type { AudioDevice } from '@/lib/types';

/** What the listening screen gets to work with. */
export interface Audition {
  playing: boolean;
  failure: string | null;
  play: (values: Record<string, number>, nativeIds: readonly string[]) => Promise<void>;
  stop: () => void;
  setDelay: (deviceId: string, delayMs: number) => void;
  applyAll: (values: Record<string, number>) => void;
}

/**
 * The preview that lets the ear finish the calibration.
 *
 * One run, owned from the moment the assistant opens to the moment it closes:
 * the backend plays the pulse train on every output and keeps playing while
 * the values move, so a trim is heard at the next pulse instead of after a
 * restart (a stream coming back up clicks, and the grid would have to be found
 * again). The start is a user action — the plan screen's 试听 press — never an
 * effect: a preview that begins on mount is a preview that begins twice in a
 * development build, and the second start would be refused as busy.
 *
 * What this hook owns is the run's identity and the one thing a press must not
 * do — outlive the assistant: a start still in flight when it closes is stopped
 * the moment it resolves, and a superseded start is stopped too, so a retry can
 * never leave two runs fighting over the player's one slot.
 *
 * `playing` is the honest answer to whether the preview is sounding: the
 * backend ends the run on its own when a device disappears, and that arrives
 * as `audition-ended` with the sentence that stopped it.
 */
export function useAudition(devices: AudioDevice[]): Audition {
  const [playing, setPlaying] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** Whether a run is sounding (or is being started) right now. */
  const live = useRef(false);
  const disposed = useRef(false);
  /** The newest start; an older one that resolves late is stopped, not shown. */
  const attempt = useRef(0);
  /** One start at a time. Two in flight would race the backend's one slot, and
   *  a late stop would then take down whichever run won it. */
  const startChain = useRef<Promise<void>>(Promise.resolve());
  /** The run the backend knows; every stop while it is live names it. */
  const token = useRef(0);
  const deviceIds = useRef<string[]>([]);
  deviceIds.current = devices.map((device) => device.id);

  const play = useCallback(async (values: Record<string, number>, nativeIds: readonly string[]) => {
    const targets = Object.entries(values)
      .filter(([id]) => deviceIds.current.includes(id))
      .map(([id, delayMs]) => {
        // The native head of the route has no branch of ours to delay: its
        // pulse stays on the preview's own zero, and no value written for it
        // can move it — exactly as the route will behave after saving. Every
        // other output carries the route's base pipeline on top of its
        // compensation, so the preview's grid is the route's grid.
        const native = nativeIds.includes(id);
        return {
          id,
          delayMs: native ? 0 : Math.round(delayMs),
          baseMs: native ? 0 : LATENCY_TARGET_MS,
        };
      });
    if (targets.length === 0) return;
    const my = attempt.current + 1;
    attempt.current = my;
    setFailure(null);
    // Starts are serialized on purpose. The backend gives the one player slot
    // to whichever start lands first and its stop names a run only to refuse a
    // late *start* — the sounding run is always stopped. Letting two starts fly
    // at once therefore lets the loser's cleanup cut the winner off. Queueing
    // them means a late answer always belongs to the run that is still current.
    const start = startChain.current.then(async () => {
      if (my !== attempt.current || disposed.current) return;
      if (live.current) {
        live.current = false;
        setPlaying(false);
        await auditionStop(token.current).catch(() => undefined);
      }
      const myToken = mintRunToken();
      token.current = myToken;
      try {
        await auditionStart(targets, myToken);
        // A newer press (or a closed assistant) owns the player now: this run
        // took the slot while nobody wanted it, so hand it back. No other start
        // can be in flight behind this one, so its own name cannot cut it short.
        if (my !== attempt.current || disposed.current) {
          await auditionStop(myToken).catch(() => undefined);
          return;
        }
        live.current = true;
        setPlaying(true);
      } catch (e: unknown) {
        // A start that lost to a newer one is not a failure to report.
        if (my !== attempt.current || disposed.current) return;
        setFailure(String(e));
      }
    });
    startChain.current = start.catch(() => undefined);
    return startChain.current;
  }, []);

  const stop = useCallback(() => {
    // A stop supersedes a start still in flight, so that start hands the slot
    // back when it resolves rather than taking it after the fact.
    attempt.current += 1;
    if (!live.current) return;
    live.current = false;
    setPlaying(false);
    void auditionStop(token.current).catch(() => undefined);
  }, []);

  // Leaving the assistant is the stop: the dialog may close, the window may
  // swap surfaces under it, and the app may go to the tray — all of them
  // unmount this. The backend stops it on the shell's own signal too; one of
  // the two is enough, and both are cheap.
  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      attempt.current += 1;
      if (!live.current) return;
      live.current = false;
      void auditionStop(token.current).catch(() => undefined);
    };
  }, []);

  useBackendEvent<AuditionEnded>('audition-ended', ({ error }) => {
    live.current = false;
    setPlaying(false);
    // A stop this assistant ordered says so with `null`. An error is worth
    // showing either way: a device that failed under the preview is exactly
    // what the user needs to know before saving.
    if (error !== null) setFailure(error);
  });

  /** Move one value while the train plays. A dead run takes nothing. */
  const setDelay = useCallback((deviceId: string, delayMs: number) => {
    if (!live.current) return;
    void auditionSetDelay(deviceId, Math.round(delayMs)).catch(() => undefined);
  }, []);

  /** Push a whole set — the recommended values, or the uncompensated ones
   *  while the comparison is held down. */
  const applyAll = useCallback((values: Record<string, number>) => {
    if (!live.current) return;
    for (const [id, delayMs] of Object.entries(values)) {
      void auditionSetDelay(id, Math.round(delayMs)).catch(() => undefined);
    }
  }, []);

  return { playing, failure, play, stop, setDelay, applyAll };
}
