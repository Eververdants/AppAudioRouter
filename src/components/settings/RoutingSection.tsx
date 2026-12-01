import { useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Block } from '@/components/settings/Block';
import { DeviceShareSection } from '@/components/settings/DeviceShareSection';
import { ROW_BUTTON_CLASS, Row } from '@/components/settings/Row';
import { RememberedChip } from '@/components/settings/RememberedChip';
import { RouteRuleRow } from '@/components/settings/RouteRuleRow';
import { duplicatedExecutables } from '@/components/settings/duplicatedExecutables';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { detectCarrierPair, matchesCarrier } from '@/lib/carrierDetect';
import { openCarrierDownload } from '@/lib/invoke';
import type { AudioDevice, ResetOutcome } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * What the app remembers and what it lets go of, as the page's second section:
 * the auto-restore switch and the routes it has already written down, the two
 * destructive actions (release every per-app endpoint / stop every route), and
 * the loopback pair the feeds run through.
 *
 * `devices` arrives as a prop rather than being read here because the page reads
 * it too, for the delay wizard — and because this list is the store's *own*
 * devices: the board's carrier filter lives on the board, and narrowing it here
 * would leave a configured carrier with no way back to change or clear it.
 *
 * The reset's answer and its in-flight flag arrive as props for the same reason
 * they live in the page: this section unmounts when the rail moves, and a press
 * that is still being answered must not lose its guard — or its result — to a
 * section switch.
 */
