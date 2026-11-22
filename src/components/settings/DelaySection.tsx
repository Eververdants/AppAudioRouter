import { useTranslation } from 'react-i18next';
import { DelayRow } from '@/components/settings/DelayRow';
import { ROW_BUTTON_CLASS, Row } from '@/components/settings/Row';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { DELAY_STEP_OPTIONS, formatStep } from '@/lib/delay';
import type { AudioDevice } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * Delay compensation, as the page's fourth section: the sync assistant's entry,
 * the step the −/+ buttons move by, and one row per device.
 *
 * The entry opens the same assistant a route group's band opens, and passes
 * what is routed so a settings visit starts where the person was working. The
 * rows below stay because they are the assistant's advanced half: a value the
 * ear wants outside a measurement is still one press away, and a device is
 * edited here whether or not a route is using it — the number belongs to the
 * hardware, so the row on the routing page and this one show the same value.
 */
export function DelaySection({ devices }: { devices: AudioDevice[] }) {
  const { t } = useTranslation();
  const delayStepMs = useRouterStore((s) => s.delayStepMs);
  const setDelayStep = useRouterStore((s) => s.setDelayStep);
  const devicesError = useRouterStore((s) => s.devicesError);
  const refreshDevices = useRouterStore((s) => s.refreshDevices);
  const openSync = useRouterStore((s) => s.openSync);
  const routedPids = useRouterStore((s) => s.routedPids);

  return (
    <>
      <Row title={t('settings.delayCalibrate')}>
        <div className="flex flex-col items-end gap-2">
          <button
            type="button"
            onClick={() => openSync(Object.values(routedPids).flat())}
            disabled={devices.length < 2}
            className={ROW_BUTTON_CLASS}
          >
            {t('settings.delayCalibrateAction')}
          </button>
          {/* A disabled control with no reason beside it is a dead end:
                        the walk needs two devices, and nothing on this row says
                        that the machine in front of the user has one. */}
          {devices.length < 2 && (
            <span className="max-w-[34ch] text-right text-xs leading-relaxed text-text-muted">
              {t('settings.delayCalibrateNeedsTwo')}
            </span>
          )}
        </div>
      </Row>
      <Row title={t('settings.delayStep')}>
        <SegmentedControl
          layoutId="settings-delay-step"
          ariaLabel={t('settings.delayStep')}
          value={String(delayStepMs)}
          onChange={(value) => void setDelayStep(Number(value))}
          options={DELAY_STEP_OPTIONS.map((ms) => ({
            value: String(ms),
            label: formatStep(ms),
          }))}
        />
      </Row>
      {devices.length === 0 ? (
        devicesError === null ? (
          <p className="py-6 text-center text-xs text-text-muted">{t('settings.noDevices')}</p>
        ) : (
          // A read that refused is not a machine with no devices: the
          // two need different sentences, and the second needs a way
          // out of itself.
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <p className="text-xs text-text-secondary">{t('settings.devicesReadFailed')}</p>
            <p className="max-w-[46ch] text-xs leading-relaxed text-text-muted">{devicesError}</p>
            <button
              type="button"
              onClick={() => void refreshDevices()}
              className={ROW_BUTTON_CLASS}
            >
              {t('settings.retry')}
            </button>
          </div>
        )
      ) : (
        devices.map((device) => (
          <DelayRow key={device.id} deviceId={device.id} name={device.name} />
        ))
      )}
    </>
  );
}
