import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useDialogKeys } from '@/components/calibration/hooks/useDialogKeys';
import { diagnosePath, exportDiagnosis, getOsSupport, revealInExplorer } from '@/lib/invoke';
import type { OsSupport, PathStage } from '@/lib/types';
import { MAIN_THREAD_TRANSFORM, SPRING_GLIDE } from '@/lib/motion';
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
  const routedPids = useRouterStore((s) => s.routedPids);
  const sessions = useRouterStore((s) => s.sessions);
  const soundingExes = useRouterStore((s) => s.soundingExes);
  const diagnosticsPid = useRouterStore((s) => s.diagnosticsPid);
  const addLog = useRouterStore((s) => s.addLog);
  const raiseError = useRouterStore((s) => s.raiseError);
  const closeDiagnostics = useRouterStore((s) => s.closeDiagnostics);
  // The copy button's one-word answer, the way the activity record's does.
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');

  const dialogRef = useRef<HTMLDivElement>(null);

  // The sheet holds the caret while it stands and hands it back to whoever
  // opened it — the error card's button or the log page's. An opener that has
  // meanwhile left the document (its card expired under the sheet) simply
  // keeps nothing: a focus call on a detached node is a quiet no-op.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => opener?.focus();
  }, []);

  // The walk plays no sound, so the dialog hook's cancel side has nothing to
  // stop here — Escape and the tab trap are the parts this sheet borrows.
  useDialogKeys({ dialogRef, cancelRun: () => {}, onClose: closeDiagnostics });

  // The path to walk: a program a door named first (the error card's "why"),
  // then the sheet's own pick — a routed program, then the first program that
  // is sounding, then anything at all, so the sheet is never a shrug on a
  // machine that is playing music.
  const pid =
    diagnosticsPid ??
    (() => {
      const routed = Object.entries(routedPids).find(([, ids]) => ids.length > 0);
      if (routed !== undefined) return Number(routed[0]);
      const sounding = sessions.find((s) => soundingExes[s.exe_name.toLowerCase()] === true);
      return sounding?.pid ?? sessions[0]?.pid;
    })();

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

  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setStages(await diagnosePath(pid));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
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
    window.setTimeout(() => setCopied('idle'), 1600);
  };

  const saveReport = async () => {
    if (stages === null) return;
    try {
      const path = await exportDiagnosis(reportText(stages, env));
      await revealInExplorer(path);
      addLog(t('diag.saved', { path }), 'success');
    } catch (e) {
      raiseError(t('diag.saveFailed', { error: String(e) }));
    }
  };

  const worst = stages?.reduce<PathStage['state']>((acc, s) => {
    const rank: PathStage['state'][] = ['ok', 'unknown', 'warn', 'fail'];
    return rank.indexOf(s.state) > rank.indexOf(acc) ? s.state : acc;
  }, 'ok');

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
          <ol className="aar-fade-x mt-5 grid auto-cols-max grid-flow-col grid-rows-1 gap-0 overflow-x-auto pb-2">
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
