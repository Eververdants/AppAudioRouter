import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useDialogKeys } from '@/components/calibration/hooks/useDialogKeys';
import { diagnosePath, exportDiagnosis, getOsSupport, revealInExplorer } from '@/lib/invoke';
import type { OsSupport, PathStage } from '@/lib/types';
import { MAIN_THREAD_TRANSFORM, SPRING_GLIDE } from '@/lib/motion';
import { programOwners } from '@/lib/routes';
import { useRouterStore } from '@/stores/routerStore';

/** How a stage's state paints: the dot, and nothing else — a stage is not
 *  awarded a colour of its own, the state word carries the meaning. Warn is
 *  the theme's own warning token, not the feed role's amber. */
const STATE_DOT: Record<PathStage['state'], string> = {
  ok: 'bg-accent',
  warn: 'bg-warning',
  fail: 'bg-error',
  unknown: 'bg-text-muted',
};

/** The report one copy or one save writes out: the stages as the sheet shows
 *  them, numbered, figures on their own line — a file a person reads, not a
 *  payload dump. The environment rides the header, because "which build, which
 *  WebView2" is the first thing any reader of this file asks. */
function reportText(stages: PathStage[], env: OsSupport | null): string {
  const lines: string[] = [`App Audio Router ${__APP_VERSION__} — signal path`];
  if (env !== null) {
    const build = env.build !== null ? String(env.build) : 'unknown';
    const webview = env.webviewVersion ?? 'unknown';
    lines.push(`windows build ${build} · WebView2 ${webview}`);
  }
  lines.push(new Date().toISOString(), '');
  stages.forEach((stage, i) => {
    lines.push(`${String(i + 1).padStart(2, '0')} · ${stage.id} · ${stage.title}`);
    lines.push(`    ${stage.detail}`);
    if (stage.meta !== undefined) lines.push(`    ${stage.meta}`);
  });
  return lines.join('\n');
}

/**
 * The signal path, explained — as a sheet, not a place.
 *
 * A diagnosis is event-driven: something failed, or someone is about to file a
 * report, and the answer has to stand over whatever the user was doing and
 * leave without moving them. The sheet opens from the error card's "why" and
 * from the activity record, and closes back onto the surface it came over.
 *
 * One snapshot per visit: it asks once on open, once on demand, and never on a
 * timer — a diagnosis that ticks is a diagnosis nobody trusts. A read that
 * refused is shown as such rather than papered over with an empty chain,
 * because "the backend did not answer" is a different fact from "the path is
 * fine".
 */
