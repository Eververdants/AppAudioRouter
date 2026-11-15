import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { feedLiveness } from '@/stores/router/liveness';
import { feedTargetPool, findInPool } from '@/stores/router/pure/processes';
import { useRouterStore } from '@/stores/routerStore';

/** One landed feed, read from the row of the program it feeds. The source is
 *  named by exe while it holds a session, and by pid once it has left. */
interface Wire {
  sourceExe: string;
  sourcePid: number;
  targetPid: number;
  /** The source holds no session any more: the rule is still pinned on both
   *  ends, but nothing is being delivered through it. */
  gone: boolean;
}

/**
 * The rack's third group: the program inputs a feed can arrive at.
 *
 * A feed is an additional destination — the source keeps playing on its own
 * devices — and it is keyed by executable on both ends. The rows list the
 * pool (running sessions, then any windowed app once a query exists or a wire
 * already feeds it), one per program; the wires that already feed a row are
 * named under it with their three-state word and their own way out. The 送入
 * socket is the one plug verb that works on the selection from the left list —
 * every selected program starts feeding this target — and a loop the backend
 * refuses is reported as one card for the whole gesture.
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
  const addFeedsToTarget = useRouterStore((s) => s.addFeedsToTarget);
  const removeFeed = useRouterStore((s) => s.removeFeed);
  const setView = useRouterStore((s) => s.setView);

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

  // The live wires, grouped by the program they feed: the feeds map speaks in
  // pids (source holder → canonical target), the rack speaks in programs.
  const wiresByTarget = useMemo(() => {
    const map = new Map<string, Wire[]>();
    for (const [srcPidStr, targets] of Object.entries(feeds)) {
      const sourcePid = Number(srcPidStr);
      const source = sessions.find((s) => s.pid === sourcePid);
      // A source that left the session list keeps its wire: the rule is still
      // pinned on both ends, and this row's ✕ is the only way to take it down.
      // Dropping it here would hide a landing the backend still holds.
      const sourceExe = source?.exe_name ?? `PID ${sourcePid}`;
      for (const targetPid of targets) {
        const target = findInPool(sessions, windowApps, targetPid);
        if (target === undefined) continue;
        const key = target.exe_name.toLowerCase();
        const list = map.get(key) ?? [];
        list.push({ sourceExe, sourcePid, targetPid, gone: source === undefined });
        map.set(key, list);
      }
    }
    return map;
  }, [feeds, sessions, windowApps]);

  // One row per program, minus the programs currently selected — a program
  // cannot feed itself, and the exclusion is what makes that rule visible
  // before the press instead of after the refusal. The pool speaks in pids;
  // the rows resolve each one to wherever it lives.
  //
  // The two tiers are reached differently: an empty query lists the programs
  // that hold a session, and the windowed pool is opened by the search box
  // alone — never spread across the list. A row that already carries a wire
  // stays at either tier, so the feed it landed and its ✕ are not lost.
  const candidates = useMemo(() => {
    const tierOne = new Set(sessions.map((s) => s.exe_name.toLowerCase()));
    return [...pool.values()]
      .map((pid) => findInPool(sessions, windowApps, pid))
      .filter((session): session is NonNullable<typeof session> => session !== undefined)
      .filter((session) => !selectedExes.has(session.exe_name.toLowerCase()))
      .filter((session) => {
        const exe = session.exe_name.toLowerCase();
        if (q !== '')
          return exe.includes(q) || (session.display_name ?? '').toLowerCase().includes(q);
        return tierOne.has(exe) || (wiresByTarget.get(exe)?.length ?? 0) > 0;
      });
  }, [pool, sessions, windowApps, selectedExes, q, wiresByTarget]);

  const sendTo = (targetPid: number) => {
    if (selectedPids.length === 0 || applying) return;
    // The store lands the whole gesture — one error card for the batch, one
    // undo snapshot for every wire that landed — so the component only aims it.
    void addFeedsToTarget(selectedPids, targetPid);
  };

  return (
    <div data-feed-targets className="pt-5">
      <section className="cc plate overflow-hidden rounded-card">
        <div className="head-wash groove-b flex h-11 items-center px-3">
          <span className="text-xs font-medium text-text-muted">{t('rack.feedTitle')}</span>
        </div>

        {/* The carrier, named where the wire would land: a rule recorded with
            nothing to carry it keeps its row lit "未接通" below, but the one
            thing that would change that lives in Settings — so the card says
            so and carries the jump, instead of leaving the reason on a lamp. */}
        {(feedCarrier.render === null || feedCarrier.capture === null) && (
          <div className="groove-b flex items-center gap-2 px-3 py-2">
            <i aria-hidden="true" className="led led-warn flex-none" />
            <span className="min-w-0 flex-1 text-xs leading-snug text-text-secondary">
              {t('rack.feedNoCarrierNotice')}
            </span>
            <button
              type="button"
              onClick={() => setView('settings')}
              className="pressable flex-none rounded-seg px-1.5 py-0.5 text-xs font-semibold text-accent outline-none hover:bg-accent-muted focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {t('rack.feedNoCarrierAction')}
            </button>
          </div>
        )}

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

        {/* Bounded, so the card can never grow past the window: the rack's
            floor stays where the fold is, and a long candidate list scrolls
            inside its own card instead of pushing the work below it. */}
        <div className="flex max-h-[224px] flex-col overflow-y-auto px-3 pb-2 pt-1">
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
                    onClick={() => sendTo(session.pid)}
                    aria-label={t('rack.feedPlugTitle', { process: name })}
                    title={t('rack.feedPlugTitle', { process: name })}
                    className={`hit jack pressable text-sm outline-none hover:border-type-feed/70 hover:text-type-feed focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-default disabled:opacity-40 disabled:hover:border-[rgb(var(--text-muted-rgb)/0.35)] disabled:hover:text-text-muted ${
                      selectedPids.length > 0 && !applying
                        ? // A selection standing: this is the socket every picked
                          // programme is waiting on, so it pre-lights in the feed
                          // wire's own green — the same courtesy the tray's plug
                          // sockets get from the accent.
                          'border-type-feed/50 text-type-feed'
                        : 'text-text-muted'
                    }`}
                  >
                    {/* The plug verbs share the socket shape but not the glyph:
                        this one points *into* a programme — it is the only verb
                        aimed at an input — where the device sockets say "+". */}
                    <svg
                      width="11"
                      height="11"
                      viewBox="0 0 12 12"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M1.5 6h7" />
                      <path d="m5.5 3 3 3-3 3" />
                      <path d="M10.5 2v8" />
                    </svg>
                  </button>
                </div>
                {wires.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 pl-6">
                    {wires.map((wire) => {
                      const live = feedLiveness(wire.sourceExe, feedCarrier, feedTapFailures);
                      // No session left to tap means nothing is arriving, whatever
                      // the carrier says: the wire stands, the sound does not.
                      const state = wire.gone && live === 'live' ? 'suspended' : live;
                      const sourceName =
                        sessions.find((s) => s.pid === wire.sourcePid)?.display_name ??
                        wire.sourceExe;
                      return (
                        <span
                          key={`${wire.sourceExe}|${wire.sourcePid}`}
                          data-feed-wire={wire.sourceExe}
                          className={`inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-sunken py-0.5 pl-2 pr-1 text-xs ${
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
                          <span className="text-xs font-medium">
                            {t(`rack.feedState.${state}`)}
                          </span>
                          <span className={wire.gone ? 'font-mono tabular-nums' : 'font-sans'}>
                            {sourceName}
                          </span>
                          <button
                            type="button"
                            data-feed-cut={wire.sourceExe}
                            onClick={() => void removeFeed(wire.sourcePid, wire.targetPid)}
                            aria-label={t('rack.feedCutAria', {
                              source: sourceName,
                              process: name,
                            })}
                            title={t('rack.feedCutAria', { source: sourceName, process: name })}
                            className="hit pressable grid h-4 w-4 place-items-center rounded-full text-text-muted/60 outline-none hover:bg-surface-hover hover:text-error focus-visible:ring-2 focus-visible:ring-accent/60"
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
