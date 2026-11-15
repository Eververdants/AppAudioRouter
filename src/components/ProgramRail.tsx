import { Fragment, memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { AudioSession } from '@/lib/types';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { Ring } from '@/components/ui/Ring';
import { Spinner } from '@/components/ui/Spinner';
import { useLiveness } from '@/hooks/useLiveness';
import { useProgramRoutes } from '@/hooks/useProgramRoutes';
import { FADE, MAIN_THREAD_TRANSFORM, SPRING_GLIDE, SPRING_TAP } from '@/lib/motion';
import { heardDevices, programEntryOf, programOwners } from '@/lib/routes';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The app list: every programme making sound, and where each one is playing.
 *
 * A plain click selects the one programme the rack's plug buttons will act on —
 * the everyday path, one program at a time — and the row's checkbox (or
 * Ctrl+click) adds to the selection, which is how a plug reaches several
 * programmes at once. The list answers "who is here and where do they play";
 * the rack answers "what is plugged where".
 */
export function ProgramRail() {
  const { t } = useTranslation();
  const devices = useRouterStore((s) => s.devices);
  const sessions = useRouterStore((s) => s.sessions);
  const sessionsLoaded = useRouterStore((s) => s.sessionsLoaded);
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const routedPids = useRouterStore((s) => s.routedPids);
  const feeds = useRouterStore((s) => s.feeds);
  // The route each row reads, keyed by its own pid: a program's sibling
  // processes carry the same route as the one holding it, so a browser window
  // whose route lives on another process still says where its sound goes —
  // and offers the way out.
  const routesByPid = useProgramRoutes();
  // Which process holds each program's route, folded once for the whole list:
  // a row's ✕ has to address the holder, and the row can be any process of the
  // program.
  const ownerByPid = useMemo(() => programOwners(sessions, routedPids), [sessions, routedPids]);
  const defaultDeviceId = useRouterStore((s) => s.defaultDeviceId);
  const refreshSessions = useRouterStore((s) => s.refreshSessions);
  const refreshing = useRouterStore((s) => s.sessionsRefreshing);

  // The one loop this list is allowed to run — a ring pulsing because a
  // programme is making sound — waits on somebody being able to see it. A
  // background window owes nobody a repaint.
  const liveness = useLiveness();

  const sessionsError = useRouterStore((s) => s.sessionsError);
  const [query, setQuery] = useState('');

  /**
   * What the list is filtered by, one beat behind what was typed.
   *
   * A keystroke has to appear in the field on the keystroke; the list behind
   * it does not. Every character re-filters and re-sorts every session and
   * re-renders a row per one, and each of those rows measures its own box
   * because rows travel to their new places — so typing used to race the list
   * inside a single commit, and the character arrived with the work.
   *
   * Deferring the value lets the keystroke paint on its own and fits the list
   * in around it. The list and the words under it both read the deferred
   * value, so the two never disagree about what is on screen for a beat.
   */
  const filter = useDeferredValue(query);
  const searching = filter.trim() !== '';
  // The search box cannot be open while this holds: it only mounts once the
  // list has rows, and the query clears itself when the list empties.
  const loading = !sessionsLoaded && sessions.length === 0;
  // Three different answers, not one: still reading, could not read, and
  // nothing is playing. The third is a fact about the machine; the second is a
  // fact about this moment, and the two must never read as the same sentence.
  const readFailed = sessionsLoaded && sessions.length === 0 && sessionsError !== null;

  // The search box only exists while there are programmes to search; a query
  // that outlived it would keep filtering a list whose field is gone — rows
  // missing with nothing on screen naming the reason. When there is nothing
  // left to search, there is nothing left to search for.
  useEffect(() => {
    if (sessions.length === 0) setQuery('');
  }, [sessions.length]);

  /** The rows on screen: filtered by what was typed, routed programmes first.
   *  A stable sort keeps the enumeration order within each group, so rows do
   *  not reshuffle among themselves while audio comes and goes. */
  const visibleSessions = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const matches = (s: AudioSession) =>
      s.exe_name.toLowerCase().includes(q) || (s.display_name ?? '').toLowerCase().includes(q);
    const filtered = q ? sessions.filter(matches) : sessions;
    return [...filtered].sort(
      (a, b) => (routesByPid[b.pid]?.length ?? 0) - (routesByPid[a.pid]?.length ?? 0),
    );
  }, [sessions, filter, routesByPid]);

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of devices) map.set(d.id, d.name);
    return map;
  }, [devices]);

  /**
   * The device an **unrouted** programme is really playing through, when it is
   * not the system default.
   *
   * The list used to imply that every unrouted programme plays on the default —
   * true on a machine with one sound card, false on a machine with several: a
   * program with its own device menu (a game, a recorder) picks an endpoint
   * without ever touching the per-app assignment. The row says so, because the
   * alternative is a row that quietly disagrees with the volume mixer and with
   * what the user hears.
   *
   * Only the surprising case is written: a programme heard on the default adds
   * nothing to a column that already says it everywhere. `null` is "nothing to
   * say" — on the default, or no session to ask.
   */
  const heardAway = (pid: number): string | null => {
    if (defaultDeviceId === null) return null;
    const away = heardDevices(sessions, devices, pid).find((id) => id !== defaultDeviceId);
    return away === undefined ? null : (nameById.get(away) ?? null);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* The strip on the rack's side is 48px; the two first hairlines of the
          columns line up because this header answers with the same height. */}
      <div className="flex h-12 flex-none items-center justify-between gap-1 px-3">
        <h2 className="min-w-0 truncate text-xs font-medium text-text-muted">{t('rail.title')}</h2>
        <div className="flex flex-none items-center gap-0.5">
          <motion.button
            // Called through a lambda on purpose: `refreshSessions` takes an
            // optional "this came from a notification" flag, and the click event
            // would arrive as a truthy one if the handler were passed directly.
            onClick={() => void refreshSessions()}
            // A slow Core Audio walk used to look like a press that missed, and
            // the second press only queued behind the first.
            disabled={refreshing}
            aria-busy={refreshing}
            whileTap={refreshing ? undefined : { scale: 0.96 }}
            transformTemplate={MAIN_THREAD_TRANSFORM}
            transition={SPRING_TAP}
            className="flex items-center gap-1 rounded-seg px-2 py-1 text-xs text-text-muted outline-none transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent disabled:hover:text-text-muted"
          >
            {refreshing && <Spinner size={10} />}
            {t('rail.refresh')}
          </motion.button>
        </div>
      </div>

      {/* The search box folds itself away when there is nothing to search:
          height and opacity together, so the rows below slide up into the room
          it gives back instead of the list jumping under a popped-in field. */}
      <AnimatePresence initial={false}>
        {sessions.length > 0 && (
          <motion.div
            key="rail-search"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={SPRING_GLIDE}
            transformTemplate={MAIN_THREAD_TRANSFORM}
            className="flex-none overflow-hidden"
          >
            <div className="relative px-3 pb-2">
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
                className="pointer-events-none absolute left-6 top-1/2 -translate-y-1/2 text-text-muted"
              >
                <circle cx="11" cy="11" r="7" />
                <line x1="20" y1="20" x2="16.5" y2="16.5" />
              </svg>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  // Escape clears and returns the focus to nowhere in particular,
                  // matching how search boxes behave everywhere else.
                  if (e.key === 'Escape') {
                    setQuery('');
                    e.currentTarget.blur();
                  }
                }}
                placeholder={t('rail.search')}
                aria-label={t('rail.search')}
                className="well w-full rounded-ctl py-1.5 pl-8 pr-3 text-xs text-text-primary outline-none transition-colors placeholder:text-text-muted focus-visible:ring-2 focus-visible:ring-accent/50"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={FADE}
        transformTemplate={MAIN_THREAD_TRANSFORM}
        className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-2"
      >
        {/* The "no programmes" placeholder is out of the flow on purpose. It
            used to share one AnimatePresence with the rows, so a list filling
            up measured its rows underneath a card that was already leaving —
            and framer-motion then spent a second sliding them up the gap that
            card had left, which is most of the rail when the list holds two
            apps. Absolute here it weighs nothing and simply cross-fades. */}
        <AnimatePresence initial={false}>
          {visibleSessions.length === 0 && (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={FADE}
              transformTemplate={MAIN_THREAD_TRANSFORM}
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 py-10 text-center"
            >
              {/* The enumeration is deferred past the first paint, so for the
                  first beat the list is empty because nobody has asked yet. A
                  placeholder says so; "no apps are playing sound" is a claim
                  about the machine, and this frame makes it before the machine
                  has answered. The same courtesy is owed to a read that was
                  refused: the machine has not said nothing is playing, this
                  moment has failed to ask it. */}
              {loading ? (
                <>
                  <Spinner size={16} className="text-text-muted/60" />
                  <p className="text-xs leading-relaxed text-text-muted">{t('rail.reading')}</p>
                </>
              ) : readFailed ? (
                <>
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    className="text-error/70"
                  >
                    <path d="M12 9v4" />
                    <path d="M12 17h.01" />
                    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                  </svg>
                  <p className="text-xs leading-relaxed text-text-secondary">
                    {t('rail.readFailed')}
                  </p>
                  {/* The reason, in the backend's own words, and the one action
                      that answers it. The raw sentence is small on purpose: it
                      is evidence for a report, not something to read first. */}
                  <p className="max-w-[30ch] text-xs leading-relaxed text-text-muted">
                    {sessionsError}
                  </p>
                  <button
                    type="button"
                    onClick={() => void refreshSessions()}
                    className="pressable plate pointer-events-auto rounded-ctl px-2.5 py-1 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    {t('rail.retry')}
                  </button>
                </>
              ) : (
                <>
                  {!searching && (
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      className="text-text-muted/60"
                    >
                      <path d="M11 5 6 9H2v6h4l5 4V5z" />
                      <line x1="22" y1="9" x2="16" y2="15" />
                      <line x1="16" y1="9" x2="22" y2="15" />
                    </svg>
                  )}
                  <p className="text-xs leading-relaxed text-text-muted">
                    {searching ? t('rail.noMatch') : t('rail.empty')}
                    {!searching && (
                      <>
                        <br />
                        <span>{t('rail.emptyHint')}</span>
                      </>
                    )}
                  </p>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Rows come and go as programmes start and stop making sound, and they
            reorder whenever one of them is routed — routed ones lead. Both are
            worth watching, so each row fades where it stands and *travels* to
            its new place rather than being redrawn there. */}
        <AnimatePresence initial={false}>
          {visibleSessions.map((session) => {
            const isSelected = selectedPids.includes(session.pid);
            // How many wires leave this program, read through its owner: the
            // route and the feed map are both keyed by the holder pid.
            const feedOwner = programEntryOf(sessions, feeds, session.pid);
            const feedCount = feedOwner === undefined ? 0 : (feeds[feedOwner]?.length ?? 0);
            return (
              <RailRow
                key={session.pid}
                session={session}
                targets={routesByPid[session.pid] ?? NO_TARGETS}
                targetNames={(routesByPid[session.pid] ?? NO_TARGETS).map(
                  (id) => nameById.get(id) ?? null,
                )}
                direct={heardAway(session.pid)}
                feedCount={feedCount}
                isSelected={isSelected}
                isSubject={selectedPids[0] === session.pid}
                // The route is the program's, held under whichever process it
                // was applied to. Stop that one: `stopRoute` of a sibling pid
                // finds no entry and returns, leaving the route running under
                // the process it names.
                stopOwner={ownerByPid[session.pid] ?? session.pid}
                liveness={liveness}
              />
            );
          })}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

/** The shared empty route list: a fresh `[]` per row per render would be a new
 *  prop every time and defeat the row's memo. */
const NO_TARGETS: string[] = [];

/**
 * One programme row, remembered: a play/pause flip anywhere in the system
 * rebuilds the store's sounding tables, and without this the whole list —
 * every row re-measuring itself for its layout travel — repainted for each
 * one. The row subscribes to its own programme's voice instead, as one boolean,
 * so a flip repaints only the rows of the programme that moved.
 */
const RailRow = memo(function RailRow({
  session,
  targets,
  targetNames,
  direct,
  feedCount,
  isSelected,
  isSubject,
  stopOwner,
  liveness,
}: {
  session: AudioSession;
  targets: string[];
  /** The targets' display names, in the route's own order (the main output
   *  leads); null where a device has left the list. */
  targetNames: Array<string | null>;
  /** Where an unrouted programme really plays, when it is not the default. */
  direct: string | null;
  /** How many inputs this program's audio feeds, read through its owner. */
  feedCount: number;
  isSelected: boolean;
  isSubject: boolean;
  stopOwner: number;
  liveness: boolean;
}) {
  const { t } = useTranslation();
  const selectProcess = useRouterStore((s) => s.selectProcess);
  const toggleProcessSelection = useRouterStore((s) => s.toggleProcessSelection);
  const stopRoute = useRouterStore((s) => s.stopRoute);
  const joined = isSelected && !isSubject;
  const exeKey = session.exe_name.toLowerCase();
  // The ring reports the same fact it reports everywhere else — this
  // programme is making sound — so an unrouted programme pulses too;
  // its tone, not its pulse, is what says whether its audio has a
  // route. Read per programme, because the process rendering the sound is
  // often a sibling of the one this row shows. `useLiveness` is the loop's
  // only other gate.
  const sounding = useRouterStore((s) => s.soundingExes[exeKey] === true) && liveness;
  // The window names the program something a person can read; the exe is the
  // identity this app remembers and routes by, so it stays on the record line
  // whenever it says something the name does not. "Music" over
  // "music.exe" is not two facts — it is one fact spelled twice, and it used to
  // spend the whole line doing it, pushing the PID (the one thing that tells two
  // windows of the same program apart) off the end.
  const name = session.display_name ?? session.exe_name;
  const exeStem = session.exe_name.replace(/\.exe$/i, '');
  const exeDiffers =
    session.display_name !== undefined &&
    session.display_name !== null &&
    session.display_name.toLowerCase() !== session.exe_name.toLowerCase() &&
    session.display_name.toLowerCase() !== exeStem.toLowerCase();
  // The names the second line can honestly print: a device that has left the
  // list contributes nothing rather than a GUID — and when none of them can be
  // named, the count stands in below.
  const namedTargets = targetNames.filter((entry): entry is string => entry !== null);

  return (
    <motion.div
      layout
      data-rail-row={session.pid}
      // The identity, for anything addressing the row by the program rather
      // than by the words the window happens to be calling it.
      data-exe={session.exe_name}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={FADE}
      transformTemplate={MAIN_THREAD_TRANSFORM}
      className={`group/row relative ${
        // The row carrying the selection pane sits below every other
        // row. Rows paint in document order, so a pane travelling
        // downwards would otherwise start out *over* the row being
        // left — its icon and name spend the first frames of the
        // slide buried under the moving pane, which reads as the
        // icon flickering. Under them the pane slips beneath instead.
        isSubject ? 'z-0' : 'z-10'
      } flex min-h-[52px] items-center rounded-ctl px-2.5 transition-colors ${
        isSelected ? '' : 'hover:bg-surface-hover'
      }`}
    >
      {/* The selection is one object that moves, not a class that is
          switched on: picking another programme slides the pane off
          one row and onto the next, which is the only cue that says
          "the stage switched to this one" without words. The rows
          added to the batch get a quieter wash — several programmes
          are going to be changed at once, and only one of them is the
          one being shown. Both are rounded rectangles rather than
          capsules, with an accent rule at the leading edge: a pill
          swallows the row's own shape, and the list is a list of rows. */}
      {isSubject ? (
        <motion.span
          layoutId="rail-selection"
          transition={SPRING_GLIDE}
          aria-hidden="true"
          className="plate pointer-events-none absolute inset-0 rounded-ctl shadow-card"
        >
          <span className="absolute inset-y-0 left-0 w-[2px] bg-accent shadow-[0_0_10px_rgb(var(--accent-rgb)/0.4)]" />
        </motion.span>
      ) : joined ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-ctl bg-accent/[0.14]"
        />
      ) : null}

      <div className="relative flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          onClick={(event) => {
            // Ctrl+click adds to the batch the same way the + on the row
            // does; either gesture is fine, both are explicit. Nothing
            // here depends on the user knowing a modifier exists.
            if (event.ctrlKey || event.metaKey) {
              toggleProcessSelection(session.pid);
            } else {
              selectProcess(session.pid);
            }
          }}
          // The selection pane is aria-hidden decoration, so this button is
          // where the state enters the tree: `aria-current` is what makes
          // "the stage switched to this programme" a thing a screen reader
          // can hear instead of something only the eye saw slide.
          aria-current={isSubject ? 'true' : undefined}
          className="pressable flex min-w-0 flex-1 items-center gap-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {/* The executable's own icon, in a slot that is its size
            whether the pixels have arrived or not. */}
          <ProcessIcon exeName={session.exe_name} name={name} size={16} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-text-primary">{name}</span>
            {/* One identity, and a light count of where the sound goes — the
              device names live on the rack, so the row carries only the numbers
              (plus the one fact the rack cannot show: an unrouted programme
              heard somewhere other than the default). The PID is the one thing
              that tells two windows of the same program apart, so it stays. */}
            <span
              title={`${session.exe_name} · ${t('rail.pid', { pid: session.pid })}${direct !== null ? ` → ${direct}` : ''}`}
              className="flex min-w-0 items-center text-xs text-text-muted"
            >
              {/* The line is a flex row, not one truncating string: the PID is
                  the one thing that tells two windows of the same program
                  apart, so it never pays for the device names' width — it sits
                  outside the truncating span, and the names clip first. */}
              <span className="min-w-0 truncate">
                {targets.length > 0 ? (
                  <>
                    {/* The names, not a count: "out ×1" is bookkeeping, "TV" is
                        the answer to where this programme plays. The route's own
                        order is kept — the main output leads — and two names are
                        the line's budget; further ones fold into a +n. When not
                        one of them can be named, the count stands in. */}
                    {namedTargets.length > 0 ? (
                      <>
                        {/* Device names are sentences, not identifiers — the
                            mono is reserved for the exe and the PID. */}
                        {namedTargets.slice(0, 2).map((device, index) => (
                          <Fragment key={`${index}-${device}`}>
                            {index > 0 && (
                              <span aria-hidden="true" className="opacity-50">
                                {' · '}
                              </span>
                            )}
                            {device}
                          </Fragment>
                        ))}
                        {namedTargets.length > 2 && (
                          <>
                            <span aria-hidden="true" className="opacity-50">
                              {' · '}
                            </span>
                            {`+${namedTargets.length - 2}`}
                          </>
                        )}
                      </>
                    ) : (
                      t('rail.outputsCount', { n: targets.length })
                    )}
                    {feedCount > 0 && (
                      <>
                        <span aria-hidden="true" className="opacity-50">
                          {' · '}
                        </span>
                        {t('rail.feedsCount', { n: feedCount })}
                      </>
                    )}
                    <span aria-hidden="true" className="opacity-50">
                      {' · '}
                    </span>
                  </>
                ) : (
                  <>
                    {/* An unrouted programme heard somewhere other than the
                        default says where — the row's one surprising fact, and
                        the one the volume mixer would agree with. */}
                    {direct !== null && (
                      <>
                        {direct}
                        <span aria-hidden="true" className="opacity-50">
                          {' · '}
                        </span>
                      </>
                    )}
                    {exeDiffers && (
                      <>
                        <span className="font-mono tabular-nums">{session.exe_name}</span>
                        <span aria-hidden="true" className="opacity-50">
                          {' · '}
                        </span>
                      </>
                    )}
                  </>
                )}
              </span>
              <span className="flex-none font-mono tabular-nums">
                {t('rail.pid', { pid: session.pid })}
              </span>
            </span>
          </span>
        </button>

        {/* Include this one in the selection the rack's plug buttons act on.
          Replacing Ctrl+click with a control someone can see is the whole
          point: a batch of five programmes is not something a user should
          discover they made. It leads the row visually (`order-first`) the
          way a list checkbox does everywhere else, at full ink — a control
          this load-bearing does not wait for a hover to exist. The DOM order
          still puts the name button first: the row is addressed by opening
          the programme, and the checkbox is the batch's addendum. */}
        <button
          type="button"
          role="checkbox"
          aria-checked={isSelected}
          data-select-toggle
          title={t('rail.selectHint')}
          aria-label={t('rail.selectHint')}
          onClick={() => toggleProcessSelection(session.pid)}
          className={`hit pressable order-first flex h-5 w-5 flex-none items-center justify-center rounded-seg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 ${
            isSelected
              ? 'border border-accent bg-accent text-accent-ink'
              : 'well text-text-muted hover:text-accent'
          }`}
        >
          {/* The tick only exists on a checked box: drawn grey in the rest
              state it would read as "already picked" — an empty box is the
              standard rest shape, and the hover's accent already says the
              box is live. */}
          {isSelected && (
            <svg
              width="9"
              height="9"
              viewBox="0 0 10 10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <polyline points="1.5 5.5 4 8 8.5 2.5" />
            </svg>
          )}
        </button>

        {/* The lamp, at the row's far end where status columns live: it
            reports this programme is making sound, and its tone says whether
            that sound has a route. Leading with it used to make every row
            read as a radio selector — a lamp belongs beside the ✕, not
            beside the name. */}
        <Ring
          size={14}
          tone={targets.length > 0 ? 'main' : 'idle'}
          live={sounding}
          title={sounding ? t('rail.ringSounding') : t('rail.ringSilent')}
          className="transition-transform group-hover/row:scale-110"
        />

        {targets.length > 0 && (
          <span
            // Invisible is not the same as inert: a control that cannot be
            // seen must not be able to be hit, or a pointer crossing the row
            // on its way somewhere else stops a route. It comes back under the
            // pointer, under the keyboard, and on any machine that has no
            // hover at all — a touch screen gets the control the mouse gets,
            // not an empty space where it should be.
            className="pointer-events-none flex flex-none scale-75 items-center opacity-0 transition duration-200 group-focus-within/row:pointer-events-auto group-focus-within/row:scale-100 group-focus-within/row:opacity-100 group-hover/row:pointer-events-auto group-hover/row:scale-100 group-hover/row:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:scale-100 [@media(hover:none)]:opacity-100"
          >
            {/* Stopping sends the programme's sound back to the system
              default — harmless, but baffling when it happens under an
              accidental click, so it asks first. */}
            <ConfirmButton
              variant="icon"
              label={t('rail.stopRoute')}
              confirmLabel={t('rail.stopRouteConfirm')}
              onConfirm={() => {
                void stopRoute(stopOwner);
              }}
              icon={
                <svg
                  width="10"
                  height="10"
                  viewBox="0 0 10 10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  aria-hidden="true"
                >
                  <line x1="1" y1="1" x2="9" y2="9" />
                  <line x1="9" y1="1" x2="1" y2="9" />
                </svg>
              }
            />
          </span>
        )}
      </div>
    </motion.div>
  );
});