export function DiagnosticsSheet() {
  const { t } = useTranslation();
  const addLog = useRouterStore((s) => s.addLog);
  const raiseError = useRouterStore((s) => s.raiseError);
  const closeDiagnostics = useRouterStore((s) => s.closeDiagnostics);
  // The copy button's one-word answer, the way the activity record's does.
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  // Its reset timer, cleared when the sheet leaves so it cannot fire into an
  // unmounted dialog.
  const copyTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const dialogRef = useRef<HTMLDivElement>(null);

  // The sheet holds the caret while it stands and hands it back to whoever
  // opened it — the error card's button or the log page's. An opener that has
  // meanwhile left the document (the error card unmounts with its "why" press)
  // falls back to a host that stays, rather than dropping the caret to the root.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // The title bar's chosen view key is always present and always able, the way
    // the settings page keeps its back button for a dialog whose opener has gone.
    const back =
      document.querySelector<HTMLElement>('header [aria-current="page"]') ??
      document.querySelector<HTMLElement>('header [data-view]');
    dialogRef.current?.focus();
    return () => {
      if (opener !== null && opener.isConnected) opener.focus();
      else back?.focus();
    };
  }, []);

  // The walk plays no sound, so the dialog hook's cancel side has nothing to
  // stop here — Escape and the tab trap are the parts this sheet borrows.
  useDialogKeys({ dialogRef, cancelRun: () => {}, onClose: closeDiagnostics });

  // The subject is fixed at open: the sheet mounts fresh per visit, so the
  // program it walks is snapshotted here and a store refresh cannot re-derive
  // it — one snapshot per visit, never a diagnosis that ticks. A multi-process
  // exe resolves to the MIN-pid owner that holds its route (the address every
  // write uses); a sibling pid would miss the backend's route and tap lookups
  // both, reading a healthy route as "no engine" and a healthy feed as broken.
  const [pid] = useState<number | undefined>(() => {
    const { routedPids, sessions, soundingExes, diagnosticsPid } = useRouterStore.getState();
    const owners = programOwners(sessions, routedPids);
    // A program a door named first (the error card's "why"), then the sheet's
    // own pick — a routed program, then the first sounding one, then anything
    // at all, so the sheet is never a shrug on a machine playing music.
    const raw =
      diagnosticsPid ??
      (() => {
        const routed = Object.entries(routedPids).find(([, ids]) => ids.length > 0);
        if (routed !== undefined) return Number(routed[0]);
        const sounding = sessions.find((s) => soundingExes[s.exe_name.toLowerCase()] === true);
        return sounding?.pid ?? sessions[0]?.pid;
      })();
    return raw === undefined ? undefined : (owners[raw] ?? raw);
  });

  const [stages, setStages] = useState<PathStage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The environment line: the figures a "the window never rendered" report
  // asks for first. It rides its own read rather than `run`, so a path walk
  // that refused cannot take these facts down with it — and a re-check, which
  // can only change the walk, does not spend a second ask on numbers that
  // cannot move mid-session.
  const [env, setEnv] = useState<OsSupport | null>(null);
  useEffect(() => {
    let cancelled = false;
    void getOsSupport()
      .then((support) => {
        if (!cancelled) setEnv(support);
      })
      .catch(() => {
        // A refused read leaves the line out rather than raising: the sheet's
        // job here is to report what it got, and the walk's own error block
        // already speaks for a backend that did not answer.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const envLine = env
    ? [
        env.build !== null
          ? t('diag.envBuild', { build: String(env.build) })
          : t('diag.envBuildUnknown'),
        env.webviewVersion !== null
          ? t('diag.envWebview', { version: env.webviewVersion })
          : t('diag.envWebviewUnknown'),
      ].join(' · ')
    : null;

  // One generation per walk: a re-check racing the open's first ask must not
  // let the older result overwrite the newer title. The subject is fixed at
  // open, so `run` is stable and this asks once per visit — never on a timer,
  // never again because a store field moved.
  const runId = useRef(0);
  const run = useCallback(async () => {
    runId.current += 1;
    const myRun = runId.current;
    const alive = () => runId.current === myRun;
    setBusy(true);
    setError(null);
    try {
      const next = await diagnosePath(pid);
      if (alive()) setStages(next);
    } catch (e) {
      if (alive()) setError(String(e));
    } finally {
      if (alive()) setBusy(false);
    }
  }, [pid]);

  useEffect(() => {
    void run();
  }, [run]);

  const copyReport = async () => {
    if (stages === null) return;
    try {
      await navigator.clipboard.writeText(reportText(stages, env));
      setCopied('done');
    } catch {
      // A clipboard the webview refuses (no permission, no focus) is a copy
      // that did not happen, and the button has to say so rather than pretend.
      setCopied('failed');
    }
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied('idle'), 1600);
  };

  const saveReport = async () => {
    if (stages === null) return;
    let path: string;
    try {
      path = await exportDiagnosis(reportText(stages, env));
    } catch (e) {
      raiseError(t('diag.saveFailed', { error: String(e) }));
      return;
    }
    // The file landed: record the save before the reveal, so a refused reveal
    // can neither erase a successful save nor report it as a failure to save.
    addLog(t('diag.saved', { path }), 'success');
    try {
      await revealInExplorer(path);
    } catch (e) {
      // The report is saved; only the folder did not open. Say that, not "save
      // failed" — the file is on disk and its path is in the record.
      raiseError(t('diag.revealFailed', { error: String(e) }));
    }
  };

  // The worst state paints the header lamp. An empty chain is not a clean bill
  // of health — nothing was read, so it reads as "could not read", never green.
  // A stage the backend would not answer ('unknown') outranks a benign pause
  // ('warn'), so a pause cannot mask a read failure; a definite 'fail' is worst.
  const worst: PathStage['state'] | undefined =
    stages === null
      ? undefined
      : stages.length === 0
        ? 'unknown'
        : stages.reduce<PathStage['state']>((acc, s) => {
            const rank: PathStage['state'][] = ['ok', 'warn', 'unknown', 'fail'];
            return rank.indexOf(s.state) > rank.indexOf(acc) ? s.state : acc;
          }, 'ok');

  // The right-edge fade is a scroll hint: it only earns its place when the row
  // actually overflows, so a chain that fits is not dissolved at the edge for
  // nothing. Re-measured when the stages change and when the window resizes.
  const listRef = useRef<HTMLOListElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  useEffect(() => {
    const el = listRef.current;
    if (el === null) return;
    const measure = () => setOverflowing(el.scrollWidth > el.clientWidth);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [stages]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6">
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="diagnostics-sheet-title"
        tabIndex={-1}
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_GLIDE}
        transformTemplate={MAIN_THREAD_TRANSFORM}
        className="plate float flex max-h-full w-full max-w-3xl flex-col rounded-panel p-5 outline-none"
      >
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <h2
              id="diagnostics-sheet-title"
              className="text-lg font-semibold leading-tight text-text-primary"
            >
              {t('diag.title')}
            </h2>
            <p className="mt-1.5 text-xs text-text-muted">
              {stages === null
                ? t('diag.reading')
                : t('diag.subject', {
                    program:
                      stages[0]?.title.replace(/^Session · /, '') ?? t('diag.nothingSelected'),
                  })}
            </p>
            {envLine !== null && (
              <p className="mt-1 font-mono text-xs tabular-nums text-text-muted">{envLine}</p>
            )}
          </div>
          <div className="flex flex-none items-center gap-2">
            {worst !== undefined && (
              <span className="plate flex h-8 items-center gap-2 rounded-full px-3 text-xs text-text-secondary">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${STATE_DOT[worst]}`}
                />
                {t(`diag.state.${worst}`)}
              </span>
            )}
            <button
              type="button"
              onClick={() => void copyReport()}
              disabled={stages === null}
              className="pressable plate h-8 rounded-seg px-3 text-xs text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
            >
              {copied === 'done'
                ? t('diag.copied')
                : copied === 'failed'
                  ? t('diag.copyFailed')
                  : t('diag.copy')}
            </button>
            <button
              type="button"
              onClick={() => void saveReport()}
              disabled={stages === null}
              className="pressable plate h-8 rounded-seg px-3 text-xs text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
            >
              {t('diag.save')}
            </button>
            <button
              type="button"
              onClick={() => void run()}
              disabled={busy}
              className="pressable plate h-8 rounded-seg px-3 text-xs text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
            >
              {t('diag.recheck')}
            </button>
            <button
              type="button"
              onClick={closeDiagnostics}
              aria-label={t('diag.close')}
              title={t('diag.close')}
              className="pressable flex h-8 w-8 flex-none items-center justify-center rounded-seg text-xs text-text-muted outline-none hover:bg-surface-hover hover:text-text-primary focus-visible:bg-surface-hover focus-visible:text-text-primary"
            >
              ✕
            </button>
          </div>
        </div>

        {error !== null && (
          <div className="well mt-5 rounded-ctl p-4">
            <p className="text-sm text-text-primary">{t('diag.failed')}</p>
            <p className="mt-1 font-mono text-xs text-text-muted">{error}</p>
          </div>
        )}

        {stages !== null && (
          <ol
            ref={listRef}
            tabIndex={0}
            className={`${overflowing ? 'aar-fade-x' : ''}mt-5 grid auto-cols-max grid-flow-col grid-rows-1 gap-0 overflow-x-auto pb-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40`}
          >
            {stages.map((stage, i) => (
              <li
                // A route's copies are one stage each, so the id repeats: the
                // position is what makes the key unique.
                key={`${stage.id}-${i}`}
                className={`well relative w-[212px] flex-none rounded-card p-4 ${
                  i > 0 ? '-ml-[26px] pl-[42px]' : ''
                }`}
                data-stage={stage.id}
              >
                {i > 0 && (
                  <>
                    <span
                      aria-hidden="true"
                      className="absolute -left-[26px] top-1/2 h-px w-[26px] bg-line"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute -left-[3px] top-1/2 h-1 w-1 -translate-y-1/2 rounded-full bg-accent"
                    />
                  </>
                )}
                <div className="font-mono text-micro uppercase tracking-[0.14em] text-text-muted">
                  {String(i + 1).padStart(2, '0')} · {t(`diag.stage.${stage.id}`)}
                </div>
                <div className="mt-2.5 flex items-center gap-2 text-sm text-text-primary">
                  <span
                    aria-hidden="true"
                    className={`h-[5px] w-[5px] rounded-full ${STATE_DOT[stage.state]}`}
                  />
                  <span className="truncate">{stage.title}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-text-muted">{stage.detail}</p>
                {stage.meta !== undefined && (
                  <p className="mt-1 font-mono text-xs tabular-nums text-text-secondary">
                    {stage.meta}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}

        <p className="mt-auto max-w-[720px] pt-5 text-xs leading-relaxed text-text-muted">
          {t('diag.note')}
        </p>
      </motion.div>
    </div>
  );
}