export function RoutingSection({
  devices,
  resetOutcome,
  setResetOutcome,
  resetBusy,
  setResetBusy,
}: {
  devices: AudioDevice[];
  resetOutcome: ResetOutcome | null;
  setResetOutcome: (outcome: ResetOutcome | null) => void;
  resetBusy: boolean;
  setResetBusy: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const sessions = useRouterStore((s) => s.sessions);
  const routedPids = useRouterStore((s) => s.routedPids);
  const autoRemember = useRouterStore((s) => s.autoRemember);
  const toggleAutoRemember = useRouterStore((s) => s.toggleAutoRemember);
  const rememberedRoutes = useRouterStore((s) => s.rememberedRoutes);
  const forgetRememberedRoute = useRouterStore((s) => s.forgetRememberedRoute);
  // The rules are the family-wide layer under the memory: one pattern covers
  // every program whose executable path matches it, and the memory outranks
  // them wherever it has something to say.
  const routeRules = useRouterStore((s) => s.routeRules);
  const saveRouteRule = useRouterStore((s) => s.saveRouteRule);
  const resetPinnedEndpoints = useRouterStore((s) => s.resetPinnedEndpoints);
  const stopAllRoutes = useRouterStore((s) => s.stopAllRoutes);
  const routedCount = useRouterStore((s) => Object.keys(s.routedPids).length);
  // Source levels live on the board; the section keeps only their one click.
  const alignSourceLevels = useRouterStore((s) => s.alignSourceLevels);
  const feedCarrier = useRouterStore((s) => s.feedCarrier);
  const setFeedCarrier = useRouterStore((s) => s.setFeedCarrier);
  const captureDevices = useRouterStore((s) => s.captureDevices);
  const raiseError = useRouterStore((s) => s.raiseError);
  // Feeds stand on process loopback; the notice under this block is where a
  // Windows that cannot carry them is told, before any rule is written. The
  // routing notice beside it is for a Windows too old to route at all.
  const osLoopback = useRouterStore((s) => s.osLoopback);
  const osRouting = useRouterStore((s) => s.osRouting);

  // Which known loopback driver, if any, is on the two lists right now. Both
  // lists follow the audio-changed event, so a driver installed while the app
  // is open pairs without a restart.
  const carrierMatch = useMemo(
    () => detectCarrierPair(devices, captureDevices),
    [devices, captureDevices],
  );

  // Only ever disables one button, but it walks the whole session list, and
  // this page re-renders for every store field it reads — several of which
  // move whenever audio comes or goes.
  const duplicated = useMemo(
    () => duplicatedExecutables(sessions, routedPids),
    [sessions, routedPids],
  );

  const carrierOptions = [
    { value: '', label: t('settings.feedCarrierNone') },
    ...devices.map((device) => ({ value: device.id, label: device.name })),
  ];
  const captureOptions = [
    { value: '', label: t('settings.feedCarrierNone') },
    ...captureDevices.map((device) => ({ value: device.id, label: device.name })),
  ];

  return (
    <>
      <Row title={t('settings.autoRemember')}>
        <Switch
          checked={autoRemember}
          onChange={toggleAutoRemember}
          label={t('settings.autoRemember')}
        />
      </Row>
      {rememberedRoutes.length > 0 && (
        <Block title={t('settings.rememberedRoutes')}>
          <div className="flex flex-wrap gap-2">
            <AnimatePresence initial={false}>
              {rememberedRoutes.map((entry) => (
                <RememberedChip
                  key={entry.exeName}
                  entry={entry}
                  devices={devices}
                  onForget={forgetRememberedRoute}
                />
              ))}
            </AnimatePresence>
          </div>
        </Block>
      )}
      {/* The family-wide layer under the memory: one path pattern covers every
 program whose executable lives under it, and a rule fills only what
 the memory leaves. The rules ride the auto-remember switch — with the
 switch off nothing here routes on its own, and the line above the rows
 says so rather than leaving the rules looking broken. */}
      <Block title={t('settings.routingRules')}>
        {!autoRemember && (
          <p className="mb-3 text-xs leading-snug text-text-secondary">
            {t('settings.rulesGateOff')}
          </p>
        )}
        <div className="flex flex-col gap-4">
          {routeRules.map((rule) => (
            <RouteRuleRow key={rule.id} rule={rule} devices={devices} />
          ))}
        </div>
        <div className="mt-3">
          <button
            type="button"
            data-add-rule
            onClick={() =>
              void saveRouteRule({
                // The id is minted here so the backend's upsert never has to
                // guess what an edit means: same id, same rule, new content.
                id: crypto.randomUUID(),
                pattern: '',
                is_regex: false,
                enabled: true,
                device_ids: [],
              })
            }
            className={ROW_BUTTON_CLASS}
          >
            {t('settings.addRule')}
          </button>
        </div>
      </Block>
      <Row title={t('settings.resetEndpoints')}>
        {/* Every per-app assignment on the machine, both data flows,
 in one press — and it reaches programs that are not on the
 board. The same action asks first in the process list's
 header for the same reason, so it asks here too. */}
        <div className="flex flex-col items-end gap-2">
          <ConfirmButton
            label={t('settings.resetEndpointsAction')}
            confirmLabel={t('settings.resetEndpointsConfirm')}
            // One wipe at a time: the walk releases every assignment on
            // the machine, and a second press while the first is still
            // answering would race it for the same processes — and pay
            // for a second set of failures. The tour guards its own copy
            // of this action the same way.
            disabled={resetBusy}
            onConfirm={() => {
              setResetBusy(true);
              void resetPinnedEndpoints()
                .then((outcome) => {
                  // A refusal is the toast's; what belongs here is the
                  // count, so the press is not mistaken for a no-op.
                  if (outcome !== null) setResetOutcome(outcome);
                })
                .finally(() => setResetBusy(false));
            }}
          />
          {/* What the press actually reaches: every fixed assignment on the
              machine, hand-set ones included, both data flows. The title alone
              ("Reset per-app output") reads as this app's own bookkeeping. */}
          <span className="max-w-[42ch] text-right text-xs leading-relaxed text-text-muted">
            {t('settings.resetEndpointsDesc')}
          </span>
          {resetOutcome !== null && (
            <span className="max-w-[34ch] text-right text-xs leading-relaxed text-text-muted">
              {t('startup.resetDone', { n: resetOutcome.released })}
              {resetOutcome.still_pinned.length > 0 &&
                ` ${t('startup.resetRemaining', {
                  processes: resetOutcome.still_pinned.join(', '),
                })}`}
            </span>
          )}
        </div>
      </Row>
      <Row title={t('settings.stopAllRoutes')}>
        <ConfirmButton
          label={t('settings.stopAllRoutesAction')}
          confirmLabel={t('settings.stopAllRoutesConfirm')}
          onConfirm={() => void stopAllRoutes()}
          disabled={routedCount === 0}
        />
      </Row>
      {/* Source levels, as one row of the routing section instead of a section
 of their own: the values themselves live on the board, so all the
 page keeps is the one click that evens them out. */}
      <Row title={t('settings.sourceLevelsAlign')}>
        {/* One click and no confirmation: evening the levels out is the
 feature, and what it covered is reported in the log rather than in
 a question asked before it runs. */}
        <button
          type="button"
          onClick={() => void alignSourceLevels()}
          disabled={duplicated.length === 0}
          className={ROW_BUTTON_CLASS}
        >
          {t('settings.sourceLevelsAlignAction')}
        </button>
      </Row>
      {/* The device layer under every route's share: a value set here is what
 every copy of this device plays at unless that route carries its own. */}
      <DeviceShareSection devices={devices} />
      {/* Sending one program's audio into another's input runs through a
 loopback pair. The app ships no driver, so the pair is picked here. */}
      <Block title={t('settings.feedCarrier')}>
        {osLoopback === false && (
          <p className="mb-2 text-xs leading-snug text-text-secondary">
            {t('settings.loopbackNotice')}
          </p>
        )}
        {osRouting === false && (
          <p className="mb-2 text-xs leading-snug text-text-secondary">
            {t('settings.routingNotice')}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-3">
            <span className="w-[130px] flex-none text-xs text-text-muted">
              {t('settings.feedCarrierRender')}
            </span>
            <Select
              ariaLabel={t('settings.feedCarrierRender')}
              value={feedCarrier.render ?? ''}
              options={carrierOptions}
              missingLabel={t('settings.deviceGone')}
              onChange={(next) =>
                void setFeedCarrier(next === '' ? null : next, feedCarrier.capture)
              }
            />
          </label>
          <label className="flex items-center gap-3">
            <span className="w-[130px] flex-none text-xs text-text-muted">
              {t('settings.feedCarrierCapture')}
            </span>
            <Select
              ariaLabel={t('settings.feedCarrierCapture')}
              value={feedCarrier.capture ?? ''}
              options={captureOptions}
              onChange={(next) =>
                void setFeedCarrier(feedCarrier.render, next === '' ? null : next)
              }
            />
          </label>
        </div>
        {/* The known loopback drivers announce themselves: pairing is
 one click when one is here, and the free one is one click
 away when none is. The button below hands a driver key to
 the backend — the URL itself never crosses from the
 frontend. */}
        {carrierMatch && !matchesCarrier(carrierMatch, feedCarrier) && (
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-xs text-text-secondary">
              {t('settings.feedCarrierDetected', {
                driver: carrierMatch.driver.display,
              })}
            </span>
            <button
              type="button"
              onClick={() => void setFeedCarrier(carrierMatch.renderId, carrierMatch.captureId)}
              className="pressable btn-primary shrink-0 rounded-ctl px-3 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {t('settings.feedCarrierApply')}
            </button>
          </div>
        )}
        {carrierMatch && matchesCarrier(carrierMatch, feedCarrier) && (
          <div className="mt-3 text-xs text-text-muted">
            {t('settings.feedCarrierPaired', { driver: carrierMatch.driver.display })}
          </div>
        )}
        {/* The offer belongs to "no known driver here and nothing
 usable picked", not to "nothing picked at all": a pair with
 one side still empty carries nothing (the restore skips
 it), so it needs the driver as much as an empty one does.
 Keying it on both sides being blank left a half-picked pair
 with no branch at all — no note, no way to the download —
 and since the half-state is persisted, a reload did not
 bring it back. */}
        {!carrierMatch && (feedCarrier.render === null || feedCarrier.capture === null) && (
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="max-w-[52ch] text-xs leading-relaxed text-text-muted">
              {t('settings.feedCarrierMissing')}
            </span>
            <button
              type="button"
              onClick={() =>
                void openCarrierDownload('vb-cable').catch(() => {
                  // The page is the only way to the driver, and a
                  // press that opens nothing looks like a press
                  // that worked.
                  raiseError(t('settings.feedCarrierDownloadFailed'));
                })
              }
              className={ROW_BUTTON_CLASS}
            >
              {t('settings.feedCarrierDownload')}
            </button>
          </div>
        )}
      </Block>
    </>
  );
}
