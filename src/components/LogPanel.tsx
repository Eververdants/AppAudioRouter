import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/PageHeader';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { FADE, MAIN_THREAD_TRANSFORM } from '@/lib/motion';
import type { LogEntry } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * One line of the log, remembered because a line never changes once written.
 *
 * The store caps the log at 200 entries and hands back a new array each time
 * one arrives, so the panel re-renders on every line — and every one of those
 * 200 rows re-rendered with it, each re-running the arrival animation for a
 * line that was already on screen. A single refresh writes several entries at
 * once, which is exactly the moment somebody is reading the panel.
 *
 * Colour marks the state, not the sentence: the lamp carries success and
 * failure, the words stay in the ledger's own ink — except the error line,
 * which keeps its red because that is the row the eye is hunting for.
 */
const LogRow = memo(function LogRow({ log }: { log: LogEntry }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={FADE}
      transformTemplate={MAIN_THREAD_TRANSFORM}
      className={`flex items-baseline gap-3 py-1.5 [overflow-wrap:anywhere] ${
        log.level === 'error' ? 'text-error' : 'text-text-secondary'
      }`}
    >
      <i
        aria-hidden="true"
        className={`led mt-1.5 flex-none ${log.level === 'error' ? 'led-error' : log.level === 'success' ? 'led-accent' : ''}`}
      />
      {/* The when, in its own right-aligned column: a ledger reads on two axes,
          and a timestamp that wanders with the sentence buries both. */}
      <span className="w-[64px] flex-none text-right font-mono text-xs tabular-nums leading-5 text-text-muted">
        {log.timestamp}
      </span>
      <span className="min-w-0 text-sm leading-5">{log.message}</span>
    </motion.div>
  );
});

/**
 * What the app did, as a full-height list behind the activity tab.
 *
 * The log is the expert surface: it matters when something went wrong and is
 * noise the rest of the time. It used to be a strip that folded away beneath
 * the router and reappeared on every return from settings; as a tab it is opt-in
 * by construction — nothing to close, nothing that can reopen itself, and no
 * switch needed to keep it out of the way.
 *
 * Rows are dense and monospaced so a timestamp column lines up and a level is
 * readable at a glance; the newest entry is scrolled into view, because a log
 * you have to chase is a log nobody reads.
 *
 * Two things the record owes the person reading it, now that it is also where
 * an error card sends them: a way to see only the failures (a session's worth
 * of ordinary "routed X" lines buries them), and a way to take the whole thing
 * away — a bug report is written somewhere else, and retyping a log is not a
 * reasonable thing to ask.
 */
export function LogPanel() {
  const { t } = useTranslation();
  const logs = useRouterStore((s) => s.logs);
  const openDiagnostics = useRouterStore((s) => s.openDiagnostics);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  // The copy button's one-word answer resets on a timer; leaving the record
  // must not leave it firing into an unmounted panel.
  const copyTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const errorCount = useMemo(() => logs.filter((log) => log.level === 'error').length, [logs]);
  const shown = useMemo(
    () => (errorsOnly ? logs.filter((log) => log.level === 'error') : logs),
    [logs, errorsOnly],
  );

  // Depend on the last visible log's id, not the array length — the store caps
  // logs at 200, so length stops changing once full and scrolling would stall.
  const lastLog = shown.at(-1);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [lastLog?.id]);

  const copyAll = async () => {
    const text = shown.map((log) => `[${log.timestamp}] ${log.message}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied('done');
    } catch {
      // A clipboard the webview refuses (no permission, no focus) is a copy
      // that did not happen, and the button has to say so rather than pretend.
      setCopied('failed');
    }
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied('idle'), 1600);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={t('shell.nav.activity')}
        actions={
          <>
            <SegmentedControl
              layoutId="log-filter"
              ariaLabel={t('logPanel.filter')}
              value={errorsOnly ? 'failures' : 'all'}
              onChange={(next) => setErrorsOnly(next === 'failures')}
              options={[
                { value: 'all', label: t('logPanel.all') },
                {
                  value: 'failures',
                  label: (
                    <span className="flex items-center gap-1">
                      {t('logPanel.errorsOnly')}
                      {errorCount > 0 && (
                        <span className="font-mono tabular-nums opacity-70">{errorCount}</span>
                      )}
                    </span>
                  ),
                },
              ]}
            />
            {/* The sheet the error card's "why" opens can also be called from
                here: reading the record is exactly when a path question forms. */}
            <button
              type="button"
              onClick={() => openDiagnostics()}
              className="pressable rounded-seg px-2 py-1 text-xs text-text-muted outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {t('logPanel.diagnose')}
            </button>
            <button
              type="button"
              onClick={() => void copyAll()}
              disabled={shown.length === 0}
              className="pressable rounded-seg px-2 py-1 text-xs text-text-muted outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-40 disabled:hover:text-text-muted"
            >
              {copied === 'done'
                ? t('logPanel.copied')
                : copied === 'failed'
                  ? t('logPanel.copyFailed')
                  : t('logPanel.copy')}
            </button>
          </>
        }
      />

      {shown.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            aria-hidden="true"
            className="text-text-muted/60"
          >
            <path d="M8 6h12M8 12h12M8 18h7" />
            <path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth="2.4" />
          </svg>
          <p className="text-sm text-text-muted">
            {errorsOnly ? t('logPanel.emptyErrors') : t('logPanel.empty')}
          </p>
        </div>
      ) : (
        // `tabIndex` because this is the only scrollable region on the page that
        // a keyboard could otherwise not reach: the newest line is scrolled to by
        // the app, but reading back through the record takes an arrow key, and a
        // plain div swallows it. No live region — the log gains a line for
        // ordinary audio events, and announcing every one of them would be a
        // second voice talking over the interface.
        <div
          tabIndex={0}
          className="well min-h-0 flex-1 overflow-y-auto px-5 py-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
        >
          {shown.map((log) => (
            <LogRow key={log.id} log={log} />
          ))}
          <div ref={bottomRef} />
        </div>
      )}
    </div>
  );
}
