import { Fragment, memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { AudioSession } from '@/lib/types';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { Icon } from '@/components/ui/Icon';
import { ProcessIcon } from '@/components/ui/ProcessIcon';
import { Ring } from '@/components/ui/Ring';
import { Spinner } from '@/components/ui/Spinner';
import { useLiveness } from '@/hooks/useLiveness';
import { useProgramRoutes } from '@/hooks/useProgramRoutes';
import { FADE, MAIN_THREAD_TRANSFORM, SPRING_GLIDE, SPRING_TAP } from '@/lib/motion';
import { isEditableTarget } from '@/lib/productionGuards';
import {
  heardDevices,
  programEntryOf,
  programOwners,
  programRows,
  type ProgramRow,
} from '@/lib/routes';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The app list: every programme making sound, and where each one is playing.
 *
 * One row per **programme** — the executable, not each of its processes —
 * because the route is the programme's: Windows keeps one per-app assignment
 * per image, so a browser's five processes were five identical rows that moved
 * together, and a list that drew them separately was promising five routable
 * things where there is one. A plain click selects the one programme the
 * rack's plug buttons will act on — the everyday path, one program at a time —
 * and the row's checkbox (or Ctrl+click) adds to the selection, which is how a
 * plug reaches several programmes at once. The list answers "who is here and
 * where do they play"; the rack answers "what is plugged where".
 */
export function ProgramRail() {
  const { t } = useTranslation();
  const devices = useRouterStore((s) => s.devices);
  const sessions = useRouterStore((s) => s.sessions);
  const sessionsLoaded = useRouterStore((s) => s.sessionsLoaded);
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const routedPids = useRouterStore((s) => s.routedPids);
  const feeds = useRouterStore((s) => s.feeds);
  // The route each row reads, keyed by its lowest pid: a program's sibling
  // processes carry the same route as the one holding it, so the row of a
  // browser whose route lives on another process still says where its sound
  // goes — and offers the way out.
  const routesByPid = useProgramRoutes();
  // Which process holds each program's route, folded once for the whole list:
  // a row's ✕ has to address the holder, not whichever process the fold put
  // on the row.
  const ownerByPid = useMemo(() => programOwners(sessions, routedPids), [sessions, routedPids]);
  const defaultDeviceId = useRouterStore((s) => s.defaultDeviceId);
  const refreshSessions = useRouterStore((s) => s.refreshSessions);
  const refreshing = useRouterStore((s) => s.sessionsRefreshing);

  // The one loop this list is allowed to run — a ring pulsing because a
  // programme is making sound — waits on somebody being able to see it. A
  // background window owes nobody a repaint.
  const liveness = useLiveness();

  const sessionsError = useRouterStore((s) => s.sessionsError);
  const stopAllRoutes = useRouterStore((s) => s.stopAllRoutes);
  const routedCount = Object.keys(useRouterStore((s) => s.routedPids)).length;
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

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

  // `/` is the field's own door: nobody has to find a 32px strip with the
  // pointer, and the hint printed in the field says the key exists. A
  // keystroke in an editable target belongs to that target, never here.
  useEffect(() => {
    if (sessions.length === 0) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sessions.length]);

  /**
   * The rows on screen: filtered by what was typed, routed programmes first.
   *
   * The list folds to one row per **program** before anything is drawn: the
   * route is the executable's (the audio service keeps one per-app assignment
   * per image), so a browser's five processes are one routable thing and the
   * rows used to say otherwise — five identical names, and plugging one moved
   * all five. The fold happens after the filter and before the sort, so a
   * keystroke still finds a program by any of its processes' pids, and the
   * row's identity is the executable: a sibling leaving updates the row rather
   * than emptying a slot.
   *
   * A stable sort keeps the enumeration order within each group, so rows do
   * not reshuffle among themselves while audio comes and goes.
   */
  const visiblePrograms = useMemo(() => {
    const q = filter.trim().toLowerCase();
    // The record line prints the PID, so the field has to answer it: typing
    // the figure the row shows is how a program is found by the one process
    // the reader knows, and a search that ignored it would refuse the one
    // identifier the list puts in front of the reader.
    const matches = (s: AudioSession) =>
      s.exe_name.toLowerCase().includes(q) ||
      (s.display_name ?? '').toLowerCase().includes(q) ||
      String(s.pid).includes(q);
    const filtered = q ? sessions.filter(matches) : sessions;
    return programRows(filtered).sort(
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
      {/* The rail's own header: what this column is, and the one verb that
          refreshes it. */}
      <div className="flex h-10 flex-none items-center justify-between gap-2 px-2">
        <h2 className="min-w-0 truncate text-xs font-medium text-text-muted">{t('rail.title')}</h2>
        <div className="flex flex-none items-center gap-2">
          <motion.button
            // Called through a lambda on purpose: `refreshSessions` takes an
            // optional "this came from a notification" flag, and the click event
            // would arrive as a truthy one if the handler were passed directly.
            onClick={() => void refreshSessions()}
            disabled={refreshing}
            aria-busy={refreshing}
            aria-label={t('rail.refresh')}
            title={t('rail.refresh')}
            whileTap={refreshing ? undefined : { scale: 0.94 }}
            transformTemplate={MAIN_THREAD_TRANSFORM}
            transition={SPRING_TAP}
            className="pressable grid h-6 w-6 flex-none place-items-center rounded-ctl text-text-muted outline-none transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent disabled:hover:text-text-muted"
          >
            {refreshing ? <Spinner size={12} /> : <Icon name="refresh" size={14} />}
          </motion.button>
        </div>
      </div>

      {/* The search box folds itself away when there is nothing to search.
          What it looks like inside is a line, not a box: the rail is a list,
          and a sunken field was the second-heaviest surface in a column whose
          whole job is names. A hairline underneath says "type here", and it
          takes the accent only when the field has the key. */}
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
            <div className="relative px-2 pb-2">
              {/* Centred on the field, not on the row: the row carries 8px of
                  space below the hairline, so `top-1/2` put the glyph 4px low
                  against the placeholder. 32px field → its centre is top-4. */}
              <Icon
                name="search"
                size={13}
                className="pointer-events-none absolute left-4 top-4 -translate-y-1/2 text-text-muted"
              />
              <input
                ref={searchRef}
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
                className="peer h-8 w-full border-b border-line bg-transparent pl-8 pr-8 text-xs text-text-primary outline-none transition-colors placeholder:text-text-muted hover:border-line-strong focus:border-accent"
              />
              {query === '' ? (
                <kbd
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-micro text-text-muted opacity-70 transition-opacity peer-focus:opacity-0"
                >
                  /
                </kbd>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                  aria-label={t('rail.clearSearch')}
                  title={t('rail.clearSearch')}
                  className="pressable absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-ctl text-text-muted outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <Icon name="close" size={11} />
                </button>
              )}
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
          {visiblePrograms.length === 0 && (
            <motion.div
              key="empty"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={FADE}
              transformTemplate={MAIN_THREAD_TRANSFORM}
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 py-8 text-center"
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
                  <Icon name="alert" size={20} className="text-error/80" />
                  <p className="text-xs leading-relaxed text-text-secondary">
                    {t('rail.readFailed')}
                  </p>
                  {/* The reason, in the backend's own words, and the one action
                      that answers it. */}
                  <p className="max-w-[30ch] text-xs leading-relaxed text-text-muted">
                    {sessionsError}
                  </p>
                  <button
                    type="button"
                    onClick={() => void refreshSessions()}
                    className="pressable plate pointer-events-auto rounded-ctl px-2 py-1 text-xs font-medium text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    {t('rail.retry')}
                  </button>
                </>
              ) : (
                <>
                  {!searching && <Icon name="output" size={20} className="text-text-muted/60" />}
                  <p className="text-xs leading-relaxed text-text-muted">
                    {searching ? t('rail.noMatch') : t('rail.empty')}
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
          {visiblePrograms.map((program) => {
            const isSelected = selectedPids.includes(program.pid);
            // How many wires leave this program, read through its owner: the
            // route and the feed map are both keyed by the holder pid.
            const feedOwner = programEntryOf(sessions, feeds, program.pid);
            const feedCount = feedOwner === undefined ? 0 : (feeds[feedOwner]?.length ?? 0);
            return (
              <RailRow
                key={program.key}
                program={program}
                targets={routesByPid[program.pid] ?? NO_TARGETS}
                targetNames={(routesByPid[program.pid] ?? NO_TARGETS).map(
                  (id) => nameById.get(id) ?? null,
                )}
                direct={heardAway(program.pid)}
                feedCount={feedCount}
                isSelected={isSelected}
                isSubject={selectedPids[0] === program.pid}
                // The route is the program's, held under whichever process it
                // was applied to. Stop that one: `stopRoute` of a sibling pid
                // finds no entry and returns, leaving the route running under
                // the process it names.
                stopOwner={ownerByPid[program.pid] ?? program.pid}
                liveness={liveness}
              />
            );
          })}
        </AnimatePresence>
      </motion.div>

      {/* The way out of every route at once, at the foot of the list it
          governs. It asks once before it takes anything. */}
      {routedCount > 0 && (
        <div className="flex h-12 flex-none items-center border-t border-line px-2">
          <ConfirmButton
            label={t('rail.stopAll')}
            confirmLabel={t('rail.stopAllConfirm')}
            onConfirm={() => void stopAllRoutes()}
          />
        </div>
      )}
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
  program,
  targets,
  targetNames,
  direct,
  feedCount,
  isSelected,
  isSubject,
  stopOwner,
  liveness,
}: {
  /** The folded row: one program, addressed by its lowest live process. */
  program: ProgramRow;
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
  // The ring reports the same fact it reports everywhere else — this
  // programme is making sound — so an unrouted programme pulses too;
  // its tone, not its pulse, is what says whether its audio has a
  // route. Read per programme, because the process rendering the sound is
  // often not the one this row addresses. `useLiveness` is the loop's
  // only other gate.
  const sounding = useRouterStore((s) => s.soundingExes[program.key] === true) && liveness;
  // The window names the program something a person can read; the exe is the
  // identity this app remembers and routes by, so it stays on the record line
  // whenever it says something the name does not. "Music" over
  // "music.exe" is not two facts — it is one fact spelled twice, and it used to
  // spend the whole line doing it, pushing the PID (the address the route is
  // written under) off the end.
  const name = program.name ?? program.exe;
  const exeStem = program.exe.replace(/\.exe$/i, '');
  const exeDiffers =
    program.name !== null &&
    program.name.toLowerCase() !== program.exe.toLowerCase() &&
    program.name.toLowerCase() !== exeStem.toLowerCase();
  // The names the second line can honestly print: a device that has left the
  // list contributes nothing rather than a GUID — and when none of them can be
  // named, the count stands in below.
  const namedTargets = targetNames.filter((entry): entry is string => entry !== null);

  /**
   * The record line's facts, in order: where the sound goes, then what it
   * feeds. A programme with no route says the one surprising thing it can — a
   * device other than the default — and keeps its exe when the name hides it.
   * One name, then a count: the rail is a column, not the rack, and two device
   * names on a 300px row clip into "HDMI output · …". The main output leads
   * and the rest fold into a +n; the rack below names every one of them.
   */
  const parts: { key: string; text: string; mono?: boolean }[] = [];
  if (targets.length > 0) {
    const [mainTarget, ...remaining] = namedTargets;
    if (mainTarget !== undefined) {
      parts.push({ key: 'device', text: mainTarget });
      if (remaining.length > 0) {
        parts.push({ key: 'more', text: `+${remaining.length}` });
      }
    } else {
      parts.push({ key: 'count', text: t('rail.outputsCount', { n: targets.length }) });
    }
    if (feedCount > 0) {
      parts.push({ key: 'feeds', text: t('rail.feedsCount', { n: feedCount }) });
    }
  } else {
    if (direct !== null) parts.push({ key: 'direct', text: direct });
    if (exeDiffers) parts.push({ key: 'exe', text: program.exe, mono: true });
  }

  return (
    <motion.div
      layout
      data-rail-row={program.pid}
      // The identity, for anything addressing the row by the program rather
      // than by the words the window happens to be calling it.
      data-exe={program.exe}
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
      } flex min-h-[48px] items-center rounded-ctl px-2 transition-colors ${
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
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-ctl bg-surface"
        >
          <span className="absolute inset-y-0 left-0 w-[2px] bg-accent" />
        </motion.span>
      ) : joined ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-ctl bg-surface-hover"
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
              toggleProcessSelection(program.pid);
            } else {
              selectProcess(program.pid);
            }
          }}
          // The selection pane is aria-hidden decoration, so this button is
          // where the state enters the tree: `aria-current` is what makes
          // "the stage switched to this programme" a thing a screen reader
          // can hear instead of something only the eye saw slide.
          aria-current={isSubject ? 'true' : undefined}
          // No press scale on the row's text: the pane sliding onto it is the
          // feedback, and a block of words that shrinks 4% under the pointer
          // reads as a twitch rather than as a press.
          className="flex min-w-0 flex-1 items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {/* The executable's own icon, in a slot that is its size
            whether the pixels have arrived or not. */}
          <ProcessIcon exeName={program.exe} name={name} size={16} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-text-primary">{name}</span>
            {/* One identity, and a light count of where the sound goes — the
              device names live on the rack, so the row carries only the numbers
              (plus the one fact the rack cannot show: an unrouted programme
              heard somewhere other than the default). The PID is the address
              the route is written under, so it stays. */}
            <span
              title={`${program.exe} · ${t('rail.pid', { pid: program.pid })}${direct !== null ? ` → ${direct}` : ''}`}
              className="flex min-w-0 items-center text-xs text-text-muted"
            >
              {/* The line is a flex row, not one truncating string: the PID is
                  the address the route is written under, so it never pays for
                  the device names' width — it sits outside the truncating
                  span, and the names clip first. The separator before it is
                  outside too, so a name that clips cannot eat the rule and
                  leave "HDMI output · … PID". */}
              {parts.length > 0 && (
                <>
                  <span className="min-w-0 truncate">
                    {parts.map((part, index) => (
                      <Fragment key={part.key}>
                        {index > 0 && (
                          <span aria-hidden="true" className="opacity-50">
                            {' · '}
                          </span>
                        )}
                        <span className={part.mono ? 'font-mono tabular-nums' : undefined}>
                          {part.text}
                        </span>
                      </Fragment>
                    ))}
                  </span>
                  <span aria-hidden="true" className="flex-none px-1 opacity-50">
                    ·
                  </span>
                </>
              )}
              {/* The PID is print, not prose: micro mono, so it names the
                  process the route is addressed under without paying for the
                  device name's width. */}
              <span className="flex-none font-mono text-micro tabular-nums">
                {t('rail.pid', { pid: program.pid })}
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
          onClick={() => toggleProcessSelection(program.pid)}
          className={`hit pressable order-first flex h-4 w-4 flex-none items-center justify-center rounded-ctl border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 ${
            isSelected
              ? 'border-accent bg-accent text-accent-ink'
              : 'border-line text-text-muted hover:border-text-muted hover:text-accent'
          }`}
        >
          {/* The tick only exists on a checked box: drawn grey in the rest
              state it would read as "already picked" — an empty box is the
              standard rest shape, and the hover's accent already says the
              box is live. */}
          {isSelected && <Icon name="check" size={10} strokeWidth={2.25} />}
        </button>

        {/* The lamp, at the row's far end where status columns live: it
            reports this programme is making sound, and its tone says whether
            that sound has a route. Leading with it used to make every row
            read as a radio selector — a lamp belongs beside the ✕, not
            beside the name. */}
        <Ring
          size={12}
          tone={targets.length > 0 ? 'main' : 'idle'}
          live={sounding}
          title={sounding ? t('rail.ringSounding') : t('rail.ringSilent')}
        />

        {/* The stop slot is always here, even on a row with nothing to stop:
            the ring beside it is a column, and a column that shifts left by a
            button's width the moment a route lands is not one. */}
        <span
          className={`flex h-6 w-6 flex-none items-center justify-center ${
            targets.length > 0
              ? // Invisible is not the same as inert: a control that cannot be
                // seen must not be able to be hit, or a pointer crossing the row
                // on its way somewhere else stops a route. It comes back under
                // the pointer, under the keyboard, and on any machine that has
                // no hover at all — a touch screen gets the control the mouse
                // gets, not an empty space where it should be.
                'pointer-events-none scale-75 opacity-0 transition duration-200 group-focus-within/row:pointer-events-auto group-focus-within/row:scale-100 group-focus-within/row:opacity-100 group-hover/row:pointer-events-auto group-hover/row:scale-100 group-hover/row:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:scale-100 [@media(hover:none)]:opacity-100'
              : ''
          }`}
        >
          {targets.length > 0 && (
            // Stopping sends the programme's sound back to the system
            // default — harmless, but baffling when it happens under an
            // accidental click, so it asks first.
            <ConfirmButton
              variant="icon"
              label={t('rail.stopRoute')}
              confirmLabel={t('rail.stopRouteConfirm')}
              onConfirm={() => {
                void stopRoute(stopOwner);
              }}
              icon={<Icon name="close" size={10} strokeWidth={2} />}
            />
          )}
        </span>
      </div>
    </motion.div>
  );
});
