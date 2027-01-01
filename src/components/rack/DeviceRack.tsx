import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { FeedTargets } from './FeedTargets';
import { ProgramCard } from './ProgramCard';
import { ProgramPreview } from './ProgramPreview';
import { StageRow } from './grid';
import { buildStageModel } from './model';
import { SelectionStrip } from './SelectionStrip';
import { useRouterStore } from '@/stores/routerStore';

/**
 * The routing page's right column: the stage and the program inputs beneath
 * it.
 *
 * The stage is one surface holding a group per program of interest: the
 * selection first, then every other routed program. A selected program that
 * has no route is not an absence — Windows is already playing it somewhere —
 * so it stands in the same table with the output it is on, marked as the
 * system's own; the first plug is what turns that reading into a route this
 * app owns.
 *
 * The component subscribes to the store and renders the model `model.ts`
 * assembles — the grouping, ordering and chip arithmetic live there, so this
 * file stays a reading of the model and a stage reads the same from any
 * surface.
 */
export function DeviceRack() {
  const { t } = useTranslation();
  const devices = useRouterStore((s) => s.devices);
  const sessions = useRouterStore((s) => s.sessions);
  const selectedPids = useRouterStore((s) => s.selectedPids);
  const routedPids = useRouterStore((s) => s.routedPids);
  const defaultDeviceId = useRouterStore((s) => s.defaultDeviceId);
  const feedCarrier = useRouterStore((s) => s.feedCarrier);
  const osLoopback = useRouterStore((s) => s.osLoopback);
  const osRouting = useRouterStore((s) => s.osRouting);
  const ruleAppliedExes = useRouterStore((s) => s.ruleAppliedExes);
  const routeRules = useRouterStore((s) => s.routeRules);

  // The carrier's playback half is a pipe, not an output: it is never a plug
  // target. (The store refuses it too — this filter is what keeps it off screen.)
  const rackDevices = useMemo(
    () => devices.filter((d) => d.id !== feedCarrier.render),
    [devices, feedCarrier.render],
  );
  const model = useMemo(
    () =>
      buildStageModel({
        sessions,
        devices,
        plugDevices: rackDevices,
        routedPids,
        selectedPids,
        defaultDeviceId,
        ruleAppliedExes,
        routeRules,
      }),
    [
      sessions,
      devices,
      rackDevices,
      routedPids,
      selectedPids,
      defaultDeviceId,
      ruleAppliedExes,
      routeRules,
    ],
  );
  const hasRoutes = model.groups.some((g) => g.kind === 'route');

  return (
    <div data-rack className="relative flex min-h-0 flex-1 flex-col">
      {/* The selection, said once for a screen reader. The region persists
          across the change on purpose: a live region that mounts with its text
          is not announced, and the visual cue (a group arriving, a bar
          appearing) is not one every reader receives. */}
      <span className="sr-only" role="status">
        {selectedPids.length > 1
          ? t('rack.selectedMany', { n: selectedPids.length })
          : selectedPids.length === 1
            ? (sessions.find((s) => s.pid === selectedPids[0])?.display_name ??
              sessions.find((s) => s.pid === selectedPids[0])?.exe_name ??
              '')
            : ''}
      </span>
      <SelectionStrip />

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {/* The work column holds a reading measure: on a wide window an
            uncapped column stretches each row's name field across the whole
            width and parks its figures at the far edge — a form, not a rack.
            Everything inside shares one centred column, the way a settings
            surface does. */}
        <div className="mx-auto w-full max-w-[960px]">
          {osLoopback === false && (
            <p className="groove-b px-4 py-2 text-xs text-text-secondary">
              {t('rack.loopbackNotice')}
            </p>
          )}
          {osRouting === false && (
            <p className="groove-b px-4 py-2 text-xs text-text-secondary">
              {t('rack.routingNotice')}
            </p>
          )}

          {/* The columns the whole stage answers to: printed once on the
              ground, ahead of the groups, so every figure lands under the
              same heading at the same x — and pinned while the stage scrolls,
              because a column of numbers whose labels have scrolled away is a
              column of unlabeled figures. Only routes have figures; a stage
              of previews alone is a set of readings and needs no legend. */}
          {hasRoutes && (
            // 40px, the same height as the app list's own header: the two
            // columns open on one baseline, and the first group below starts at
            // the same height on both sides. A 32px header put the stage's
            // words half a line above the rail's.
            <StageRow className="groove-b sticky top-0 z-10 h-10 bg-bg-primary text-xs font-medium text-text-muted">
              <span className="pl-4">{t('rack.colRole')}</span>
              <span className="pl-3">{t('rack.colProgram')}</span>
              <span className="text-center">{t('rack.colDelay')}</span>
              <span className="pr-1 text-right">{t('rack.colShare')}</span>
              <span />
            </StageRow>
          )}

          {/* Judged from the whole list, not the rack's half of it: a machine whose
              only output is the carrier's pipe still has a device, and telling it
              Windows reports none would be a lie about the machine. */}
          {devices.length === 0 && (
            <p className="py-4 text-center text-xs text-text-muted">{t('rack.noDevices')}</p>
          )}

          {model.groups.length > 0 && (
            // The stage is the ground itself, not a card: the table reads as
            // one continuous print, and a group is a section of it — a header
            // naming whose story the rows below tell, rows parted by hairlines,
            // sections parted by whitespace. A plate per program, or a band
            // switching tone per group, drew a frame around every beat of a
            // sentence that never stops being one sentence.
            <div>
              {model.groups.map((group) =>
                group.kind === 'route' ? (
                  <ProgramCard
                    key={group.key}
                    program={group.program}
                    devices={rackDevices}
                    addableDevices={group.key === model.subjectKey ? model.addableDevices : []}
                  />
                ) : (
                  <ProgramPreview
                    key={group.key}
                    preview={group.preview}
                    addableDevices={group.key === model.subjectKey ? model.addableDevices : []}
                  />
                ),
              )}
            </div>
          )}

          {/* With nothing to show there is nothing to name, but a sentence
              telling the reader to pick a program contradicts a selection
              that already stands — it appears only when there is neither. */}
          {model.groups.length === 0 && devices.length > 0 && selectedPids.length === 0 && (
            <p className="px-4 pt-4 text-xs text-text-muted">{t('rack.pickProgram')}</p>
          )}

          {/* Feeding is the other end of the wire; the stage above is where
              everything about an output lives. */}
          <FeedTargets />
        </div>
      </div>
    </div>
  );
}
