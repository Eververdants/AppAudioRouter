import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { diagnosePath, exportDiagnosis, revealInExplorer } from '@/lib/invoke';
import type { PathStage } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/** How a stage's state paints: the dot, and nothing else — a stage is not
 *  awarded a colour of its own, the state word carries the meaning. */
const STATE_DOT: Record<PathStage['state'], string> = {
  ok: 'bg-accent shadow-[0_0_9px_rgba(150,240,227,0.9)]',
  warn: 'bg-[#e3c07a] shadow-[0_0_9px_rgba(227,192,122,0.8)]',
  fail: 'bg-error shadow-[0_0_9px_var(--error)]',
  unknown: 'bg-text-muted',
};

/** The report one copy or one save writes out: the stages as the page shows
 *  them, numbered, figures on their own line — a file a person reads, not a
 *  payload dump. */
function reportText(stages: PathStage[]): string {
  const lines: string[] = [
    `App Audio Router ${__APP_VERSION__} — signal path`,
    new Date().toISOString(),
    '',
  ];
  stages.forEach((stage, i) => {
    lines.push(`${String(i + 1).padStart(2, '0')} · ${stage.id} · ${stage.title}`);
    lines.push(`    ${stage.detail}`);
    if (stage.meta !== undefined) lines.push(`    ${stage.meta}`);
  });
  return lines.join('\n');
}

/**
 * The signal path, explained.
 *
 * One snapshot per visit: the page asks once on arrival, once on demand, and
 * never on a timer — a diagnosis that ticks is a diagnosis nobody trusts. A
 * read that refused is shown as such rather than papered over with an empty
 * chain, because "the backend did not answer" is a different fact from "the
 * path is fine".
 */
export function DiagnosticsPage() {
  const { t } = useTranslation();
  const routedPids = useRouterStore((s) => s.routedPids);
  const sessions = useRouterStore((s) => s.sessions);
  const soundingExes = useRouterStore((s) => s.soundingExes);
  const diagnosticsPid = useRouterStore((s) => s.diagnosticsPid);
  const addLog = useRouterStore((s) => s.addLog);
  const raiseError = useRouterStore((s) => s.raiseError);
  // The copy button's one-word answer, the way the activity record's does.
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');

  // The path to walk: a program a door named first (the error card's "why",
  // a briefing row's action), then the page's own pick — a routed program,
  // then the first program that is sounding, then anything at all, so the
  // page is never a shrug on a machine that is playing music.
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
      await navigator.clipboard.writeText(reportText(stages));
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
      const path = await exportDiagnosis(reportText(stages));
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
    <div className="flex h-full min-h-0 flex-col overflow-auto px-[clamp(28px,4.1vw,60px)] pb-8 pt-[clamp(28px,4.6vw,56px)]">
      <div className="flex items-end justify-between gap-6">
        <div>
          <div className="font-mono text-[10.5px] uppercase tracking-[0.17em] text-text-muted">
            {t('diag.eyebrow')}
          </div>
          <h1 className="mt-3 font-display text-[clamp(30px,3.4vw,44px)] font-normal leading-none tracking-[0.004em] text-text-primary">
            {t('diag.title')}
          </h1>
          <p className="mt-2.5 text-[13px] text-text-muted">
            {stages === null
              ? t('diag.reading')
              : t('diag.subject', {
                  program: stages[0]?.title.replace(/^Session · /, '') ?? t('diag.nothingSelected'),
                })}
          </p>
        </div>
        <div className="flex flex-none items-center gap-2.5">
          {worst !== undefined && (
            <span className="flex h-[30px] items-center gap-2 rounded-full border border-line-strong bg-surface px-3.5 text-[11.5px] text-text-secondary">
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${STATE_DOT[worst]}`} />
              {t(`diag.state.${worst}`)}
            </span>
          )}
          <button
            type="button"
            onClick={() => void copyReport()}
            disabled={stages === null}
            className="pressable h-8 rounded-[10px] border border-line-strong bg-surface px-3.5 text-[11.5px] text-text-secondary outline-none hover:border-accent/60 hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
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
            className="pressable h-8 rounded-[10px] border border-line-strong bg-surface px-3.5 text-[11.5px] text-text-secondary outline-none hover:border-accent/60 hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
          >
            {t('diag.save')}
          </button>
          <button
            type="button"
            onClick={() => void run()}
            disabled={busy}
            className="pressable h-8 rounded-[10px] border border-line-strong bg-surface px-3.5 text-[11.5px] text-text-secondary outline-none hover:border-accent/60 hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
          >
            {t('diag.recheck')}
          </button>
        </div>
      </div>

      {error !== null && (
        <div className="aar-glass mt-7 p-5">
          <p className="text-[13px] text-text-primary">{t('diag.failed')}</p>
          <p className="mt-1 font-mono text-[10.5px] text-text-muted">{error}</p>
        </div>
      )}

      {stages !== null && (
        <ol className="aar-fade-x mt-7 grid auto-cols-max grid-flow-col grid-rows-1 gap-0 overflow-x-auto pb-2">
          {stages.map((stage, i) => (
            <li
              // A route's copies are one stage each, so the id repeats: the
              // position is what makes the key unique.
              key={`${stage.id}-${i}`}
              className={`aar-glass relative w-[212px] flex-none p-4 ${i > 0 ? '-ml-[26px] pl-[42px]' : ''}`}
              data-stage={stage.id}
            >
              {i > 0 && (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute -left-[26px] top-1/2 h-px w-[26px] bg-[linear-gradient(90deg,var(--accent-muted),var(--accent))]"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -left-[3px] top-1/2 h-1 w-1 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_8px_var(--accent-muted)]"
                  />
                </>
              )}
              <div className="font-mono text-[8.5px] uppercase tracking-[0.16em] text-text-muted">
                {String(i + 1).padStart(2, '0')} · {t(`diag.stage.${stage.id}`)}
              </div>
              <div className="mt-2.5 flex items-center gap-2 text-[12.5px] text-text-primary">
                <span
                  aria-hidden="true"
                  className={`h-[5px] w-[5px] rounded-full ${STATE_DOT[stage.state]}`}
                />
                <span className="truncate">{stage.title}</span>
              </div>
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-text-muted">{stage.detail}</p>
              {stage.meta !== undefined && (
                <p className="mt-1 font-mono text-[10px] tabular-nums text-text-secondary">
                  {stage.meta}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}

      <p className="mt-auto max-w-[720px] pt-6 text-[10.5px] leading-relaxed text-text-muted">
        {t('diag.note')}
      </p>
    </div>
  );
}
