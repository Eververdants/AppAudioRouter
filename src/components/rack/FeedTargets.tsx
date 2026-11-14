import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { feedLiveness } from '@/stores/router/liveness';
import { feedTargetPool, findInPool } from '@/stores/router/pure/processes';
import { beginErrorBatch, endErrorBatch } from '@/stores/router/gates';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The rack's third group: the program inputs a feed can arrive at.
 *
 * A feed is an additional destination — the source keeps playing on its own
 * devices — and it is keyed by executable on both ends. The rows list the
 * pool (running sessions, then any windowed app once a query exists), one per
 * program; the wires that already feed a row are named under it with their
 * three-state word and their own way out. The 送入 socket is the one plug verb
 * that works on the selection from the left list — every selected program
 * starts feeding this target — and a loop the backend refuses is reported as
 * one card for the whole gesture.
 */
export function FeedTargets() {
  const { t } = useTranslation();
  const sessions = useRouterStore((s) => s.sessions);
  const windowApps = useRouterStore((s) => s.windowApps);
  const feeds = useRouterStore((s) => s.feeds);
  const feedCarrier = useRouterStore((s) => s.feedCarrier);
  const feedTapFailures = useRouterStore((s) => s.feedTapFailures);
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const applying = useRouterStore((s) => s.applying);
  const addFeed = useRouterStore((s) => s.addFeed);
  const removeFeed = useRouterStore((s) => s.removeFeed);

  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const pool = useMemo(() => feedTargetPool(sessions, windowApps), [sessions, windowApps]);
  const selectedExes = useMemo(
    () =>
      new Set(
        selectedPids
          .map((pid) => sessions.find((s) => s.pid === pid)?.exe_name.toLowerCase())
          .filter((exe): exe is string => exe !== undefined),
      ),
    [selectedPids, sessions],
  );

  // One row per program in the pool, minus the programs currently selected —
  // a program cannot feed itself, and the exclusion is what makes that rule
  // visible before the press instead of after the refusal. The pool speaks in
  // pids; the rows resolve each one to wherever it lives.
  const candidates = useMemo(
    () =>
      [...pool.values()]
        .map((pid) => findInPool(sessions, windowApps, pid))
        .filter((session): session is NonNullable<typeof session> => session !== undefined)
        .filter((session) => !selectedExes.has(session.exe_name.toLowerCase()))
        .filter(
          (session) =>
            q === '' ||
            session.exe_name.toLowerCase().includes(q) ||
            (session.display_name ?? '').toLowerCase().includes(q),
        ),
    [pool, sessions, windowApps, selectedExes, q],
  );

  // The live wires, grouped by the program they feed: the feeds map speaks in
  // pids (source holder → canonical target), the rack speaks in programs.
  const wiresByTarget = useMemo(() => {
    const map = new Map<string, { sourceExe: string; sourcePid: number; targetPid: number }[]>();
    for (const [srcPidStr, targets] of Object.entries(feeds)) {
      const sourcePid = Number(srcPidStr);
      const sourceExe = sessions.find((s) => s.pid === sourcePid)?.exe_name;
      if (sourceExe === undefined) continue;
      for (const targetPid of targets) {
        const target = findInPool(sessions, windowApps, targetPid);
        if (target === undefined) continue;
        const key = target.exe_name.toLowerCase();
        const list = map.get(key) ?? [];
        list.push({ sourceExe, sourcePid, targetPid });
        map.set(key, list);
      }
    }
    return map;
  }, [feeds, sessions, windowApps]);

  const sendTo = async (targetPid: number) => {
    if (selectedPids.length === 0 || applying) return;
    // One user gesture, one card: several selected sources hitting a loop (or
    // any other refusal) collapse into a single notice, the way a batched stop
    // does.
    beginErrorBatch();
    try {
      for (const pid of selectedPids) {
        await addFeed(pid, targetPid);
      }
    } finally {
      endErrorBatch(useRouterStore.setState);
    }
  };

  return (
    <div data-feed-targets className="pt-5">
      <section className="cc plate overflow-hidden rounded-card">
        <div className="head-wash groove-b flex h-11 items-center px-3">
          <span className="engrave">{t('rack.feedTitle')}</span>
        </div>

        <div className="px-3 pt-3">
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              // Escape clears the query first — the toast layer's own Escape
              // stands down for it the same way the old picker's did.
              if (event.key === 'Escape' && query !== '') {
                setQuery('');
                event.stopPropagation();
              }
            }}
            placeholder={t('rack.feedSearch')}
            aria-label={t('rack.feedSearch')}
            title={t('rack.feedHint')}
            className="well w-full rounded-ctl px-2.5 py-1.5 text-xs text-text-primary outline-none placeholder:text-text-muted focus-visible:ring-2 focus-visible:ring-accent/50"
          />
        </div>

        <div className="flex flex-col px-3 pb-2 pt-1">
          {candidates.length === 0 && (
            <p className="px-1 py-2 text-xs text-text-muted">
              {q !== '' ? t('rack.feedNoMatch') : t('rack.feedEmpty')}
            </p>
          )}
          {candidates.map((session) => {
            const exe = session.exe_name.toLowerCase();
            const wires = wiresByTarget.get(exe) ?? [];
            const name = session.display_name ?? session.exe_name;
            return (
              <div
                key={exe}
                data-feed-target={exe}
                className="border-b border-line py-2 last:border-b-0"
              >
                <div className="flex items-center gap-2">
                  <ProcessIcon exeName={session.exe_name} name={name} size={16} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-text-primary">{name}</span>
                    {name !== session.exe_name && (
                      <span className="block truncate font-mono text-micro text-text-muted">
                        {session.exe_name}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    data-feed-plug={exe}
                    disabled={selectedPids.length === 0 || applying}
                    onClick={() => void sendTo(session.pid)}
                    aria-label={t('rack.feedPlugTitle', { process: name })}
                    title={t('rack.feedPlugTitle', { process: name })}
                    className="jack pressable text-sm text-text-muted outline-none hover:border-type-feed/70 hover:text-type-feed focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-default disabled:opacity-40 disabled:hover:border-[rgb(var(--text-muted-rgb)/0.35)] disabled:hover:text-text-muted"
                  >
                    +
                  </button>
                </div>
                {wires.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 pl-6">
                    {wires.map((wire) => {
                      const state = feedLiveness(wire.sourceExe, feedCarrier, feedTapFailures);
                      const sourceName =
                        sessions.find((s) => s.pid === wire.sourcePid)?.display_name ??
                        wire.sourceExe;
                      return (
                        <span
                          key={`${wire.sourceExe}|${wire.sourcePid}`}
                          data-feed-wire={wire.sourceExe}
                          className={`inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-sunken py-0.5 pl-2 pr-1 text-micro ${
                            state === 'live' ? 'text-type-feed' : 'text-text-muted'
                          }`}
                        >
                          <i
                            aria-hidden="true"
                            className={`led ${
                              state === 'live'
                                ? 'led-feed'
                                : state === 'suspended'
                                  ? 'led-warn'
                                  : ''
                            }`}
                          />
                          <span className="engrave">{t(`rack.feedState.${state}`)}</span>
                          <span className="font-sans">{sourceName}</span>
                          <button
                            type="button"
                            data-feed-cut={wire.sourceExe}
                            onClick={() => void removeFeed(wire.sourcePid, wire.targetPid)}
                            aria-label={t('rack.feedCutAria', {
                              source: sourceName,
                              process: name,
                            })}
                            title={t('rack.feedCutAria', { source: sourceName, process: name })}
                            className="pressable grid h-4 w-4 place-items-center rounded-full text-text-muted/60 outline-none hover:bg-surface-hover hover:text-error focus-visible:ring-2 focus-visible:ring-accent/60"
                          >
                            ✕
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
